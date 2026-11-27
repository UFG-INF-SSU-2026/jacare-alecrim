import { act, renderHook } from '@testing-library/react-native';
import React from 'react';

import {
  CIRCADIAN_LUX_THRESHOLDS,
  ClinicalThemeProvider,
  DAYLIGHT_PALETTE,
  NIGHT_REST_PALETTE,
  TABULAR_TYPOGRAPHY_VARIANTS,
  breakpoints,
  continuousRadius,
  getClinicalPalette,
  getResponsiveLayout,
  getShadows,
  getStatusPalette,
  getViewportTier,
  isSleepLightDisturbance,
  motion,
  radius,
  resolveMotionDuration,
  resolveThemeModeFromLux,
  spacing,
  tabularNumsStyle,
  typography,
  useClinicalTheme,
} from './index';

function hexToRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : Math.pow((channel + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = hexToRelativeLuminance(fgHex);
  const l2 = hexToRelativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Clinical color palettes & WCAG contrast', () => {
  it('defines Daylight Clinical and Night Rest modes with distinct luminance profiles', () => {
    expect(getClinicalPalette('daylight')).toBe(DAYLIGHT_PALETTE);
    expect(getClinicalPalette('nightRest')).toBe(NIGHT_REST_PALETTE);
    expect(DAYLIGHT_PALETTE.isDark).toBe(false);
    expect(NIGHT_REST_PALETTE.isDark).toBe(true);
    expect(hexToRelativeLuminance(DAYLIGHT_PALETTE.canvas)).toBeGreaterThan(0.8);
    expect(hexToRelativeLuminance(NIGHT_REST_PALETTE.canvas)).toBeLessThan(0.05);
  });

  it('meets WCAG AA (>= 4.5:1) for all primary/secondary text and semantic alert tokens in both modes', () => {
    for (const mode of ['daylight', 'nightRest'] as const) {
      const palette = getClinicalPalette(mode);
      expect(contrastRatio(palette.textPrimary, palette.surface)).toBeGreaterThanOrEqual(7.0);
      expect(contrastRatio(palette.textSecondary, palette.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.textMuted, palette.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.accentOnSolid, palette.accent)).toBeGreaterThanOrEqual(4.5);

      for (const statusKey of [
        'normal',
        'warning',
        'critical',
        'stale',
        'actuatorActive',
      ] as const) {
        const token = getStatusPalette(mode, statusKey);
        expect(contrastRatio(token.fg, token.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(token.onSolid, token.solid)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('Circadian lux sensor mode resolution', () => {
  it('switches to Night Rest Mode below 30 lux and returns to Daylight at >= 45 lux with hysteresis', () => {
    expect(CIRCADIAN_LUX_THRESHOLDS.nightEnterMaxLux).toBe(30);
    expect(resolveThemeModeFromLux(12, 'daylight')).toBe('nightRest');
    expect(resolveThemeModeFromLux(29.9, 'daylight')).toBe('nightRest');
    // Hysteresis zone (30..44 lux) preserves current mode to avoid flicker
    expect(resolveThemeModeFromLux(35, 'nightRest')).toBe('nightRest');
    expect(resolveThemeModeFromLux(35, 'daylight')).toBe('daylight');
    // Exiting sleep mode
    expect(resolveThemeModeFromLux(45, 'nightRest')).toBe('daylight');
    expect(resolveThemeModeFromLux(300, 'nightRest')).toBe('daylight');
    // Invalid readings preserve current mode
    expect(resolveThemeModeFromLux(null, 'nightRest')).toBe('nightRest');
    expect(resolveThemeModeFromLux(Number.NaN, 'daylight')).toBe('daylight');
  });

  it('flags sleep disturbance when illuminance exceeds 250 lux while Night Rest Mode is active', () => {
    expect(isSleepLightDisturbance(251, true)).toBe(true);
    expect(isSleepLightDisturbance(250, true)).toBe(false);
    expect(isSleepLightDisturbance(400, false)).toBe(false);
    expect(isSleepLightDisturbance(null, true)).toBe(false);
  });
});

describe('Typography & tabular-nums enforcement', () => {
  it('enforces tabular-nums on every live telemetry, timestamp, and chart axis variant', () => {
    expect(tabularNumsStyle.fontVariant).toContain('tabular-nums');
    for (const variant of TABULAR_TYPOGRAPHY_VARIANTS) {
      expect(typography[variant].fontVariant).toContain('tabular-nums');
    }
  });
});

describe('Responsive layout tiers (handheld phone -> desktop nursing station)', () => {
  it('maps widths to compact, medium, expanded, and wide workstation tiers', () => {
    expect(getViewportTier(390)).toBe('compact');
    expect(getViewportTier(breakpoints.medium)).toBe('medium');
    expect(getViewportTier(breakpoints.expanded)).toBe('expanded');
    expect(getViewportTier(breakpoints.wide)).toBe('wide');

    const phone = getResponsiveLayout(390);
    expect(phone.isCompact).toBe(true);
    expect(phone.telemetryColumns).toBe(1);
    expect(phone.chartColumns).toBe(1);

    const desktop = getResponsiveLayout(1280);
    expect(desktop.isWorkstation).toBe(true);
    expect(desktop.telemetryColumns).toBe(2);
    expect(desktop.chartColumns).toBe(2);
    expect(desktop.maxContentWidth).toBe(1280);

    const wideStation = getResponsiveLayout(1600);
    expect(wideStation.telemetryColumns).toBe(3);
    expect(wideStation.maxContentWidth).toBe(1440);
  });
});

describe('Spacing, radius, shadows, and motion tokens', () => {
  it('follows 4-point grid, continuous radius helper, and reduced-motion guard', () => {
    expect(spacing.sm).toBe(8);
    expect(spacing.md).toBe(16);
    expect(continuousRadius('md')).toEqual({
      borderRadius: radius.md,
      borderCurve: 'continuous',
    });
    expect(getShadows('daylight').none).toBe('none');
    expect(getShadows('nightRest').overlay).toContain('rgba');
    expect(resolveMotionDuration('circadian', false)).toBe(motion.circadian);
    expect(resolveMotionDuration('circadian', true)).toBe(0);
  });
});

describe('ClinicalThemeProvider & useClinicalTheme', () => {
  it('automatically enters Night Rest Mode below 30 lux and raises sleep disturbance on >250 lux spike', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ClinicalThemeProvider initialLux={180}>{children}</ClinicalThemeProvider>
    );

    const { result } = await renderHook(() => useClinicalTheme(), { wrapper });

    expect(result.current.mode).toBe('daylight');
    expect(result.current.source).toBe('sensor');
    expect(result.current.isSleepDisturbance).toBe(false);

    await act(() => {
      result.current.setAmbientLux(14);
    });
    expect(result.current.mode).toBe('nightRest');
    expect(result.current.colors).toBe(NIGHT_REST_PALETTE);
    expect(result.current.isSleepDisturbance).toBe(false);

    await act(() => {
      result.current.setAmbientLux(310);
    });
    expect(result.current.isSleepDisturbance).toBe(true);

    await act(() => {
      result.current.dismissSleepDisturbance();
    });
    expect(result.current.isSleepDisturbance).toBe(false);

    await act(() => {
      result.current.setModeOverride('nightRest');
    });
    expect(result.current.mode).toBe('nightRest');
    expect(result.current.source).toBe('manual');
  });
});
