import React from 'react';
import { Text, View } from 'react-native';

import { ProvenanceBadge, StatusBadge } from '@/components/clinical';
import type { TelemetryOrigin } from '@/domain/types';
import {
  type ClinicalStatus,
  continuousRadius,
  typography,
  useClinicalTheme,
} from '@/theme';

export interface ChartLegendItem {
  label: string;
  color: string;
  dashed?: boolean;
}

export interface TelemetryChartFrameProps {
  title: string;
  subtitle: string;
  origin?: TelemetryOrigin;
  originCreatedAt?: string | null;
  status: ClinicalStatus;
  statusLabel: string;
  summaryLabel: string;
  summaryValue: string;
  legend: readonly ChartLegendItem[];
  children: React.ReactNode;
  testID?: string;
}

export function TelemetryChartFrame({
  title,
  subtitle,
  origin,
  originCreatedAt,
  status,
  statusLabel,
  summaryLabel,
  summaryValue,
  legend,
  children,
  testID,
}: TelemetryChartFrameProps) {
  const { colors } = useClinicalTheme();
  const statusPalette = colors.status[status];
  const hasAlertRail =
    status === 'warning' || status === 'critical' || status === 'stale';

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
        className="px-4 pt-3.5 pb-2.5 flex-row flex-wrap items-start justify-between gap-2 border-b"
        style={{
          backgroundColor: hasAlertRail ? statusPalette.bg : colors.surface,
          borderBottomColor: colors.border,
        }}>
        <View className="flex-1 min-w-[170px] gap-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text style={[typography.sectionTitle, { color: colors.textPrimary }]}>
              {title}
            </Text>
            {origin && (
              <ProvenanceBadge
                origin={origin}
                createdAt={originCreatedAt}
                compact
                testID={testID ? `${testID}-origin` : undefined}
              />
            )}
          </View>
          <Text
            className="tabular-nums"
            style={[typography.telemetryMeta, { color: colors.textMuted }]}>
            {subtitle}
          </Text>
        </View>

        <View className="flex-row items-center gap-2">
          <View className="items-end">
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              {summaryLabel}
            </Text>
            <Text
              className="tabular-nums"
              style={[
                typography.cardTitle,
                {
                  color:
                    status === 'critical'
                      ? statusPalette.fg
                      : colors.textPrimary,
                },
              ]}>
              {summaryValue}
            </Text>
          </View>
          <StatusBadge
            status={status}
            label={statusLabel}
            solid={status === 'critical'}
          />
        </View>
      </View>

      <View className="px-4 pt-3 pb-4 gap-3">
        <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1.5">
          {legend.map((item) => (
            <View key={item.label} className="flex-row items-center gap-1.5">
              {item.dashed ? (
                <View className="flex-row items-center gap-0.5">
                  <View
                    className="h-0.5 w-2"
                    style={{ backgroundColor: item.color }}
                  />
                  <View
                    className="h-0.5 w-1.5"
                    style={{ backgroundColor: item.color }}
                  />
                </View>
              ) : (
                <View
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
              )}
              <Text
                style={[typography.caption, { color: colors.textSecondary }]}>
                {item.label}
              </Text>
            </View>
          ))}
        </View>

        {children}
      </View>
    </View>
  );
}
