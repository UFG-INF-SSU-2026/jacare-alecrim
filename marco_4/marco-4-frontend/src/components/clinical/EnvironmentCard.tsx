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

import { StatusBadge } from './StatusBadge';

export interface EnvironmentCardProps {
  roomId: string;
  environment: RoomEnvironmentSnapshot;
  testID?: string;
}

function statusLabelForCo2(status: RoomEnvironmentSnapshot['co2']['status']): string {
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

  const salubrityCells = [
    {
      key: 'temp',
      label: 'Temperatura',
      value:
        environment.temperatureC !== null
          ? environment.temperatureC.toFixed(1)
          : '--',
      unit: '°C',
      isMissing: environment.temperatureC === null,
    },
    {
      key: 'humidity',
      label: 'Umidade',
      value:
        environment.humidityPct !== null
          ? environment.humidityPct.toFixed(0)
          : '--',
      unit: '%',
      isMissing: environment.humidityPct === null,
    },
    {
      key: 'gas',
      label: 'Gás / Odor',
      value:
        environment.gasPpm !== null ? environment.gasPpm.toFixed(0) : '--',
      unit: 'ppm',
      isMissing: environment.gasPpm === null,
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
            {roomId} · Canal 3499366 ·{' '}
            {environment.source === 'live-api'
              ? 'Leitura ao vivo'
              : 'Linha de base clínica'}
          </Text>
        </View>
        <StatusBadge
          status={co2Status}
          label={statusLabelForCo2(co2Status)}
          solid={co2Status === 'critical'}
        />
      </View>

      <View className="p-4 gap-4">
        <View className="flex-row flex-wrap items-end justify-between gap-3">
          <View className="gap-1">
            <Text style={[typography.cardTitle, { color: colors.textSecondary }]}>
              CO2 / Qualidade do ar
            </Text>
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

        <View
          className="flex-row border overflow-hidden"
          style={[
            continuousRadius('sm'),
            {
              borderColor: colors.border,
              backgroundColor: colors.surfaceMuted,
            },
          ]}>
          {salubrityCells.map((cell, index) => (
            <View
              key={cell.key}
              className="flex-1 min-w-0 px-3 py-2.5 gap-1"
              style={
                index > 0
                  ? {
                      borderLeftWidth: 1,
                      borderLeftColor: colors.border,
                    }
                  : undefined
              }>
              <Text
                numberOfLines={1}
                style={[typography.caption, { color: colors.textSecondary }]}>
                {cell.label}
              </Text>
              <View className="flex-row items-baseline gap-1">
                <Text
                  className="tabular-nums"
                  style={[
                    typography.vitalSecondary,
                    {
                      color: cell.isMissing
                        ? colors.status.stale.fg
                        : colors.textPrimary,
                    },
                  ]}>
                  {cell.value}
                </Text>
                <Text
                  style={[typography.caption, { color: colors.textMuted }]}>
                  {cell.unit}
                </Text>
              </View>
            </View>
          ))}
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
