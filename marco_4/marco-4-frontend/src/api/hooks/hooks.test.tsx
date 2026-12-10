import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';

import {
  AuthProvider,
  resetAuthSessionStore,
  setAuthSession,
  useAuth,
} from '@/api/auth';
import {
  AC_THRESHOLD_QUERY_KEY,
  AC_THRESHOLD_SENT_POLL_INTERVAL_MS,
  CHANNELS_QUERY_KEY,
  HEALTH_QUERY_KEY,
  latestReadingQueryKey,
  queryKeys,
  readingsQueryKey,
  updateAcThreshold,
  useAcThresholdStatus,
  useChannels,
  useHealthStatus,
  useLatestChannelReading,
  useLatestReadings,
  useUpdateAcThreshold,
  useWardTelemetry,
} from '@/api/hooks';
import { ApiError } from '@/api/client';
import * as queriesFacade from '@/api/queries';
import { ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID } from '@/api/types';

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });
}

function createWrapper(queryClient: QueryClient = createTestQueryClient()) {
  return function Wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={queryClient}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    );
  };
}

function createJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function getCallUrl(fetchMock: jest.Mock, idx = 0): string {
  const firstArg = fetchMock.mock.calls[idx][0];
  return String(firstArg instanceof Request ? firstArg.url : firstArg);
}

describe('API TanStack Query hooks & auth gating', () => {
  const originalEnv = process.env.EXPO_PUBLIC_API_URL;
  const originalFetch = globalThis.fetch;
  const originalWebSocket = globalThis.WebSocket;

  beforeEach(() => {
    resetAuthSessionStore();
    process.env.EXPO_PUBLIC_API_URL = 'https://192.168.1.50:8443';
    // Disable live global WebSocket during REST hook tests unless explicitly mocked
    Object.defineProperty(globalThis, 'WebSocket', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    resetAuthSessionStore();
    process.env.EXPO_PUBLIC_API_URL = originalEnv;
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'WebSocket', {
      value: originalWebSocket,
      configurable: true,
      writable: true,
    });
    jest.restoreAllMocks();
  });

  it('useHealthStatus calls public GET /health even when unauthenticated', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(createJsonResponse({ status: 'ok' }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { result, unmount } = await renderHook(
      () => useHealthStatus({ refetchInterval: false }),
      { wrapper: createWrapper() }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ status: 'ok' });
    expect(getCallUrl(fetchMock, 0)).toBe('https://192.168.1.50:8443/health');
    await unmount();
  });

  it('keeps useChannels, useLatestReadings, and useAcThresholdStatus disabled while unauthenticated', async () => {
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const queryClient = createTestQueryClient();
    const wrapper = createWrapper(queryClient);

    const channelsHook = await renderHook(() => useChannels(), { wrapper });
    const readingsHook = await renderHook(
      () => useLatestReadings(SENSOR_CHANNEL_ID, { limit: 25 }),
      { wrapper }
    );
    const acHook = await renderHook(() => useAcThresholdStatus(), { wrapper });

    expect(channelsHook.result.current.fetchStatus).toBe('idle');
    expect(readingsHook.result.current.fetchStatus).toBe('idle');
    expect(acHook.result.current.fetchStatus).toBe('idle');
    expect(fetchMock).not.toHaveBeenCalled();

    await channelsHook.unmount();
    await readingsHook.unmount();
    await acHook.unmount();
  });

  it('useChannels, useLatestReadings, and useAcThresholdStatus execute with Bearer token once authenticated', async () => {
    setAuthSession({
      access_token: 'viewer-token-123',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });

    const channelsPayload = [
      {
        channel_id: SENSOR_CHANNEL_ID,
        name: 'Sensores',
        fields: {
          field1: { name: 'Temperatura', unit: '°C', type: 'float' },
        },
      },
    ];
    const readingsPayload = [
      {
        channel_id: SENSOR_CHANNEL_ID,
        entry_id: 1,
        created_at: '2026-11-27T00:00:00Z',
        fields: { field1: 22.4, field2: 51, field3: 18 },
      },
    ];
    const acPayload = {
      status: 'applied',
      command_id: 401,
      requested_threshold_c: 24.5,
      applied_threshold_c: 24.5,
      device_min_c: 16.0,
      device_max_c: 32.0,
      sent_at: '2026-12-09T00:05:00Z',
      confirmed_at: '2026-12-09T00:05:08Z',
      device_entry_id: 77,
    };

    const fetchMock = jest.fn().mockImplementation(async (input: Request) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/channels')) {
        return createJsonResponse(channelsPayload);
      }
      if (url.includes(`/api/v1/channels/${SENSOR_CHANNEL_ID}/readings`)) {
        return createJsonResponse(readingsPayload);
      }
      if (url.endsWith('/api/v1/actuators/ac-threshold')) {
        return createJsonResponse(acPayload);
      }
      return createJsonResponse({ detail: 'Not found' }, 404);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const wrapper = createWrapper();
    const channelsHook = await renderHook(() => useChannels(), { wrapper });
    const readingsHook = await renderHook(
      () =>
        useLatestReadings(
          SENSOR_CHANNEL_ID,
          { limit: 25 },
          { refetchInterval: false }
        ),
      { wrapper }
    );
    const acHook = await renderHook(
      () => useAcThresholdStatus({ refetchInterval: false }),
      { wrapper }
    );

    await waitFor(() => expect(channelsHook.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(readingsHook.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(acHook.result.current.isSuccess).toBe(true));

    expect(channelsHook.result.current.data).toEqual(channelsPayload);
    expect(readingsHook.result.current.data).toEqual(readingsPayload);
    expect(acHook.result.current.data).toEqual(acPayload);

    for (const [req] of fetchMock.mock.calls) {
      expect((req as Request).headers.get('Authorization')).toBe(
        'Bearer viewer-token-123'
      );
    }

    await channelsHook.unmount();
    await readingsHook.unmount();
    await acHook.unmount();
  });

  it('useWardTelemetry calls only /health while unauthenticated and enables all protected queries once authenticated', async () => {
    const requestedUrls: string[] = [];
    const fetchMock = jest.fn().mockImplementation(async (input: Request) => {
      const url = input instanceof Request ? input.url : String(input);
      requestedUrls.push(url);
      if (url.endsWith('/health')) {
        return createJsonResponse({ status: 'ok' });
      }
      if (url.endsWith('/api/v1/channels')) {
        return createJsonResponse([
          { channel_id: SENSOR_CHANNEL_ID, name: 'Sensores', fields: {} },
          { channel_id: ACTUATOR_CHANNEL_ID, name: 'Atuadores', fields: {} },
        ]);
      }
      if (url.includes('/readings')) {
        return createJsonResponse([]);
      }
      if (url.endsWith('/api/v1/actuators/ac-threshold')) {
        return createJsonResponse({
          status: 'idle',
          command_id: null,
          requested_threshold_c: null,
          applied_threshold_c: 28,
          device_min_c: 16,
          device_max_c: 32,
          sent_at: null,
          confirmed_at: null,
          device_entry_id: null,
        });
      }
      return createJsonResponse({ detail: 'Unexpected' }, 500);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const queryClient = createTestQueryClient();
    const { result, unmount } = await renderHook(
      () => ({
        telemetry: useWardTelemetry(),
        auth: useAuth(),
      }),
      { wrapper: createWrapper(queryClient) }
    );

    await waitFor(() =>
      expect(result.current.telemetry.health).toEqual({ status: 'ok' })
    );
    expect(result.current.telemetry.isAuthenticated).toBe(false);
    // Only public /health should have been requested — zero 401 spam!
    expect(requestedUrls).toEqual(['https://192.168.1.50:8443/health']);

    // Now authenticate and verify protected queries fire
    await act(() => {
      setAuthSession({
        access_token: 'op-jwt',
        token_type: 'bearer',
        expires_in: 3600,
        role: 'operator',
        username: 'operator',
      });
    });

    await waitFor(() =>
      expect(result.current.telemetry.channels).toHaveLength(2)
    );
    await waitFor(() =>
      expect(result.current.telemetry.acThreshold?.applied_threshold_c).toBe(28)
    );

    // Logout removes protected caches while preserving public /health cache
    await act(() => {
      result.current.auth.logout();
    });

    expect(queryClient.getQueryData(HEALTH_QUERY_KEY)).toEqual({
      status: 'ok',
    });
    expect(queryClient.getQueryData(CHANNELS_QUERY_KEY)).toBeUndefined();
    expect(queryClient.getQueryData(AC_THRESHOLD_QUERY_KEY)).toBeUndefined();

    await unmount();
    queryClient.clear();
  });

  it('exposes a single canonical queryKeys registry and re-exports identical hook references from src/api/queries.ts', () => {
    expect(queryKeys.health).toBe(HEALTH_QUERY_KEY);
    expect(queryKeys.channels).toBe(CHANNELS_QUERY_KEY);
    expect(queryKeys.acThreshold).toBe(AC_THRESHOLD_QUERY_KEY);
    expect(queryKeys.readings(SENSOR_CHANNEL_ID, { limit: 10 })).toEqual(
      readingsQueryKey(SENSOR_CHANNEL_ID, { limit: 10 })
    );
    expect(queryKeys.latestReading(SENSOR_CHANNEL_ID)).toEqual(
      latestReadingQueryKey(SENSOR_CHANNEL_ID)
    );

    expect(queriesFacade.queryKeys).toBe(queryKeys);
    expect(queriesFacade.useHealthStatus).toBe(useHealthStatus);
    expect(queriesFacade.useChannels).toBe(useChannels);
    expect(queriesFacade.useLatestReadings).toBe(useLatestReadings);
    expect(queriesFacade.useLatestChannelReading).toBe(useLatestChannelReading);
    expect(queriesFacade.useAcThresholdStatus).toBe(useAcThresholdStatus);
    expect(queriesFacade.useUpdateAcThreshold).toBe(useUpdateAcThreshold);
    expect(queriesFacade.updateAcThreshold).toBe(updateAcThreshold);
    expect(queriesFacade.useWardTelemetry).toBe(useWardTelemetry);
  });

  it('useWardTelemetry marks hardware metrics unavailable (null, never fake values) on API failure with no prior readings', async () => {
    setAuthSession({
      access_token: 'viewer-token-err',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });

    const fetchMock = jest.fn().mockImplementation(async (input: Request) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/health')) {
        return createJsonResponse({ status: 'ok' });
      }
      if (url.endsWith('/api/v1/channels')) {
        return createJsonResponse([
          { channel_id: SENSOR_CHANNEL_ID, name: 'Sensores', fields: {} },
          { channel_id: ACTUATOR_CHANNEL_ID, name: 'Atuadores', fields: {} },
        ]);
      }
      if (url.includes('/readings')) {
        return createJsonResponse({ detail: 'ThingSpeak offline' }, 503);
      }
      if (url.endsWith('/api/v1/actuators/ac-threshold')) {
        return createJsonResponse({ detail: 'Unavailable' }, 503);
      }
      return createJsonResponse({ detail: 'Unexpected' }, 500);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const queryClient = createTestQueryClient();
    const { result, unmount } = await renderHook(() => useWardTelemetry(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(result.current.connectionState).toBe('degraded')
    );

    const { snapshot } = result.current;
    expect(snapshot.environment.sensorOrigin).toBe('unavailable');
    expect(snapshot.environment.sensorCreatedAt).toBeNull();
    expect(snapshot.environment.temperatureC).toBeNull();
    expect(snapshot.environment.humidityPct).toBeNull();
    expect(snapshot.environment.gasPpm).toBeNull();
    expect(snapshot.environment.temperature.origin).toBe('unavailable');
    expect(snapshot.actuatorOrigin).toBe('unavailable');
    expect(snapshot.actuatorCreatedAt).toBeNull();
    expect(snapshot.esp32Actuators.every((a) => a.state === 'unavailable')).toBe(
      true
    );

    await unmount();
    queryClient.clear();
  });

  it('useWardTelemetry preserves last valid sensor & actuator readings as cached with real created_at on subsequent API failure and clears cache on logout', async () => {
    setAuthSession({
      access_token: 'operator-token-cache',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'operator',
      username: 'operator',
    });

    const sensorTs = '2026-12-10T10:15:30Z';
    const actuatorTs = '2026-12-10T10:15:35Z';
    let failReadings = false;

    const fetchMock = jest.fn().mockImplementation(async (input: Request) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/health')) {
        return createJsonResponse({ status: 'ok' });
      }
      if (url.endsWith('/api/v1/channels')) {
        return createJsonResponse([
          { channel_id: SENSOR_CHANNEL_ID, name: 'Sensores', fields: {} },
          { channel_id: ACTUATOR_CHANNEL_ID, name: 'Atuadores', fields: {} },
        ]);
      }
      if (url.includes(`/api/v1/channels/${SENSOR_CHANNEL_ID}/readings`)) {
        if (failReadings) {
          return createJsonResponse({ detail: 'Upstream timeout' }, 502);
        }
        return createJsonResponse([
          {
            channel_id: SENSOR_CHANNEL_ID,
            entry_id: 501,
            created_at: sensorTs,
            fields: { field1: 25.8, field2: 46.0, field3: 180.0 },
          },
        ]);
      }
      if (url.includes(`/api/v1/channels/${ACTUATOR_CHANNEL_ID}/readings`)) {
        if (failReadings) {
          return createJsonResponse({ detail: 'Upstream timeout' }, 502);
        }
        return createJsonResponse([
          {
            channel_id: ACTUATOR_CHANNEL_ID,
            entry_id: 601,
            created_at: actuatorTs,
            fields: { field1: 1, field2: 0, field3: 1 },
          },
        ]);
      }
      if (url.endsWith('/api/v1/actuators/ac-threshold')) {
        return createJsonResponse({
          status: 'idle',
          command_id: null,
          requested_threshold_c: null,
          applied_threshold_c: 28,
          device_min_c: 16,
          device_max_c: 32,
          sent_at: null,
          confirmed_at: null,
          device_entry_id: null,
        });
      }
      return createJsonResponse({ detail: 'Unexpected' }, 500);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const queryClient = createTestQueryClient();
    const { result, unmount } = await renderHook(
      () => ({
        telemetry: useWardTelemetry(),
        auth: useAuth(),
      }),
      { wrapper: createWrapper(queryClient) }
    );

    // 1. Live fetch succeeds
    await waitFor(() =>
      expect(result.current.telemetry.snapshot.environment.sensorOrigin).toBe(
        'live'
      )
    );
    await waitFor(() =>
      expect(result.current.telemetry.snapshot.actuatorOrigin).toBe('live')
    );
    expect(result.current.telemetry.snapshot.environment.temperatureC).toBe(25.8);
    expect(result.current.telemetry.snapshot.environment.sensorCreatedAt).toBe(
      sensorTs
    );
    expect(result.current.telemetry.snapshot.esp32Actuators[0].isOn).toBe(true);
    expect(result.current.telemetry.snapshot.actuatorCreatedAt).toBe(actuatorTs);

    // 2. Subsequent refetch fails -> provenance transitions to 'cached' with exact values & real created_at
    failReadings = true;
    await act(async () => {
      await result.current.telemetry.refreshAll();
    });

    await waitFor(() =>
      expect(result.current.telemetry.connectionState).toBe('degraded')
    );
    expect(result.current.telemetry.snapshot.environment.sensorOrigin).toBe(
      'cached'
    );
    expect(result.current.telemetry.snapshot.environment.temperatureC).toBe(25.8);
    expect(result.current.telemetry.snapshot.environment.humidityPct).toBe(46.0);
    expect(result.current.telemetry.snapshot.environment.gasPpm).toBe(180.0);
    expect(result.current.telemetry.snapshot.environment.sensorCreatedAt).toBe(
      sensorTs
    );
    expect(result.current.telemetry.snapshot.actuatorOrigin).toBe('cached');
    expect(result.current.telemetry.snapshot.actuatorCreatedAt).toBe(actuatorTs);
    expect(result.current.telemetry.snapshot.esp32Actuators[0].origin).toBe(
      'cached'
    );
    expect(result.current.telemetry.snapshot.esp32Actuators[0].isOn).toBe(true);

    // 3. Logout clears in-memory hardware cache back to unavailable
    await act(() => {
      result.current.auth.logout();
    });
    expect(result.current.telemetry.snapshot.environment.sensorOrigin).toBe(
      'unavailable'
    );
    expect(
      result.current.telemetry.snapshot.environment.temperatureC
    ).toBeNull();
    expect(result.current.telemetry.snapshot.actuatorOrigin).toBe('unavailable');

    await unmount();
    queryClient.clear();
  });

  it('useWardTelemetry marks a single live null/nan sensor field as unavailable without inventing fallbacks', async () => {
    setAuthSession({
      access_token: 'viewer-token-nan',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });

    const sensorTs = '2026-12-10T11:00:00Z';
    const fetchMock = jest.fn().mockImplementation(async (input: Request) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/health')) {
        return createJsonResponse({ status: 'ok' });
      }
      if (url.endsWith('/api/v1/channels')) {
        return createJsonResponse([
          { channel_id: SENSOR_CHANNEL_ID, name: 'Sensores', fields: {} },
          { channel_id: ACTUATOR_CHANNEL_ID, name: 'Atuadores', fields: {} },
        ]);
      }
      if (url.includes(`/api/v1/channels/${SENSOR_CHANNEL_ID}/readings`)) {
        return createJsonResponse([
          {
            channel_id: SENSOR_CHANNEL_ID,
            entry_id: 701,
            created_at: sensorTs,
            fields: { field1: 'nan', field2: 52.0, field3: 145.0 },
          },
        ]);
      }
      if (url.includes(`/api/v1/channels/${ACTUATOR_CHANNEL_ID}/readings`)) {
        return createJsonResponse([]);
      }
      if (url.endsWith('/api/v1/actuators/ac-threshold')) {
        return createJsonResponse({
          status: 'idle',
          command_id: null,
          requested_threshold_c: null,
          applied_threshold_c: 28,
          device_min_c: 16,
          device_max_c: 32,
          sent_at: null,
          confirmed_at: null,
          device_entry_id: null,
        });
      }
      return createJsonResponse({ detail: 'Unexpected' }, 500);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const queryClient = createTestQueryClient();
    const { result, unmount } = await renderHook(() => useWardTelemetry(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() =>
      expect(result.current.snapshot.environment.sensorOrigin).toBe('live')
    );

    expect(result.current.snapshot.environment.temperature).toEqual({
      value: null,
      origin: 'unavailable',
      createdAt: sensorTs,
      isNan: true,
    });
    expect(result.current.snapshot.environment.humidity).toEqual({
      value: 52.0,
      origin: 'live',
      createdAt: sensorTs,
      isNan: false,
    });
    expect(result.current.snapshot.environment.gas).toEqual({
      value: 145.0,
      origin: 'live',
      createdAt: sensorTs,
      isNan: false,
    });

    await unmount();
    queryClient.clear();
  });

  it('useUpdateAcThreshold handles 202 Accepted, updates cache immediately, polls only while status is sent, and stops once applied', async () => {
    jest.useFakeTimers();
    setAuthSession({
      access_token: 'operator-jwt-ac',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'operator',
      username: 'operator',
    });

    const idlePayload = {
      status: 'idle' as const,
      command_id: null,
      requested_threshold_c: null,
      applied_threshold_c: 28.0,
      device_min_c: 16.0,
      device_max_c: 32.0,
      sent_at: null,
      confirmed_at: null,
      device_entry_id: null,
    };
    const sentPayload = {
      status: 'sent' as const,
      command_id: 401,
      requested_threshold_c: 24.5,
      applied_threshold_c: 28.0,
      device_min_c: 16.0,
      device_max_c: 32.0,
      sent_at: '2026-12-10T15:00:00Z',
      confirmed_at: null,
      device_entry_id: null,
    };
    const appliedPayload = {
      status: 'applied' as const,
      command_id: 401,
      requested_threshold_c: 24.5,
      applied_threshold_c: 24.5,
      device_min_c: 16.0,
      device_max_c: 32.0,
      sent_at: '2026-12-10T15:00:00Z',
      confirmed_at: '2026-12-10T15:00:06Z',
      device_entry_id: 88,
    };

    let getCallCount = 0;
    const fetchMock = jest.fn().mockImplementation(async (input: Request) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = input instanceof Request ? input.method : 'GET';
      if (url.endsWith('/api/v1/actuators/ac-threshold') && method === 'POST') {
        expect(input.headers.get('Authorization')).toBe(
          'Bearer operator-jwt-ac'
        );
        const body = await input.json();
        expect(body).toEqual({ threshold_c: 24.5 });
        return createJsonResponse(sentPayload, 202);
      }
      if (url.endsWith('/api/v1/actuators/ac-threshold') && method === 'GET') {
        getCallCount += 1;
        if (getCallCount === 1) {
          return createJsonResponse(idlePayload, 200);
        }
        if (getCallCount === 2) {
          return createJsonResponse(sentPayload, 200);
        }
        return createJsonResponse(appliedPayload, 200);
      }
      return createJsonResponse({ detail: 'Not found' }, 404);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const queryClient = createTestQueryClient();
    const { result, unmount } = await renderHook(
      () => ({
        statusQuery: useAcThresholdStatus(),
        updateMutation: useUpdateAcThreshold(),
      }),
      { wrapper: createWrapper(queryClient) }
    );

    // 1. Initial GET returns idle -> no short polling while idle
    await waitFor(() =>
      expect(result.current.statusQuery.data?.status).toBe('idle')
    );
    expect(getCallCount).toBe(1);

    await act(async () => {
      jest.advanceTimersByTime(AC_THRESHOLD_SENT_POLL_INTERVAL_MS * 3);
    });
    expect(getCallCount).toBe(1);

    // 2. Submit POST -> 202 Accepted updates AC_THRESHOLD_QUERY_KEY immediately to 'sent'
    await act(async () => {
      await result.current.updateMutation.mutateAsync(24.5);
    });

    await waitFor(() =>
      expect(result.current.statusQuery.data).toEqual(sentPayload)
    );
    expect(queryClient.getQueryData(AC_THRESHOLD_QUERY_KEY)).toEqual(
      sentPayload
    );

    // 3. Short polling fires while status === 'sent'
    await act(async () => {
      jest.advanceTimersByTime(AC_THRESHOLD_SENT_POLL_INTERVAL_MS);
    });
    await waitFor(() => expect(getCallCount).toBe(2));

    // 4. Next poll returns 'applied' -> updates status and stops polling
    await act(async () => {
      jest.advanceTimersByTime(AC_THRESHOLD_SENT_POLL_INTERVAL_MS);
    });
    await waitFor(() =>
      expect(result.current.statusQuery.data).toEqual(appliedPayload)
    );
    expect(getCallCount).toBe(3);

    // Advance well past multiple intervals — polling MUST remain stopped once applied
    await act(async () => {
      jest.advanceTimersByTime(AC_THRESHOLD_SENT_POLL_INTERVAL_MS * 5);
    });
    expect(getCallCount).toBe(3);

    await unmount();
    queryClient.clear();
    jest.useRealTimers();
  });

  it('updateAcThreshold surfaces structured ApiError for 403 Forbidden and 422 Validation errors', async () => {
    setAuthSession({
      access_token: 'viewer-jwt-rbac',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        createJsonResponse(
          { detail: 'Permissão insuficiente: requer papel operator' },
          403
        )
      )
      .mockResolvedValueOnce(
        createJsonResponse(
          {
            detail: [
              {
                loc: ['body', 'threshold_c'],
                msg: 'Input should be less than or equal to 80',
                type: 'less_than_equal',
              },
            ],
          },
          422
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    // 403 Forbidden (viewer RBAC denial)
    let forbiddenErr: unknown;
    try {
      await updateAcThreshold(24.5);
    } catch (err) {
      forbiddenErr = err;
    }
    expect(forbiddenErr).toBeInstanceOf(ApiError);
    expect((forbiddenErr as ApiError).status).toBe(403);
    expect((forbiddenErr as ApiError).message).toBe(
      'Permissão insuficiente: requer papel operator'
    );

    // 422 Unprocessable Entity (outside -40..80 protocol range)
    let validationErr: unknown;
    try {
      await updateAcThreshold(95.0);
    } catch (err) {
      validationErr = err;
    }
    expect(validationErr).toBeInstanceOf(ApiError);
    expect((validationErr as ApiError).status).toBe(422);
    expect((validationErr as ApiError).message).toBe(
      'Input should be less than or equal to 80'
    );
  });
});
