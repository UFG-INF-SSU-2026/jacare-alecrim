import { Platform, type TextStyle } from 'react-native';

export const fontFamilies = Platform.select({
  ios: {
    sans: 'system-ui',
    mono: 'ui-monospace',
  },
  android: {
    sans: 'sans-serif',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-clinical-sans)',
    mono: 'var(--font-clinical-mono)',
  },
  default: {
    sans: 'sans-serif',
    mono: 'monospace',
  },
})!;

/**
 * Enforces fixed-width tabular numerals on iOS, Android, and Web so live telemetry
 * updates (SpO2 %, Heart Rate bpm, CO2 ppm, timestamps, chart ticks) never jitter horizontally.
 */
export const tabularNumsStyle: TextStyle = {
  fontVariant: ['tabular-nums'],
};

export const typography = {
  /** Primary physiological/environmental hero numbers (SpO2 %, CO2 ppm) */
  vitalHero: {
    fontFamily: fontFamilies.sans,
    fontSize: 44,
    lineHeight: 48,
    fontWeight: '700',
    letterSpacing: -1.0,
    fontVariant: ['tabular-nums'],
  },
  /** Primary vital/climate figures (Heart Rate bpm, Temp °C, Humidity %) */
  vitalPrimary: {
    fontFamily: fontFamilies.sans,
    fontSize: 32,
    lineHeight: 36,
    fontWeight: '700',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  /** Sliding-window averages, Odor/Gas index, ambient lux readout */
  vitalSecondary: {
    fontFamily: fontFamilies.sans,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '600',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  /** Station & screen header title (e.g., Quarto 204) */
  screenTitle: {
    fontFamily: fontFamilies.sans,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  /** Major telemetry bay title (e.g., Sinais vitais, Ambiente e salubridade) */
  sectionTitle: {
    fontFamily: fontFamilies.sans,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  /** Metric or actuator row title */
  cardTitle: {
    fontFamily: fontFamilies.sans,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    letterSpacing: 0,
  },
  /** Standard clinical prose, instructions, empty/error guidance */
  body: {
    fontFamily: fontFamilies.sans,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400',
    letterSpacing: 0,
  },
  /** Compact descriptions, sliding-window rules, secondary operational copy */
  bodySmall: {
    fontFamily: fontFamilies.sans,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400',
    letterSpacing: 0,
  },
  /** Status pills, segmented control tabs, active-voice buttons (sentence case) */
  label: {
    fontFamily: fontFamilies.sans,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    letterSpacing: 0,
  },
  /** Watermark age, units, secondary tabular counters */
  caption: {
    fontFamily: fontFamilies.sans,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0,
    fontVariant: ['tabular-nums'],
  },
  /** Monospace system identifiers (quarto-204, paciente-leito-A, seq_id, HH:mm:ss) */
  telemetryMeta: {
    fontFamily: fontFamilies.mono,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: Platform.select({ android: '700', default: '500' }),
    letterSpacing: 0,
    fontVariant: ['tabular-nums'],
  },
  /** Chart X/Y axis ticks and critical threshold annotations */
  chartAxis: {
    fontFamily: fontFamilies.sans,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500',
    letterSpacing: 0,
    fontVariant: ['tabular-nums'],
  },
  /** Clinical event codes (acionar_emergencia, aumentar_exaustao) & channel IDs */
  eventCode: {
    fontFamily: fontFamilies.mono,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    letterSpacing: 0,
    fontVariant: ['tabular-nums'],
  },
} as const satisfies Record<string, TextStyle>;

export type TypographyVariant = keyof typeof typography;

/** All variants that render live numbers, timestamps, IDs, or chart ticks */
export const TABULAR_TYPOGRAPHY_VARIANTS = [
  'vitalHero',
  'vitalPrimary',
  'vitalSecondary',
  'caption',
  'telemetryMeta',
  'chartAxis',
  'eventCode',
] as const satisfies readonly TypographyVariant[];

export type TabularTypographyVariant =
  (typeof TABULAR_TYPOGRAPHY_VARIANTS)[number];
