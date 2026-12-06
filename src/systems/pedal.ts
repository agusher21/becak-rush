/**
 * Pure pedal-stroke math for the becak's crank, shared by the audio
 * system and the unit tests. No Tone.js import here, so node can test it.
 *
 * The driver's crank turns one full revolution per two pedal strokes
 * (left foot, then right foot), so a stroke lands every PI radians of
 * crank angle. pedalPhase is the raw crank angle from Becak.
 */
export function pedalStrokesCrossed(prevPhase: number, phase: number): number {
  return Math.abs(Math.floor(phase / Math.PI) - Math.floor(prevPhase / Math.PI));
}
