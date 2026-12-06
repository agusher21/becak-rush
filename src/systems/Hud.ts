import { formatTime } from '../game/scoring';

export type HudSnapshot = {
  speedKmh: number;
  score: number;
  fare: number;
  coins: number;
  combo: number;
  bestCombo: number;
  deliveries: number;
  quota: number;
  timeLeft: number;
  damage: number;
  maxDamage: number;
  boost: number; // 0..1
  targetLabel: string;
  targetDistance: number;
  carrying: boolean;
  shift: number;
  rain: number;
  night: number;
};

export type OverlayName = 'menu' | 'countdown' | 'results' | 'upgrade' | 'pause' | null;

/** All DOM UI: HUD metrics, minimap, passenger arrow, floating texts, overlays. */
export class Hud {
  private readonly speedEl = this.getElement('#speed-value');
  private readonly scoreEl = this.getElement('#score-value');
  private readonly fareEl = this.getElement('#fare-value');
  private readonly coinsEl = this.getElement('#coins-value');
  private readonly comboEl = this.getElement('#combo-value');
  private readonly timerEl = this.getElement('#timer-value');
  private readonly damageEl = this.getElement('#damage-value');
  private readonly boostFill = this.getElement('#boost-fill');
  private readonly shiftEl = this.getElement('#shift-value');
  private readonly targetEl = this.getElement('#target-label');
  private readonly targetDistEl = this.getElement('#target-distance');
  private readonly arrowEl = this.getElement('#target-arrow');
  private readonly statusEl = this.getElement('#status-line');
  private readonly minimap = this.getElement<HTMLCanvasElement>('#minimap');
  private readonly floatsEl = this.getElement('#float-layer');
  private readonly countdownEl = this.getElement('#countdown');
  private readonly menuEl = this.getElement('#menu-overlay');
  private readonly resultsEl = this.getElement('#results-overlay');
  private readonly upgradeEl = this.getElement('#upgrade-overlay');
  private readonly pauseEl = this.getElement('#pause-overlay');
  private readonly resultsBody = this.getElement('#results-body');
  private readonly upgradeBody = this.getElement('#upgrade-body');
  private readonly hudEl = this.getElement('#hud');
  private readonly minimapCtx = this.minimap.getContext('2d');
  private lastCombo = 0;

  showOverlay(name: OverlayName): void {
    for (const [el, key] of [
      [this.menuEl, 'menu'],
      [this.resultsEl, 'results'],
      [this.upgradeEl, 'upgrade'],
      [this.pauseEl, 'pause'],
    ] as const) {
      el.classList.toggle('hidden', key !== name);
    }
    this.hudEl.classList.toggle('hidden', name === 'menu' || name === 'results' || name === 'upgrade');
    if (name !== 'countdown') this.countdownEl.classList.add('hidden');
  }

  setCountdown(n: number): void {
    this.countdownEl.classList.remove('hidden');
    this.countdownEl.textContent = n > 0 ? String(n) : 'GO!';
    this.countdownEl.animate(
      [{ transform: 'scale(1.4)', opacity: 0.4 }, { transform: 'scale(1)', opacity: 1 }],
      { duration: 320, easing: 'ease-out' },
    );
  }

  hideCountdown(): void {
    this.countdownEl.classList.add('hidden');
  }

  update(s: HudSnapshot): void {
    this.speedEl.textContent = String(Math.round(s.speedKmh));
    this.scoreEl.textContent = String(s.score);
    this.fareEl.textContent = `Rp ${s.fare.toLocaleString('id-ID')}`;
    this.coinsEl.textContent = String(s.coins);
    this.comboEl.textContent = s.combo > 1 ? `x${(1 + Math.min(s.combo, 10) * 0.1).toFixed(1)} · ${s.combo}` : '—';
    this.timerEl.textContent = formatTime(s.timeLeft);
    this.timerEl.classList.toggle('urgent', s.timeLeft <= 20);
    this.damageEl.textContent = '♥'.repeat(Math.max(0, s.maxDamage - s.damage)) + '♡'.repeat(Math.max(0, s.damage));
    this.damageEl.classList.toggle('hurt', s.damage > 0);
    this.boostFill.style.width = `${Math.round(s.boost * 100)}%`;
    this.shiftEl.textContent = `Shift ${s.shift}`;
    this.targetEl.textContent = s.targetLabel;
    this.targetDistEl.textContent = s.targetDistance > 0 ? `${Math.round(s.targetDistance)} m` : '';
    this.statusEl.textContent =
      s.carrying ? `Deliver your passenger — ${s.deliveries}/${s.quota} done` : `Find a passenger — ${s.deliveries}/${s.quota} delivered`;
    if (s.combo > this.lastCombo && s.combo >= 2) {
      this.comboEl.animate(
        [{ transform: 'scale(1.5)' }, { transform: 'scale(1)' }],
        { duration: 220, easing: 'ease-out' },
      );
    }
    this.lastCombo = s.combo;
  }

  /** Screen-space arrow pointing toward the current target. angle = bearing relative to camera. */
  updateArrow(angleRad: number, visible: boolean): void {
    this.arrowEl.classList.toggle('hidden', !visible);
    if (visible) {
      this.arrowEl.style.transform = `translate(-50%, -50%) rotate(${angleRad}rad)`;
    }
  }

  drawMinimap(
    px: number, pz: number, heading: number,
    target: { x: number; z: number; color: string } | null,
    traffic: { x: number; z: number }[],
    roads: number[], bound: number,
  ): void {
    const ctx = this.minimapCtx;
    if (!ctx) return;
    const W = this.minimap.width;
    const H = this.minimap.height;
    const scale = W / (bound * 2 + 16);
    const toX = (x: number) => (x + bound + 8) * scale;
    const toY = (z: number) => (z + bound + 8) * scale;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(10,10,18,0.72)';
    ctx.fillRect(0, 0, W, H);
    // roads
    ctx.strokeStyle = 'rgba(240,220,170,0.5)';
    ctx.lineWidth = 3;
    for (const r of roads) {
      ctx.beginPath(); ctx.moveTo(toX(r), 0); ctx.lineTo(toX(r), H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, toY(r)); ctx.lineTo(W, toY(r)); ctx.stroke();
    }
    // traffic dots
    ctx.fillStyle = '#ff6b5e';
    for (const t of traffic) {
      ctx.beginPath(); ctx.arc(toX(t.x), toY(t.z), 2.5, 0, Math.PI * 2); ctx.fill();
    }
    // target
    if (target) {
      ctx.fillStyle = target.color;
      ctx.beginPath(); ctx.arc(toX(target.x), toY(target.z), 5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = target.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(toX(target.x), toY(target.z), 8, 0, Math.PI * 2); ctx.stroke();
    }
    // player arrow
    ctx.save();
    ctx.translate(toX(px), toY(pz));
    ctx.rotate(Math.atan2(Math.sin(heading), Math.cos(heading)) + Math.PI);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(0, -7); ctx.lineTo(5, 6); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  floatText(text: string, kind: 'fare' | 'combo' | 'bad' | 'info'): void {
    const el = document.createElement('div');
    el.className = `float-text ${kind}`;
    el.textContent = text;
    el.style.left = `${46 + Math.random() * 8}%`;
    el.style.top = '38%';
    this.floatsEl.appendChild(el);
    el.animate(
      [
        { transform: 'translate(-50%, 0)', opacity: 1 },
        { transform: 'translate(-50%, -64px)', opacity: 0 },
      ],
      { duration: 1100, easing: 'ease-out' },
    ).onfinish = () => el.remove();
  }

  flashDamage(): void {
    this.damageEl.animate(
      [{ transform: 'scale(1.4)', color: '#ff5040' }, { transform: 'scale(1)' }],
      { duration: 300, easing: 'ease-out' },
    );
  }

  showResults(html: string): void {
    this.resultsBody.innerHTML = html;
    this.showOverlay('results');
  }

  showUpgrade(html: string): void {
    this.upgradeBody.innerHTML = html;
    this.showOverlay('upgrade');
  }

  private getElement<T extends HTMLElement = HTMLElement>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`Missing HUD element: ${selector}`);
    return element;
  }
}
