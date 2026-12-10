import React from 'react';
import { Text, View } from 'react-native';

import { formatProvenanceLabel } from '@/domain/clinicalTelemetry';
import type { TelemetryOrigin } from '@/domain/types';
import {
  continuousRadius,
  typography,
  useClinicalTheme,
} from '@/theme';

export interface ProvenanceBadgeProps {
  origin: TelemetryOrigin;
  createdAt?: string | null;
  compact?: boolean;
  testID?: string;
}

export function ProvenanceBadge({
  origin,
  createdAt = null,
  compact = false,
  testID,
}: ProvenanceBadgeProps) {
  const { colors } = useClinicalTheme();
  const label = formatProvenanceLabel(origin, createdAt);

  const palette = (() => {
    switch (origin) {
      case 'live':
        return {
          bg: colors.status.normal.bg,
          border: colors.status.normal.border,
          fg: colors.status.normal.fg,
          dot: colors.status.normal.solid,
        };
      case 'cached':
        return {
          bg: colors.status.warning.bg,
          border: colors.status.warning.border,
          fg: colors.status.warning.fg,
          dot: colors.status.warning.solid,
        };
      case 'unavailable':
        return {
          bg: colors.status.stale.bg,
          border: colors.status.stale.border,
          fg: colors.status.stale.fg,
          dot: colors.status.stale.solid,
        };
      case 'simulated':
      default:
        return {
          bg: colors.surfaceMuted,
          border: colors.borderStrong,
          fg: colors.textSecondary,
          dot: colors.textMuted,
        };
    }
  })();

  return (
    <View
      testID={testID}
      className={
        compact
          ? 'flex-row items-center gap-1 self-start px-2 py-0.5 border'
          : 'flex-row items-center gap-1.5 self-start px-2.5 py-0.5 border'
      }
      style={[
        continuousRadius('sm'),
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
      ]}>
      <View
        className={origin === 'simulated' ? 'h-1.5 w-1.5' : 'h-1.5 w-1.5 rounded-full'}
        style={{ backgroundColor: palette.dot }}
      />
      <Text
        className="tabular-nums"
        style={[typography.caption, { color: palette.fg }]}>
        {label}
      </Text>
    </View>
  );
}
