import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';

import { ApiError, createApiClient, getApiBaseUrl } from '@/api/client';
import {
  fetchChannelReadings,
  fetchChannels,
  fetchHealthStatus,
  fetchLatestChannelReading,
  useChannels,
  useHealthStatus,
  useLatestChannelReading,
  useLatestReadings,
} from '@/api/hooks';
import {
  ACTUATOR_CHANNEL_ID,
  SENSOR_CHANNEL_ID,
  type Reading,
} from '@/api/types';
import {
  WARD_PATIENT_ID,
  WARD_ROOM_ID,
  buildWardDashboardSnapshot,
} from '@/domain/clinicalTelemetry';
import {
  evaluateEnvironment,
  evaluateRoomActuators,
} from '@/domain/environmentEvaluator';
import { deduplicateBySeqId } from '@/domain/types';
import type { ClinicalStatus } from '@/theme';

const LIVE_API_BASE_URL = 'http://127.0.0.1:8000';
const VALID_CLINICAL_STATUSES: readonly ClinicalStatus[] = [
  'normal',
  'warning',
  'critical',
  'stale',
  'actuatorActive',
];

function createQueryWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });

  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(
      QueryClientProvider,
      { client: queryClient },
      children
    );
  };
}

describe('Backend Contract Front-to-Back Integration (http://127.0.0.1:8000)', () => {
  const originalApiUrl = process.env.EXPO_PUBLIC_API_URL;

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_URL = LIVE_API_BASE_URL;
  });

  afterAll(() => {
    if (originalApiUrl === undefined) {
      delete process.env.EXPO_PUBLIC_API_URL;
    } else {
      process.env.EXPO_PUBLIC_API_URL = originalApiUrl;
    }
  });

  describe('Typed src/api/ client & fetchers against live FastAPI server', () => {
    it('targets http://127.0.0.1:8000 via EXPO_PUBLIC_API_URL and validates GET /health', async () => {
      expect(getApiBaseUrl()).toBe(LIVE_API_BASE_URL);

      const client = createApiClient(LIVE_API_BASE_URL);
      const raw = await client.GET('/health');
      expect(raw.response.status).toBe(200);
      expect(raw.data).toEqual({ status: 'ok' });

      const normalized = await fetchHealthStatus();
      expect(normalized).toEqual({ status: 'ok' });
    });

    it('validates GET /api/v1/channels contract for Sensores (3499366) and Atuadores (3540202)', async () => {
      const channels = await fetchChannels();

      expect(channels.length).toBeGreaterThanOrEqual(2);

      const sensors = channels.find((c) => c.channel_id === SENSOR_CHANNEL_ID);
      expect(sensors).toBeDefined();
      expect(sensors?.name).toBe('Sensores');
      expect(sensors?.fields.field1).toMatchObject({
        name: 'Temperatura',
        unit: '°C',
        type: 'float',
      });
      expect(sensors?.fields.field2).toMatchObject({
        name: 'Umidade',
        unit: '%',
        type: 'float',
      });
      expect(sensors?.fields.field3).toMatchObject({
        name: 'Gás inflamável',
        unit: 'PPM',
        type: 'float',
      });

      const actuators = channels.find(
        (c) => c.channel_id === ACTUATOR_CHANNEL_ID
      );
      expect(actuators).toBeDefined();
      expect(actuators?.name).toBe('Atuadores');
      expect(actuators?.fields.field1).toMatchObject({
        name: 'Ar-condicionado',
        type: 'integer',
        states: { '0': 'desligado', '1': 'ligado' },
      });
      expect(actuators?.fields.field2).toMatchObject({
        name: 'Umidificador',
        type: 'integer',
        states: { '0': 'desligado', '1': 'ligado' },
      });
      expect(actuators?.fields.field3).toMatchObject({
        name: 'Ventilação',
        type: 'integer',
        states: { '0': 'desligado', '1': 'ligado' },
      });
    });

    it('validates GET /api/v1/channels/{id}/readings and field projection against live backend', async () => {
      const readings = await fetchChannelReadings(SENSOR_CHANNEL_ID, {
        limit: 5,
      });

      expect(Array.isArray(readings)).toBe(true);
      expect(readings.length).toBeGreaterThan(0);
      expect(readings.length).toBeLessThanOrEqual(5);

      for (const reading of readings) {
        expect(reading.channel_id).toBe(SENSOR_CHANNEL_ID);
        expect(typeof reading.fields).toBe('object');
      }

      // Single-field projection (`field=1` -> Temperatura)
      const projected = await fetchChannelReadings(SENSOR_CHANNEL_ID, {
        limit: 3,
        field: 1,
      });
      expect(projected.length).toBeGreaterThan(0);
      expect(projected.length).toBeLessThanOrEqual(3);
      for (const reading of projected) {
        expect(reading.channel_id).toBe(SENSOR_CHANNEL_ID);
        expect(Object.keys(reading.fields)).toEqual(['field1']);
      }

      // Single latest reading endpoint
      const latest = await fetchLatestChannelReading(SENSOR_CHANNEL_ID);
      expect(latest.channel_id).toBe(SENSOR_CHANNEL_ID);
      expect(typeof latest.fields).toBe('object');
    });
  });

  describe('TanStack Query hooks against live FastAPI server', () => {
    it('hydrates useHealthStatus, useChannels, useLatestReadings, and useLatestChannelReading', async () => {
      const healthHook = await renderHook(
        () => useHealthStatus({ refetchInterval: false, retry: false }),
        { wrapper: createQueryWrapper() }
      );
      await waitFor(() => expect(healthHook.result.current.isSuccess).toBe(true), {
        timeout: 12_000,
      });
      expect(healthHook.result.current.data).toEqual({ status: 'ok' });

      const channelsHook = await renderHook(
        () => useChannels({ retry: false }),
        { wrapper: createQueryWrapper() }
      );
      await waitFor(
        () => expect(channelsHook.result.current.isSuccess).toBe(true),
        { timeout: 12_000 }
      );
      const channelIds = (channelsHook.result.current.data ?? []).map(
        (c) => c.channel_id
      );
      expect(channelIds).toEqual(
        expect.arrayContaining([SENSOR_CHANNEL_ID, ACTUATOR_CHANNEL_ID])
      );

      const readingsHook = await renderHook(
        () =>
          useLatestReadings(
            SENSOR_CHANNEL_ID,
            { limit: 5 },
            { refetchInterval: false, retry: false }
          ),
        { wrapper: createQueryWrapper() }
      );
      await waitFor(
        () => expect(readingsHook.result.current.isSuccess).toBe(true),
        { timeout: 12_000 }
      );
      expect((readingsHook.result.current.data ?? []).length).toBeGreaterThan(0);

      const latestHook = await renderHook(
        () =>
          useLatestChannelReading(ACTUATOR_CHANNEL_ID, {
            refetchInterval: false,
            retry: false,
          }),
        { wrapper: createQueryWrapper() }
      );
      await waitFor(() => expect(latestHook.result.current.isSuccess).toBe(true), {
        timeout: 12_000,
      });
      expect(latestHook.result.current.data?.channel_id).toBe(
        ACTUATOR_CHANNEL_ID
      );
    });
  });

  describe('404 Not Found & 422 Validation Error handling against live FastAPI server', () => {
    it('throws ApiError(404) for an unknown channel ID on /readings and /latest', async () => {
      let readingsError: unknown;
      try {
        await fetchChannelReadings(9999999, { limit: 5 });
      } catch (err) {
        readingsError = err;
      }
      expect(readingsError).toBeInstanceOf(ApiError);
      expect((readingsError as ApiError).status).toBe(404);

      await expect(fetchLatestChannelReading(9999999)).rejects.toMatchObject({
        name: 'ApiError',
        status: 404,
      });

      const unknownHook = await renderHook(
        () =>
          useLatestReadings(
            9999999,
            { limit: 5 },
            { refetchInterval: false, retry: false }
          ),
        { wrapper: createQueryWrapper() }
      );
      await waitFor(() => expect(unknownHook.result.current.isError).toBe(true), {
        timeout: 10_000,
      });
      expect(unknownHook.result.current.error).toBeInstanceOf(ApiError);
      expect(unknownHook.result.current.error?.status).toBe(404);
    });

    it('throws ApiError(422) for invalid query limits, field bounds, naive timestamps, and inverted date ranges', async () => {
      // limit < 1
      await expect(
        fetchChannelReadings(SENSOR_CHANNEL_ID, { limit: 0 })
      ).rejects.toMatchObject({ name: 'ApiError', status: 422 });

      // limit > 8000
      await expect(
        fetchChannelReadings(SENSOR_CHANNEL_ID, { limit: 99999 })
      ).rejects.toMatchObject({ name: 'ApiError', status: 422 });

      // field > 3
      await expect(
        fetchChannelReadings(SENSOR_CHANNEL_ID, { limit: 5, field: 9 })
      ).rejects.toMatchObject({ name: 'ApiError', status: 422 });

      // Naive ISO 8601 date without timezone offset
      await expect(
        fetchChannelReadings(SENSOR_CHANNEL_ID, {
          limit: 5,
          start: '2026-11-27T00:00:00',
        })
      ).rejects.toMatchObject({ name: 'ApiError', status: 422 });

      // Inverted time window (start > end)
      await expect(
        fetchChannelReadings(SENSOR_CHANNEL_ID, {
          limit: 5,
          start: '2026-11-27T05:00:00Z',
          end: '2026-11-27T04:00:00Z',
        })
      ).rejects.toMatchObject({ name: 'ApiError', status: 422 });

      // Verify TanStack Query surfaces the 422 ApiError cleanly
      const invalidHook = await renderHook(
        () =>
          useLatestReadings(
            SENSOR_CHANNEL_ID,
            { limit: 0 },
            { refetchInterval: false, retry: false }
          ),
        { wrapper: createQueryWrapper() }
      );
      await waitFor(() => expect(invalidHook.result.current.isError).toBe(true), {
        timeout: 10_000,
      });
      expect(invalidHook.result.current.error).toBeInstanceOf(ApiError);
      expect(invalidHook.result.current.error?.status).toBe(422);
    });
  });

  describe('Live FastAPI responses fed into src/domain/ clinical evaluators', () => {
    it('evaluates real sensor & actuator readings through environment, actuator, deduplication, and dashboard snapshot pipelines', async () => {
      const [sensorReadings, actuatorReadings]: [Reading[], Reading[]] =
        await Promise.all([
          fetchChannelReadings(SENSOR_CHANNEL_ID, { limit: 10 }),
          fetchChannelReadings(ACTUATOR_CHANNEL_ID, { limit: 5 }),
        ]);

      expect(sensorReadings.length).toBeGreaterThan(0);
      expect(actuatorReadings.length).toBeGreaterThan(0);

      // 1. Deduplication by entry_id / seq_id on duplicated live backend payload
      const withEntryIds = sensorReadings.filter(
        (reading) => reading.entry_id !== undefined
      );
      if (withEntryIds.length > 0) {
        const deduped = deduplicateBySeqId([...withEntryIds, ...withEntryIds]);
        expect(deduped.items).toHaveLength(withEntryIds.length);
        expect(deduped.duplicateCount).toBe(withEntryIds.length);
      }

      // 2. Room climate & actuator evaluation on real backend payloads
      const environment = evaluateEnvironment(sensorReadings);
      expect(VALID_CLINICAL_STATUSES).toContain(environment.temperature.status);
      expect(VALID_CLINICAL_STATUSES).toContain(environment.humidity.status);
      expect(VALID_CLINICAL_STATUSES).toContain(environment.gasIndex.status);
      expect(VALID_CLINICAL_STATUSES).toContain(environment.co2.status);

      const latestActuatorReading =
        actuatorReadings[actuatorReadings.length - 1];
      const computedActuators = evaluateRoomActuators({
        environment,
        actuatorTelemetry: latestActuatorReading,
      });
      expect(typeof computedActuators.airConditioner.active).toBe('boolean');
      expect(typeof computedActuators.humidifier.active).toBe('boolean');
      expect(typeof computedActuators.nursingCallPanel.active).toBe('boolean');
      expect(VALID_CLINICAL_STATUSES).toContain(
        computedActuators.airConditioner.status
      );
      expect(VALID_CLINICAL_STATUSES).toContain(
        computedActuators.humidifier.status
      );

      // 3. Full WardDashboardSnapshot hydration for quarto-204 / paciente-leito-A
      const snapshot = buildWardDashboardSnapshot({
        sensorReadings,
        actuatorReadings,
      });

      expect(snapshot.roomId).toBe(WARD_ROOM_ID);
      expect(snapshot.patientId).toBe(WARD_PATIENT_ID);
      expect(snapshot.environment.source).toBe('live-api');
      expect(VALID_CLINICAL_STATUSES).toContain(snapshot.overallStatus);
      expect(snapshot.actuators.map((a) => a.id)).toEqual([
        'ar_condicionado_quarto',
        'umidificador_quarto',
        'ventilacao_quarto',
        'painel_enfermagem',
      ]);
      expect(typeof snapshot.watermark.isStale).toBe('boolean');
    });
  });
});
