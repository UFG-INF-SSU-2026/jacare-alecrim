import type { ClinicalThemeMode } from './colors';

export interface ElevationTokens {
  /** Flat instrument bays rely on 1px hairlines rather than drop shadows */
  none: string;
  /** Subtle separation for sticky headers and alert banners */
  raised: string;
  /** Floating tooltips, popovers, and the Web Lux & Motion Simulator toolbar */
  overlay: string;
}

export const shadows: Record<ClinicalThemeMode, ElevationTokens> = {
  daylight: {
    none: 'none',
    raised: '0 2px 8px rgba(15, 28, 38, 0.08)',
    overlay: '0 8px 24px rgba(15, 28, 38, 0.14)',
  },
  nightRest: {
    none: 'none',
    raised: '0 2px 10px rgba(0, 0, 0, 0.40)',
    overlay: '0 10px 28px rgba(0, 0, 0, 0.56)',
  },
} as const;

export function getShadows(mode: ClinicalThemeMode): ElevationTokens {
  return shadows[mode];
}
