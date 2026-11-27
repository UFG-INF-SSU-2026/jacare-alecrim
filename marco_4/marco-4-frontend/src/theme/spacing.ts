import { Platform } from 'react-native';

/** Strict 4-point clinical spacing scale */
export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  smd: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export type SpacingToken = keyof typeof spacing;

/** Minimum accessible touch target sizes for clinical gloved/rushed taps */
export const touchTarget = {
  minHeight: Platform.select({ android: 48, default: 44 }),
  minWidth: Platform.select({ android: 48, default: 44 }),
} as const;

/** Safe bottom inset for mobile tab chrome */
export const bottomTabInset = Platform.select({ ios: 50, android: 80, default: 0 });
