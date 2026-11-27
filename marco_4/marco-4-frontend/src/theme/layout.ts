import { useWindowDimensions } from 'react-native';

import { spacing } from './spacing';

/** Responsive viewport breakpoints adapting from handheld phones to desktop nursing stations */
export const breakpoints = {
  /** Handheld phones: < 640px */
  compactMax: 639,
  /** Bedside tablets & landscape phones: 640px – 1023px */
  medium: 640,
  /** Desktop nursing station laptops (expo start --web): 1024px – 1399px */
  expanded: 1024,
  /** Large ward wall monitors / wide workstations: >= 1400px */
  wide: 1400,
} as const;

export type ViewportTier = 'compact' | 'medium' | 'expanded' | 'wide';

export interface ResponsiveLayoutConfig {
  tier: ViewportTier;
  isCompact: boolean;
  isWorkstation: boolean;
  /** Max centered width for desktop nursing stations (undefined = full bleed on phone/tablet) */
  maxContentWidth: number | undefined;
  /** Outer horizontal screen padding */
  screenPadding: number;
  /** Grid gap between telemetry bays */
  gridGap: number;
  /** Column count for the primary vital + climate telemetry grid */
  telemetryColumns: 1 | 2 | 3;
  /** Column count for sliding-window charts (SpO2 30s & CO2 5m) */
  chartColumns: 1 | 2;
  /** Column count for room actuator rows */
  actuatorColumns: 1 | 2;
  /** Recommended SVG chart plot height in px */
  chartHeight: number;
  /** Maximum readable character measure for clinical notes */
  maxProseWidth: number;
}

export function getViewportTier(width: number): ViewportTier {
  if (width >= breakpoints.wide) {
    return 'wide';
  }
  if (width >= breakpoints.expanded) {
    return 'expanded';
  }
  if (width >= breakpoints.medium) {
    return 'medium';
  }
  return 'compact';
}

export function getResponsiveLayout(width: number): ResponsiveLayoutConfig {
  const tier = getViewportTier(width);

  switch (tier) {
    case 'wide':
      return {
        tier,
        isCompact: false,
        isWorkstation: true,
        maxContentWidth: 1440,
        screenPadding: spacing.xl,
        gridGap: spacing.lg,
        telemetryColumns: 3,
        chartColumns: 2,
        actuatorColumns: 2,
        chartHeight: 260,
        maxProseWidth: 680,
      };
    case 'expanded':
      return {
        tier,
        isCompact: false,
        isWorkstation: true,
        maxContentWidth: 1280,
        screenPadding: spacing.lg,
        gridGap: 20,
        telemetryColumns: 2,
        chartColumns: 2,
        actuatorColumns: 2,
        chartHeight: 240,
        maxProseWidth: 640,
      };
    case 'medium':
      return {
        tier,
        isCompact: false,
        isWorkstation: false,
        maxContentWidth: undefined,
        screenPadding: 20,
        gridGap: spacing.md,
        telemetryColumns: 2,
        chartColumns: 1,
        actuatorColumns: 2,
        chartHeight: 220,
        maxProseWidth: 600,
      };
    case 'compact':
    default:
      return {
        tier: 'compact',
        isCompact: true,
        isWorkstation: false,
        maxContentWidth: undefined,
        screenPadding: spacing.md,
        gridGap: spacing.smd,
        telemetryColumns: 1,
        chartColumns: 1,
        actuatorColumns: 1,
        chartHeight: 200,
        maxProseWidth: 540,
      };
  }
}

export function useResponsiveLayout(): ResponsiveLayoutConfig {
  const { width } = useWindowDimensions();
  return getResponsiveLayout(width);
}
