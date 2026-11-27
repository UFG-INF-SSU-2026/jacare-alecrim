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

import { useWardTelemetry } from '@/api/queries';
import {
  CO2TrendChart,
  ClinicalEventLog,
  SpO2TrendChart,
} from '@/components/charts';
import {
  bottomTabInset,
  continuousRadius,
  touchTarget,
  typography,
  useResponsiveLayout,
  useWardTheme,
} from '@/theme';

export default function TrendsScreen() {
  const { colors, wardContextLabel } = useWardTheme();
  const layout = useResponsiveLayout();
  const {
    snapshot,
    spo2Series,
    co2Series,
    eventFeed,
    scenario,
    setScenario,
    isRefetching,
    refreshAll,
  } = useWardTelemetry();

  return (
    <SafeAreaView
      edges={Platform.OS === 'web' ? [] : ['top']}
      className="flex-1"
      style={{ backgroundColor: colors.canvas }}>
      <ScrollView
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
          <View className="flex-row flex-wrap items-center justify-between gap-3">
            <View className="flex-1 min-w-[200px] gap-0.5">
              <Text style={[typography.screenTitle, { color: colors.textPrimary }]}>
                Tendências e registro clínico
              </Text>
              <Text
                className="tabular-nums"
                style={[typography.telemetryMeta, { color: colors.textSecondary }]}>
                {snapshot.roomId} · {snapshot.patientId} · {wardContextLabel}
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setScenario(scenario === 'anomaly' ? 'baseline' : 'anomaly')
              }
              className="border px-3 justify-center items-center"
              style={({ pressed }) => [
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
                  opacity: pressed ? 0.75 : 1,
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
          </View>

          <View
            style={{
              flexDirection: layout.chartColumns === 2 ? 'row' : 'column',
              alignItems: 'stretch',
              gap: layout.gridGap,
            }}>
            <SpO2TrendChart
              series={spo2Series}
              patientId={snapshot.patientId}
            />
            <CO2TrendChart series={co2Series} roomId={snapshot.roomId} />
          </View>

          <ClinicalEventLog feed={eventFeed} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
