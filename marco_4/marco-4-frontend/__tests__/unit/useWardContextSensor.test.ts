import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import {
  Accelerometer,
  type AccelerometerMeasurement,
  LightSensor,
  type LightSensorMeasurement,
} from 'expo-sensors';
import React from 'react';
import { Platform } from 'react-native';

import {
  calculateGForceMagnitude,
  classifyMotionFromGForce,
  useWardContextSensor,
} from '@/hooks/useWardContextSensor';
import {
  WardThemeProvider,
  classifyLightContext,
  resolveThemeFromWardContext,
  resolveWardContextFromTheme,
  useWardTheme,
} from '@/theme/WardThemeProvider';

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

const mockedLightSensor = LightSensor as jest.Mocked<typeof LightSensor>;
const mockedAccelerometer = Accelerometer as jest.Mocked<typeof Accelerometer>;
const mockedHaptics = Haptics as jest.Mocked<typeof Haptics>;

function createWardWrapper(
  props?: Omit<React.ComponentProps<typeof WardThemeProvider>, 'children'>
) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(WardThemeProvider, { ...props, children });
  };
}

describe('WardThemeProvider & circadian/motion helpers', () => {
  it('maps between active theme modes and ward care contexts', () => {
    expect(resolveWardContextFromTheme('daylight')).toBe('ACTIVE_CARE');
    expect(resolveWardContextFromTheme('nightRest')).toBe('PATIENT_REST_SLEEP');
    expect(resolveThemeFromWardContext('ACTIVE_CARE')).toBe('daylight');
    expect(resolveThemeFromWardContext('PATIENT_REST_SLEEP')).toBe('nightRest');

    expect(classifyLightContext(15, 'ACTIVE_CARE')).toBe('PATIENT_REST_SLEEP');
    expect(classifyLightContext(35, 'PATIENT_REST_SLEEP')).toBe(
      'PATIENT_REST_SLEEP'
    );
    expect(classifyLightContext(45, 'PATIENT_REST_SLEEP')).toBe('ACTIVE_CARE');
  });

  it('calculates g-force magnitude and classifies stationary, pick-up, and shake samples', () => {
    const restG = calculateGForceMagnitude({ x: 0, y: 0, z: 1 });
    expect(restG).toBeCloseTo(1.0, 2);
    expect(classifyMotionFromGForce(restG)).toBe('stationary');

    const pickupG = calculateGForceMagnitude({ x: 0.35, y: 0.25, z: 1.38 });
    expect(pickupG).toBeGreaterThan(1.35);
    expect(classifyMotionFromGForce(pickupG)).toBe('pickedUp');

    const shakeG = calculateGForceMagnitude({ x: 2.0, y: 1.5, z: 1.0 });
    expect(shakeG).toBeGreaterThan(2.2);
    expect(classifyMotionFromGForce(shakeG)).toBe('shaken');

    expect(
      calculateGForceMagnitude({ x: Number.NaN, y: 0, z: 1 })
    ).toBeNaN();
    expect(classifyMotionFromGForce(Number.NaN)).toBe('stationary');
  });

  it('allows explicit ward context overrides via WardThemeProvider', async () => {
    const { result } = await renderHook(() => useWardTheme(), {
      wrapper: createWardWrapper({ initialContext: 'PATIENT_REST_SLEEP' }),
    });

    expect(result.current.mode).toBe('nightRest');
    expect(result.current.activeTheme).toBe('nightRest');
    expect(result.current.wardContext).toBe('PATIENT_REST_SLEEP');
    expect(result.current.source).toBe('manual');

    await act(() => {
      result.current.setWardContext('ACTIVE_CARE');
    });

    expect(result.current.mode).toBe('daylight');
    expect(result.current.wardContext).toBe('ACTIVE_CARE');
  });
});

describe('useWardContextSensor', () => {
  const originalPlatformOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    lightListener = null;
    accelerometerListener = null;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
    mockedLightSensor.isAvailableAsync.mockResolvedValue(true);
    mockedAccelerometer.isAvailableAsync.mockResolvedValue(true);
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalPlatformOS,
    });
  });

  it('automatically activates Night Rest at 15 lux, triggers disturbance + haptics at 300 lux, and dismisses on shake', async () => {
    const onLightDisturbance = jest.fn();
    const onShakeAcknowledge = jest.fn();

    const { result, unmount } = await renderHook(
      () => {
        const sensor = useWardContextSensor({
          onLightDisturbance,
          onShakeAcknowledge,
        });
        const theme = useWardTheme();
        return { sensor, theme };
      },
      { wrapper: createWardWrapper() }
    );

    await waitFor(() => {
      expect(result.current.sensor.isLightSensorAvailable).toBe(true);
      expect(result.current.sensor.isAccelerometerAvailable).toBe(true);
    });

    expect(lightListener).not.toBeNull();
    expect(accelerometerListener).not.toBeNull();
    expect(result.current.sensor.mode).toBe('daylight');
    expect(result.current.sensor.wardContext).toBe('ACTIVE_CARE');

    // 1. Ambient room illuminance drops to 15 lux (< 30 lux) -> Night Rest Mode
    await act(() => {
      lightListener?.({ illuminance: 15, timestamp: 1000 });
    });

    expect(result.current.sensor.ambientLux).toBe(15);
    expect(result.current.sensor.hardwareLux).toBe(15);
    expect(result.current.sensor.mode).toBe('nightRest');
    expect(result.current.sensor.wardContext).toBe('PATIENT_REST_SLEEP');
    expect(result.current.theme.mode).toBe('nightRest');
    expect(result.current.theme.wardContext).toBe('PATIENT_REST_SLEEP');
    expect(result.current.sensor.isSleepDisturbance).toBe(false);
    expect(mockedHaptics.notificationAsync).not.toHaveBeenCalled();

    // 2. Ambient illuminance spikes to 300 lux (> 250 lux) during Rest Mode -> Disturbance Alert + Haptics
    await act(() => {
      lightListener?.({ illuminance: 300, timestamp: 2000 });
    });

    expect(result.current.sensor.ambientLux).toBe(300);
    expect(result.current.sensor.isSleepDisturbance).toBe(true);
    expect(result.current.sensor.disturbanceLux).toBe(300);
    expect(result.current.theme.isSleepDisturbance).toBe(true);
    expect(onLightDisturbance).toHaveBeenCalledTimes(1);
    expect(onLightDisturbance).toHaveBeenCalledWith(300);
    expect(mockedHaptics.notificationAsync).toHaveBeenCalledTimes(1);
    expect(mockedHaptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Warning
    );

    // 3. Stationary / gentle pick-up readings should NOT dismiss the disturbance alert
    await act(() => {
      accelerometerListener?.({ x: 0, y: 0, z: 1.0, timestamp: 2500 });
    });
    expect(result.current.sensor.motionState).toBe('stationary');
    expect(result.current.sensor.isSleepDisturbance).toBe(true);

    await act(() => {
      accelerometerListener?.({ x: 0.35, y: 0.25, z: 1.38, timestamp: 2800 });
    });
    expect(result.current.sensor.motionState).toBe('pickedUp');
    expect(result.current.sensor.isDevicePickedUp).toBe(true);
    expect(result.current.sensor.isSleepDisturbance).toBe(true);
    expect(onShakeAcknowledge).not.toHaveBeenCalled();

    // 4. Nurse shakes bedside device (>= 2.2g magnitude) -> dismisses disturbance alert
    await act(() => {
      accelerometerListener?.({ x: 2.0, y: 1.5, z: 1.0, timestamp: 3000 });
    });

    expect(result.current.sensor.motionState).toBe('shaken');
    expect(result.current.sensor.gForceMagnitude).toBeCloseTo(2.69, 2);
    expect(result.current.sensor.isSleepDisturbance).toBe(false);
    expect(result.current.sensor.disturbanceLux).toBeNull();
    expect(result.current.theme.isSleepDisturbance).toBe(false);
    expect(result.current.sensor.shakeAckCount).toBe(1);
    expect(result.current.sensor.lastShakeAcknowledgedAt).not.toBeNull();
    expect(onShakeAcknowledge).toHaveBeenCalledTimes(1);
    expect(mockedHaptics.impactAsync).toHaveBeenCalledWith(
      Haptics.ImpactFeedbackStyle.Medium
    );

    // 5. Unmount cleans up both native sensor listeners
    await unmount();
    expect(mockLightRemove).toHaveBeenCalledTimes(1);
    expect(mockAccelerometerRemove).toHaveBeenCalledTimes(1);
  });

  it('safely handles unavailable or failing hardware sensors without crashing', async () => {
    mockedLightSensor.isAvailableAsync.mockResolvedValue(false);
    mockedAccelerometer.isAvailableAsync.mockRejectedValue(
      new Error('Hardware accelerometer unavailable')
    );

    const { result } = await renderHook(() => useWardContextSensor(), {
      wrapper: createWardWrapper(),
    });

    await waitFor(() => {
      expect(mockedLightSensor.isAvailableAsync).toHaveBeenCalledTimes(1);
      expect(mockedAccelerometer.isAvailableAsync).toHaveBeenCalledTimes(1);
    });

    expect(result.current.isLightSensorAvailable).toBe(false);
    expect(result.current.isAccelerometerAvailable).toBe(false);
    expect(result.current.needsSimulator).toBe(true);
    expect(mockedLightSensor.addListener).not.toHaveBeenCalled();
    expect(mockedAccelerometer.addListener).not.toHaveBeenCalled();
  });

  it('exposes manual simulation overrides on Web without subscribing to native sensors', async () => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'web',
    });

    const onShakeAcknowledge = jest.fn();
    const { result } = await renderHook(
      () => useWardContextSensor({ onShakeAcknowledge }),
      { wrapper: createWardWrapper() }
    );

    expect(mockedLightSensor.isAvailableAsync).not.toHaveBeenCalled();
    expect(mockedAccelerometer.isAvailableAsync).not.toHaveBeenCalled();
    expect(result.current.needsSimulator).toBe(true);
    expect(result.current.simulation.isSimulationActive).toBe(true);

    // Simulate Night Rest (15 lux)
    await act(() => {
      result.current.simulation.setSimulatedLux(15);
    });
    expect(result.current.mode).toBe('nightRest');
    expect(result.current.wardContext).toBe('PATIENT_REST_SLEEP');
    expect(result.current.simulation.simulatedLux).toBe(15);

    // Simulate 300 lux disturbance spike on Web (no native Haptics call on web)
    await act(() => {
      result.current.simulation.setSimulatedLux(300);
    });
    expect(result.current.isSleepDisturbance).toBe(true);
    expect(result.current.disturbanceLux).toBe(300);
    expect(mockedHaptics.notificationAsync).not.toHaveBeenCalled();

    // Simulate shake-to-acknowledge on Web
    await act(() => {
      result.current.simulation.simulateShake();
    });
    expect(result.current.isSleepDisturbance).toBe(false);
    expect(result.current.shakeAckCount).toBe(1);
    expect(onShakeAcknowledge).toHaveBeenCalledTimes(1);

    // Clear simulation override
    await act(() => {
      result.current.simulation.clearSimulation();
    });
    expect(result.current.simulation.simulatedLux).toBeNull();
  });

  it('works standalone even when rendered outside a WardThemeProvider', async () => {
    const { result } = await renderHook(() => useWardContextSensor());

    await waitFor(() => {
      expect(result.current.isLightSensorAvailable).toBe(true);
    });

    await act(() => {
      lightListener?.({ illuminance: 15, timestamp: 1000 });
    });
    expect(result.current.mode).toBe('nightRest');
    expect(result.current.wardContext).toBe('PATIENT_REST_SLEEP');

    await act(() => {
      lightListener?.({ illuminance: 300, timestamp: 2000 });
    });
    expect(result.current.isSleepDisturbance).toBe(true);

    await act(() => {
      accelerometerListener?.({ x: 2.5, y: 0.5, z: 0.5, timestamp: 3000 });
    });
    expect(result.current.isSleepDisturbance).toBe(false);
  });
});
