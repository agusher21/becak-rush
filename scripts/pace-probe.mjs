// Measure delivery pace: log deliveries vs shift time under autopilot.
import { chromium } from '@playwright/test';
const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://127.0.0.1:5188/', { waitUntil: 'load' });
await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 120000 });
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__becakDebug?.state().phase === 'drive', null, { timeout: 120000 });
await page.evaluate(() => { window.__becakDebug?.autopilot(true); window.__becakDebug?.setTimeScale(5); });
const t0 = Date.now();
let lastD = 0;
while (Date.now() - t0 < 150000) {
  const s = await page.evaluate(() => window.__becakDebug?.state());
  if (!s) break;
  if (s.phase !== 'drive') {
    console.log(`phase=${s.phase} deliveries=${s.deliveries} score=${s.score} damage=${s.damage} timeLeft=${s.timeLeft.toFixed(0)}`);
    break;
  }
  if (s.deliveries !== lastD) {
    console.log(`delivery #${s.deliveries} at timeLeft=${s.timeLeft.toFixed(0)} (elapsed ${(210 - s.timeLeft).toFixed(0)}s) score=${s.score} damage=${s.damage}`);
    lastD = s.deliveries;
  }
  await page.waitForTimeout(3000);
}
const s = await page.evaluate(() => window.__becakDebug?.state());
console.log('END:', JSON.stringify(s && { phase: s.phase, deliveries: s.deliveries, score: s.score, coins: s.coins, damage: s.damage, timeLeft: Math.round(s.timeLeft) }));
console.log('errors:', errors);
await browser.close();
