import { expect, test } from '@playwright/test';

// Storm round: heavier rain, lightning + thunder, denser traffic, wind bed.
// Headless SwiftShader rAF runs far slower than wall time, so the test runs
// at a small viewport with the timeScale debug hook (5x game time per
// frame) and every wait POLLS for the target game state instead of using
// fixed sleeps — same pattern as the bot playtest.
test.setTimeout(300_000);
test.use({ viewport: { width: 1280, height: 720 } });

test('storm round: heavy rain, lightning, denser traffic, no errors', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chrome', 'desktop-only');
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 10, null, { timeout: 30000 });

  // Start via the hook and read state immediately: the fresh spawn must
  // keep every vehicle clear of the player (spawn guard is ~12m; >10 here
  // allows for at most one frame of traffic motion at 1x time scale).
  await page.evaluate(() => window.__becakDebug?.start());
  const spawned = await page.evaluate(() => window.__becakDebug?.state());
  expect(spawned?.traffic).toBe(16);
  expect(spawned?.nearestTraffic ?? 0).toBeGreaterThan(10);
  // Enter afterwards is only the audio-unlock gesture (no-op in countdown)
  // so the new thunder/whoosh/wind nodes actually construct.
  await page.keyboard.press('Enter');
  await page.evaluate(() => window.__becakDebug?.setTimeScale(5));
  await expect
    .poll(async () => page.evaluate(() => window.__becakDebug?.state().phase), { timeout: 60000 })
    .toBe('drive');

  // jump to the late-shift rain phase: rain must be clearly heavy (> 0.5)
  await page.evaluate(() => window.__becakDebug?.setTimeLeft(8));
  await expect
    .poll(async () => page.evaluate(() => window.__becakDebug?.state().rain ?? 0), { timeout: 60000 })
    .toBeGreaterThan(0.5);

  // lightning fires on demand and decays — a light pulse, not a strobe.
  // The flash is a 250ms wall-clock pulse, so the trigger and the sample
  // must happen in ONE evaluate: a second CDP round-trip on slow hardware
  // can land after the pulse expired even though the flash fired.
  const flash = await page.evaluate(() => {
    window.__becakDebug?.forceLightning();
    return window.__becakDebug?.state().lightning ?? 0;
  });
  expect(flash).toBeGreaterThan(0);
  const struck = await page.evaluate(() => window.__becakDebug?.state());
  expect(struck?.lightningStrikes).toBeGreaterThanOrEqual(1);
  // Decay: poll instead of a fixed sleep — a natural strike (timer 8-25s
  // of game time, ~2-5s real at 5x) may fire during the wait, so a single
  // sample could catch a fresh flash. Between strikes the value sits at 0.
  await expect
    .poll(async () => page.evaluate(() => window.__becakDebug?.state().lightning ?? 1), { timeout: 15000 })
    .toBeLessThan(0.2);

  // draw calls stay under the 300 inspector budget with the extra vehicles
  const calls = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.renderer.calls ?? 999);
  expect(calls).toBeLessThan(300);

  // heavy-rain scene for the eye check
  await page.screenshot({ path: 'screenshots/storm-heavy-rain.png' });

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
