export type ClinicalThemeMode = 'daylight' | 'nightRest';

export type ClinicalStatus =
  | 'normal'
  | 'warning'
  | 'critical'
  | 'stale'
  | 'actuatorActive';

export interface SemanticStatusPalette {
  /** Primary text and icon color on subtle tint or surface */
  fg: string;
  /** Subtle tinted surface background */
  bg: string;
  /** 1px border hairline */
  border: string;
  /** Solid high-emphasis fill (banners, critical badges, status rails) */
  solid: string;
  /** Text/icon color placed over `solid` */
  onSolid: string;
}

export interface ChartPalette {
  rawSeries: string;
  rawAreaStart: string;
  rawAreaEnd: string;
  windowAverageSeries: string;
  criticalThreshold: string;
  warningZone: string;
  gridline: string;
  axisLabel: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
}

export interface ClinicalColorPalette {
  mode: ClinicalThemeMode;
  isDark: boolean;
  /** App background canvas */
  canvas: string;
  /** Primary telemetry bay and grouped list background */
  surface: string;
  /** Elevated overlays, sticky banners, floating web simulator */
  surfaceElevated: string;
  /** Recessed wells: chart plot area, inactive actuator badges, ID pills */
  surfaceMuted: string;
  /** 1px instrument bay border and list hairline */
  border: string;
  /** Focused controls and strong section dividers */
  borderStrong: string;
  /** High-contrast clinical typography and live numeric readouts */
  textPrimary: string;
  /** Secondary labels, units, and descriptive text */
  textSecondary: string;
  /** Low-emphasis metadata, axis ticks, watermark timestamps */
  textMuted: string;
  /** Primary interactive/operational accent (distinct from clinical alarms) */
  accent: string;
  /** Subtle tint of primary accent */
  accentSoft: string;
  /** Text/icon color over solid `accent` */
  accentOnSolid: string;
  /** Semantic clinical status tokens */
  status: Record<ClinicalStatus, SemanticStatusPalette>;
  /** Universal chart series tokens (react-native-gifted-charts + SVG) */
  chart: ChartPalette;
}

export const DAYLIGHT_PALETTE: ClinicalColorPalette = {
  mode: 'daylight',
  isDark: false,
  canvas: '#F3F5F7',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#E9EEF3',
  border: '#D8E0E8',
  borderStrong: '#B8C5D2',
  textPrimary: '#0F1C26',
  textSecondary: '#475B6B',
  textMuted: '#5C6F7E',
  accent: '#0B6E75',
  accentSoft: '#E6F3F4',
  accentOnSolid: '#FFFFFF',
  status: {
    normal: {
      fg: '#0E7454',
      bg: '#E6F4EF',
      border: '#9AD7C1',
      solid: '#0E7454',
      onSolid: '#FFFFFF',
    },
    warning: {
      fg: '#9A4A06',
      bg: '#FEF4E5',
      border: '#EFC072',
      solid: '#A44D04',
      onSolid: '#FFFFFF',
    },
    critical: {
      fg: '#B41E22',
      bg: '#FDECEC',
      border: '#F0A3A5',
      solid: '#C62828',
      onSolid: '#FFFFFF',
    },
    stale: {
      fg: '#4E5A68',
      bg: '#ECEFF3',
      border: '#C4CDD8',
      solid: '#5B6776',
      onSolid: '#FFFFFF',
    },
    actuatorActive: {
      fg: '#0B6E75',
      bg: '#E6F3F4',
      border: '#93CDD1',
      solid: '#0B6E75',
      onSolid: '#FFFFFF',
    },
  },
  chart: {
    rawSeries: '#7B93A8',
    rawAreaStart: 'rgba(123, 147, 168, 0.14)',
    rawAreaEnd: 'rgba(123, 147, 168, 0.00)',
    windowAverageSeries: '#0B6E75',
    criticalThreshold: '#C62828',
    warningZone: 'rgba(199, 104, 8, 0.08)',
    gridline: '#DDE4EC',
    axisLabel: '#5C6F7E',
    tooltipBg: '#0F1C26',
    tooltipBorder: '#263847',
    tooltipText: '#F8FAFC',
  },
};

export const NIGHT_REST_PALETTE: ClinicalColorPalette = {
  mode: 'nightRest',
  isDark: true,
  canvas: '#0B121B',
  surface: '#131E2B',
  surfaceElevated: '#1A2838',
  surfaceMuted: '#0F1824',
  border: '#233345',
  borderStrong: '#354B63',
  textPrimary: '#EAE2D3',
  textSecondary: '#A3B0BD',
  textMuted: '#7E8E9E',
  accent: '#E0A458',
  accentSoft: '#282015',
  accentOnSolid: '#0B121B',
  status: {
    normal: {
      fg: '#45C49B',
      bg: '#102924',
      border: '#1F5445',
      solid: '#16795A',
      onSolid: '#F4FBF8',
    },
    warning: {
      fg: '#F2B441',
      bg: '#2B200F',
      border: '#6E4E18',
      solid: '#C97A10',
      onSolid: '#0B121B',
    },
    critical: {
      fg: '#F87171',
      bg: '#2F1418',
      border: '#85252B',
      solid: '#C82834',
      onSolid: '#FFF8F8',
    },
    stale: {
      fg: '#94A3B8',
      bg: '#19222E',
      border: '#374659',
      solid: '#475569',
      onSolid: '#F1F5F9',
    },
    actuatorActive: {
      fg: '#E0A458',
      bg: '#282015',
      border: '#6B5028',
      solid: '#C88B3E',
      onSolid: '#0B121B',
    },
  },
  chart: {
    rawSeries: '#637B92',
    rawAreaStart: 'rgba(99, 123, 146, 0.18)',
    rawAreaEnd: 'rgba(99, 123, 146, 0.00)',
    windowAverageSeries: '#E0A458',
    criticalThreshold: '#F87171',
    warningZone: 'rgba(242, 180, 65, 0.10)',
    gridline: '#1F2E40',
    axisLabel: '#7E8E9E',
    tooltipBg: '#1A2838',
    tooltipBorder: '#354B63',
    tooltipText: '#EAE2D3',
  },
};

export const CLINICAL_PALETTES: Record<ClinicalThemeMode, ClinicalColorPalette> = {
  daylight: DAYLIGHT_PALETTE,
  nightRest: NIGHT_REST_PALETTE,
};

/** Ambient illuminance thresholds (lux) for Bedside Circadian Context */
export const CIRCADIAN_LUX_THRESHOLDS = {
  /** Auto-engage Night Rest Mode when illuminance drops below 30 lux */
  nightEnterMaxLux: 30,
  /** Hysteresis threshold to exit Night Rest Mode smoothly without doorway flicker */
  nightExitMinLux: 45,
  /** Light spike threshold during Night Rest Mode that triggers sleep disturbance alert */
  sleepDisturbanceLux: 250,
} as const;

export function getClinicalPalette(mode: ClinicalThemeMode): ClinicalColorPalette {
  return CLINICAL_PALETTES[mode];
}

export function getStatusPalette(
  mode: ClinicalThemeMode,
  status: ClinicalStatus
): SemanticStatusPalette {
  return CLINICAL_PALETTES[mode].status[status];
}

/**
 * Resolves the circadian theme mode from an ambient illuminance reading (lux).
 * Applies hysteresis between 30 lux and 45 lux to avoid rapid mode toggling.
 */
export function resolveThemeModeFromLux(
  lux: number | null | undefined,
  currentMode: ClinicalThemeMode = 'daylight'
): ClinicalThemeMode {
  if (lux == null || !Number.isFinite(lux) || lux < 0) {
    return currentMode;
  }
  if (lux < CIRCADIAN_LUX_THRESHOLDS.nightEnterMaxLux) {
    return 'nightRest';
  }
  if (lux >= CIRCADIAN_LUX_THRESHOLDS.nightExitMinLux) {
    return 'daylight';
  }
  return currentMode;
}

/**
 * Detects a sleep-disturbance light spike (> 250 lux) while Night Rest Mode is active.
 */
export function isSleepLightDisturbance(
  lux: number | null | undefined,
  isNightRestActive: boolean
): boolean {
  if (!isNightRestActive || lux == null || !Number.isFinite(lux)) {
    return false;
  }
  return lux > CIRCADIAN_LUX_THRESHOLDS.sleepDisturbanceLux;
}
