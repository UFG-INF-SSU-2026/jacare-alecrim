import { useCallback, useMemo, useState } from 'react';

import {
  type CO2TrendSeriesResult,
  type ClinicalEventFeedResult,
  ESP32_TIMINGS,
  type SpO2TrendSeriesResult,
  type WardDashboardSnapshot,
  buildCO2TrendSeries,
  buildClinicalEventFeed,
  buildClinicalTrendStreams,
  buildSpO2TrendSeries,
  buildWardDashboardSnapshot,
  countNanFieldsInReadings,
} from '@/domain';

import {
  ACTUATOR_CHANNEL_ID,
  SENSOR_CHANNEL_ID,
  type Channel,
  type HealthStatusResponse,
} from '../types';

import { useChannels } from './useChannels';
import { useHealthStatus } from './useHealthStatus';
import { useLatestReadings } from './useLatestReadings';

export type BackendConnectionState = 'online' | 'degraded' | 'offline' | 'checking';
export type ClinicalScenario = 'baseline' | 'anomaly';

export interface UseWardTelemetryResult {
  snapshot: WardDashboardSnapshot;
  spo2Series: SpO2TrendSeriesResult;
  co2Series: CO2TrendSeriesResult;
  eventFeed: ClinicalEventFeedResult;
  scenario: ClinicalScenario;
  setScenario: (scenario: ClinicalScenario) => void;
  connectionState: BackendConnectionState;
  channels: Channel[];
  health: HealthStatusResponse | undefined;
  errorMessage: string | null;
  isLoading: boolean;
  isRefetching: boolean;
  refreshAll: () => Promise<void>;
}

/**
 * Aggregates live FastAPI health, channel metadata, and sensor/actuator readings
 * from `src/api/hooks` into unified clinical dashboard & trend models via `src/domain`.
 */
export function useWardTelemetry(): UseWardTelemetryResult {
  const [scenario, setScenario] = useState<ClinicalScenario>('baseline');
  const [clockAnchorMs, setClockAnchorMs] = useState<number>(() => Date.now());

  const healthQuery = useHealthStatus({
    retry: false,
    refetchInterval: ESP32_TIMINGS.minPublishIntervalMs * 2,
  });
  const isHealthOk = healthQuery.data?.status === 'ok';

  const channelsQuery = useChannels({
    enabled: isHealthOk,
    retry: false,
  });
  const sensorReadingsQuery = useLatestReadings(
    SENSOR_CHANNEL_ID,
    { limit: 40 },
    {
      enabled: isHealthOk,
      retry: false,
      refetchInterval: ESP32_TIMINGS.minPublishIntervalMs,
    }
  );
  const actuatorReadingsQuery = useLatestReadings(
    ACTUATOR_CHANNEL_ID,
    { limit: 10 },
    {
      enabled: isHealthOk,
      retry: false,
      refetchInterval: ESP32_TIMINGS.minPublishIntervalMs,
    }
  );

  const connectionState: BackendConnectionState = useMemo(() => {
    if (healthQuery.isPending) {
      return 'checking';
    }
    if (healthQuery.isError || !isHealthOk) {
      return 'offline';
    }
    if (sensorReadingsQuery.isError || actuatorReadingsQuery.isError) {
      return 'degraded';
    }
    return 'online';
  }, [
    healthQuery.isPending,
    healthQuery.isError,
    isHealthOk,
    sensorReadingsQuery.isError,
    actuatorReadingsQuery.isError,
  ]);

  const errorMessage = useMemo(() => {
    if (healthQuery.isError) {
      return 'Backend FastAPI inacessível em EXPO_PUBLIC_API_URL. Exibindo telemetria clínica base.';
    }
    if (sensorReadingsQuery.isError || actuatorReadingsQuery.isError) {
      return 'API conectada, mas sem chaves ThingSpeak para leitura histórica dos canais. Exibindo linha de base clínica.';
    }
    return null;
  }, [
    healthQuery.isError,
    sensorReadingsQuery.isError,
    actuatorReadingsQuery.isError,
  ]);

  const { snapshot, spo2Series, co2Series, eventFeed } = useMemo(() => {
    const sensorReadings = sensorReadingsQuery.data ?? [];
    const actuatorReadings = actuatorReadingsQuery.data ?? [];
    const streams = buildClinicalTrendStreams(clockAnchorMs, scenario);

    const spo2Trend = buildSpO2TrendSeries(streams.spo2Samples, {
      nowMs: clockAnchorMs,
    });
    const co2Trend = buildCO2TrendSeries(streams.co2Samples, {
      nowMs: clockAnchorMs,
    });

    const dashboardSnapshot = buildWardDashboardSnapshot({
      sensorReadings,
      actuatorReadings,
      spo2Samples: streams.spo2Samples.map((s) => ({
        seq_id: s.seq_id ?? 'spo2',
        tempoEvento: String(s.timestamp),
        spo2: Number(s.spo2),
        heartRate: s.heartRate !== undefined ? Number(s.heartRate) : undefined,
      })),
      co2Samples: streams.co2Samples.map((c) => ({
        seq_id: c.seq_id ?? 'co2',
        tempoEvento: String(c.timestamp),
        co2Ppm: Number(c.co2),
      })),
      nowMs: clockAnchorMs,
    });

    const nanFieldCount = countNanFieldsInReadings(sensorReadings);
    const feed = buildClinicalEventFeed({
      spo2Series: spo2Trend,
      co2Series: co2Trend,
      nanFieldCount,
      nowMs: clockAnchorMs,
    });

    return {
      snapshot: dashboardSnapshot,
      spo2Series: spo2Trend,
      co2Series: co2Trend,
      eventFeed: feed,
    };
  }, [
    sensorReadingsQuery.data,
    actuatorReadingsQuery.data,
    clockAnchorMs,
    scenario,
  ]);

  const refreshAll = useCallback(async () => {
    setClockAnchorMs(Date.now());
    const res = await healthQuery.refetch();
    if (res.data?.status === 'ok') {
      await Promise.all([
        channelsQuery.refetch(),
        sensorReadingsQuery.refetch(),
        actuatorReadingsQuery.refetch(),
      ]);
    }
  }, [
    healthQuery,
    channelsQuery,
    sensorReadingsQuery,
    actuatorReadingsQuery,
  ]);

  return {
    snapshot,
    spo2Series,
    co2Series,
    eventFeed,
    scenario,
    setScenario,
    connectionState,
    channels: channelsQuery.data ?? [],
    health: healthQuery.data,
    errorMessage,
    isLoading: healthQuery.isPending,
    isRefetching:
      healthQuery.isRefetching ||
      sensorReadingsQuery.isRefetching ||
      actuatorReadingsQuery.isRefetching,
    refreshAll,
  };
}
