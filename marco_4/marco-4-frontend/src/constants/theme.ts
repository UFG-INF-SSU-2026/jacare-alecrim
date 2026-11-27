/**
 * Compatibility bridge for existing template components.
 * The single source of truth for all clinical design tokens lives in `@/theme`.
 */

import '@/global.css';

import { Platform } from 'react-native';

import {
  DAYLIGHT_PALETTE,
  NIGHT_REST_PALETTE,
  bottomTabInset,
  spacing,
} from '@/theme';

export const Colors = {
  light: {
    text: DAYLIGHT_PALETTE.textPrimary,
    background: DAYLIGHT_PALETTE.canvas,
    backgroundElement: DAYLIGHT_PALETTE.surface,
    backgroundSelected: DAYLIGHT_PALETTE.surfaceMuted,
    textSecondary: DAYLIGHT_PALETTE.textSecondary,
  },
  dark: {
    text: NIGHT_REST_PALETTE.textPrimary,
    background: NIGHT_REST_PALETTE.canvas,
    backgroundElement: NIGHT_REST_PALETTE.surface,
    backgroundSelected: NIGHT_REST_PALETTE.surfaceElevated,
    textSecondary: NIGHT_REST_PALETTE.textSecondary,
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-clinical-sans)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-clinical-mono)',
  },
});

export const Spacing = {
  half: spacing.xxs,
  one: spacing.xs,
  two: spacing.sm,
  three: spacing.md,
  four: spacing.lg,
  five: spacing.xl,
  six: 64,
} as const;

export const BottomTabInset = bottomTabInset;
export const MaxContentWidth = 1280;
