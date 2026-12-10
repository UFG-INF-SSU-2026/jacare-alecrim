import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';

import {
  CHANNELS_QUERY_KEY,
  HEALTH_QUERY_KEY,
  latestReadingQueryKey,
  queryKeys,
  readingsQueryKey,
  useChannels,
  useHealthStatus,
  useLatestChannelReading,
  useLatestReadings,
  useWardTelemetry,
} from '@/api/hooks';
import * as queriesFacade from '@/api/queries';
import { SENSOR_CHANNEL_ID } from '@/api/types';

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });

  return function Wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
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

describe('API TanStack Query hooks', () => {
  const originalEnv = process.env.EXPO_PUBLIC_API_URL;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_URL = 'http://192.168.1.50:8000';
  });

  afterEach(() => {
    process.env.EXPO_PUBLIC_API_URL = originalEnv;
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('useHealthStatus calls GET /health using EXPO_PUBLIC_API_URL', async () => {
    const fetchMock = jest.fn().mockResolvedValue(createJsonResponse({ status: 'ok' }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { result } = await renderHook(
      () => useHealthStatus({ refetchInterval: false }),
      { wrapper: createWrapper() }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ status: 'ok' });

    const requestedUrl = String(
      fetchMock.mock.calls[0][0] instanceof Request
        ? fetchMock.mock.calls[0][0].url
        : fetchMock.mock.calls[0][0]
    );
    expect(requestedUrl).toBe('http://192.168.1.50:8000/health');
  });

  it('useChannels calls GET /api/v1/channels and returns typed channel list', async () => {
    const channelsPayload = [
      {
        channel_id: SENSOR_CHANNEL_ID,
        name: 'Sensores',
        fields: {
          field1: { name: 'Temperatura', unit: '°C', type: 'float' },
        },
      },
    ];
    const fetchMock = jest.fn().mockResolvedValue(createJsonResponse(channelsPayload));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { result } = await renderHook(() => useChannels(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(channelsPayload);

    const requestedUrl = String(
      fetchMock.mock.calls[0][0] instanceof Request
        ? fetchMock.mock.calls[0][0].url
        : fetchMock.mock.calls[0][0]
    );
    expect(requestedUrl).toBe('http://192.168.1.50:8000/api/v1/channels');
  });

  it('useLatestReadings calls GET /api/v1/channels/{channel_id}/readings with query params', async () => {
    const readingsPayload = [
      {
        channel_id: SENSOR_CHANNEL_ID,
        entry_id: 1,
        created_at: '2026-11-27T00:00:00Z',
        fields: { field1: 22.4, field2: 51, field3: 18 },
      },
    ];
    const fetchMock = jest.fn().mockResolvedValue(createJsonResponse(readingsPayload));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { result } = await renderHook(
      () =>
        useLatestReadings(
          SENSOR_CHANNEL_ID,
          { limit: 25 },
          { refetchInterval: false }
        ),
      { wrapper: createWrapper() }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(readingsPayload);

    const requestedUrl = String(
      fetchMock.mock.calls[0][0] instanceof Request
        ? fetchMock.mock.calls[0][0].url
        : fetchMock.mock.calls[0][0]
    );
    expect(requestedUrl).toBe(
      `http://192.168.1.50:8000/api/v1/channels/${SENSOR_CHANNEL_ID}/readings?limit=25`
    );
  });

  it('exposes a single canonical queryKeys registry and re-exports identical hook references from src/api/queries.ts', () => {
    expect(queryKeys.health).toBe(HEALTH_QUERY_KEY);
    expect(queryKeys.channels).toBe(CHANNELS_QUERY_KEY);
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
    expect(queriesFacade.useWardTelemetry).toBe(useWardTelemetry);
  });
});
