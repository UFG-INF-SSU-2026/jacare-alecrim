import React from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { formatEventClock } from '@/domain/clinicalTelemetry';
import type {
  UseWardContextSensorResult,
  WardMotionState,
} from '@/hooks/useWardContextSensor';
import {
  continuousRadius,
  touchTarget,
  typography,
  useWardTheme,
} from '@/theme';

export interface WardContextBannerProps {
  sensor: UseWardContextSensorResult;
  /** True when a critical SpO2 (< 90%) or CO2 (> 1000 ppm) emergency alarm is active */
  hasCriticalAlert?: boolean;
  testID?: string;
}

function sourceBadgeLabel(sensor: UseWardContextSensorResult): string {
  if (sensor.source === 'manual') {
    return 'Manual';
  }
  if (sensor.simulation.isSimulationActive) {
    return Platform.OS === 'web' ? 'Simulador Web' : 'Simulador';
  }
  if (sensor.isLightSensorAvailable) {
    return 'LightSensor';
  }
  return 'Sistema';
}

function motionBadgeLabel(
  motionState: WardMotionState,
  shakeAckCount: number,
  gForceMagnitude: number | null
): string {
  const gText = gForceMagnitude !== null ? ` · ${gForceMagnitude.toFixed(2)}g` : '';
  switch (motionState) {
    case 'shaken':
      return `Agitado (${shakeAckCount}×)${gText}`;
    case 'pickedUp':
      return `Dispositivo erguido${gText}`;
    case 'stationary':
    default:
      return shakeAckCount > 0
        ? `Estacionário · ${shakeAckCount}× gesto`
        : 'Estacionário';
  }
}

export function WardContextBanner({
  sensor,
  hasCriticalAlert = false,
  testID = 'ward-context-banner',
}: WardContextBannerProps) {
  const { colors, shadows } = useWardTheme();
  const isNightRest = sensor.wardContext === 'PATIENT_REST_SLEEP';
  const showSimulatorBar = Platform.OS === 'web' || sensor.needsSimulator;
  const luxDisplay =
    sensor.ambientLux !== null ? `${Math.round(sensor.ambientLux)} lx` : '-- lx';
  const sliderValue =
    sensor.ambientLux !== null
      ? Math.min(500, Math.max(0, Math.round(sensor.ambientLux)))
      : 220;
  const lastShakeClock =
    sensor.lastShakeAcknowledgedAt !== null
      ? formatEventClock(new Date(sensor.lastShakeAcknowledgedAt).toISOString())
      : null;

  const isRestPresetActive =
    sensor.ambientLux !== null && sensor.ambientLux < 30 && !sensor.isSleepDisturbance;
  const isHysteresisPresetActive =
    sensor.ambientLux !== null && sensor.ambientLux >= 30 && sensor.ambientLux < 45;
  const isDaylightPresetActive =
    sensor.ambientLux !== null &&
    sensor.ambientLux >= 45 &&
    !sensor.isSleepDisturbance;

  const simulatorButtonMinHeight =
    Platform.OS === 'web' ? 36 : touchTarget.minHeight - 4;

  return (
    <View testID={testID} className="gap-2">
      {/* Compact Circadian Context, Live Lux & Simulator Container */}
      <View
        className="border overflow-hidden"
        style={[
          continuousRadius('md'),
          {
            backgroundColor: colors.surface,
            borderColor: isNightRest ? colors.accent : colors.border,
            borderLeftWidth: 3,
            borderLeftColor: colors.accent,
          },
        ]}>
        {/* Primary Compact Telemetry Strip */}
        <View className="px-4 py-2.5 flex-row flex-wrap items-center justify-between gap-2.5">
          <View className="flex-row items-center gap-2.5 flex-1 min-w-[210px]">
            <View
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: colors.accent }}
            />
            <View className="flex-1 min-w-0 gap-0.5">
              <View className="flex-row flex-wrap items-center gap-2">
                <Text
                  testID="ward-context-label"
                  style={[typography.cardTitle, { color: colors.textPrimary }]}>
                  {sensor.wardContextLabel}
                </Text>
                <View
                  className="px-2 py-0.5 border"
                  style={[
                    continuousRadius('xs'),
                    {
                      backgroundColor: colors.accentSoft,
                      borderColor: colors.accent,
                    },
                  ]}>
                  <Text
                    className="tabular-nums"
                    style={[typography.caption, { color: colors.accent }]}>
                    {isNightRest ? 'Baixa luminosidade' : 'Modo Clínico Diurno'}
                  </Text>
                </View>
              </View>
              <Text
                className="tabular-nums"
                style={[typography.telemetryMeta, { color: colors.textSecondary }]}>
                {isNightRest
                  ? 'Tela de baixo brilho ativa (< 30 lx) · proteção do sono em quarto-204'
                  : 'Iluminação clínica padrão · troca automática para Repouso abaixo de 30 lx'}
              </Text>
            </View>
          </View>

          <View className="flex-row flex-wrap items-center gap-2">
            {/* Live Ambient Lux Pill */}
            <View
              testID="ward-context-lux-pill"
              className="px-2.5 py-1.5 border flex-row items-center gap-2"
              style={[
                continuousRadius('sm'),
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.border,
                },
              ]}>
              <Text style={[typography.caption, { color: colors.textSecondary }]}>
                Luz
              </Text>
              <Text
                testID="ward-context-lux"
                className="tabular-nums"
                style={[typography.label, { color: colors.textPrimary }]}>
                {luxDisplay}
              </Text>
              <Text
                style={[typography.telemetryMeta, { color: colors.textMuted }]}>
                · {sourceBadgeLabel(sensor)}
              </Text>
            </View>

            {/* Accelerometer / Motion Status Chip */}
            <View
              testID="ward-context-motion"
              className="px-2.5 py-1.5 border flex-row items-center gap-1.5"
              style={[
                continuousRadius('sm'),
                {
                  backgroundColor:
                    sensor.motionState !== 'stationary'
                      ? colors.accentSoft
                      : colors.surfaceMuted,
                  borderColor:
                    sensor.motionState !== 'stationary'
                      ? colors.accent
                      : colors.border,
                },
              ]}>
              <Text
                className="tabular-nums"
                style={[
                  typography.caption,
                  {
                    color:
                      sensor.motionState !== 'stationary'
                        ? colors.accent
                        : colors.textSecondary,
                  },
                ]}>
                {motionBadgeLabel(
                  sensor.motionState,
                  sensor.shakeAckCount,
                  sensor.gForceMagnitude
                )}
              </Text>
            </View>

            {sensor.source === 'manual' && (
              <Pressable
                testID="ward-context-auto-btn"
                accessibilityRole="button"
                accessibilityLabel="Retornar controle de tema ao sensor automático"
                onPress={() => sensor.setModeOverride('auto')}
                className="border px-2.5 justify-center items-center active:opacity-75"
                style={[
                  continuousRadius('sm'),
                  {
                    minHeight: 32,
                    backgroundColor: colors.surface,
                    borderColor: colors.borderStrong,
                  },
                ]}>
                <Text style={[typography.caption, { color: colors.textPrimary }]}>
                  Auto
                </Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* Interactive Lux / Shake Simulator Bar (Web or devices without hardware LightSensor) */}
        {showSimulatorBar && (
          <View
            testID="web-sensor-simulator-bar"
            className="px-4 py-2.5 border-t flex-row flex-wrap items-center justify-between gap-2.5"
            style={{
              backgroundColor: colors.surfaceMuted,
              borderTopColor: colors.border,
            }}>
            <View className="flex-row flex-wrap items-center gap-2">
              <Text
                style={[typography.telemetryMeta, { color: colors.textSecondary }]}>
                {Platform.OS === 'web'
                  ? 'Simulador Lux / Agitar (Web):'
                  : 'Simulador de Sensores:'}
              </Text>

              <Pressable
                testID="sim-lux-night"
                accessibilityRole="button"
                accessibilityLabel="Simular 15 lux para ativar Contexto Repouso"
                onPress={() => sensor.simulation.simulateNightRest(15)}
                className="border px-2.5 justify-center items-center active:opacity-75"
                style={[
                  continuousRadius('sm'),
                  {
                    minHeight: simulatorButtonMinHeight,
                    backgroundColor: isRestPresetActive
                      ? colors.accentSoft
                      : colors.surface,
                    borderColor: isRestPresetActive
                      ? colors.accent
                      : colors.borderStrong,
                  },
                ]}>
                <Text
                  className="tabular-nums"
                  style={[
                    typography.label,
                    {
                      color: isRestPresetActive
                        ? colors.accent
                        : colors.textPrimary,
                    },
                  ]}>
                  15 lx · Repouso
                </Text>
              </Pressable>

              <Pressable
                testID="sim-lux-hysteresis"
                accessibilityRole="button"
                accessibilityLabel="Simular 38 lux na faixa de histerese"
                onPress={() => sensor.simulation.setSimulatedLux(38)}
                className="border px-2.5 justify-center items-center active:opacity-75"
                style={[
                  continuousRadius('sm'),
                  {
                    minHeight: simulatorButtonMinHeight,
                    backgroundColor: isHysteresisPresetActive
                      ? colors.accentSoft
                      : colors.surface,
                    borderColor: isHysteresisPresetActive
                      ? colors.accent
                      : colors.borderStrong,
                  },
                ]}>
                <Text
                  className="tabular-nums"
                  style={[
                    typography.label,
                    {
                      color: isHysteresisPresetActive
                        ? colors.accent
                        : colors.textPrimary,
                    },
                  ]}>
                  38 lx · Histerese
                </Text>
              </Pressable>

              <Pressable
                testID="sim-lux-daylight"
                accessibilityRole="button"
                accessibilityLabel="Simular 320 lux para ativar Monitoramento Ativo"
                onPress={() => sensor.simulation.simulateDaylight(320)}
                className="border px-2.5 justify-center items-center active:opacity-75"
                style={[
                  continuousRadius('sm'),
                  {
                    minHeight: simulatorButtonMinHeight,
                    backgroundColor: isDaylightPresetActive
                      ? colors.accentSoft
                      : colors.surface,
                    borderColor: isDaylightPresetActive
                      ? colors.accent
                      : colors.borderStrong,
                  },
                ]}>
                <Text
                  className="tabular-nums"
                  style={[
                    typography.label,
                    {
                      color: isDaylightPresetActive
                        ? colors.accent
                        : colors.textPrimary,
                    },
                  ]}>
                  320 lx · Diurno
                </Text>
              </Pressable>

              <Pressable
                testID="sim-lux-spike"
                accessibilityRole="button"
                accessibilityLabel="Simular pico de 300 lux durante repouso"
                onPress={() => sensor.simulation.simulateLightSpike(300)}
                className="border px-2.5 justify-center items-center active:opacity-75"
                style={[
                  continuousRadius('sm'),
                  {
                    minHeight: simulatorButtonMinHeight,
                    backgroundColor: sensor.isSleepDisturbance
                      ? colors.status.warning.bg
                      : colors.surface,
                    borderColor: sensor.isSleepDisturbance
                      ? colors.status.warning.border
                      : colors.borderStrong,
                  },
                ]}>
                <Text
                  className="tabular-nums"
                  style={[
                    typography.label,
                    {
                      color: sensor.isSleepDisturbance
                        ? colors.status.warning.fg
                        : colors.textPrimary,
                    },
                  ]}>
                  300 lx · Pico &gt;250
                </Text>
              </Pressable>
            </View>

            <View className="flex-row flex-wrap items-center gap-2">
              {Platform.OS === 'web' && (
                <View className="flex-row items-center gap-2">
                  <Text
                    className="tabular-nums"
                    style={[typography.caption, { color: colors.textMuted }]}>
                    0–500 lx
                  </Text>
                  {React.createElement('input', {
                    type: 'range',
                    min: 0,
                    max: 500,
                    step: 5,
                    value: sliderValue,
                    'aria-label': 'Simular luminosidade ambiente em lux',
                    'data-testid': 'sim-lux-slider',
                    onChange: (event: { target: { value: string } }) => {
                      const nextLux = Number(event.target.value);
                      if (Number.isFinite(nextLux)) {
                        sensor.simulation.setSimulatedLux(nextLux);
                      }
                    },
                    style: {
                      width: 112,
                      accentColor: colors.accent,
                      cursor: 'pointer',
                    },
                  })}
                </View>
              )}

              <Pressable
                testID="sim-shake-btn"
                accessibilityRole="button"
                accessibilityLabel="Simular gesto de agitar para reconhecer avisos não críticos"
                onPress={() => sensor.simulation.simulateShake()}
                className="border px-3 justify-center items-center active:opacity-75"
                style={[
                  continuousRadius('sm'),
                  {
                    minHeight: simulatorButtonMinHeight,
                    backgroundColor: colors.surface,
                    borderColor: colors.borderStrong,
                  },
                ]}>
                <Text style={[typography.label, { color: colors.textPrimary }]}>
                  Agitar (Shake)
                </Text>
              </Pressable>

              <Pressable
                testID="sim-pickup-btn"
                accessibilityRole="button"
                accessibilityLabel="Simular pegar dispositivo à beira do leito"
                onPress={() => sensor.simulation.simulatePickup()}
                className="border px-2.5 justify-center items-center active:opacity-75"
                style={[
                  continuousRadius('sm'),
                  {
                    minHeight: simulatorButtonMinHeight,
                    backgroundColor: colors.surface,
                    borderColor: colors.borderStrong,
                  },
                ]}>
                <Text style={[typography.label, { color: colors.textSecondary }]}>
                  Ergueu
                </Text>
              </Pressable>

              {(sensor.simulation.simulatedLux !== null ||
                sensor.source === 'manual') && (
                <Pressable
                  testID="sim-reset-btn"
                  accessibilityRole="button"
                  accessibilityLabel="Limpar simulação e retornar ao automático"
                  onPress={() => sensor.simulation.clearSimulation()}
                  className="border px-2.5 justify-center items-center active:opacity-75"
                  style={[
                    continuousRadius('sm'),
                    {
                      minHeight: simulatorButtonMinHeight,
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}>
                  <Text
                    style={[typography.caption, { color: colors.textSecondary }]}>
                    Limpar
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        )}
      </View>

      {/* Sleep Disturbance Alert Banner (> 250 lux spike while in Night Rest Mode) */}
      {sensor.isSleepDisturbance && (
        <View
          testID="sleep-disturbance-banner"
          accessibilityRole="alert"
          className="border-l-4 border p-3 flex-row flex-wrap items-center justify-between gap-3"
          style={[
            continuousRadius('md'),
            {
              backgroundColor: colors.status.warning.bg,
              borderColor: colors.status.warning.border,
              borderLeftColor: colors.status.warning.solid,
              boxShadow: shadows.raised,
            },
          ]}>
          <View className="flex-1 min-w-[200px] gap-0.5">
            <Text
              style={[
                typography.cardTitle,
                { color: colors.status.warning.fg },
              ]}>
              Luminosidade elevada durante repouso
            </Text>
            <Text
              className="tabular-nums"
              style={[typography.bodySmall, { color: colors.textPrimary }]}>
              Pico de{' '}
              {Math.round(sensor.disturbanceLux ?? sensor.ambientLux ?? 0)} lx
              (&gt; 250 lx) detectado em modo de repouso. Agite o dispositivo ou
              reconheça para dispensar o aviso.
            </Text>
          </View>

          <Pressable
            testID="dismiss-sleep-disturbance-btn"
            accessibilityRole="button"
            accessibilityLabel="Reconhecer alerta de luminosidade elevada durante repouso"
            onPress={() => sensor.dismissSleepDisturbance()}
            className="border px-3.5 justify-center items-center active:opacity-80"
            style={[
              continuousRadius('sm'),
              {
                minHeight: touchTarget.minHeight - 4,
                backgroundColor: colors.status.warning.solid,
                borderColor: colors.status.warning.solid,
              },
            ]}>
            <Text
              style={[
                typography.label,
                { color: colors.status.warning.onSolid },
              ]}>
              Reconhecer
            </Text>
          </Pressable>
        </View>
      )}

      {/* Nurse Shake-to-Acknowledge Confirmation Strip */}
      {sensor.shakeAckCount > 0 && lastShakeClock && (
        <View
          testID="shake-ack-feedback"
          className="border px-3.5 py-2 flex-row flex-wrap items-center justify-between gap-2"
          style={[
            continuousRadius('sm'),
            {
              backgroundColor: colors.accentSoft,
              borderColor: colors.accent,
            },
          ]}>
          <Text
            className="tabular-nums flex-1 min-w-[200px]"
            style={[typography.bodySmall, { color: colors.textPrimary }]}>
            {hasCriticalAlert
              ? `Gesto de agitar registrado às ${lastShakeClock} (${sensor.shakeAckCount}×) — avisos não-críticos reconhecidos; alertas críticos de SpO2/CO2 permanecem ativos.`
              : `Gesto de agitar registrado às ${lastShakeClock} (${sensor.shakeAckCount}×) — notificações não-críticas reconhecidas.`}
          </Text>
        </View>
      )}
    </View>
  );
}
