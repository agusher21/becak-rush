import { expect, test } from '@playwright/test';

// Regression test for inverted manual steering (Toni, live play 6 Dec 2026):
// pressing Right turned the becak screen-LEFT. Root cause: keyboard right is
// +x, but with the chase camera behind the becak, screen-right is DECREASING
// heading (forward = (sin h, cos h)), so the manual branch needs steerInput
// = -move.x. The autopilot steers in heading space and was never affected.
// Steer authority is ~2.1 rad/s of game time, so a few seconds at timeScale 5
// spins the becak through many full turns — accumulate wrapped heading
// deltas by sampling instead of comparing two endpoints.
test.setTimeout(300_000);
test.use({ viewport: { width: 960, height: 540 } });

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

async function heading(page: import('@playwright/test').Page) {
  return (await page.evaluate(() => window.__becakDebug?.state().player.heading)) ?? 0;
}

// Hold `key` for `ms` wall time while sampling heading, and return the total
// signed turn (radians). Positive = heading increased = screen-LEFT turn.
async function totalTurn(page: import('@playwright/test').Page, key: string, ms: number) {
  let total = 0;
  let prev = await heading(page);
  const end = Date.now() + ms;
  await page.keyboard.down(key);
  while (Date.now() < end) {
    await page.waitForTimeout(400);
    const h = await heading(page);
    total += wrapAngle(h - prev);
    prev = h;
  }
  await page.keyboard.up(key);
  return total;
}

test('manual steering: Right turns screen-right, Left turns screen-left', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chrome', 'keyboard steering is desktop-only');
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 10, null, { timeout: 30000 });

  // timeScale FIRST so the 3.2s countdown is fast at ~0.5fps SwiftShader;
  // autopilot OFF — this test drives by hand.
  await page.evaluate(() => window.__becakDebug?.autopilot(false));
  await page.evaluate(() => window.__becakDebug?.setTimeScale(5));
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => page.evaluate(() => window.__becakDebug?.state().phase), { timeout: 120000 })
    .toBe('drive');

  // Build forward speed first — steering needs speed to bite.
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(4000);
  const speed = await page.evaluate(() => window.__becakDebug?.state().speed ?? 0);
  expect(speed, `speed after throttle ${speed}`).toBeGreaterThan(0);

  // Right must turn the becak screen-right = heading DECREASES.
  const rightTurn = await totalTurn(page, 'ArrowRight', 5000);
  expect(rightTurn, `ArrowRight total turn ${rightTurn}`).toBeLessThan(-0.5);

  // Left must turn the becak screen-left = heading INCREASES.
  const leftTurn = await totalTurn(page, 'ArrowLeft', 5000);
  expect(leftTurn, `ArrowLeft total turn ${leftTurn}`).toBeGreaterThan(0.5);

  await page.keyboard.up('ArrowUp');
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
