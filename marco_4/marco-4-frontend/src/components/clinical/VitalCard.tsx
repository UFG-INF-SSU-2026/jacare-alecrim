import React from 'react';
import { Text, View } from 'react-native';

import { formatEventClock } from '@/domain/clinicalTelemetry';
import type { TelemetryOrigin } from '@/domain/types';
import {
  type ClinicalStatus,
  continuousRadius,
  typography,
  useClinicalTheme,
} from '@/theme';

import { ProvenanceBadge } from './ProvenanceBadge';
import { StatusBadge } from './StatusBadge';

export interface VitalCardProps {
  title: string;
  subtitle: string;
  value: number | null;
  unit: string;
  status: ClinicalStatus;
  statusLabel: string;
  /** Explicit data provenance badge (defaults to `'simulated'` for SpO2 / Heart Rate) */
  origin?: TelemetryOrigin;
  /** Optional sliding-window readout (e.g., 30-second SpO2 average) */
  windowLabel?: string;
  windowValue?: number | null;
  thresholdHint: string;
  eventTime: string | null;
  emphasis?: 'hero' | 'primary';
  testID?: string;
}

export function VitalCard({
  title,
  subtitle,
  value,
  unit,
  status,
  statusLabel,
  origin = 'simulated',
  windowLabel,
  windowValue,
  thresholdHint,
  eventTime,
  emphasis = 'hero',
  testID,
}: VitalCardProps) {
  const { colors } = useClinicalTheme();
  const statusPalette = colors.status[status];
  const hasAlertRail = status === 'warning' || status === 'critical' || status === 'stale';

  const formattedValue = value !== null ? String(value) : '--';
  const formattedWindow =
    windowValue !== null && windowValue !== undefined
      ? `${windowValue}${unit}`
      : '--';

  return (
    <View
      testID={testID}
      className="flex-1 min-w-0 border overflow-hidden"
      style={[
        continuousRadius('md'),
        {
          backgroundColor: colors.surface,
          borderColor: hasAlertRail ? statusPalette.border : colors.border,
          borderLeftWidth: hasAlertRail ? 4 : 1,
          borderLeftColor: hasAlertRail ? statusPalette.solid : colors.border,
        },
      ]}>
      <View
        className="px-4 pt-3.5 pb-2.5 flex-row items-start justify-between gap-2 border-b"
        style={{
          backgroundColor: hasAlertRail ? statusPalette.bg : colors.surface,
          borderBottomColor: colors.border,
        }}>
        <View className="flex-1 min-w-0 gap-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text style={[typography.cardTitle, { color: colors.textPrimary }]}>
              {title}
            </Text>
            <ProvenanceBadge
              origin={origin}
              createdAt={eventTime}
              compact
              testID={testID ? `${testID}-origin` : undefined}
            />
          </View>
          <Text
            className="tabular-nums"
            style={[typography.telemetryMeta, { color: colors.textMuted }]}>
            {subtitle}
          </Text>
        </View>
        <StatusBadge
          status={status}
          label={statusLabel}
          solid={status === 'critical'}
        />
      </View>

      <View className="p-4 gap-3">
        <View className="flex-row items-baseline gap-1.5">
          <Text
            className="tabular-nums"
            style={[
              emphasis === 'hero' ? typography.vitalHero : typography.vitalPrimary,
              {
                color:
                  status === 'critical'
                    ? statusPalette.fg
                    : colors.textPrimary,
              },
            ]}>
            {formattedValue}
          </Text>
          <Text
            style={[typography.sectionTitle, { color: colors.textSecondary }]}>
            {unit}
          </Text>
        </View>

        {windowLabel && (
          <View
            className="px-3 py-2 flex-row items-center justify-between gap-2"
            style={[
              continuousRadius('sm'),
              { backgroundColor: colors.surfaceMuted },
            ]}>
            <Text
              style={[typography.bodySmall, { color: colors.textSecondary }]}>
              {windowLabel}
            </Text>
            <Text
              className="tabular-nums"
              style={[
                typography.vitalSecondary,
                {
                  color:
                    status === 'critical'
                      ? statusPalette.fg
                      : colors.textPrimary,
                },
              ]}>
              {formattedWindow}
            </Text>
          </View>
        )}

        <View className="flex-row flex-wrap items-center justify-between gap-2 pt-1">
          <Text
            className="tabular-nums flex-1 min-w-[140px]"
            style={[typography.caption, { color: colors.textSecondary }]}>
            {thresholdHint}
          </Text>
          <Text
            className="tabular-nums"
            style={[typography.telemetryMeta, { color: colors.textMuted }]}>
            {formatEventClock(eventTime)}
          </Text>
        </View>
      </View>
    </View>
  );
}
