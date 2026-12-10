import React from 'react';
import { Text, View } from 'react-native';

import {
  type RoomEnvironmentSnapshot,
  formatEventClock,
} from '@/domain/clinicalTelemetry';
import {
  continuousRadius,
  typography,
  useClinicalTheme,
} from '@/theme';

import { ProvenanceBadge } from './ProvenanceBadge';
import { StatusBadge } from './StatusBadge';

export interface EnvironmentCardProps {
  roomId: string;
  environment: RoomEnvironmentSnapshot;
  testID?: string;
}

function statusLabelForCo2(
  status: RoomEnvironmentSnapshot['co2']['status']
): string {
  switch (status) {
    case 'critical':
      return 'Crítico (> 1000 ppm)';
    case 'warning':
      return 'Atenção';
    case 'stale':
      return 'Desatualizado';
    case 'normal':
    default:
      return 'Normal';
  }
}

export function EnvironmentCard({
  roomId,
  environment,
  testID = 'environment-card',
}: EnvironmentCardProps) {
  const { colors } = useClinicalTheme();
  const co2Status = environment.co2.status;
  const co2Palette = colors.status[co2Status];
  const hasAlertRail =
    co2Status === 'warning' || co2Status === 'critical' || co2Status === 'stale';

  const hardwareMetrics = [
    {
      key: 'temperature',
      fieldLabel: 'field1',
      label: 'Temperatura',
      value:
        environment.temperature.value !== null
          ? environment.temperature.value.toFixed(1)
          : '--',
      unit: '°C',
      metric: environment.temperature,
    },
    {
      key: 'humidity',
      fieldLabel: 'field2',
      label: 'Umidade',
      value:
        environment.humidity.value !== null
          ? environment.humidity.value.toFixed(0)
          : '--',
      unit: '%',
      metric: environment.humidity,
    },
    {
      key: 'gas',
      fieldLabel: 'field3',
      label: 'Gás inflamável',
      value:
        environment.gas.value !== null ? environment.gas.value.toFixed(0) : '--',
      unit: 'ppm',
      metric: environment.gas,
    },
  ];

  return (
    <View
      testID={testID}
      className="border overflow-hidden"
      style={[
        continuousRadius('md'),
        {
          backgroundColor: colors.surface,
          borderColor: hasAlertRail ? co2Palette.border : colors.border,
          borderLeftWidth: hasAlertRail ? 4 : 1,
          borderLeftColor: hasAlertRail ? co2Palette.solid : colors.border,
        },
      ]}>
      <View
        className="px-4 pt-3.5 pb-2.5 flex-row flex-wrap items-start justify-between gap-2 border-b"
        style={{
          backgroundColor: hasAlertRail ? co2Palette.bg : colors.surface,
          borderBottomColor: colors.border,
        }}>
        <View className="flex-1 min-w-[180px] gap-0.5">
          <Text style={[typography.sectionTitle, { color: colors.textPrimary }]}>
            Ambiente e salubridade
          </Text>
          <Text
            className="tabular-nums"
            style={[typography.telemetryMeta, { color: colors.textMuted }]}>
            {roomId} · CO2 simulado · Clima &amp; Gás (Canal 3499366)
          </Text>
        </View>
        <StatusBadge
          status={co2Status}
          label={statusLabelForCo2(co2Status)}
          solid={co2Status === 'critical'}
        />
      </View>

      <View className="p-4 gap-4">
        {/* Sub-section 1: Simulated CO2 / Air Quality */}
        <View
          testID="environment-co2-block"
          className="border p-3.5 gap-3"
          style={[
            continuousRadius('sm'),
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}>
          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <View className="flex-row flex-wrap items-center gap-2">
              <Text
                style={[typography.cardTitle, { color: colors.textPrimary }]}>
                CO2 / Qualidade do ar
              </Text>
              <ProvenanceBadge
                origin={environment.co2.origin}
                compact
                testID="environment-co2-origin"
              />
            </View>
            <Text
              className="tabular-nums"
              style={[typography.telemetryMeta, { color: colors.textMuted }]}>
              LeituraQualidadeAr · janela 5 min
            </Text>
          </View>

          <View className="flex-row flex-wrap items-end justify-between gap-3">
            <View className="flex-row items-baseline gap-1.5">
              <Text
                className="tabular-nums"
                style={[
                  typography.vitalHero,
                  {
                    color:
                      co2Status === 'critical'
                        ? co2Palette.fg
                        : colors.textPrimary,
                  },
                ]}>
                {environment.co2.latestValue !== null
                  ? String(environment.co2.latestValue)
                  : '--'}
              </Text>
              <Text
                style={[
                  typography.sectionTitle,
                  { color: colors.textSecondary },
                ]}>
                ppm
              </Text>
            </View>

            <View
              className="px-3.5 py-2.5 gap-0.5 min-w-[168px]"
              style={[
                continuousRadius('sm'),
                { backgroundColor: colors.surfaceMuted },
              ]}>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>
                Média móvel 5 min
              </Text>
              <Text
                className="tabular-nums"
                style={[
                  typography.vitalSecondary,
                  {
                    color:
                      co2Status === 'critical'
                        ? co2Palette.fg
                        : colors.textPrimary,
                  },
                ]}>
                {environment.co2.windowAverage !== null
                  ? `${environment.co2.windowAverage} ppm`
                  : '--'}
              </Text>
              <Text
                className="tabular-nums"
                style={[typography.telemetryMeta, { color: colors.textMuted }]}>
                Limite ≤ 1000 ppm · {formatEventClock(environment.co2.latestEventTime)}
              </Text>
            </View>
          </View>
        </View>

        {/* Sub-section 2: Physical ESP32 Climate & Flammable Gas (Canal 3499366) */}
        <View
          testID="environment-esp32-block"
          className="border overflow-hidden"
          style={[
            continuousRadius('sm'),
            {
              borderColor: colors.border,
              backgroundColor: colors.surfaceMuted,
            },
          ]}>
          <View
            className="px-3.5 py-2.5 flex-row flex-wrap items-center justify-between gap-2 border-b"
            style={{
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            }}>
            <View className="gap-0.5">
              <Text
                style={[typography.cardTitle, { color: colors.textPrimary }]}>
                Clima &amp; Gás (Canal 3499366)
              </Text>
              <Text
                className="tabular-nums"
                style={[typography.telemetryMeta, { color: colors.textMuted }]}>
                ESP32_Sensores · DHT22 + MQ-2
                {environment.sensorCreatedAt
                  ? ` · ${formatEventClock(environment.sensorCreatedAt)}`
                  : ''}
              </Text>
            </View>
            <ProvenanceBadge
              origin={environment.sensorOrigin}
              createdAt={environment.sensorCreatedAt}
              testID="environment-esp32-origin"
            />
          </View>

          <View className="flex-row flex-wrap">
            {hardwareMetrics.map((item, index) => {
              const isMissing = item.metric.value === null;
              return (
                <View
                  key={item.key}
                  testID={`env-metric-${item.key}`}
                  className="flex-1 min-w-[110px] px-3 py-2.5 gap-1.5"
                  style={
                    index > 0
                      ? {
                          borderLeftWidth: 1,
                          borderLeftColor: colors.border,
                        }
                      : undefined
                  }>
                  <View className="flex-row items-center justify-between gap-1">
                    <Text
                      numberOfLines={1}
                      style={[typography.caption, { color: colors.textSecondary }]}>
                      {item.label}
                    </Text>
                    <Text
                      className="tabular-nums"
                      style={[
                        typography.telemetryMeta,
                        { color: colors.textMuted },
                      ]}>
                      {item.fieldLabel}
                    </Text>
                  </View>
                  <View className="flex-row items-baseline gap-1">
                    <Text
                      testID={`env-metric-${item.key}-value`}
                      className="tabular-nums"
                      style={[
                        typography.vitalSecondary,
                        {
                          color: isMissing
                            ? colors.status.stale.fg
                            : colors.textPrimary,
                        },
                      ]}>
                      {item.value}
                    </Text>
                    <Text
                      style={[typography.caption, { color: colors.textMuted }]}>
                      {item.unit}
                    </Text>
                  </View>
                  <ProvenanceBadge
                    origin={item.metric.origin}
                    createdAt={item.metric.createdAt}
                    compact
                    testID={`env-metric-${item.key}-origin`}
                  />
                </View>
              );
            })}
          </View>
        </View>

        {environment.hasNanSensorField && (
          <Text
            style={[typography.bodySmall, { color: colors.status.stale.fg }]}>
            Sensor DHT reportou valor não numérico (NaN) em um ou mais campos;
            medição preservada sem estimativa artificial.
          </Text>
        )}
      </View>
    </View>
  );
}
