import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook, waitFor } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  useChannels,
  useHealthStatus,
  useLatestReadings,
} from '@/api/hooks';
import { useWardTelemetry } from '@/api/queries';
import { ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID } from '@/api/types';
import WardDashboardScreen from '@/app/index';
import { ClinicalThemeProvider } from '@/theme';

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
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

const INITIAL_SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

describe('Live FastAPI Front-to-Back Integration (http://localhost:8000)', () => {
  const originalApiUrl = process.env.EXPO_PUBLIC_API_URL;

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_URL =
      process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000';
  });

  afterAll(() => {
    process.env.EXPO_PUBLIC_API_URL = originalApiUrl;
  });

  it('fetches live GET /health via useHealthStatus', async () => {
    const { result } = await renderHook(
      () => useHealthStatus({ refetchInterval: false }),
      { wrapper: createQueryWrapper() }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true), {
      timeout: 10_000,
    });
    expect(result.current.data).toEqual({ status: 'ok' });
  });

  it('fetches live GET /api/v1/channels via useChannels with both hardware channels', async () => {
    const { result } = await renderHook(() => useChannels(), {
      wrapper: createQueryWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true), {
      timeout: 10_000,
    });

    const channels = result.current.data ?? [];
    expect(channels.length).toBeGreaterThanOrEqual(2);
    const sensorChannel = channels.find((c) => c.channel_id === SENSOR_CHANNEL_ID);
    const actuatorChannel = channels.find((c) => c.channel_id === ACTUATOR_CHANNEL_ID);

    expect(sensorChannel).toBeDefined();
    expect(sensorChannel?.fields.field1?.name).toBe('Temperatura');
    expect(sensorChannel?.fields.field2?.name).toBe('Umidade');
    expect(sensorChannel?.fields.field3?.name).toBe('Gás inflamável');

    expect(actuatorChannel).toBeDefined();
    expect(actuatorChannel?.fields.field1?.name).toBe('Ar-condicionado');
    expect(actuatorChannel?.fields.field2?.name).toBe('Umidificador');
    expect(actuatorChannel?.fields.field3?.name).toBe('Ventilação');
  });

  it('fetches live sensor & actuator readings via useLatestReadings', async () => {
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

    await waitFor(() => expect(sensorHook.result.current.isSuccess).toBe(true), {
      timeout: 10_000,
    });
    await waitFor(() => expect(actuatorHook.result.current.isSuccess).toBe(true), {
      timeout: 10_000,
    });

    const sensorReadings = sensorHook.result.current.data ?? [];
    const actuatorReadings = actuatorHook.result.current.data ?? [];

    expect(sensorReadings.length).toBeGreaterThan(0);
    expect(sensorReadings[0].channel_id).toBe(SENSOR_CHANNEL_ID);
    expect(sensorReadings[0].fields).toHaveProperty('field1');
    expect(sensorReadings[0].fields).toHaveProperty('field2');
    expect(sensorReadings[0].fields).toHaveProperty('field3');

    expect(actuatorReadings.length).toBeGreaterThan(0);
    expect(actuatorReadings[0].channel_id).toBe(ACTUATOR_CHANNEL_ID);
    expect(actuatorReadings[0].fields).toHaveProperty('field1');
    expect(actuatorReadings[0].fields).toHaveProperty('field2');
    expect(actuatorReadings[0].fields).toHaveProperty('field3');
  });

  it('hydrates useWardTelemetry and renders WardDashboardScreen with live API data', async () => {
    const hook = await renderHook(() => useWardTelemetry(), {
      wrapper: createQueryWrapper(),
    });

    await waitFor(
      () => {
        expect(hook.result.current.connectionState).toBe('online');
        expect(hook.result.current.channels.length).toBeGreaterThanOrEqual(2);
        expect(hook.result.current.snapshot.environment.source).toBe('live-api');
      },
      { timeout: 10_000 }
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    const screen = await render(
      <SafeAreaProvider initialMetrics={INITIAL_SAFE_AREA_METRICS}>
        <QueryClientProvider client={queryClient}>
          <ClinicalThemeProvider>
            <WardDashboardScreen />
          </ClinicalThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    );

    await waitFor(
      () => {
        expect(screen.getByText('API conectada')).toBeTruthy();
        expect(screen.getByText(/Leitura ao vivo/)).toBeTruthy();
        expect(screen.getByTestId('vital-card-spo2')).toBeTruthy();
        expect(screen.getByTestId('environment-card')).toBeTruthy();
        expect(screen.getByTestId('actuator-status-panel')).toBeTruthy();
      },
      { timeout: 10_000 }
    );

    await screen.unmount();
    await hook.unmount();
    queryClient.clear();
  });
});
