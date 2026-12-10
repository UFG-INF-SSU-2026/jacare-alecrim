import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';

import {
  getAuthPromptReason,
  getAuthSession,
  resetAuthSessionStore,
  setAuthSession,
} from './authSession';
import {
  AC_THRESHOLD_QUERY_KEY,
  latestReadingQueryKey,
  readingsQueryKey,
} from './hooks/queryKeys';
import { useReadingsWebSocket } from './hooks/useReadingsWebSocket';
import {
  ACTUATOR_CHANNEL_ID,
  SENSOR_CHANNEL_ID,
  type Reading,
} from './types';
import {
  WS_CLOSE_POLICY_VIOLATION,
  type WebSocketLike,
  computeReconnectDelayMs,
  getWebSocketUrl,
  mergeReadingIntoList,
  parseReadingEvent,
} from './wsClient';

class MockWebSocket implements WebSocketLike {
  static instances: MockWebSocket[] = [];

  readonly url: string;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  closeCalls: { code?: number; reason?: string }[] = [];

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
  }

  emitOpen(): void {
    this.onopen?.({});
  }

  emitMessage(payload: unknown): void {
    const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
    this.onmessage?.({ data });
  }

  emitClose(code: number, reason = ''): void {
    this.onclose?.({ code, reason });
  }
}

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: Infinity,
      },
    },
  });
}

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

describe('wsClient utilities & useReadingsWebSocket', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    MockWebSocket.instances = [];
    resetAuthSessionStore();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    resetAuthSessionStore();
  });

  it('derives wss:// from https:// and ws:// from http:// with URL-encoded token', () => {
    expect(
      getWebSocketUrl('jwt.part1.part2', 'https://localhost:8443')
    ).toBe('wss://localhost:8443/api/v1/ws/readings?token=jwt.part1.part2');

    expect(
      getWebSocketUrl('tok+en/123=', 'http://127.0.0.1:8000/')
    ).toBe('ws://127.0.0.1:8000/api/v1/ws/readings?token=tok%2Ben%2F123%3D');
  });

  it('computes bounded exponential backoff delays', () => {
    expect(computeReconnectDelayMs(0, 1000, 10_000)).toBe(1000);
    expect(computeReconnectDelayMs(1, 1000, 10_000)).toBe(2000);
    expect(computeReconnectDelayMs(2, 1000, 10_000)).toBe(4000);
    expect(computeReconnectDelayMs(4, 1000, 10_000)).toBe(10_000);
  });

  it('parses valid readings for channels 3499366 and 3540202 and rejects unknown/malformed events', () => {
    expect(
      parseReadingEvent(
        JSON.stringify({
          channel_id: SENSOR_CHANNEL_ID,
          entry_id: 42,
          created_at: '2026-12-10T12:00:00Z',
          fields: { field1: 23.1, field2: 50.2, field3: 15 },
        })
      )
    ).toEqual({
      channel_id: SENSOR_CHANNEL_ID,
      entry_id: 42,
      created_at: '2026-12-10T12:00:00Z',
      fields: { field1: 23.1, field2: 50.2, field3: 15 },
    });

    expect(parseReadingEvent('not-json')).toBeNull();
    expect(
      parseReadingEvent(JSON.stringify({ channel_id: 999999, fields: {} }))
    ).toBeNull();
  });

  it('deduplicates readings by entry_id and enforces limit in mergeReadingIntoList', () => {
    const r1: Reading = {
      channel_id: SENSOR_CHANNEL_ID,
      entry_id: 1,
      created_at: '2026-12-10T12:00:00Z',
      fields: { field1: 22.0 },
    };
    const r2: Reading = {
      channel_id: SENSOR_CHANNEL_ID,
      entry_id: 2,
      created_at: '2026-12-10T12:00:15Z',
      fields: { field1: 23.0 },
    };
    const r2Updated: Reading = {
      ...r2,
      fields: { field1: 23.5 },
    };
    const r3: Reading = {
      channel_id: SENSOR_CHANNEL_ID,
      entry_id: 3,
      created_at: '2026-12-10T12:00:30Z',
      fields: { field1: 24.0 },
    };

    const merged = mergeReadingIntoList([r1, r2], r2Updated, 2);
    expect(merged).toEqual([r1, r2Updated]);

    const trimmed = mergeReadingIntoList(merged, r3, 2);
    expect(trimmed).toEqual([r2Updated, r3]);
  });

  it('does not connect until enabled && accessToken are both present', async () => {
    const queryClient = createTestQueryClient();
    const { result, unmount } = await renderHook(
      () =>
        useReadingsWebSocket({
          enabled: false,
          accessToken: null,
          baseUrl: 'https://localhost:8443',
          WebSocketImpl: MockWebSocket,
        }),
      { wrapper: createWrapper(queryClient) }
    );

    expect(result.current.connectionState).toBe('disconnected');
    expect(MockWebSocket.instances).toHaveLength(0);
    await unmount();
  });

  it('updates sensor/actuator query caches immediately and invalidates AC_THRESHOLD_QUERY_KEY on channel 3540202', async () => {
    setAuthSession({
      access_token: 'live-jwt-token',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });

    const queryClient = createTestQueryClient();
    const sensorListKey = readingsQueryKey(SENSOR_CHANNEL_ID, { limit: 40 });
    const actuatorListKey = readingsQueryKey(ACTUATOR_CHANNEL_ID, { limit: 10 });
    queryClient.setQueryData<Reading[]>(sensorListKey, [
      {
        channel_id: SENSOR_CHANNEL_ID,
        entry_id: 10,
        created_at: '2026-12-10T12:00:00Z',
        fields: { field1: 21.5, field2: 50, field3: 10 },
      },
    ]);
    queryClient.setQueryData<Reading[]>(actuatorListKey, []);

    const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');

    const { result, unmount } = await renderHook(
      () =>
        useReadingsWebSocket({
          enabled: true,
          baseUrl: 'https://localhost:8443',
          WebSocketImpl: MockWebSocket,
        }),
      { wrapper: createWrapper(queryClient) }
    );

    expect(MockWebSocket.instances).toHaveLength(1);
    const socket = MockWebSocket.instances[0];
    expect(socket.url).toBe(
      'wss://localhost:8443/api/v1/ws/readings?token=live-jwt-token'
    );
    expect(result.current.connectionState).toBe('connecting');

    await act(() => {
      socket.emitOpen();
    });
    expect(result.current.connectionState).toBe('connected');

    const sensorEvent: Reading = {
      channel_id: SENSOR_CHANNEL_ID,
      entry_id: 11,
      created_at: '2026-12-10T12:00:15Z',
      fields: { field1: 24.2, field2: 53, field3: 14 },
    };
    await act(() => {
      socket.emitMessage(sensorEvent);
    });

    expect(
      queryClient.getQueryData(latestReadingQueryKey(SENSOR_CHANNEL_ID))
    ).toEqual(sensorEvent);
    expect(queryClient.getQueryData<Reading[]>(sensorListKey)).toHaveLength(2);
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: AC_THRESHOLD_QUERY_KEY,
    });

    const actuatorEvent: Reading = {
      channel_id: ACTUATOR_CHANNEL_ID,
      entry_id: 99,
      created_at: '2026-12-10T12:00:20Z',
      fields: { field1: 1, field2: 0, field3: 1, field4: 24.5, field5: 401, field6: 1 },
    };
    await act(() => {
      socket.emitMessage(actuatorEvent);
    });

    expect(
      queryClient.getQueryData(latestReadingQueryKey(ACTUATOR_CHANNEL_ID))
    ).toEqual(actuatorEvent);
    expect(queryClient.getQueryData<Reading[]>(actuatorListKey)).toEqual([
      actuatorEvent,
    ]);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: AC_THRESHOLD_QUERY_KEY,
    });

    await unmount();
  });

  it('stops reconnecting and clears auth session when server closes with code 1008', async () => {
    setAuthSession({
      access_token: 'invalid-jwt-token',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });

    const queryClient = createTestQueryClient();
    const { result, unmount } = await renderHook(
      () =>
        useReadingsWebSocket({
          enabled: true,
          baseUrl: 'https://localhost:8443',
          baseReconnectDelayMs: 500,
          WebSocketImpl: MockWebSocket,
        }),
      { wrapper: createWrapper(queryClient) }
    );

    expect(MockWebSocket.instances).toHaveLength(1);
    const socket = MockWebSocket.instances[0];

    await act(() => {
      socket.emitClose(WS_CLOSE_POLICY_VIOLATION, 'Token expirado');
    });

    expect(result.current.connectionState).toBe('auth_rejected');
    expect(getAuthSession()).toBeNull();
    expect(getAuthPromptReason()).toBe('Token expirado');

    // Advance timers well past backoff delay — must NOT reconnect after 1008
    await act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(MockWebSocket.instances).toHaveLength(1);

    await unmount();
  });

  it('reconnects with backoff on transient disconnect and triggers REST resync on reconnect', async () => {
    setAuthSession({
      access_token: 'stable-jwt-token',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'operator',
      username: 'operator',
    });

    const queryClient = createTestQueryClient();
    const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');

    const { result, unmount } = await renderHook(
      () =>
        useReadingsWebSocket({
          enabled: true,
          baseUrl: 'https://localhost:8443',
          baseReconnectDelayMs: 500,
          maxReconnectDelayMs: 4000,
          WebSocketImpl: MockWebSocket,
        }),
      { wrapper: createWrapper(queryClient) }
    );

    const firstSocket = MockWebSocket.instances[0];
    await act(() => {
      firstSocket.emitOpen();
    });
    expect(result.current.connectionState).toBe('connected');
    expect(invalidateSpy).not.toHaveBeenCalled();

    // Simulate transient network drop (1006)
    await act(() => {
      firstSocket.emitClose(1006, 'network_drop');
    });
    expect(result.current.connectionState).toBe('reconnecting');
    expect(MockWebSocket.instances).toHaveLength(1);

    // Backoff triggers reconnect after 500ms
    await act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(MockWebSocket.instances).toHaveLength(2);
    const secondSocket = MockWebSocket.instances[1];

    // Reopen triggers REST resynchronization for sensor, actuator, and AC threshold queries
    await act(() => {
      secondSocket.emitOpen();
    });
    expect(result.current.connectionState).toBe('connected');
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['channels', SENSOR_CHANNEL_ID],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['channels', ACTUATOR_CHANNEL_ID],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: AC_THRESHOLD_QUERY_KEY,
    });

    await unmount();
  });
});
