import type { ViewStyle } from 'react-native';

/** Deliberate clinical corner radius hierarchy */
export const radius = {
  /** Status rail endcaps, inline code/ID tags */
  xs: 4,
  /** Status badges, actuator pills, segmented control items */
  sm: 6,
  /** Primary telemetry bays, chart frames, action buttons */
  md: 10,
  /** Critical alert banners, floating Web Sensor Simulator bar, sheets */
  lg: 14,
  /** Live stream indicator dots and capsules */
  pill: 9999,
} as const;

export type RadiusToken = keyof typeof radius;

/** Returns a border radius paired with continuous corner smoothing on iOS */
export function continuousRadius(token: Exclude<RadiusToken, 'pill'>): Pick<
  ViewStyle,
  'borderRadius' | 'borderCurve'
> {
  return {
    borderRadius: radius[token],
    borderCurve: 'continuous',
  };
}
