/** Restrained clinical motion timings (milliseconds) */
export const motion = {
  /** Immediate feedback on button press or alert acknowledgment */
  instant: 100,
  /** Actuator toggle, tab switch, or row confirmation */
  fast: 150,
  /** Expandable clinical event detail or banner reveal */
  base: 240,
  /** Calm circadian crossfade between Daylight Clinical and Night Rest modes */
  circadian: 350,
  /** Controlled visual pulse period for unacknowledged Critical alarms only */
  criticalPulse: 1400,
} as const;

export type MotionToken = keyof typeof motion;

/** Returns 0ms when the OS or user has enabled Reduce Motion */
export function resolveMotionDuration(
  token: MotionToken,
  reduceMotionEnabled: boolean
): number {
  return reduceMotionEnabled ? 0 : motion[token];
}
