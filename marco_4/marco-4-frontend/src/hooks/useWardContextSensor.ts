import * as Haptics from 'expo-haptics';
import {
  Accelerometer,
  type AccelerometerMeasurement,
  LightSensor,
  type LightSensorMeasurement,
} from 'expo-sensors';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Platform } from 'react-native';

import {
  CIRCADIAN_LUX_THRESHOLDS,
  type ClinicalThemeMode,
  type ThemeModeSource,
  type WardContext,
  getWardContextLabel,
  isSleepLightDisturbance,
  resolveThemeFromWardContext,
  resolveThemeModeFromLux,
  resolveWardContextFromTheme,
  useOptionalWardTheme,
} from '@/theme';

export type WardMotionState = 'stationary' | 'pickedUp' | 'shaken';

export interface AccelerometerSample {
  x: number;
  y: number;
  z: number;
}

/**
 * Thresholds for bedside device motion & nurse shake-to-acknowledge detection
 * using `expo-sensors` Accelerometer readings expressed in g-force (`g`).
 */
export const MOTION_GFORCE_THRESHOLDS = {
  /** Baseline Earth gravity magnitude (`1.0g ≈ 9.81 m/s²`) */
  gravityG: 1.0,
  /** Deviation from 1g indicating bedside device pick-up */
  pickupDeltaG: 0.35,
  /** Total g-force magnitude indicating an intentional nurse shake gesture */
  shakeMagnitudeG: 2.2,
  /** Minimum cooldown (ms) between consecutive hardware shake acknowledgments */
  shakeCooldownMs: 1000,
} as const;

export const DEFAULT_SENSOR_INTERVALS = {
  lightMs: 500,
  accelerometerMs: 150,
} as const;

/**
 * Computes total acceleration magnitude in g-force (`sqrt(x² + y² + z²)`).
 */
export function calculateGForceMagnitude(sample: AccelerometerSample): number {
  const { x, y, z } = sample;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return Number.NaN;
  }
  return Math.sqrt(x * x + y * y + z * z);
}

/**
 * Classifies total g-force magnitude into stationary, bedside pick-up, or nurse shake.
 */
export function classifyMotionFromGForce(
  magnitudeG: number,
  options?: {
    shakeThresholdG?: number;
    pickupDeltaG?: number;
  }
): WardMotionState {
  if (!Number.isFinite(magnitudeG) || magnitudeG < 0) {
    return 'stationary';
  }
  const shakeThresholdG =
    options?.shakeThresholdG ?? MOTION_GFORCE_THRESHOLDS.shakeMagnitudeG;
  const pickupDeltaG =
    options?.pickupDeltaG ?? MOTION_GFORCE_THRESHOLDS.pickupDeltaG;

  if (magnitudeG >= shakeThresholdG) {
    return 'shaken';
  }
  if (Math.abs(magnitudeG - MOTION_GFORCE_THRESHOLDS.gravityG) >= pickupDeltaG) {
    return 'pickedUp';
  }
  return 'stationary';
}

export interface UseWardContextSensorOptions {
  /** Enable/disable native hardware sensor subscriptions (defaults to `true`) */
  enabled?: boolean;
  /** LightSensor polling interval in milliseconds (defaults to `500`) */
  lightUpdateIntervalMs?: number;
  /** Accelerometer polling interval in milliseconds (defaults to `150`) */
  accelerometerUpdateIntervalMs?: number;
  /** G-force magnitude threshold for shake-to-acknowledge (defaults to `2.2`) */
  shakeThresholdG?: number;
  /** Cooldown in ms between consecutive hardware shake triggers (defaults to `1000`) */
  shakeCooldownMs?: number;
  /** Optional callback fired when a light spike (`> 250 lux`) interrupts Rest Mode */
  onLightDisturbance?: (lux: number) => void;
  /** Optional callback fired when a nurse shakes the device to acknowledge non-critical alerts */
  onShakeAcknowledge?: () => void;
}

export interface WardContextSensorSimulation {
  /** True when a manual lux simulation override is active (or on Web) */
  isSimulationActive: boolean;
  /** Current manually simulated lux value, or `null` when following live hardware */
  simulatedLux: number | null;
  /** Manually sets ambient lux (pass `null` to return to live hardware readings) */
  setSimulatedLux: (lux: number | null) => void;
  /** Preset: simulate low-light Night Rest Mode (default `15 lux`) */
  simulateNightRest: (lux?: number) => void;
  /** Preset: simulate bright Daylight Clinical Mode (default `320 lux`) */
  simulateDaylight: (lux?: number) => void;
  /** Preset: simulate a `> 250 lux` sleep disturbance spike (default `300 lux`) */
  simulateLightSpike: (lux?: number) => void;
  /** Preset: simulate bedside device pick-up motion */
  simulatePickup: () => void;
  /** Preset: simulate a nurse shake gesture to acknowledge non-critical alerts */
  simulateShake: () => void;
  /** Clears manual lux & mode overrides and returns to live hardware sensors */
  clearSimulation: () => void;
}

export interface UseWardContextSensorResult {
  /** Active clinical theme mode (`'daylight'` or `'nightRest'`) */
  mode: ClinicalThemeMode;
  /** Operational ward context (`'ACTIVE_CARE'` or `'PATIENT_REST_SLEEP'`) */
  wardContext: WardContext;
  /** Human-readable Portuguese label for the active ward context */
  wardContextLabel: string;
  /** Origin of the active mode (`'sensor'`, `'manual'`, or `'system'`) */
  source: ThemeModeSource;
  /** Effective ambient illuminance in lux (simulated override or live hardware) */
  ambientLux: number | null;
  /** Most recent raw illuminance reading reported by hardware `LightSensor` */
  hardwareLux: number | null;
  /** True when ambient light spiked `> 250 lux` during Night Rest Mode and has not been dismissed */
  isSleepDisturbance: boolean;
  /** Lux reading that triggered the active sleep disturbance, if any */
  disturbanceLux: number | null;
  /** Most recent accelerometer reading (`x`, `y`, `z` in g-force) */
  acceleration: AccelerometerSample | null;
  /** Most recent g-force magnitude (`sqrt(x² + y² + z²)`) */
  gForceMagnitude: number | null;
  /** Classified bedside device motion state */
  motionState: WardMotionState;
  /** True when bedside device pick-up or shake motion has been detected */
  isDevicePickedUp: boolean;
  /** Timestamp (ms) of the most recent shake-to-acknowledge event */
  lastShakeAcknowledgedAt: number | null;
  /** Total number of shake-to-acknowledge events recorded in this session */
  shakeAckCount: number;
  /** True when native `LightSensor` hardware is available and subscribed */
  isLightSensorAvailable: boolean;
  /** True when native `Accelerometer` hardware is available and subscribed */
  isAccelerometerAvailable: boolean;
  /** True on Web or on devices without a hardware `LightSensor` */
  needsSimulator: boolean;
  /** Manually dismisses the active sleep disturbance alert */
  dismissSleepDisturbance: () => void;
  /** Locks theme mode manually or returns to `'auto'` */
  setModeOverride: (mode: ClinicalThemeMode | 'auto') => void;
  /** Locks ward context manually or returns to `'auto'` */
  setWardContext: (context: WardContext | 'auto') => void;
  /** Interactive Web & hardware-fallback simulation overrides */
  simulation: WardContextSensorSimulation;
}

interface StandaloneThemeState {
  manualMode: ClinicalThemeMode | null;
  ambientLux: number | null;
  sensorMode: ClinicalThemeMode;
  sleepDisturbance: boolean;
  disturbanceLux: number | null;
}

type StandaloneThemeAction =
  | { type: 'SET_AMBIENT_LUX'; lux: number | null }
  | { type: 'SET_MODE_OVERRIDE'; next: ClinicalThemeMode | 'auto' }
  | { type: 'DISMISS_SLEEP_DISTURBANCE' };

function standaloneThemeReducer(
  state: StandaloneThemeState,
  action: StandaloneThemeAction
): StandaloneThemeState {
  switch (action.type) {
    case 'SET_AMBIENT_LUX': {
      const { lux } = action;
      if (lux == null || !Number.isFinite(lux) || lux < 0) {
        return { ...state, ambientLux: lux };
      }

      const wasNightRest =
        state.manualMode === 'nightRest' ||
        (state.manualMode === null && state.sensorMode === 'nightRest');
      const triggeredDisturbance = isSleepLightDisturbance(lux, wasNightRest);
      const nextSensorMode = resolveThemeModeFromLux(lux, state.sensorMode);

      let sleepDisturbance = state.sleepDisturbance;
      let disturbanceLux = state.disturbanceLux;

      if (triggeredDisturbance) {
        sleepDisturbance = true;
        disturbanceLux = lux;
      } else if (lux < CIRCADIAN_LUX_THRESHOLDS.nightEnterMaxLux) {
        sleepDisturbance = false;
        disturbanceLux = null;
      }

      return {
        ...state,
        ambientLux: lux,
        sensorMode: nextSensorMode,
        sleepDisturbance,
        disturbanceLux,
      };
    }

    case 'SET_MODE_OVERRIDE': {
      const manualMode = action.next === 'auto' ? null : action.next;
      const clearDisturbance = action.next === 'daylight';
      return {
        ...state,
        manualMode,
        sleepDisturbance: clearDisturbance ? false : state.sleepDisturbance,
        disturbanceLux: clearDisturbance ? null : state.disturbanceLux,
      };
    }

    case 'DISMISS_SLEEP_DISTURBANCE':
      if (!state.sleepDisturbance && state.disturbanceLux === null) {
        return state;
      }
      return {
        ...state,
        sleepDisturbance: false,
        disturbanceLux: null,
      };

    default:
      return state;
  }
}

function triggerWarningHaptic(): void {
  if (Platform.OS === 'web') {
    return;
  }
  try {
    const result = Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Warning
    );
    if (result && typeof result.catch === 'function') {
      result.catch(() => {});
    }
  } catch {
    // Ignore haptic failures on unsupported devices or simulators
  }
}

function triggerAcknowledgeHaptic(): void {
  if (Platform.OS === 'web') {
    return;
  }
  try {
    const result = Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (result && typeof result.catch === 'function') {
      result.catch(() => {});
    }
  } catch {
    // Ignore haptic failures on unsupported devices or simulators
  }
}

export function useWardContextSensor(
  options: UseWardContextSensorOptions = {}
): UseWardContextSensorResult {
  const {
    enabled = true,
    lightUpdateIntervalMs = DEFAULT_SENSOR_INTERVALS.lightMs,
    accelerometerUpdateIntervalMs = DEFAULT_SENSOR_INTERVALS.accelerometerMs,
    shakeThresholdG = MOTION_GFORCE_THRESHOLDS.shakeMagnitudeG,
    shakeCooldownMs = MOTION_GFORCE_THRESHOLDS.shakeCooldownMs,
    onLightDisturbance,
    onShakeAcknowledge,
  } = options;

  const providerTheme = useOptionalWardTheme();
  const [localState, localDispatch] = useReducer(standaloneThemeReducer, {
    manualMode: null,
    ambientLux: null,
    sensorMode: 'daylight',
    sleepDisturbance: false,
    disturbanceLux: null,
  });

  const localMode: ClinicalThemeMode = localState.manualMode
    ? localState.manualMode
    : localState.ambientLux != null &&
        Number.isFinite(localState.ambientLux) &&
        localState.ambientLux >= 0
      ? localState.sensorMode
      : 'daylight';
  const localSource: ThemeModeSource = localState.manualMode
    ? 'manual'
    : localState.ambientLux != null &&
        Number.isFinite(localState.ambientLux) &&
        localState.ambientLux >= 0
      ? 'sensor'
      : 'system';

  const mode = providerTheme ? providerTheme.mode : localMode;
  const source = providerTheme ? providerTheme.source : localSource;
  const wardContext = providerTheme
    ? providerTheme.wardContext
    : resolveWardContextFromTheme(localMode);
  const wardContextLabel = providerTheme
    ? providerTheme.wardContextLabel
    : getWardContextLabel(wardContext);
  const ambientLux = providerTheme
    ? providerTheme.ambientLux
    : localState.ambientLux;
  const isSleepDisturbance = providerTheme
    ? providerTheme.isSleepDisturbance
    : localState.sleepDisturbance;
  const disturbanceLux = providerTheme
    ? providerTheme.disturbanceLux
    : localState.disturbanceLux;

  const providerSetAmbientLux = providerTheme?.setAmbientLux;
  const providerSetModeOverride = providerTheme?.setModeOverride;
  const providerSetWardContext = providerTheme?.setWardContext;
  const providerDismissSleepDisturbance =
    providerTheme?.dismissSleepDisturbance;

  const applyAmbientLux = useCallback(
    (lux: number | null) => {
      if (providerSetAmbientLux) {
        providerSetAmbientLux(lux);
      } else {
        localDispatch({ type: 'SET_AMBIENT_LUX', lux });
      }
    },
    [providerSetAmbientLux]
  );

  const applyModeOverride = useCallback(
    (next: ClinicalThemeMode | 'auto') => {
      if (providerSetModeOverride) {
        providerSetModeOverride(next);
      } else {
        localDispatch({ type: 'SET_MODE_OVERRIDE', next });
      }
    },
    [providerSetModeOverride]
  );

  const applyWardContext = useCallback(
    (context: WardContext | 'auto') => {
      if (providerSetWardContext) {
        providerSetWardContext(context);
      } else {
        localDispatch({
          type: 'SET_MODE_OVERRIDE',
          next:
            context === 'auto' ? 'auto' : resolveThemeFromWardContext(context),
        });
      }
    },
    [providerSetWardContext]
  );

  const applyDismissSleepDisturbance = useCallback(() => {
    if (providerDismissSleepDisturbance) {
      providerDismissSleepDisturbance();
    } else {
      localDispatch({ type: 'DISMISS_SLEEP_DISTURBANCE' });
    }
  }, [providerDismissSleepDisturbance]);

  const [hardwareLux, setHardwareLux] = useState<number | null>(null);
  const [simulatedLux, setSimulatedLuxState] = useState<number | null>(null);
  const [lightSensorReady, setLightSensorReady] = useState(false);
  const [accelerometerReady, setAccelerometerReady] = useState(false);

  const [acceleration, setAcceleration] = useState<AccelerometerSample | null>(
    null
  );
  const [gForceMagnitude, setGForceMagnitude] = useState<number | null>(null);
  const [motionState, setMotionState] = useState<WardMotionState>('stationary');
  const [lastShakeAcknowledgedAt, setLastShakeAcknowledgedAt] = useState<
    number | null
  >(null);
  const [shakeAckCount, setShakeAckCount] = useState(0);

  // Refs prevent stale closures inside native expo-sensors listeners and
  // preserve deterministic state across back-to-back readings in the same tick.
  const activeModeRef = useRef<ClinicalThemeMode>(mode);
  const manualModeRef = useRef<ClinicalThemeMode | null>(
    source === 'manual' ? mode : null
  );
  const isSleepDisturbanceRef = useRef<boolean>(isSleepDisturbance);
  const simulatedLuxRef = useRef<number | null>(simulatedLux);
  const hardwareLuxRef = useRef<number | null>(hardwareLux);
  const lastShakeAtRef = useRef<number>(-Infinity);
  const onLightDisturbanceRef = useRef(onLightDisturbance);
  const onShakeAcknowledgeRef = useRef(onShakeAcknowledge);

  useEffect(() => {
    activeModeRef.current = mode;
    manualModeRef.current = source === 'manual' ? mode : null;
    isSleepDisturbanceRef.current = isSleepDisturbance;
    simulatedLuxRef.current = simulatedLux;
    hardwareLuxRef.current = hardwareLux;
    onLightDisturbanceRef.current = onLightDisturbance;
    onShakeAcknowledgeRef.current = onShakeAcknowledge;
  }, [
    mode,
    source,
    isSleepDisturbance,
    simulatedLux,
    hardwareLux,
    onLightDisturbance,
    onShakeAcknowledge,
  ]);

  const dismissSleepDisturbance = useCallback(() => {
    isSleepDisturbanceRef.current = false;
    applyDismissSleepDisturbance();
  }, [applyDismissSleepDisturbance]);

  const setModeOverride = useCallback(
    (next: ClinicalThemeMode | 'auto') => {
      manualModeRef.current = next === 'auto' ? null : next;
      if (next !== 'auto') {
        activeModeRef.current = next;
      }
      if (next === 'daylight') {
        isSleepDisturbanceRef.current = false;
      }
      applyModeOverride(next);
    },
    [applyModeOverride]
  );

  const setWardContext = useCallback(
    (context: WardContext | 'auto') => {
      const nextMode =
        context === 'auto' ? 'auto' : resolveThemeFromWardContext(context);
      manualModeRef.current = nextMode === 'auto' ? null : nextMode;
      if (nextMode !== 'auto') {
        activeModeRef.current = nextMode;
      }
      if (nextMode === 'daylight') {
        isSleepDisturbanceRef.current = false;
      }
      applyWardContext(context);
    },
    [applyWardContext]
  );

  const processLuxReading = useCallback(
    (lux: number) => {
      if (!Number.isFinite(lux) || lux < 0) {
        return;
      }

      const wasNightRest = activeModeRef.current === 'nightRest';
      const triggeredDisturbance = isSleepLightDisturbance(lux, wasNightRest);

      if (triggeredDisturbance && !isSleepDisturbanceRef.current) {
        isSleepDisturbanceRef.current = true;
        triggerWarningHaptic();
        onLightDisturbanceRef.current?.(lux);
      } else if (lux < CIRCADIAN_LUX_THRESHOLDS.nightEnterMaxLux) {
        isSleepDisturbanceRef.current = false;
      }

      const nextMode =
        manualModeRef.current ??
        resolveThemeModeFromLux(lux, activeModeRef.current);
      activeModeRef.current = nextMode;
      applyAmbientLux(lux);
    },
    [applyAmbientLux]
  );

  const triggerShakeAcknowledge = useCallback(
    (bypassCooldown: boolean) => {
      const now = Date.now();
      if (!bypassCooldown && now - lastShakeAtRef.current < shakeCooldownMs) {
        return;
      }
      lastShakeAtRef.current = now;
      setLastShakeAcknowledgedAt(now);
      setShakeAckCount((count) => count + 1);

      isSleepDisturbanceRef.current = false;
      applyDismissSleepDisturbance();
      triggerAcknowledgeHaptic();
      onShakeAcknowledgeRef.current?.();
    },
    [applyDismissSleepDisturbance, shakeCooldownMs]
  );

  const processAccelerometerSample = useCallback(
    (sample: AccelerometerSample, bypassCooldown = false) => {
      const magnitude = calculateGForceMagnitude(sample);
      if (!Number.isFinite(magnitude)) {
        return;
      }

      const nextMotion = classifyMotionFromGForce(magnitude, {
        shakeThresholdG,
      });

      setAcceleration(sample);
      setGForceMagnitude(Number(magnitude.toFixed(2)));
      setMotionState(nextMotion);

      if (nextMotion === 'shaken') {
        triggerShakeAcknowledge(bypassCooldown);
      }
    },
    [shakeThresholdG, triggerShakeAcknowledge]
  );

  const canUseNativeSensors = enabled && Platform.OS !== 'web';

  useEffect(() => {
    if (!canUseNativeSensors) {
      return;
    }

    let isMounted = true;
    let lightSubscription: { remove: () => void } | null = null;
    let accelerometerSubscription: { remove: () => void } | null = null;

    const setupLightSensor = async () => {
      try {
        const available = await LightSensor.isAvailableAsync();
        if (!isMounted) {
          return;
        }
        setLightSensorReady(Boolean(available));
        if (!available) {
          return;
        }

        try {
          LightSensor.setUpdateInterval?.(lightUpdateIntervalMs);
        } catch {
          // Safe fallback if platform ignores custom intervals
        }

        lightSubscription = LightSensor.addListener(
          (measurement: LightSensorMeasurement) => {
            const illuminance = measurement?.illuminance;
            if (typeof illuminance !== 'number' || !Number.isFinite(illuminance) || illuminance < 0) {
              return;
            }
            hardwareLuxRef.current = illuminance;
            setHardwareLux(illuminance);

            // Manual Web/fallback simulation takes precedence until cleared.
            if (simulatedLuxRef.current === null) {
              processLuxReading(illuminance);
            }
          }
        );
      } catch {
        if (isMounted) {
          setLightSensorReady(false);
        }
      }
    };

    const setupAccelerometer = async () => {
      try {
        const available = await Accelerometer.isAvailableAsync();
        if (!isMounted) {
          return;
        }
        setAccelerometerReady(Boolean(available));
        if (!available) {
          return;
        }

        try {
          Accelerometer.setUpdateInterval?.(accelerometerUpdateIntervalMs);
        } catch {
          // Safe fallback if platform ignores custom intervals
        }

        accelerometerSubscription = Accelerometer.addListener(
          (measurement: AccelerometerMeasurement) => {
            if (!measurement) {
              return;
            }
            processAccelerometerSample(
              {
                x: measurement.x,
                y: measurement.y,
                z: measurement.z,
              },
              false
            );
          }
        );
      } catch {
        if (isMounted) {
          setAccelerometerReady(false);
        }
      }
    };

    void Promise.all([setupLightSensor(), setupAccelerometer()]);

    return () => {
      isMounted = false;
      try {
        lightSubscription?.remove();
      } catch {
        // Ignore cleanup errors on already-removed native subscriptions
      }
      try {
        accelerometerSubscription?.remove();
      } catch {
        // Ignore cleanup errors on already-removed native subscriptions
      }
    };
  }, [
    canUseNativeSensors,
    lightUpdateIntervalMs,
    accelerometerUpdateIntervalMs,
    processLuxReading,
    processAccelerometerSample,
  ]);

  const isLightSensorAvailable = canUseNativeSensors && lightSensorReady;
  const isAccelerometerAvailable = canUseNativeSensors && accelerometerReady;

  const setSimulatedLux = useCallback(
    (lux: number | null) => {
      if (lux === null) {
        simulatedLuxRef.current = null;
        setSimulatedLuxState(null);
        if (hardwareLuxRef.current !== null) {
          processLuxReading(hardwareLuxRef.current);
        } else {
          applyAmbientLux(null);
        }
        return;
      }
      if (!Number.isFinite(lux) || lux < 0) {
        return;
      }
      simulatedLuxRef.current = lux;
      setSimulatedLuxState(lux);
      processLuxReading(lux);
    },
    [applyAmbientLux, processLuxReading]
  );

  const simulateNightRest = useCallback(
    (lux = 15) => {
      setSimulatedLux(lux);
    },
    [setSimulatedLux]
  );

  const simulateDaylight = useCallback(
    (lux = 320) => {
      setSimulatedLux(lux);
    },
    [setSimulatedLux]
  );

  const simulateLightSpike = useCallback(
    (lux = 300) => {
      if (activeModeRef.current !== 'nightRest') {
        // Ensure Rest Mode is entered before applying the >250 lux spike so the
        // Web Simulator preset reliably demonstrates a sleep disturbance event.
        processLuxReading(15);
      }
      setSimulatedLux(lux);
    },
    [processLuxReading, setSimulatedLux]
  );

  const simulatePickup = useCallback(() => {
    processAccelerometerSample({ x: 0.35, y: 0.25, z: 1.38 }, false);
  }, [processAccelerometerSample]);

  const simulateShake = useCallback(() => {
    processAccelerometerSample({ x: 2.1, y: 1.4, z: 1.0 }, true);
  }, [processAccelerometerSample]);

  const clearSimulation = useCallback(() => {
    simulatedLuxRef.current = null;
    setSimulatedLuxState(null);
    setModeOverride('auto');
    if (hardwareLuxRef.current !== null) {
      processLuxReading(hardwareLuxRef.current);
    } else {
      applyAmbientLux(null);
    }
  }, [applyAmbientLux, processLuxReading, setModeOverride]);

  const needsSimulator = Platform.OS === 'web' || !isLightSensorAvailable;

  const simulation = useMemo<WardContextSensorSimulation>(
    () => ({
      isSimulationActive: Platform.OS === 'web' || simulatedLux !== null,
      simulatedLux,
      setSimulatedLux,
      simulateNightRest,
      simulateDaylight,
      simulateLightSpike,
      simulatePickup,
      simulateShake,
      clearSimulation,
    }),
    [
      simulatedLux,
      setSimulatedLux,
      simulateNightRest,
      simulateDaylight,
      simulateLightSpike,
      simulatePickup,
      simulateShake,
      clearSimulation,
    ]
  );

  return {
    mode,
    wardContext,
    wardContextLabel,
    source,
    ambientLux,
    hardwareLux,
    isSleepDisturbance,
    disturbanceLux,
    acceleration,
    gForceMagnitude,
    motionState,
    isDevicePickedUp: motionState !== 'stationary',
    lastShakeAcknowledgedAt,
    shakeAckCount,
    isLightSensorAvailable,
    isAccelerometerAvailable,
    needsSimulator,
    dismissSleepDisturbance,
    setModeOverride,
    setWardContext,
    simulation,
  };
}
