// Pure game-logic for Becak Rush: fares, combos, damage, shift configs.
// No three.js imports — unit-testable from plain node (Node 24 type stripping).
export type PassengerKind = 'office' | 'tourist' | 'nightowl';

export const PASSENGER_TYPES: Record<
  PassengerKind,
  { label: string; baseFare: number; tipPerSecond: number; color: string; patience: number }
> = {
  office: { label: 'Office Worker', baseFare: 120, tipPerSecond: 6, color: '#ffd166', patience: 45 },
  tourist: { label: 'Tourist', baseFare: 150, tipPerSecond: 3, color: '#7bd389', patience: 60 },
  nightowl: { label: 'Night Owl', baseFare: 180, tipPerSecond: 5, color: '#c77dff', patience: 50 },
};

export function comboMultiplier(combo: number): number {
  return 1 + Math.min(Math.max(combo, 0), 10) * 0.1;
}

/** Fare in rupiah-ish coins for a delivery. */
export function fareFor(kind: PassengerKind, secondsTaken: number, combo: number): number {
  const t = PASSENGER_TYPES[kind];
  const hurry = Math.max(0, t.patience - secondsTaken);
  const raw = (t.baseFare + hurry * t.tipPerSecond) * comboMultiplier(combo);
  return Math.round(raw / 5) * 5;
}

/** Coins earned from a fare (1 coin per 10 fare, min 5). */
export function coinsForFare(fare: number): number {
  return Math.max(5, Math.round(fare / 10));
}

export type ShiftConfig = {
  shift: number;
  quota: number;
  timeLimit: number; // seconds
  trafficCount: number;
  rainStart: number; // 0..1 fraction of shift when rain begins
  rainPeak: number; // 0..1 intensity at end of shift
  potholes: number;
};

export function shiftConfig(shift: number): ShiftConfig {
  return {
    shift,
    quota: 5 + shift, // shift 1 -> 6 deliveries
    timeLimit: 210,
    trafficCount: Math.min(12 + shift * 4, 36),
    rainStart: Math.max(0.15, 0.55 - shift * 0.08),
    rainPeak: Math.min(0.65 + shift * 0.15, 1.0),
    potholes: Math.min(10 + shift * 2, 20),
  };
}

export type UpgradeId = 'engine' | 'brakes' | 'bell' | 'canopy';

export const UPGRADES: Record<
  UpgradeId,
  { name: string; desc: string; cost: (level: number) => number; max: number }
> = {
  engine: { name: 'Engine', desc: '+top speed, faster acceleration', cost: (l) => 40 + l * 40, max: 3 },
  brakes: { name: 'Brakes', desc: 'sharper steering, shorter stops', cost: (l) => 30 + l * 30, max: 3 },
  bell: { name: 'Bell', desc: 'bigger near-miss window, +combo time', cost: (l) => 25 + l * 25, max: 3 },
  canopy: { name: 'Canopy', desc: '+1 damage shield per shift', cost: (l) => 50 + l * 50, max: 2 },
};

export type Upgrades = Record<UpgradeId, number>;

export function emptyUpgrades(): Upgrades {
  return { engine: 0, brakes: 0, bell: 0, canopy: 0 };
}

export function topSpeed(up: Upgrades): number {
  return 13 + up.engine * 2.2;
}

export function boostTopSpeed(up: Upgrades): number {
  return topSpeed(up) * 1.55;
}

export function steerAuthority(up: Upgrades): number {
  return 2.1 + up.brakes * 0.35;
}

export function nearMissRadius(up: Upgrades): number {
  return 3.4 + up.bell * 0.5;
}

export function maxDamage(up: Upgrades): number {
  return 3 + up.canopy;
}

/** Near-miss counts when a car passes this close without touching. */
export function isNearMiss(distance: number, playerSpeed: number, up: Upgrades): boolean {
  return playerSpeed > 4 && distance > 1.9 && distance < nearMissRadius(up);
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Dusk progress 0 (golden dusk) -> 1 (full night) across the shift. */
export function duskProgress(elapsed: number, timeLimit: number): number {
  return Math.min(1, Math.max(0, elapsed / timeLimit));
}

export function rainIntensity(elapsed: number, cfg: ShiftConfig): number {
  const t = duskProgress(elapsed, cfg.timeLimit);
  if (t <= cfg.rainStart) return 0;
  const f = (t - cfg.rainStart) / (1 - cfg.rainStart);
  return cfg.rainPeak * f * f;
}
