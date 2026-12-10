import React from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useWardTelemetry } from '@/api/hooks';
import {
  CO2TrendChart,
  ClinicalEventLog,
  SpO2TrendChart,
} from '@/components/charts';
import {
  AcThresholdControlCard,
  ActuatorStatusPanel,
  AuthSessionPanel,
  BackendStatusBanner,
  EnvironmentCard,
  StatusBadge,
  VitalCard,
  WardContextBanner,
} from '@/components/clinical';
import { useWardContextSensor } from '@/hooks/useWardContextSensor';
import {
  type ClinicalStatus,
  bottomTabInset,
  continuousRadius,
  touchTarget,
  typography,
  useResponsiveLayout,
  useWardTheme,
} from '@/theme';

function overallStatusLabel(status: ClinicalStatus): string {
  switch (status) {
    case 'critical':
      return 'Crítico';
    case 'warning':
      return 'Atenção';
    case 'stale':
      return 'Desatualizado';
    case 'normal':
    default:
      return 'Estável';
  }
}

function spo2StatusLabel(status: ClinicalStatus): string {
  switch (status) {
    case 'critical':
      return 'Crítico (< 90%)';
    case 'warning':
      return 'Atenção (90–94%)';
    case 'stale':
      return 'Desatualizado';
    case 'normal':
    default:
      return 'Normal (≥ 95%)';
  }
}

function heartRateStatusLabel(status: ClinicalStatus): string {
  switch (status) {
    case 'critical':
      return 'Crítico';
    case 'warning':
      return 'Alterado';
    case 'stale':
      return 'Desatualizado';
    case 'normal':
    default:
      return 'Normal';
  }
}

export default function WardDashboardScreen() {
  const { colors, mode, wardContextLabel, setModeOverride } = useWardTheme();
  const sensor = useWardContextSensor();
  const layout = useResponsiveLayout();
  const {
    snapshot,
    spo2Series,
    co2Series,
    eventFeed,
    scenario,
    setScenario,
    connectionState,
    wsConnectionState,
    isAuthenticated,
    channels,
    acThresholdStatus,
    acThresholdQuery,
    updateAcThresholdMutation,
    latestActuatorReading,
    errorMessage,
    isRefetching,
    refreshAll,
  } = useWardTelemetry();

  const isMultiColumn = !layout.isCompact;
  const isWideWorkstation = layout.tier === 'wide' || layout.tier === 'expanded';
  const hasCriticalAlert = snapshot.tickets.some(
    (ticket) => ticket.severity === 'critical'
  );

  return (
    <SafeAreaView
      testID="ward-dashboard-root"
      edges={Platform.OS === 'web' ? [] : ['top']}
      className="flex-1"
      style={{ backgroundColor: colors.canvas }}>
      <ScrollView
        testID="ward-dashboard-scroll"
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: layout.screenPadding,
          paddingTop: layout.isWorkstation ? 20 : 12,
          paddingBottom: bottomTabInset + 28,
          alignItems: 'center',
        }}
        refreshControl={
          Platform.OS === 'web' ? undefined : (
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refreshAll}
              tintColor={colors.accent}
              colors={[colors.accent]}
            />
          )
        }>
        <View
          className="w-full"
          style={{
            maxWidth: layout.maxContentWidth,
            gap: layout.gridGap,
          }}>
          {/* Room & Patient Clinical Header */}
          <View className="flex-row flex-wrap items-center justify-between gap-3">
            <View className="flex-1 min-w-[210px] gap-1">
              <View className="flex-row flex-wrap items-center gap-2">
                <Text
                  style={[
                    typography.screenTitle,
                    { color: colors.textPrimary },
                  ]}>
                  Quarto 204
                </Text>
                <StatusBadge
                  status={snapshot.overallStatus}
                  label={overallStatusLabel(snapshot.overallStatus)}
                  solid={snapshot.overallStatus === 'critical'}
                  testID="ward-overall-status"
                />
              </View>
              <Text
                className="tabular-nums"
                style={[typography.telemetryMeta, { color: colors.textSecondary }]}>
                {snapshot.roomId} · {snapshot.patientId} · {wardContextLabel}
              </Text>
            </View>

            <View className="flex-row flex-wrap items-center gap-2">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  scenario === 'anomaly'
                    ? 'Retornar ao fluxo clínico normal'
                    : 'Simular anomalia clínica nas janelas móveis'
                }
                onPress={() =>
                  setScenario(scenario === 'anomaly' ? 'baseline' : 'anomaly')
                }
                className="border px-3 justify-center items-center active:opacity-75"
                style={[
                  continuousRadius('sm'),
                  {
                    minHeight: touchTarget.minHeight - 6,
                    backgroundColor:
                      scenario === 'anomaly'
                        ? colors.status.critical.bg
                        : colors.surface,
                    borderColor:
                      scenario === 'anomaly'
                        ? colors.status.critical.border
                        : colors.borderStrong,
                  },
                ]}>
                <Text
                  style={[
                    typography.label,
                    {
                      color:
                        scenario === 'anomaly'
                          ? colors.status.critical.fg
                          : colors.textPrimary,
                    },
                  ]}>
                  {scenario === 'anomaly'
                    ? 'Cenário: Anomalia crítica'
                    : 'Simular anomalia'}
                </Text>
              </Pressable>

              {Platform.OS !== 'web' && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Alternar modo clínico diurno e repouso"
                  onPress={() =>
                    setModeOverride(
                      mode === 'nightRest' ? 'daylight' : 'nightRest'
                    )
                  }
                  className="border px-3 justify-center items-center"
                  style={({ pressed }) => [
                    continuousRadius('sm'),
                    {
                      minHeight: touchTarget.minHeight,
                      backgroundColor: colors.surface,
                      borderColor: colors.borderStrong,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}>
                  <Text style={[typography.label, { color: colors.textPrimary }]}>
                    {mode === 'nightRest' ? 'Repouso' : 'Diurno'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>

          {/* Auth (JWT HS256) & RBAC Role-Switch Panel */}
          <AuthSessionPanel />

          {/* Slice 3: Bedside Circadian Context, Live Lux & Web Simulator Bar */}
          <WardContextBanner
            sensor={sensor}
            hasCriticalAlert={hasCriticalAlert}
          />

          {/* Backend Health, Watermark & Critical Emergency Strip */}
          <BackendStatusBanner
            connectionState={connectionState}
            wsConnectionState={wsConnectionState}
            channelCount={channels.length}
            watermark={snapshot.watermark}
            duplicateSeqIdCount={snapshot.duplicateSeqIdCount}
            activeTickets={snapshot.tickets}
            errorMessage={errorMessage}
            isRefreshing={isRefetching}
            onRetry={refreshAll}
          />

          {/* Slice 1: Real-Time Vital Signs, Room Climate & Actuators */}
          <View
            style={{
              flexDirection: isWideWorkstation ? 'row' : 'column',
              alignItems: isWideWorkstation ? 'flex-start' : 'stretch',
              gap: layout.gridGap,
            }}>
            <View
              style={{
                flex: isWideWorkstation ? 7 : undefined,
                gap: layout.gridGap,
                minWidth: 0,
              }}>
              <View className="gap-2">
                <View className="flex-row items-center justify-between">
                  <Text
                    style={[
                      typography.sectionTitle,
                      { color: colors.textPrimary },
                    ]}>
                    Sinais vitais
                  </Text>
                  <Text
                    className="tabular-nums"
                    style={[
                      typography.telemetryMeta,
                      { color: colors.textMuted },
                    ]}>
                    {snapshot.patientId}
                  </Text>
                </View>

                <View
                  style={{
                    flexDirection: isMultiColumn ? 'row' : 'column',
                    gap: layout.gridGap,
                  }}>
                  <VitalCard
                    testID="vital-card-spo2"
                    title="Saturação de oxigênio (SpO2)"
                    subtitle="LeituraSpO2 · janela móvel 30s"
                    origin={snapshot.spo2.origin}
                    value={snapshot.spo2.latestValue}
                    unit="%"
                    status={snapshot.spo2.status}
                    statusLabel={spo2StatusLabel(snapshot.spo2.status)}
                    windowLabel="Média móvel 30s"
                    windowValue={snapshot.spo2.windowAverage}
                    thresholdHint="Normal ≥ 95% · Atenção 90–94% · Crítico < 90%"
                    eventTime={snapshot.spo2.latestEventTime}
                    emphasis="hero"
                  />

                  <VitalCard
                    testID="vital-card-hr"
                    title="Frequência cardíaca"
                    subtitle={`${snapshot.patientId} · monitoramento contínuo`}
                    origin={snapshot.heartRateOrigin}
                    value={snapshot.heartRateBpm}
                    unit="bpm"
                    status={snapshot.heartRateStatus}
                    statusLabel={heartRateStatusLabel(snapshot.heartRateStatus)}
                    thresholdHint="Faixa de referência: 60–100 bpm"
                    eventTime={snapshot.spo2.latestEventTime}
                    emphasis="hero"
                  />
                </View>
              </View>

              <EnvironmentCard
                roomId={snapshot.roomId}
                environment={snapshot.environment}
              />
            </View>

            <View
              style={{
                flex: isWideWorkstation ? 5 : undefined,
                minWidth: 0,
              }}>
              <ActuatorStatusPanel
                roomId={snapshot.roomId}
                actuators={snapshot.esp32Actuators}
                actuatorOrigin={snapshot.actuatorOrigin}
                actuatorCreatedAt={snapshot.actuatorCreatedAt}
                appCalculatedActions={snapshot.appCalculatedActions}
                tickets={snapshot.tickets}
                acThresholdControlSlot={
                  <AcThresholdControlCard
                    status={acThresholdStatus}
                    latestActuatorReading={latestActuatorReading}
                    isLoading={acThresholdQuery?.isLoading ?? false}
                    isSubmitting={updateAcThresholdMutation?.isPending ?? false}
                    submitError={updateAcThresholdMutation?.error ?? null}
                    onSubmitThreshold={(thresholdC) =>
                      updateAcThresholdMutation?.mutate(thresholdC)
                    }
                    onResetError={() => updateAcThresholdMutation?.reset()}
                    isAuthenticated={isAuthenticated}
                  />
                }
              />
            </View>
          </View>

          {/* Slice 2: Sliding-Window Trend Charts (SpO2 30s & CO2 5m) */}
          <View
            testID="trend-charts-grid"
            style={{
              flexDirection: layout.chartColumns === 2 ? 'row' : 'column',
              alignItems: 'stretch',
              gap: layout.gridGap,
            }}>
            <SpO2TrendChart
              series={spo2Series}
              patientId={snapshot.patientId}
            />
            <CO2TrendChart
              series={co2Series}
              roomId={snapshot.roomId}
            />
          </View>

          {/* Slice 2: Clinical & Hygiene Event Log + Watermark/Dedup Pill */}
          <ClinicalEventLog feed={eventFeed} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
