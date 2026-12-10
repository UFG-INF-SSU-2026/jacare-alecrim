import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook, waitFor } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  AuthProvider,
  loginWithCredentials,
  resetAuthSessionStore,
} from '@/api/auth';
import {
  useChannels,
  useHealthStatus,
  useLatestReadings,
  useWardTelemetry,
} from '@/api/hooks';
import { ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID } from '@/api/types';
import WardDashboardScreen from '@/app/index';
import { ClinicalThemeProvider } from '@/theme';

const LIVE_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'https://127.0.0.1:8443';
const VIEWER_USERNAME = process.env.TEST_VIEWER_USERNAME || 'viewer';
const VIEWER_PASSWORD =
  process.env.TEST_VIEWER_PASSWORD || 'viewer-integration-pass';

function createQueryWrapper() {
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
      <QueryClientProvider client={queryClient}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    );
  };
}

const INITIAL_SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

describe(`Live FastAPI HTTPS/WSS UI Integration (${LIVE_API_BASE_URL})`, () => {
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

  it('fetches public GET /health via useHealthStatus without authentication', async () => {
    const { result, unmount } = await renderHook(
      () => useHealthStatus({ refetchInterval: false }),
      { wrapper: createQueryWrapper() }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true), {
      timeout: 10_000,
    });
    expect(result.current.data).toEqual({ status: 'ok' });
    await unmount();
  });

  it('fetches authenticated GET /api/v1/channels and readings via hooks over HTTPS', async () => {
    await loginWithCredentials(
      { username: VIEWER_USERNAME, password: VIEWER_PASSWORD },
      LIVE_API_BASE_URL
    );

    const channelsHook = await renderHook(() => useChannels(), {
      wrapper: createQueryWrapper(),
    });
    await waitFor(
      () => expect(channelsHook.result.current.isSuccess).toBe(true),
      { timeout: 10_000 }
    );

    const channels = channelsHook.result.current.data ?? [];
    expect(channels.length).toBeGreaterThanOrEqual(2);
    const sensorChannel = channels.find(
      (c) => c.channel_id === SENSOR_CHANNEL_ID
    );
    const actuatorChannel = channels.find(
      (c) => c.channel_id === ACTUATOR_CHANNEL_ID
    );
    expect(sensorChannel?.fields.field1?.name).toBe('Temperatura');
    expect(actuatorChannel?.fields.field1?.name).toBe('Ar-condicionado');
    expect(actuatorChannel?.fields.field4?.name).toBe(
      'Limite de temperatura AC'
    );

    const sensorHook = await renderHook(
      () =>
        useLatestReadings(
          SENSOR_CHANNEL_ID,
          { limit: 5 },
          { refetchInterval: false }
        ),
      { wrapper: createQueryWrapper() }
    );
    const actuatorHook = await renderHook(
      () =>
        useLatestReadings(
          ACTUATOR_CHANNEL_ID,
          { limit: 5 },
          { refetchInterval: false }
        ),
      { wrapper: createQueryWrapper() }
    );

    await waitFor(
      () => expect(sensorHook.result.current.isSuccess).toBe(true),
      { timeout: 10_000 }
    );
    await waitFor(
      () => expect(actuatorHook.result.current.isSuccess).toBe(true),
      { timeout: 10_000 }
    );

    expect((sensorHook.result.current.data ?? []).length).toBeGreaterThan(0);
    expect((actuatorHook.result.current.data ?? []).length).toBeGreaterThan(0);

    await channelsHook.unmount();
    await sensorHook.unmount();
    await actuatorHook.unmount();
  });

  it('hydrates useWardTelemetry over HTTPS/WSS and renders authenticated WardDashboardScreen', async () => {
    const session = await loginWithCredentials(
      { username: VIEWER_USERNAME, password: VIEWER_PASSWORD },
      LIVE_API_BASE_URL
    );

    const hook = await renderHook(() => useWardTelemetry(), {
      wrapper: createQueryWrapper(),
    });

    await waitFor(
      () => {
        expect(hook.result.current.connectionState).toBe('online');
        expect(hook.result.current.isAuthenticated).toBe(true);
        expect(hook.result.current.wsConnectionState).toBe('connected');
        expect(hook.result.current.channels.length).toBeGreaterThanOrEqual(2);
        expect(hook.result.current.snapshot.environment.sensorOrigin).toBe(
          'live'
        );
      },
      { timeout: 12_000 }
    );

    await hook.unmount();

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_SAFE_AREA_METRICS}>
        <QueryClientProvider client={queryClient}>
          <AuthProvider initialSession={session}>
            <ClinicalThemeProvider>
              <WardDashboardScreen />
            </ClinicalThemeProvider>
          </AuthProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    );

    await waitFor(
      () => {
        expect(screen.getByText('API conectada')).toBeTruthy();
        expect(screen.getByTestId('auth-session-role-badge')).toHaveTextContent(
          /viewer/
        );
        expect(screen.getByTestId('environment-esp32-origin')).toHaveTextContent(
          'Ao vivo'
        );
        expect(screen.getByTestId('vital-card-spo2')).toBeTruthy();
        expect(screen.getByTestId('environment-card')).toBeTruthy();
        expect(screen.getByTestId('actuator-status-panel')).toBeTruthy();
        expect(screen.getByTestId('ac-threshold-control-card')).toBeTruthy();
      },
      { timeout: 12_000 }
    );

    await screen.unmount();
    queryClient.clear();
  });
});
