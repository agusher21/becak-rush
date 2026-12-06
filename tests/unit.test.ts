// Unit tests for Becak Rush pure game logic (src/game/scoring.ts).
// Run: node tests/unit.test.ts  (Node 24 type stripping, no build step)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PASSENGER_TYPES,
  comboMultiplier,
  fareFor,
  coinsForFare,
  shiftConfig,
  UPGRADES,
  emptyUpgrades,
  topSpeed,
  boostTopSpeed,
  steerAuthority,
  nearMissRadius,
  maxDamage,
  isNearMiss,
  formatTime,
  duskProgress,
  rainIntensity,
} from '../src/game/scoring.ts';
import { pedalStrokesCrossed } from '../src/systems/pedal.ts';

test('combo multiplier caps at x2.0 (combo 10)', () => {
  assert.equal(comboMultiplier(0), 1);
  assert.equal(comboMultiplier(5), 1.5);
  assert.equal(comboMultiplier(10), 2);
  assert.equal(comboMultiplier(99), 2);
});

test('fare: fast office delivery beats slow tourist delivery', () => {
  const fast = fareFor('office', 10, 0);
  const slow = fareFor('office', 40, 0);
  assert.ok(fast > slow, `fast ${fast} should beat slow ${slow}`);
  assert.equal(fareFor('office', 10, 0) % 5, 0, 'fare rounds to 5');
  const withCombo = fareFor('office', 10, 5);
  assert.ok(withCombo > fast, 'combo raises fare');
});

test('pedal strokes: one tick per half crank revolution', () => {
  assert.equal(pedalStrokesCrossed(0, 0), 0);
  assert.equal(pedalStrokesCrossed(0, Math.PI / 2), 0);
  assert.equal(pedalStrokesCrossed(0, Math.PI), 1);
  assert.equal(pedalStrokesCrossed(0, Math.PI * 2), 2);
  assert.equal(pedalStrokesCrossed(Math.PI * 0.9, Math.PI * 1.1), 1);
  assert.equal(pedalStrokesCrossed(0, -Math.PI), 1, 'reverse pedalling also strokes');
  assert.equal(pedalStrokesCrossed(3.2, 3.4), 0, 'no boundary between 3.2 and 3.4');
});

test('fare respects patience: tourist tips less per second than office', () => {
  assert.ok(PASSENGER_TYPES.tourist.tipPerSecond < PASSENGER_TYPES.office.tipPerSecond);
});

test('coins scale with fare, min 5', () => {
  assert.equal(coinsForFare(50), 5);
  assert.ok(coinsForFare(1200) > coinsForFare(300));
});

test('shift config ramps difficulty', () => {
  const s1 = shiftConfig(1);
  const s3 = shiftConfig(3);
  assert.equal(s1.quota, 6);
  assert.equal(s1.timeLimit, 210);
  assert.ok(s3.quota > s1.quota);
  assert.ok(s3.trafficCount > s1.trafficCount);
  assert.ok(s3.rainPeak > s1.rainPeak);
  assert.ok(s3.potholes >= s1.potholes);
});

test('upgrades improve the becak and respect max levels', () => {
  const up = emptyUpgrades();
  assert.equal(topSpeed(up), 13);
  up.engine = 3;
  assert.ok(topSpeed(up) > 13);
  assert.ok(boostTopSpeed(up) > topSpeed(up));
  up.brakes = 2;
  assert.ok(steerAuthority(up) > 2.1);
  up.bell = 1;
  assert.ok(nearMissRadius(up) > 3.4);
  up.canopy = 2;
  assert.equal(maxDamage(up), 5);
  assert.equal(UPGRADES.engine.max, 3);
  assert.ok(UPGRADES.engine.cost(0) < UPGRADES.engine.cost(1), 'cost rises per level');
});

test('near-miss needs speed and a close-but-not-touching pass', () => {
  const up = emptyUpgrades();
  assert.equal(isNearMiss(2.5, 8, up), true);
  assert.equal(isNearMiss(1.5, 8, up), false, 'too close = a crash, not a near-miss');
  assert.equal(isNearMiss(2.5, 2, up), false, 'too slow');
  assert.equal(isNearMiss(6, 8, up), false, 'too far');
});

test('formatTime pads minutes and seconds', () => {
  assert.equal(formatTime(150), '02:30');
  assert.equal(formatTime(9), '00:09');
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(-5), '00:00');
});

test('dusk and rain ramp across the shift', () => {
  const cfg = shiftConfig(1);
  assert.equal(duskProgress(0, 150), 0);
  assert.equal(duskProgress(150, 150), 1);
  assert.equal(duskProgress(75, 150), 0.5);
  assert.equal(rainIntensity(0, cfg), 0);
  assert.ok(rainIntensity(209, cfg) > 0.2, 'rain peaks late in the shift');
  const mid = rainIntensity(105, cfg);
  assert.ok(mid >= 0 && mid <= cfg.rainPeak);
});
