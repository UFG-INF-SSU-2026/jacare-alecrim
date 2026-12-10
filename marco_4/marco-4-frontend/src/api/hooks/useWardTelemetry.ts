import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  type CO2TrendSeriesResult,
  type ClinicalEventFeedResult,
  ESP32_SENSOR_LIMITS,
  ESP32_TIMINGS,
  type HardwareTelemetryOrigin,
  type SpO2TrendSeriesResult,
  type WardDashboardSnapshot,
  buildCO2TrendSeries,
  buildClinicalEventFeed,
  buildClinicalTrendStreams,
  buildSpO2TrendSeries,
  buildWardDashboardSnapshot,
  countNanFieldsInReadings,
  parseBinaryActuatorState,
} from '@/domain';

import { useAuthSession } from '../authSession';
import type { ApiError } from '../client';
import {
  ACTUATOR_CHANNEL_ID,
  SENSOR_CHANNEL_ID,
  type AcThresholdStatus,
  type Channel,
  type HealthStatusResponse,
  type Reading,
  parseFiniteFieldNumber,
} from '../types';
import type { WebSocketConnectionState } from '../wsClient';

import { useAcThresholdStatus, useUpdateAcThreshold } from './useAcThreshold';
import { useChannels } from './useChannels';
import { useHealthStatus } from './useHealthStatus';
import { useLatestReadings } from './useLatestReadings';
import { useReadingsWebSocket } from './useReadingsWebSocket';

export type BackendConnectionState =
  | 'online'
  | 'degraded'
  | 'offline'
  | 'checking';
export type ClinicalScenario = 'baseline' | 'anomaly';

export interface UseWardTelemetryResult {
  snapshot: WardDashboardSnapshot;
  spo2Series: SpO2TrendSeriesResult;
  co2Series: CO2TrendSeriesResult;
  eventFeed: ClinicalEventFeedResult;
  scenario: ClinicalScenario;
  setScenario: (scenario: ClinicalScenario) => void;
  connectionState: BackendConnectionState;
  wsConnectionState: WebSocketConnectionState;
  isAuthenticated: boolean;
  channels: Channel[];
  health: HealthStatusResponse | undefined;
  acThreshold: AcThresholdStatus | undefined;
  acThresholdStatus: AcThresholdStatus | undefined;
  acThresholdQuery: UseQueryResult<AcThresholdStatus, ApiError>;
  updateAcThresholdMutation: UseMutationResult<
    AcThresholdStatus,
    ApiError,
    number
  >;
  latestActuatorReading: Reading | null;
  errorMessage: string | null;
  isLoading: boolean;
  isRefetching: boolean;
  refreshAll: () => Promise<void>;
}

function hasValidSensorReading(
  readings: readonly Reading[] | undefined
): readings is Reading[] {
  if (!readings || readings.length === 0) return false;
  return readings.some((reading) => {
    if (reading.channel_id !== SENSOR_CHANNEL_ID) return false;
    const t = parseFiniteFieldNumber(reading.fields.field1);
    const h = parseFiniteFieldNumber(reading.fields.field2);
    const g = parseFiniteFieldNumber(reading.fields.field3);
    const validT =
      t !== null &&
      t >= ESP32_SENSOR_LIMITS.temperatureC.min &&
      t <= ESP32_SENSOR_LIMITS.temperatureC.max;
    const validH =
      h !== null &&
      h >= ESP32_SENSOR_LIMITS.humidityPct.min &&
      h <= ESP32_SENSOR_LIMITS.humidityPct.max;
    const validG =
      g !== null &&
      g >= ESP32_SENSOR_LIMITS.gasPpm.min &&
      g <= ESP32_SENSOR_LIMITS.gasPpm.max;
    return validT || validH || validG;
  });
}

function hasValidActuatorReading(
  readings: readonly Reading[] | undefined
): readings is Reading[] {
  if (!readings || readings.length === 0) return false;
  return readings.some((reading) => {
    if (reading.channel_id !== ACTUATOR_CHANNEL_ID) return false;
    return (
      parseBinaryActuatorState(reading.fields.field1) !== null ||
      parseBinaryActuatorState(reading.fields.field2) !== null ||
      parseBinaryActuatorState(reading.fields.field3) !== null
    );
  });
}

/**
 * Aggregates live FastAPI health (public), authenticated channel metadata,
 * sensor/actuator readings, AC threshold status, and real-time WSS stream
 * from `src/api/hooks` into unified clinical dashboard & trend models via `src/domain`.
 * Preserves an in-memory last-valid cache per hardware channel (`cached` with real `created_at`)
 * when the API fails after prior readings, and surfaces `unavailable` (never fake numbers)
 * when no valid reading has been received.
 */
export function useWardTelemetry(): UseWardTelemetryResult {
  const [scenario, setScenario] = useState<ClinicalScenario>('baseline');
  const [clockAnchorMs, setClockAnchorMs] = useState<number>(() => Date.now());
  const [cachedSensorReadings, setCachedSensorReadings] = useState<Reading[]>(
    []
  );
  const [cachedActuatorReadings, setCachedActuatorReadings] = useState<
    Reading[]
  >([]);
  const { session, isAuthenticated, authPromptReason } = useAuthSession();

  const healthQuery = useHealthStatus({
    retry: false,
    refetchInterval: ESP32_TIMINGS.minPublishIntervalMs * 2,
  });
  const isHealthOk = healthQuery.data?.status === 'ok' && !healthQuery.isError;
  const canFetchProtected = isHealthOk && isAuthenticated;

  const channelsQuery = useChannels({
    enabled: canFetchProtected,
    retry: false,
  });
  const sensorReadingsQuery = useLatestReadings(
    SENSOR_CHANNEL_ID,
    { limit: 40 },
    {
      enabled: canFetchProtected,
      retry: false,
      refetchInterval: ESP32_TIMINGS.minPublishIntervalMs,
    }
  );
  const actuatorReadingsQuery = useLatestReadings(
    ACTUATOR_CHANNEL_ID,
    { limit: 10 },
    {
      enabled: canFetchProtected,
      retry: false,
      refetchInterval: ESP32_TIMINGS.minPublishIntervalMs,
    }
  );
  const acThresholdQuery = useAcThresholdStatus({
    enabled: canFetchProtected,
    retry: false,
  });
  const updateAcThresholdMutation = useUpdateAcThreshold();
  const { reset: resetAcThresholdMutation } = updateAcThresholdMutation;
  const prevSessionTokenRef = useRef<string | null>(
    session?.accessToken ?? null
  );

  useEffect(() => {
    const nextToken = session?.accessToken ?? null;
    if (prevSessionTokenRef.current !== nextToken) {
      prevSessionTokenRef.current = nextToken;
      resetAcThresholdMutation();
    }
  }, [session?.accessToken, resetAcThresholdMutation]);

  const readingsWs = useReadingsWebSocket({
    enabled: canFetchProtected,
    accessToken: session?.accessToken ?? null,
  });

  // Adjust in-memory last-valid hardware cache during render (React-idiomatic, avoids effect cascades)
  if (!isAuthenticated) {
    if (cachedSensorReadings.length > 0) {
      setCachedSensorReadings([]);
    }
    if (cachedActuatorReadings.length > 0) {
      setCachedActuatorReadings([]);
    }
  } else {
    if (
      canFetchProtected &&
      sensorReadingsQuery.isSuccess &&
      !sensorReadingsQuery.isError &&
      hasValidSensorReading(sensorReadingsQuery.data) &&
      sensorReadingsQuery.data !== cachedSensorReadings
    ) {
      setCachedSensorReadings(sensorReadingsQuery.data);
    }
    if (
      canFetchProtected &&
      actuatorReadingsQuery.isSuccess &&
      !actuatorReadingsQuery.isError &&
      hasValidActuatorReading(actuatorReadingsQuery.data) &&
      actuatorReadingsQuery.data !== cachedActuatorReadings
    ) {
      setCachedActuatorReadings(actuatorReadingsQuery.data);
    }
  }

  const connectionState: BackendConnectionState = useMemo(() => {
    if (healthQuery.isPending) {
      return 'checking';
    }
    if (healthQuery.isError || !isHealthOk) {
      return 'offline';
    }
    if (
      isAuthenticated &&
      (sensorReadingsQuery.isError || actuatorReadingsQuery.isError)
    ) {
      return 'degraded';
    }
    return 'online';
  }, [
    healthQuery.isPending,
    healthQuery.isError,
    isHealthOk,
    isAuthenticated,
    sensorReadingsQuery.isError,
    actuatorReadingsQuery.isError,
  ]);

  const errorMessage = useMemo(() => {
    if (healthQuery.isError) {
      return 'Backend FastAPI inacessível em EXPO_PUBLIC_API_URL. Sensores ESP32 exibem última leitura em cache ou estado indisponível.';
    }
    if (isHealthOk && !isAuthenticated) {
      return (
        authPromptReason ??
        'API disponível (/health OK). Faça login para carregar canais protegidos e telemetria WSS.'
      );
    }
    if (sensorReadingsQuery.isError || actuatorReadingsQuery.isError) {
      return 'Falha ao consultar canais ESP32 (3499366 / 3540202). Preservando última leitura válida em cache quando disponível.';
    }
    return null;
  }, [
    healthQuery.isError,
    isHealthOk,
    isAuthenticated,
    authPromptReason,
    sensorReadingsQuery.isError,
    actuatorReadingsQuery.isError,
  ]);

  const {
    snapshot,
    spo2Series,
    co2Series,
    eventFeed,
    latestActuatorReading,
  } = useMemo(() => {
    const isSensorLiveSuccess =
      canFetchProtected &&
      sensorReadingsQuery.isSuccess &&
      !sensorReadingsQuery.isError;
    const isActuatorLiveSuccess =
      canFetchProtected &&
      actuatorReadingsQuery.isSuccess &&
      !actuatorReadingsQuery.isError;

    let effectiveSensorReadings: Reading[] = [];
    let sensorOrigin: HardwareTelemetryOrigin = 'unavailable';

    if (isAuthenticated) {
      if (isSensorLiveSuccess && sensorReadingsQuery.data) {
        effectiveSensorReadings = sensorReadingsQuery.data;
        sensorOrigin = sensorReadingsQuery.data.some(
          (r) => r.channel_id === SENSOR_CHANNEL_ID
        )
          ? 'live'
          : 'unavailable';
      } else {
        const fallbackSensors = hasValidSensorReading(sensorReadingsQuery.data)
          ? sensorReadingsQuery.data
          : cachedSensorReadings;
        if (fallbackSensors.length > 0) {
          effectiveSensorReadings = fallbackSensors;
          sensorOrigin = 'cached';
        }
      }
    }

    let effectiveActuatorReadings: Reading[] = [];
    let actuatorOrigin: HardwareTelemetryOrigin = 'unavailable';

    if (isAuthenticated) {
      if (isActuatorLiveSuccess && actuatorReadingsQuery.data) {
        effectiveActuatorReadings = actuatorReadingsQuery.data;
        actuatorOrigin = actuatorReadingsQuery.data.some(
          (r) => r.channel_id === ACTUATOR_CHANNEL_ID
        )
          ? 'live'
          : 'unavailable';
      } else {
        const fallbackActuators = hasValidActuatorReading(
          actuatorReadingsQuery.data
        )
          ? actuatorReadingsQuery.data
          : cachedActuatorReadings;
        if (fallbackActuators.length > 0) {
          effectiveActuatorReadings = fallbackActuators;
          actuatorOrigin = 'cached';
        }
      }
    }

    const streams = buildClinicalTrendStreams(clockAnchorMs, scenario);

    const spo2Trend = buildSpO2TrendSeries(streams.spo2Samples, {
      nowMs: clockAnchorMs,
    });
    const co2Trend = buildCO2TrendSeries(streams.co2Samples, {
      nowMs: clockAnchorMs,
    });

    const dashboardSnapshot = buildWardDashboardSnapshot({
      sensorReadings: effectiveSensorReadings,
      actuatorReadings: effectiveActuatorReadings,
      sensorOrigin,
      actuatorOrigin,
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

    const nanFieldCount = countNanFieldsInReadings(effectiveSensorReadings);
    const feed = buildClinicalEventFeed({
      spo2Series: spo2Trend,
      co2Series: co2Trend,
      nanFieldCount,
      nowMs: clockAnchorMs,
    });

    const actuatorCandidates = effectiveActuatorReadings.filter(
      (r) => r.channel_id === ACTUATOR_CHANNEL_ID
    );
    const latestActuator =
      actuatorCandidates.length > 0
        ? actuatorCandidates.reduce((latest, current) => {
            const latestTs = latest.created_at
              ? Date.parse(latest.created_at)
              : Number.NaN;
            const currentTs = current.created_at
              ? Date.parse(current.created_at)
              : Number.NaN;
            if (Number.isFinite(latestTs) && Number.isFinite(currentTs)) {
              return currentTs >= latestTs ? current : latest;
            }
            if (!Number.isFinite(latestTs) && Number.isFinite(currentTs)) {
              return current;
            }
            return current;
          })
        : null;

    return {
      snapshot: dashboardSnapshot,
      spo2Series: spo2Trend,
      co2Series: co2Trend,
      eventFeed: feed,
      latestActuatorReading: latestActuator,
    };
  }, [
    isAuthenticated,
    canFetchProtected,
    sensorReadingsQuery.isSuccess,
    sensorReadingsQuery.isError,
    sensorReadingsQuery.data,
    actuatorReadingsQuery.isSuccess,
    actuatorReadingsQuery.isError,
    actuatorReadingsQuery.data,
    cachedSensorReadings,
    cachedActuatorReadings,
    clockAnchorMs,
    scenario,
  ]);

  const refreshAll = useCallback(async () => {
    setClockAnchorMs(Date.now());
    const res = await healthQuery.refetch();
    if (res.data?.status === 'ok' && isAuthenticated) {
      await Promise.all([
        channelsQuery.refetch(),
        sensorReadingsQuery.refetch(),
        actuatorReadingsQuery.refetch(),
        acThresholdQuery.refetch(),
      ]);
    }
  }, [
    healthQuery,
    isAuthenticated,
    channelsQuery,
    sensorReadingsQuery,
    actuatorReadingsQuery,
    acThresholdQuery,
  ]);

  return {
    snapshot,
    spo2Series,
    co2Series,
    eventFeed,
    scenario,
    setScenario,
    connectionState,
    wsConnectionState: readingsWs.connectionState,
    isAuthenticated,
    channels: channelsQuery.data ?? [],
    health: healthQuery.data,
    acThreshold: acThresholdQuery.data,
    acThresholdStatus: acThresholdQuery.data,
    acThresholdQuery,
    updateAcThresholdMutation,
    latestActuatorReading,
    errorMessage,
    isLoading: healthQuery.isPending,
    isRefetching:
      healthQuery.isRefetching ||
      sensorReadingsQuery.isRefetching ||
      actuatorReadingsQuery.isRefetching ||
      acThresholdQuery.isRefetching,
    refreshAll,
  };
}
