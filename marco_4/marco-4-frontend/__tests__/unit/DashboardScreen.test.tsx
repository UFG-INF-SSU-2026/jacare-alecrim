import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import {
  Accelerometer,
  type AccelerometerMeasurement,
  LightSensor,
  type LightSensorMeasurement,
} from 'expo-sensors';
import React from 'react';
import { Platform, StyleSheet } from 'react-native';

import {
  AuthProvider,
  resetAuthSessionStore,
  setAuthSession,
} from '@/api/auth';
import { ApiError } from '@/api/client';
import {
  type ClinicalScenario,
  type UseWardTelemetryResult,
  useWardTelemetry,
} from '@/api/hooks';
import type { AcThresholdStatus } from '@/api/types';
import WardDashboardScreen from '@/app/index';
import {
  buildCO2TrendSeries,
  buildClinicalEventFeed,
  buildClinicalTrendStreams,
  buildSpO2TrendSeries,
  buildWardDashboardSnapshot,
} from '@/domain';
import {
  DAYLIGHT_PALETTE,
  NIGHT_REST_PALETTE,
  WardThemeProvider,
} from '@/theme';

type SensorListener<T> = (measurement: T) => void;

let lightListener: SensorListener<LightSensorMeasurement> | null = null;
let accelerometerListener: SensorListener<AccelerometerMeasurement> | null =
  null;
const mockLightRemove = jest.fn();
const mockAccelerometerRemove = jest.fn();

jest.mock('expo-sensors', () => ({
  LightSensor: {
    isAvailableAsync: jest.fn(),
    setUpdateInterval: jest.fn(),
    addListener: jest.fn((listener: SensorListener<LightSensorMeasurement>) => {
      lightListener = listener;
      return { remove: mockLightRemove };
    }),
  },
  Accelerometer: {
    isAvailableAsync: jest.fn(),
    setUpdateInterval: jest.fn(),
    addListener: jest.fn(
      (listener: SensorListener<AccelerometerMeasurement>) => {
        accelerometerListener = listener;
        return { remove: mockAccelerometerRemove };
      }
    ),
  },
}));

jest.mock('expo-haptics', () => ({
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
    Soft: 'soft',
    Rigid: 'rigid',
  },
  notificationAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('@/api/hooks', () => ({
  useWardTelemetry: jest.fn(),
}));

const mockedLightSensor = LightSensor as jest.Mocked<typeof LightSensor>;
const mockedAccelerometer = Accelerometer as jest.Mocked<typeof Accelerometer>;
const mockedHaptics = Haptics as jest.Mocked<typeof Haptics>;
const mockedUseWardTelemetry = useWardTelemetry as jest.MockedFunction<
  typeof useWardTelemetry
>;

const FIXED_NOW_MS = Date.parse('2026-11-27T01:00:00Z');

function buildMockTelemetry(
  scenario: ClinicalScenario = 'baseline',
  setScenario: (next: ClinicalScenario) => void = jest.fn()
): UseWardTelemetryResult {
  const streams = buildClinicalTrendStreams(FIXED_NOW_MS, scenario);
  const spo2Series = buildSpO2TrendSeries(streams.spo2Samples, {
    nowMs: FIXED_NOW_MS,
  });
  const co2Series = buildCO2TrendSeries(streams.co2Samples, {
    nowMs: FIXED_NOW_MS,
  });
  const snapshot = buildWardDashboardSnapshot({
    sensorReadings: [],
    actuatorReadings: [],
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
    nowMs: FIXED_NOW_MS,
  });
  const eventFeed = buildClinicalEventFeed({
    spo2Series,
    co2Series,
    nanFieldCount: 0,
    nowMs: FIXED_NOW_MS,
  });

  return {
    snapshot,
    spo2Series,
    co2Series,
    eventFeed,
    scenario,
    setScenario,
    connectionState: 'online',
    wsConnectionState: 'connected',
    isAuthenticated: true,
    channels: [
      { channel_id: 3499366, name: 'Sensores', fields: {} },
      { channel_id: 3540202, name: 'Atuadores', fields: {} },
    ],
    health: { status: 'ok' },
    acThreshold: undefined,
    acThresholdStatus: undefined,
    acThresholdQuery: {
      data: undefined,
      isLoading: false,
      isPending: false,
      isFetching: false,
      isRefetching: false,
      isError: false,
      error: null,
      refetch: jest.fn(),
    } as unknown as UseWardTelemetryResult['acThresholdQuery'],
    updateAcThresholdMutation: {
      mutate: jest.fn(),
      mutateAsync: jest.fn(),
      reset: jest.fn(),
      isPending: false,
      isError: false,
      error: null,
    } as unknown as UseWardTelemetryResult['updateAcThresholdMutation'],
    latestActuatorReading: null,
    errorMessage: null,
    isLoading: false,
    isRefetching: false,
    refreshAll: jest.fn(() => Promise.resolve()),
  };
}

function renderDashboard(
  providerProps?: Omit<
    React.ComponentProps<typeof WardThemeProvider>,
    'children'
  >
) {
  return render(
    <AuthProvider>
      <WardThemeProvider {...providerProps}>
        <WardDashboardScreen />
      </WardThemeProvider>
    </AuthProvider>
  );
}

describe('WardDashboardScreen — WardThemeProvider & WardContextBanner integration', () => {
  const originalPlatformOS = Platform.OS;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    resetAuthSessionStore();
    setAuthSession({
      access_token: 'test-dashboard-jwt',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });
    lightListener = null;
    accelerometerListener = null;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'web',
    });
    mockedLightSensor.isAvailableAsync.mockResolvedValue(false);
    mockedAccelerometer.isAvailableAsync.mockResolvedValue(false);
    mockedUseWardTelemetry.mockReturnValue(buildMockTelemetry('baseline'));
  });

  afterEach(() => {
    resetAuthSessionStore();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalPlatformOS,
    });
  });

  it('renders Daylight Clinical Mode by default with live telemetry, charts, WardContextBanner, and Web Simulator bar', async () => {
    const { unmount } = await renderDashboard({ initialLux: 280 });

    expect(screen.getByText('Quarto 204')).toBeTruthy();
    expect(screen.getByTestId('ward-context-banner')).toBeTruthy();
    expect(screen.getByTestId('ward-context-label')).toHaveTextContent(
      'Monitoramento Ativo'
    );
    expect(screen.getByTestId('ward-context-lux')).toHaveTextContent('280 lx');
    expect(screen.getByTestId('web-sensor-simulator-bar')).toBeTruthy();

    // Core clinical cards & charts are rendered
    expect(screen.getByTestId('auth-session-bar')).toBeTruthy();
    expect(screen.getByTestId('ws-connection-badge')).toHaveTextContent(
      'WSS ao vivo'
    );
    expect(screen.getByTestId('vital-card-spo2')).toBeTruthy();
    expect(screen.getByTestId('vital-card-spo2-origin')).toHaveTextContent(
      'Simulado'
    );
    expect(screen.getByTestId('vital-card-hr')).toBeTruthy();
    expect(screen.getByTestId('vital-card-hr-origin')).toHaveTextContent(
      'Simulado'
    );
    expect(screen.getByTestId('environment-card')).toBeTruthy();
    expect(screen.getByTestId('environment-co2-origin')).toHaveTextContent(
      'Simulado'
    );
    expect(screen.getByTestId('actuator-status-panel')).toBeTruthy();
    expect(screen.getByTestId('ac-threshold-control-slot')).toBeTruthy();
    expect(screen.getByTestId('ac-threshold-control-card')).toBeTruthy();
    expect(
      screen.getByText(
        'Ações/Alertas calculados no App (não confirmados pelo ESP32)'
      )
    ).toBeTruthy();
    expect(screen.getByTestId('spo2-trend-chart')).toBeTruthy();
    expect(screen.getByTestId('spo2-trend-chart-origin')).toHaveTextContent(
      'Simulado'
    );
    expect(screen.getByTestId('co2-trend-chart')).toBeTruthy();
    expect(screen.getByTestId('co2-trend-chart-origin')).toHaveTextContent(
      'Simulado'
    );
    expect(screen.getByTestId('clinical-event-log')).toBeTruthy();

    // Root background uses Daylight Clinical palette
    const rootStyle = StyleSheet.flatten(
      screen.getByTestId('ward-dashboard-root').props.style
    );
    expect(rootStyle.backgroundColor).toBe(DAYLIGHT_PALETTE.canvas);

    await unmount();
  });

  it('switches theme smoothly between Daylight Clinical and Night Rest via the Web Lux Simulator, raises sleep disturbance on >250 lux spike, and dismisses on Shake', async () => {
    const { unmount } = await renderDashboard({ initialLux: 320 });

    // 1. Trigger Night Rest Mode (< 30 lux) via Web Simulator
    await fireEvent.press(screen.getByTestId('sim-lux-night'));

    expect(screen.getByTestId('ward-context-label')).toHaveTextContent(
      'Contexto: Repouso'
    );
    expect(screen.getByTestId('ward-context-lux')).toHaveTextContent('15 lx');
    expect(
      StyleSheet.flatten(screen.getByTestId('ward-dashboard-root').props.style)
        .backgroundColor
    ).toBe(NIGHT_REST_PALETTE.canvas);
    expect(
      StyleSheet.flatten(screen.getByTestId('vital-card-spo2').props.style)
        .backgroundColor
    ).toBe(NIGHT_REST_PALETTE.surface);

    // 2. Hysteresis (38 lux) keeps Night Rest Mode active without flickering
    await fireEvent.press(screen.getByTestId('sim-lux-hysteresis'));
    expect(screen.getByTestId('ward-context-label')).toHaveTextContent(
      'Contexto: Repouso'
    );
    expect(screen.getByTestId('ward-context-lux')).toHaveTextContent('38 lx');

    // 3. Spike > 250 lux while in Rest Mode triggers sleep disturbance banner
    await fireEvent.press(screen.getByTestId('sim-lux-spike'));
    expect(screen.getByTestId('sleep-disturbance-banner')).toBeTruthy();
    expect(
      screen.getByText('Luminosidade elevada durante repouso')
    ).toBeTruthy();
    expect(screen.getByTestId('ward-context-lux')).toHaveTextContent('300 lx');

    // 4. Shake-to-acknowledge dismisses sleep disturbance banner and shows confirmation
    await fireEvent.press(screen.getByTestId('sim-shake-btn'));
    expect(screen.queryByTestId('sleep-disturbance-banner')).toBeNull();
    expect(screen.getByTestId('shake-ack-feedback')).toBeTruthy();

    // 5. Returning to 320 lux Daylight Clinical Mode restores Daylight palette
    await fireEvent.press(screen.getByTestId('sim-lux-daylight'));
    expect(screen.getByTestId('ward-context-label')).toHaveTextContent(
      'Monitoramento Ativo'
    );
    expect(
      StyleSheet.flatten(screen.getByTestId('ward-dashboard-root').props.style)
        .backgroundColor
    ).toBe(DAYLIGHT_PALETTE.canvas);

    await unmount();
  });

  it('never silences critical SpO2 (< 90%) emergency banners when nurse shakes the device', async () => {
    mockedUseWardTelemetry.mockReturnValue(buildMockTelemetry('anomaly'));
    const { unmount } = await renderDashboard({ initialLux: 15 });

    expect(screen.getByTestId('critical-emergency-banner')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('sim-shake-btn'));

    // Critical clinical emergency banner remains pinned and safety notice is displayed
    expect(screen.getByTestId('critical-emergency-banner')).toBeTruthy();
    expect(screen.getByTestId('shake-ack-feedback')).toHaveTextContent(
      /alertas críticos de SpO2\/CO2 permanecem ativos/i
    );

    await unmount();
  });

  it('responds to native Android LightSensor and Accelerometer without rendering the Web simulator bar', async () => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
    mockedLightSensor.isAvailableAsync.mockResolvedValue(true);
    mockedAccelerometer.isAvailableAsync.mockResolvedValue(true);

    const { unmount } = await renderDashboard();

    await waitFor(() => {
      expect(lightListener).not.toBeNull();
      expect(accelerometerListener).not.toBeNull();
    });

    // Simulator bar is hidden when native LightSensor is available on Android
    expect(screen.queryByTestId('web-sensor-simulator-bar')).toBeNull();

    // Hardware LightSensor drops below 30 lux -> Night Rest Mode
    await act(() => {
      lightListener?.({ illuminance: 12, timestamp: 1000 });
    });

    expect(screen.getByTestId('ward-context-label')).toHaveTextContent(
      'Contexto: Repouso'
    );
    expect(screen.getByTestId('ward-context-lux')).toHaveTextContent('12 lx');
    expect(
      StyleSheet.flatten(screen.getByTestId('ward-dashboard-root').props.style)
        .backgroundColor
    ).toBe(NIGHT_REST_PALETTE.canvas);

    // Hardware LightSensor spikes above 250 lux -> disturbance alert + warning haptic
    await act(() => {
      lightListener?.({ illuminance: 290, timestamp: 2000 });
    });

    expect(screen.getByTestId('sleep-disturbance-banner')).toBeTruthy();
    expect(mockedHaptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Warning
    );

    // Hardware Accelerometer shake -> dismisses disturbance + impact haptic
    await act(() => {
      accelerometerListener?.({ x: 2.2, y: 1.1, z: 1.0, timestamp: 3000 });
    });

    expect(screen.queryByTestId('sleep-disturbance-banner')).toBeNull();
    expect(mockedHaptics.impactAsync).toHaveBeenCalledWith(
      Haptics.ImpactFeedbackStyle.Medium
    );

    await unmount();
  });

  it('shows the JWT login prompt on WardDashboardScreen when unauthenticated', async () => {
    resetAuthSessionStore();
    mockedUseWardTelemetry.mockReturnValue({
      ...buildMockTelemetry('baseline'),
      isAuthenticated: false,
      wsConnectionState: 'disconnected',
      channels: [],
    });

    const { unmount } = await renderDashboard({ initialLux: 280 });

    expect(screen.getByTestId('auth-login-panel')).toBeTruthy();
    expect(screen.getByTestId('auth-username-input')).toBeTruthy();
    expect(screen.getByTestId('auth-password-input')).toBeTruthy();
    expect(screen.getByTestId('ws-connection-badge')).toHaveTextContent(
      'WSS inativo'
    );
    expect(screen.getByTestId('ac-threshold-unauth-notice')).toBeTruthy();

    await unmount();
  });

  it('wires AcThresholdControlCard inside ActuatorStatusPanel supporting viewer 403 RBAC demo and operator confirmation states', async () => {
    const mutateMock = jest.fn();
    const sentStatus: AcThresholdStatus = {
      status: 'sent',
      command_id: 501,
      requested_threshold_c: 24.5,
      applied_threshold_c: 28.0,
      device_min_c: 16.0,
      device_max_c: 32.0,
      sent_at: '2026-11-27T00:59:50Z',
      confirmed_at: null,
      device_entry_id: null,
    };

    const base = buildMockTelemetry('baseline');
    mockedUseWardTelemetry.mockReturnValue({
      ...base,
      acThreshold: sentStatus,
      acThresholdStatus: sentStatus,
      updateAcThresholdMutation: {
        ...base.updateAcThresholdMutation,
        mutate: mutateMock,
        error: new ApiError(
          'Permissão insuficiente: requer papel operator',
          403
        ),
      } as unknown as UseWardTelemetryResult['updateAcThresholdMutation'],
    });

    const { unmount } = await renderDashboard({ initialLux: 280 });

    expect(screen.getByTestId('ac-threshold-control-slot')).toBeTruthy();
    expect(screen.getByTestId('ac-threshold-viewer-notice')).toBeTruthy();
    expect(
      screen.getByTestId('ac-threshold-lifecycle-message')
    ).toHaveTextContent(
      'Configuração enviada (24.5 °C · aguardando confirmação do ESP32)'
    );
    expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
      '28.0 °C'
    );
    expect(screen.getByTestId('ac-threshold-error-badge')).toHaveTextContent(
      '403 Forbidden'
    );
    expect(screen.getByTestId('ac-threshold-error-message')).toHaveTextContent(
      'Permissão insuficiente: requer papel operator'
    );

    await fireEvent.changeText(screen.getByTestId('ac-threshold-input'), '25.5');
    await fireEvent.press(screen.getByTestId('ac-threshold-submit-btn'));
    expect(mutateMock).toHaveBeenCalledWith(25.5);

    await unmount();
  });
});
