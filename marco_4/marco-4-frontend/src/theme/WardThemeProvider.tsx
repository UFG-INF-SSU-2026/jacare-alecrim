import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
} from 'react';
import { Platform, useColorScheme } from 'react-native';

import {
  CIRCADIAN_LUX_THRESHOLDS,
  type ClinicalColorPalette,
  type ClinicalThemeMode,
  getClinicalPalette,
  isSleepLightDisturbance,
  resolveThemeModeFromLux,
} from './colors';
import { type ElevationTokens, getShadows } from './shadows';

export type ThemeModeSource = 'sensor' | 'manual' | 'system';

/**
 * Operational bedside care context for private ward room `quarto-204`.
 * - `ACTIVE_CARE`: standard clinical rounds / bright ambient lighting (`daylight`)
 * - `PATIENT_REST_SLEEP`: low-glare rest protection (`nightRest`, `< 30 lux`)
 */
export type WardContext = 'ACTIVE_CARE' | 'PATIENT_REST_SLEEP';

export function resolveWardContextFromTheme(mode: ClinicalThemeMode): WardContext {
  return mode === 'nightRest' ? 'PATIENT_REST_SLEEP' : 'ACTIVE_CARE';
}

export function resolveThemeFromWardContext(context: WardContext): ClinicalThemeMode {
  return context === 'PATIENT_REST_SLEEP' ? 'nightRest' : 'daylight';
}

export function getWardContextLabel(context: WardContext): string {
  return context === 'PATIENT_REST_SLEEP'
    ? 'Contexto: Repouso'
    : 'Monitoramento Ativo';
}

/**
 * Classifies ambient illuminance (lux) into the corresponding ward context
 * using the circadian hysteresis window (`< 30 lux` -> `PATIENT_REST_SLEEP`,
 * `>= 45 lux` -> `ACTIVE_CARE`).
 */
export function classifyLightContext(
  lux: number | null | undefined,
  currentContext: WardContext = 'ACTIVE_CARE'
): WardContext {
  const currentMode = resolveThemeFromWardContext(currentContext);
  const nextMode = resolveThemeModeFromLux(lux, currentMode);
  return resolveWardContextFromTheme(nextMode);
}

export interface WardThemeContextValue {
  /** Active clinical theme mode (`'daylight'` or `'nightRest'`) */
  mode: ClinicalThemeMode;
  /** Alias for `mode` representing the active theme */
  activeTheme: ClinicalThemeMode;
  /** Operational ward context (`'ACTIVE_CARE'` or `'PATIENT_REST_SLEEP'`) */
  wardContext: WardContext;
  /** Human-readable clinical Portuguese label for the active ward context */
  wardContextLabel: string;
  source: ThemeModeSource;
  /** Ambient room illuminance in lux when supplied by LightSensor or Web Simulator */
  ambientLux: number | null;
  /** True when ambient light spikes above 250 lux during Night Rest Mode */
  isSleepDisturbance: boolean;
  /** Illuminance value (lux) that triggered the active sleep disturbance, if any */
  disturbanceLux: number | null;
  /** Active palette tokens (Daylight Clinical or Night Rest) */
  colors: ClinicalColorPalette;
  /** Active elevation shadow tokens */
  shadows: ElevationTokens;
  /** Updates ambient lux from expo-sensors LightSensor or the Web Sensor Simulator */
  setAmbientLux: (lux: number | null) => void;
  /** Locks theme to a specific mode or returns to automatic sensor/system control ('auto') */
  setModeOverride: (mode: ClinicalThemeMode | 'auto') => void;
  /** Locks ward context (`ACTIVE_CARE` | `PATIENT_REST_SLEEP`) or returns to `'auto'` */
  setWardContext: (context: WardContext | 'auto') => void;
  /** Acknowledges/clears the active sleep-disturbance alert */
  dismissSleepDisturbance: () => void;
}

const DEFAULT_FALLBACK_CONTEXT: WardThemeContextValue = {
  mode: 'daylight',
  activeTheme: 'daylight',
  wardContext: 'ACTIVE_CARE',
  wardContextLabel: getWardContextLabel('ACTIVE_CARE'),
  source: 'system',
  ambientLux: null,
  isSleepDisturbance: false,
  disturbanceLux: null,
  colors: getClinicalPalette('daylight'),
  shadows: getShadows('daylight'),
  setAmbientLux: () => {},
  setModeOverride: () => {},
  setWardContext: () => {},
  dismissSleepDisturbance: () => {},
};

const WardThemeContext = createContext<WardThemeContextValue | null>(null);

interface WardThemeInternalState {
  manualMode: ClinicalThemeMode | null;
  ambientLux: number | null;
  sensorMode: ClinicalThemeMode;
  sleepDisturbance: boolean;
  disturbanceLux: number | null;
}

type WardThemeAction =
  | { type: 'SET_AMBIENT_LUX'; lux: number | null }
  | { type: 'SET_MODE_OVERRIDE'; next: ClinicalThemeMode | 'auto' }
  | { type: 'DISMISS_SLEEP_DISTURBANCE' };

function wardThemeReducer(
  state: WardThemeInternalState,
  action: WardThemeAction
): WardThemeInternalState {
  switch (action.type) {
    case 'SET_AMBIENT_LUX': {
      const { lux } = action;
      if (lux == null || !Number.isFinite(lux) || lux < 0) {
        return {
          ...state,
          ambientLux: lux,
        };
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
      const shouldClearDisturbance = action.next === 'daylight';
      return {
        ...state,
        manualMode,
        sleepDisturbance: shouldClearDisturbance ? false : state.sleepDisturbance,
        disturbanceLux: shouldClearDisturbance ? null : state.disturbanceLux,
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

export interface WardThemeProviderProps {
  children: React.ReactNode;
  /** Optional initial mode override (useful for tests or dedicated workstation displays) */
  initialMode?: ClinicalThemeMode | 'auto';
  /** Optional initial ward context override (`ACTIVE_CARE` | `PATIENT_REST_SLEEP` | `auto`) */
  initialContext?: WardContext | 'auto';
  /** Optional initial ambient lux reading */
  initialLux?: number | null;
}

export function WardThemeProvider({
  children,
  initialMode = 'auto',
  initialContext = 'auto',
  initialLux = null,
}: WardThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [state, dispatch] = useReducer(
    wardThemeReducer,
    undefined,
    (): WardThemeInternalState => {
      const resolvedManualMode: ClinicalThemeMode | null =
        initialMode !== 'auto'
          ? initialMode
          : initialContext !== 'auto'
            ? resolveThemeFromWardContext(initialContext)
            : null;
      const defaultSystemMode: ClinicalThemeMode =
        systemScheme === 'dark' ? 'nightRest' : 'daylight';
      const initialDisturbance = isSleepLightDisturbance(
        initialLux,
        resolvedManualMode === 'nightRest'
      );

      return {
        manualMode: resolvedManualMode,
        ambientLux: initialLux,
        sensorMode: resolveThemeModeFromLux(initialLux, defaultSystemMode),
        sleepDisturbance: initialDisturbance,
        disturbanceLux: initialDisturbance ? initialLux : null,
      };
    }
  );

  const setAmbientLux = useCallback((lux: number | null) => {
    dispatch({ type: 'SET_AMBIENT_LUX', lux });
  }, []);

  const setModeOverride = useCallback((next: ClinicalThemeMode | 'auto') => {
    dispatch({ type: 'SET_MODE_OVERRIDE', next });
  }, []);

  const setWardContext = useCallback((context: WardContext | 'auto') => {
    dispatch({
      type: 'SET_MODE_OVERRIDE',
      next: context === 'auto' ? 'auto' : resolveThemeFromWardContext(context),
    });
  }, []);

  const dismissSleepDisturbance = useCallback(() => {
    dispatch({ type: 'DISMISS_SLEEP_DISTURBANCE' });
  }, []);

  const { mode, source } = useMemo<{
    mode: ClinicalThemeMode;
    source: ThemeModeSource;
  }>(() => {
    if (state.manualMode) {
      return { mode: state.manualMode, source: 'manual' };
    }
    if (
      state.ambientLux != null &&
      Number.isFinite(state.ambientLux) &&
      state.ambientLux >= 0
    ) {
      return { mode: state.sensorMode, source: 'sensor' };
    }
    return {
      mode: systemScheme === 'dark' ? 'nightRest' : 'daylight',
      source: 'system',
    };
  }, [state.manualMode, state.ambientLux, state.sensorMode, systemScheme]);

  const wardContext = resolveWardContextFromTheme(mode);
  const wardContextLabel = getWardContextLabel(wardContext);

  const palette = useMemo(() => getClinicalPalette(mode), [mode]);

  // Synchronize HTML data-theme attribute, color-scheme, and canvas background on Web
  // so CSS variables and smooth circadian transitions in src/global.css match React state.
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const root = document.documentElement;
      root.dataset.clinicalTheme = mode;
      root.dataset.wardContext = wardContext;
      root.classList.toggle('dark', mode === 'nightRest');
      root.style.colorScheme = mode === 'nightRest' ? 'dark' : 'light';
      root.style.backgroundColor = palette.canvas;
      if (document.body) {
        document.body.style.backgroundColor = palette.canvas;
        document.body.style.color = palette.textPrimary;
      }
    }
  }, [mode, wardContext, palette]);

  const value = useMemo<WardThemeContextValue>(
    () => ({
      mode,
      activeTheme: mode,
      wardContext,
      wardContextLabel,
      source,
      ambientLux: state.ambientLux,
      isSleepDisturbance: state.sleepDisturbance,
      disturbanceLux: state.disturbanceLux,
      colors: palette,
      shadows: getShadows(mode),
      setAmbientLux,
      setModeOverride,
      setWardContext,
      dismissSleepDisturbance,
    }),
    [
      mode,
      wardContext,
      wardContextLabel,
      source,
      state.ambientLux,
      state.sleepDisturbance,
      state.disturbanceLux,
      palette,
      setAmbientLux,
      setModeOverride,
      setWardContext,
      dismissSleepDisturbance,
    ]
  );

  return (
    <WardThemeContext.Provider value={value}>
      {children}
    </WardThemeContext.Provider>
  );
}

/**
 * Returns the active `WardThemeContextValue` or `null` when invoked outside a
 * `<WardThemeProvider>`. Used by sensor hooks to sync cleanly with a mounted provider.
 */
export function useOptionalWardTheme(): WardThemeContextValue | null {
  return useContext(WardThemeContext);
}

export function useWardTheme(): WardThemeContextValue {
  return useContext(WardThemeContext) ?? DEFAULT_FALLBACK_CONTEXT;
}

export type ClinicalThemeContextValue = WardThemeContextValue;
export type ClinicalThemeProviderProps = WardThemeProviderProps;
export const ClinicalThemeProvider = WardThemeProvider;
export const useClinicalTheme = useWardTheme;
