// 1920x1080 scorecard screenshots: menu, active play (x3 pedal poses), night/rain, results.
// Usage: node scripts/shots.mjs [baseUrl]
import { chromium } from '@playwright/test';
const base = process.argv[2] ?? 'http://127.0.0.1:5188/';
const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 120000 });
await page.waitForTimeout(3000);
// 5x game time per frame: SwiftShader runs ~0.5fps (slower under load),
// so the 3.2s countdown alone would eat the drive poll below. Same hook
// the playtests use; screenshots capture the same states.
await page.evaluate(() => window.__becakDebug?.setTimeScale(5));
await page.screenshot({ path: 'screenshots/score-menu.png' });
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__becakDebug?.state().phase === 'drive', null, { timeout: 180000 });
await page.evaluate(() => { window.__becakDebug?.autopilot(true); window.__becakDebug?.setTimeScale(5); });
// active play: side camera, three pedal poses
await page.evaluate(() => window.__becakDebug?.camera('side'));
for (let i = 0; i < 3; i++) {
  await page.waitForTimeout(6000);
  const s = await page.evaluate(() => window.__becakDebug?.state());
  console.log(`shot ${i + 1}: pedal=${s?.pedalPhase?.toFixed(2)} speed=${s?.speed?.toFixed(1)} deliveries=${s?.deliveries} phase=${s?.phase}`);
  await page.screenshot({ path: `screenshots/score-play-${i + 1}.png` });
}
await page.evaluate(() => window.__becakDebug?.camera('chase'));
// night + rain
await page.evaluate(() => window.__becakDebug?.setTimeLeft(6));
await page.waitForTimeout(3000);
await page.screenshot({ path: 'screenshots/score-night-rain.png' });
await page.waitForFunction(() => window.__becakDebug?.state().phase === 'results', null, { timeout: 240000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: 'screenshots/score-results.png' });
console.log('final:', await page.evaluate(() => window.__becakDebug?.state()));
console.log('errors:', errors);
await browser.close();
