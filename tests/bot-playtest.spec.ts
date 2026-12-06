import { expect, test } from '@playwright/test';

// Full-loop bot playtest: menu -> drive (autopilot) -> pickup -> deliver x2 ->
// night/rain -> shift end -> results -> upgrade -> shift 2.
// Headless SwiftShader rAF runs far slower than wall time, so the test runs at
// a small viewport with the timeScale debug hook (5x game time per frame) and
// every wait POLLS for the target game state instead of using fixed sleeps.
test.setTimeout(600_000);
test.use({ viewport: { width: 960, height: 540 } });

test('bot playthrough completes deliveries and reaches results', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chrome', 'desktop-only playthrough');
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 10, null, { timeout: 30000 });
  await page.screenshot({ path: 'screenshots/menu.png' });

  // start shift 1 — timeScale FIRST: at ~0.5fps the 3.2s countdown alone
  // needs ~120s wall at 1x, past the 60s phase poll below. 5x game time
  // per frame is what this hook is for (see its comment in Game.ts);
  // autopilot only acts once driving, so enabling it early is a no-op.
  await page.evaluate(() => window.__becakDebug?.autopilot(true));
  await page.evaluate(() => window.__becakDebug?.setTimeScale(5));
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => page.evaluate(() => window.__becakDebug?.state().phase), { timeout: 60000 })
    .toBe('drive');

  // --- pedal proof: side camera, sample crank phase at three moments ---
  await page.evaluate(() => window.__becakDebug?.camera('side'));
  const phases: number[] = [];
  for (let i = 0; i < 3; i++) {
    const s = await page.evaluate(() => window.__becakDebug?.state());
    phases.push(s?.pedalPhase ?? 0);
    await page.screenshot({ path: `screenshots/gameplay-pedal-${i + 1}.png` });
    await page.waitForTimeout(1800);
  }
  await page.evaluate(() => window.__becakDebug?.camera('chase'));
  const phaseSpread = Math.max(...phases) - Math.min(...phases);
  expect(phaseSpread, `crank phases ${phases.join(', ')}`).toBeGreaterThan(0.5);

  // --- first delivery ---
  await expect
    .poll(async () => page.evaluate(() => window.__becakDebug?.state().deliveries ?? 0), { timeout: 240000 })
    .toBeGreaterThanOrEqual(1);
  const afterFirst = await page.evaluate(() => window.__becakDebug?.state());
  expect(afterFirst?.score ?? 0).toBeGreaterThan(0);
  expect(afterFirst?.coins ?? 0).toBeGreaterThan(0);
  await page.screenshot({ path: 'screenshots/gameplay-delivery-1.png' });

  // --- second delivery ---
  await expect
    .poll(async () => page.evaluate(() => window.__becakDebug?.state().deliveries ?? 0), { timeout: 240000 })
    .toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: 'screenshots/gameplay-delivery-2.png' });

  // --- night + rain state: jump near the end of the shift ---
  await page.evaluate(() => window.__becakDebug?.setTimeLeft(8));
  await page.waitForTimeout(2500);
  const nightState = await page.evaluate(() => window.__becakDebug?.state());
  expect(nightState?.rain ?? 0).toBeGreaterThan(0);
  await page.screenshot({ path: 'screenshots/gameplay-night-rain.png' });

  // --- shift end -> results ---
  await expect
    .poll(async () => page.evaluate(() => window.__becakDebug?.state().phase), { timeout: 120000 })
    .toBe('results');
  await expect(page.locator('#results-overlay')).toBeVisible();
  const resultsText = await page.locator('#results-body').textContent();
  expect(resultsText).toMatch(/Deliveries/);
  await page.screenshot({ path: 'screenshots/results.png' });
  const finalState = await page.evaluate(() => window.__becakDebug?.state());

  // --- upgrade screen (win or lose, retry path goes to next shift) ---
  const upgradeBtn = page.locator('#btn-upgrade');
  if (await upgradeBtn.isVisible()) {
    await upgradeBtn.click();
    await expect(page.locator('#upgrade-overlay')).toBeVisible();
    await page.screenshot({ path: 'screenshots/upgrade.png' });
    // buy the engine if we can afford it
    const engineBtn = page.locator('[data-upgrade="engine"]');
    if (await engineBtn.isEnabled()) {
      await engineBtn.click();
    }
    await page.locator('#btn-next-shift').click();
  } else {
    await page.locator('#btn-retry').click();
  }
  await expect
    .poll(async () => page.evaluate(() => window.__becakDebug?.state().phase), { timeout: 60000 })
    .toBe('drive');
  const shift2 = await page.evaluate(() => window.__becakDebug?.state().shift);
  expect(shift2).toBeGreaterThanOrEqual(1);

  await page.evaluate(() => window.__becakDebug?.autopilot(false));
  await testInfo.attach('bot-final-state', {
    body: JSON.stringify({ ...finalState, shift2 }, null, 2),
    contentType: 'application/json',
  });

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
