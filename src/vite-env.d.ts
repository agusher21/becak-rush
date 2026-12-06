/// <reference types="vite/client" />

interface ThreeGameDiagnostics {
  frame: number;
  elapsed: number;
  score: number;
  targetScore: number;
  complete: boolean;
  player: {
    position: { x: number; y: number; z: number };
    speed: number;
  };
  renderer: {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
  };
  canvas: {
    clientWidth: number;
    clientHeight: number;
    width: number;
    height: number;
    dpr: number;
  };
}

interface ThreeGameTestHooks {
  /** Re-seed the game RNG; all gameplay randomness must flow through it. */
  seed(value: number): void | Promise<void>;
  /** Acknowledge after setup/assets are ready; throw for unknown states. */
  setState(name: string): { state: string } | Promise<{ state: string }>;
  /** Stop simulation/state transitions immediately; keep rendering. Await optional synchronization. */
  setPausedForScreenshot(paused: boolean): void | Promise<void>;
  /** Stabilize ambient/idle visuals without requiring an unpaused simulation tick. */
  setReducedMotion(enabled: boolean): void | Promise<void>;
  /** Hide debug UI (lil-gui) before capturing. */
  hideDebugUi(hidden: boolean): void | Promise<void>;
}

interface BecakDebug {
  state(): {
    phase: string;
    shift: number;
    score: number;
    shiftScore: number;
    coins: number;
    combo: number;
    bestCombo: number;
    deliveries: number;
    quota: number;
    timeLeft: number;
    damage: number;
    speed: number;
    carrying: boolean;
    pedalPhase: number;
    target: { x: number; z: number; color: string; label: string } | null;
    player: { x: number; z: number; heading: number };
    traffic: number;
    nearestTraffic: number;
    rain: number;
    lightning: number;
    lightningStrikes: number;
  };
  start(): void;
  autopilot(on: boolean): void;
  setTimeLeft(s: number): void;
  setTimeScale(n: number): void;
  camera(mode: 'chase' | 'side'): void;
  addCoins(n: number): void;
  teleportToTarget(): void;
  seed(n: number): void;
  forceLightning(): { strikes: number };
}

interface Window {
  __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics;
  __THREE_GAME_TEST_HOOKS__?: ThreeGameTestHooks;
  __becakDebug?: BecakDebug;
}
