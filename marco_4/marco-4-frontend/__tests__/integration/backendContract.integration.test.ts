import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';

import {
  loginWithCredentials,
  resetAuthSessionStore,
} from '@/api/auth';
import { ApiError, createApiClient, getApiBaseUrl } from '@/api/client';
import {
  fetchAcThresholdStatus,
  fetchChannelReadings,
  fetchChannels,
  fetchHealthStatus,
  fetchLatestChannelReading,
  updateAcThreshold,
  useAcThresholdStatus,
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
  WS_CLOSE_POLICY_VIOLATION,
  getWebSocketUrl,
} from '@/api/wsClient';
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

const LIVE_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'https://127.0.0.1:8443';
const VIEWER_USERNAME = process.env.TEST_VIEWER_USERNAME || 'viewer';
const VIEWER_PASSWORD =
  process.env.TEST_VIEWER_PASSWORD || 'viewer-integration-pass';
const OPERATOR_USERNAME = process.env.TEST_OPERATOR_USERNAME || 'operator';
const OPERATOR_PASSWORD =
  process.env.TEST_OPERATOR_PASSWORD || 'operator-integration-pass';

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

function waitForWebSocketRejection(
  url: string,
  timeoutMs = 8_000
): Promise<{ opened: boolean; code: number }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let opened = false;
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {
        // Ignore close errors.
      }
      reject(new Error(`Timed out waiting for WebSocket rejection at ${url}`));
    }, timeoutMs);

    ws.onopen = () => {
      opened = true;
      // Some servers accept before immediately closing with 1008; wait for onclose.
    };
    ws.onclose = (event) => {
      clearTimeout(timer);
      resolve({ opened, code: event.code });
    };
    ws.onerror = () => {
      // Standard lifecycle emits onclose right after onerror.
    };
  });
}

function waitForWebSocketOpen(url: string, timeoutMs = 8_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let opened = false;
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {
        // Ignore close errors.
      }
      reject(new Error(`Timed out waiting for WebSocket open at ${url}`));
    }, timeoutMs);

    ws.onopen = () => {
      opened = true;
      clearTimeout(timer);
      ws.onclose = () => resolve();
      ws.close(1000, 'integration_test_done');
    };
    ws.onclose = (event) => {
      if (!opened) {
        clearTimeout(timer);
        reject(
          new Error(
            `WebSocket closed before opening (code=${event.code}, reason=${event.reason || ''})`
          )
        );
      }
    };
    ws.onerror = () => {
      // Wait for onclose for error details.
    };
  });
}

describe(`Backend Contract Front-to-Back Integration (${LIVE_API_BASE_URL})`, () => {
  const originalApiUrl = process.env.EXPO_PUBLIC_API_URL;

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_URL = LIVE_API_BASE_URL;
  });

  beforeEach(() => {
    resetAuthSessionStore();
  });

  afterAll(() => {
    resetAuthSessionStore();
    if (originalApiUrl === undefined) {
      delete process.env.EXPO_PUBLIC_API_URL;
    } else {
      process.env.EXPO_PUBLIC_API_URL = originalApiUrl;
    }
  });

  describe('1. Public health, unauthenticated 401, and invalid login 401', () => {
    it('validates public GET /health returns 200 {"status": "ok"} without auth header', async () => {
      expect(getApiBaseUrl()).toBe(LIVE_API_BASE_URL);

      const client = createApiClient(LIVE_API_BASE_URL);
      const raw = await client.GET('/health');
      expect(raw.response.status).toBe(200);
      expect(raw.data).toEqual({ status: 'ok' });

      const normalized = await fetchHealthStatus();
      expect(normalized).toEqual({ status: 'ok' });
    });

    it('rejects unauthenticated GET /api/v1/channels with 401 Unauthorized', async () => {
      let caught: unknown;
      try {
        await fetchChannels();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ApiError);
      expect((caught as ApiError).status).toBe(401);
    });

    it('rejects invalid credentials on POST /api/v1/auth/login with 401 "Usuário ou senha inválidos"', async () => {
      let caught: unknown;
      try {
        await loginWithCredentials(
          { username: VIEWER_USERNAME, password: 'wrong-password-xyz' },
          LIVE_API_BASE_URL
        );
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ApiError);
      expect((caught as ApiError).status).toBe(401);
      expect((caught as ApiError).message).toContain(
        'Usuário ou senha inválidos'
      );
    });
  });

  describe('2. Viewer role RBAC: read routes (200) and AC threshold write (403 Forbidden)', () => {
    it('authenticates as viewer, reads channels/readings/ac-threshold, and gets 403 on POST /ac-threshold', async () => {
      const session = await loginWithCredentials(
        { username: VIEWER_USERNAME, password: VIEWER_PASSWORD },
        LIVE_API_BASE_URL
      );
      expect(session.role).toBe('viewer');
      expect(session.username).toBe(VIEWER_USERNAME);
      expect(session.accessToken.length).toBeGreaterThan(20);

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
      expect(actuators?.fields.field4).toMatchObject({
        name: 'Limite de temperatura AC',
        unit: '°C',
        type: 'float',
      });
      expect(actuators?.fields.field5).toMatchObject({
        name: 'ID do comando TalkBack',
        type: 'integer',
      });
      expect(actuators?.fields.field6).toMatchObject({
        name: 'Status da configuração',
        type: 'integer',
        states: { '0': 'rejeitado', '1': 'aplicado' },
      });

      const readings = await fetchChannelReadings(SENSOR_CHANNEL_ID, {
        limit: 5,
      });
      expect(readings.length).toBeGreaterThan(0);
      expect(readings.length).toBeLessThanOrEqual(5);
      for (const reading of readings) {
        expect(reading.channel_id).toBe(SENSOR_CHANNEL_ID);
        expect(typeof reading.fields).toBe('object');
      }

      const projected = await fetchChannelReadings(SENSOR_CHANNEL_ID, {
        limit: 3,
        field: 1,
      });
      expect(projected.length).toBeGreaterThan(0);
      expect(projected.length).toBeLessThanOrEqual(3);
      for (const reading of projected) {
        expect(Object.keys(reading.fields)).toEqual(['field1']);
      }

      const latest = await fetchLatestChannelReading(SENSOR_CHANNEL_ID);
      expect(latest.channel_id).toBe(SENSOR_CHANNEL_ID);

      const thresholdStatus = await fetchAcThresholdStatus();
      expect(['idle', 'sent', 'applied', 'rejected']).toContain(
        thresholdStatus.status
      );
      expect(thresholdStatus.device_min_c).toBe(16);
      expect(thresholdStatus.device_max_c).toBe(32);

      // Viewer must be rejected with 403 Forbidden on POST /api/v1/actuators/ac-threshold
      let writeError: unknown;
      try {
        await updateAcThreshold(24.5, LIVE_API_BASE_URL);
      } catch (err) {
        writeError = err;
      }
      expect(writeError).toBeInstanceOf(ApiError);
      expect((writeError as ApiError).status).toBe(403);
      expect((writeError as ApiError).message).toContain(
        'Permissão insuficiente: requer papel operator'
      );
    });
  });

  describe('3. Operator role RBAC: AC threshold TalkBack 202 Accepted and 422 validation', () => {
    it('authenticates as operator, enqueues 24.5 °C (202 sent), and rejects out-of-protocol 95 °C (422)', async () => {
      const session = await loginWithCredentials(
        { username: OPERATOR_USERNAME, password: OPERATOR_PASSWORD },
        LIVE_API_BASE_URL
      );
      expect(session.role).toBe('operator');
      expect(session.username).toBe(OPERATOR_USERNAME);

      const sent = await updateAcThreshold(24.5, LIVE_API_BASE_URL);
      expect(sent.status).toBe('sent');
      expect(sent.requested_threshold_c).toBe(24.5);
      expect(typeof sent.command_id).toBe('number');
      expect((sent.command_id ?? 0) > 0).toBe(true);
      expect(sent.device_min_c).toBe(16);
      expect(sent.device_max_c).toBe(32);
      expect(typeof sent.sent_at).toBe('string');

      // Protocol validation: threshold_c=95 exceeds [-40, 80] -> 422 Unprocessable Entity
      let invalidError: unknown;
      try {
        await updateAcThreshold(95, LIVE_API_BASE_URL);
      } catch (err) {
        invalidError = err;
      }
      expect(invalidError).toBeInstanceOf(ApiError);
      expect((invalidError as ApiError).status).toBe(422);
    });
  });

  describe('4. Real WSS /api/v1/ws/readings TLS handshake & 1008 policy enforcement', () => {
    it('rejects WSS connection without token or with invalid token (pre-accept 403/1006 or post-accept 1008)', async () => {
      const baseWsUrl = getWebSocketUrl('', LIVE_API_BASE_URL).replace(
        /\?token=$/,
        ''
      );
      expect(baseWsUrl.startsWith('wss://')).toBe(true);

      // FastAPI calls `await socket.close(code=1008)` before `await socket.accept()`.
      // Over ASGI/Uvicorn, closing before accept rejects the HTTP Upgrade handshake
      // with 403 Forbidden, which WHATWG WebSocket surfaces as close code 1006
      // without firing `onopen` (while post-accept close surfaces code 1008).
      const missingTokenResult = await waitForWebSocketRejection(baseWsUrl);
      expect(missingTokenResult.opened).toBe(false);
      expect([WS_CLOSE_POLICY_VIOLATION, 1006]).toContain(
        missingTokenResult.code
      );

      const invalidTokenUrl = getWebSocketUrl(
        'not-a-valid-jwt-token',
        LIVE_API_BASE_URL
      );
      const invalidTokenResult =
        await waitForWebSocketRejection(invalidTokenUrl);
      expect(invalidTokenResult.opened).toBe(false);
      expect([WS_CLOSE_POLICY_VIOLATION, 1006]).toContain(
        invalidTokenResult.code
      );
    });

    it('opens WSS connection cleanly over TLS with a valid ?token=<access_token>', async () => {
      const session = await loginWithCredentials(
        { username: VIEWER_USERNAME, password: VIEWER_PASSWORD },
        LIVE_API_BASE_URL
      );
      const validWsUrl = getWebSocketUrl(
        session.accessToken,
        LIVE_API_BASE_URL
      );
      expect(validWsUrl.startsWith('wss://')).toBe(true);

      await expect(waitForWebSocketOpen(validWsUrl)).resolves.toBeUndefined();
    });
  });

  describe('5. Authenticated TanStack Query hooks, 404/422 errors, and domain evaluators', () => {
    it('hydrates useHealthStatus, useChannels, useLatestReadings, useLatestChannelReading, and useAcThresholdStatus', async () => {
      await loginWithCredentials(
        { username: VIEWER_USERNAME, password: VIEWER_PASSWORD },
        LIVE_API_BASE_URL
      );

      const healthHook = await renderHook(
        () => useHealthStatus({ refetchInterval: false, retry: false }),
        { wrapper: createQueryWrapper() }
      );
      await waitFor(
        () => expect(healthHook.result.current.isSuccess).toBe(true),
        { timeout: 12_000 }
      );
      expect(healthHook.result.current.data).toEqual({ status: 'ok' });

      const channelsHook = await renderHook(
        () => useChannels({ retry: false }),
        { wrapper: createQueryWrapper() }
      );
      await waitFor(
        () => expect(channelsHook.result.current.isSuccess).toBe(true),
        { timeout: 12_000 }
      );
      expect(
        (channelsHook.result.current.data ?? []).map((c) => c.channel_id)
      ).toEqual(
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
      expect((readingsHook.result.current.data ?? []).length).toBeGreaterThan(
        0
      );

      const latestHook = await renderHook(
        () =>
          useLatestChannelReading(ACTUATOR_CHANNEL_ID, {
            refetchInterval: false,
            retry: false,
          }),
        { wrapper: createQueryWrapper() }
      );
      await waitFor(
        () => expect(latestHook.result.current.isSuccess).toBe(true),
        { timeout: 12_000 }
      );
      expect(latestHook.result.current.data?.channel_id).toBe(
        ACTUATOR_CHANNEL_ID
      );

      const thresholdHook = await renderHook(
        () => useAcThresholdStatus({ refetchInterval: false, retry: false }),
        { wrapper: createQueryWrapper() }
      );
      await waitFor(
        () => expect(thresholdHook.result.current.isSuccess).toBe(true),
        { timeout: 12_000 }
      );
      expect(thresholdHook.result.current.data?.device_min_c).toBe(16);
      expect(thresholdHook.result.current.data?.device_max_c).toBe(32);

      await healthHook.unmount();
      await channelsHook.unmount();
      await readingsHook.unmount();
      await latestHook.unmount();
      await thresholdHook.unmount();
    });

    it('surfaces ApiError(404) for unknown channel and ApiError(422) for invalid query params', async () => {
      await loginWithCredentials(
        { username: VIEWER_USERNAME, password: VIEWER_PASSWORD },
        LIVE_API_BASE_URL
      );

      await expect(
        fetchChannelReadings(9999999, { limit: 5 })
      ).rejects.toMatchObject({ name: 'ApiError', status: 404 });

      await expect(fetchLatestChannelReading(9999999)).rejects.toMatchObject({
        name: 'ApiError',
        status: 404,
      });

      await expect(
        fetchChannelReadings(SENSOR_CHANNEL_ID, { limit: 0 })
      ).rejects.toMatchObject({ name: 'ApiError', status: 422 });

      await expect(
        fetchChannelReadings(SENSOR_CHANNEL_ID, { limit: 5, field: 9 })
      ).rejects.toMatchObject({ name: 'ApiError', status: 422 });

      await expect(
        fetchChannelReadings(SENSOR_CHANNEL_ID, {
          limit: 5,
          start: '2026-11-27T00:00:00',
        })
      ).rejects.toMatchObject({ name: 'ApiError', status: 422 });

      await expect(
        fetchChannelReadings(SENSOR_CHANNEL_ID, {
          limit: 5,
          start: '2026-11-27T05:00:00Z',
          end: '2026-11-27T04:00:00Z',
        })
      ).rejects.toMatchObject({ name: 'ApiError', status: 422 });
    });

    it('evaluates live sensor & actuator readings through clinical evaluators and dashboard snapshot pipeline', async () => {
      await loginWithCredentials(
        { username: VIEWER_USERNAME, password: VIEWER_PASSWORD },
        LIVE_API_BASE_URL
      );

      const [sensorReadings, actuatorReadings]: [Reading[], Reading[]] =
        await Promise.all([
          fetchChannelReadings(SENSOR_CHANNEL_ID, { limit: 10 }),
          fetchChannelReadings(ACTUATOR_CHANNEL_ID, { limit: 5 }),
        ]);

      expect(sensorReadings.length).toBeGreaterThan(0);
      expect(actuatorReadings.length).toBeGreaterThan(0);

      const withEntryIds = sensorReadings.filter(
        (reading) => reading.entry_id !== undefined
      );
      if (withEntryIds.length > 0) {
        const deduped = deduplicateBySeqId([...withEntryIds, ...withEntryIds]);
        expect(deduped.items).toHaveLength(withEntryIds.length);
        expect(deduped.duplicateCount).toBe(withEntryIds.length);
      }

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

      const snapshot = buildWardDashboardSnapshot({
        sensorReadings,
        actuatorReadings,
      });

      expect(snapshot.roomId).toBe(WARD_ROOM_ID);
      expect(snapshot.patientId).toBe(WARD_PATIENT_ID);
      expect(snapshot.environment.sensorOrigin).toBe('live');
      expect(VALID_CLINICAL_STATUSES).toContain(snapshot.overallStatus);
      expect(snapshot.esp32Actuators.map((a) => a.id)).toEqual([
        'ar_condicionado_quarto',
        'umidificador_quarto',
        'ventilacao_quarto',
      ]);
      expect(typeof snapshot.watermark.isStale).toBe('boolean');
    });
  });
});
