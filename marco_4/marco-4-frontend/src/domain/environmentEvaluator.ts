import type { FieldValue, Reading } from '@/api/types';

import {
  deduplicateBySeqId,
  parseBinaryActuatorState,
  parseNumericValue,
  parseTimestampMs,
  roundToTwoDecimals,
  type ActuatorActivationSource,
  type ActuatorState,
  type ClinicalAlert,
  type IdentifiableSample,
  type TelemetryStatus,
} from './types';
import {
  evaluateNursingCallPanel,
  type SpO2WindowEvaluation,
} from './vitalsEvaluator';

export const CO2_THRESHOLDS = {
  normalMax: 800,
  warningMax: 1000,
  minValid: 0,
  windowMs: 5 * 60_000,
  defaultStaleAfterMs: 10 * 60_000,
} as const;

export const TEMPERATURE_THRESHOLDS = {
  normalMin: 20,
  normalMax: 24,
  warningLowMin: 18,
  warningHighMax: 27,
  coolingActivationC: 24,
} as const;

export const HUMIDITY_THRESHOLDS = {
  normalMin: 40,
  normalMax: 60,
  warningLowMin: 30,
  warningHighMax: 70,
  humidifierActivationPct: 40,
  minValid: 0,
  maxValid: 100,
} as const;

export const GAS_INDEX_THRESHOLDS = {
  normalMax: 200,
  warningMax: 400,
  minValid: 0,
} as const;

export interface EnvironmentSample extends IdentifiableSample {
  co2?: FieldValue;
  temperature?: FieldValue;
  humidity?: FieldValue;
  gasIndex?: FieldValue;
  odorIndex?: FieldValue;
  timestamp?: string | number | null;
  created_at?: string | null;
  /** Compatible with backend Reading from Channel 3499366 (field1=Temp, field2=Humidity, field3=Gas/Odor) */
  fields?: Reading['fields'];
}

export interface ActuatorTelemetrySample extends IdentifiableSample {
  airConditioner?: FieldValue;
  humidifier?: FieldValue;
  ventilation?: FieldValue;
  timestamp?: string | number | null;
  created_at?: string | null;
  /** Compatible with backend Reading from Channel 3540202 (field1=AC, field2=Humidifier, field3=Ventilation) */
  fields?: Reading['fields'];
}

export interface CO2EvaluationOptions {
  /** Sliding-window duration in milliseconds (default: 300_000 ms / 5 min) */
  windowMs?: number;
  /** Current clock in epoch milliseconds for watermark staleness checks */
  nowMs?: number;
  /** Event-time watermark tolerance in milliseconds (default: 600_000 ms / 10 min) */
  staleAfterMs?: number;
}

export interface CO2WindowEvaluation {
  status: TelemetryStatus;
  latestCo2: number | null;
  windowAverage: number | null;
  sampleCount: number;
  windowSampleCount: number;
  duplicateCount: number;
  latestTimestampMs: number | null;
  isStale: boolean;
  exhaustTriggered: boolean;
  hygieneAlertActive: boolean;
}

export interface ScalarMetricEvaluation {
  value: number | null;
  status: TelemetryStatus;
}

export interface EnvironmentEvaluation {
  co2: CO2WindowEvaluation;
  temperature: ScalarMetricEvaluation;
  humidity: ScalarMetricEvaluation;
  gasIndex: ScalarMetricEvaluation;
  alerts: ClinicalAlert[];
}

export interface RoomActuatorsEvaluation {
  airConditioner: ActuatorState;
  humidifier: ActuatorState;
  nursingCallPanel: ActuatorState;
}

function extractCo2Value(sample: EnvironmentSample): number | null {
  const raw = sample.co2 ?? sample.fields?.co2 ?? sample.fields?.CO2;
  const parsed = parseNumericValue(raw);
  if (parsed === null || parsed < CO2_THRESHOLDS.minValid) {
    return null;
  }
  return parsed;
}

function extractTemperatureValue(sample: EnvironmentSample): number | null {
  const raw =
    sample.temperature ?? sample.fields?.temperature ?? sample.fields?.field1;
  return parseNumericValue(raw);
}

function extractHumidityValue(sample: EnvironmentSample): number | null {
  const raw =
    sample.humidity ?? sample.fields?.humidity ?? sample.fields?.field2;
  const parsed = parseNumericValue(raw);
  if (
    parsed === null ||
    parsed < HUMIDITY_THRESHOLDS.minValid ||
    parsed > HUMIDITY_THRESHOLDS.maxValid
  ) {
    return null;
  }
  return parsed;
}

function extractGasIndexValue(sample: EnvironmentSample): number | null {
  const raw =
    sample.gasIndex ??
    sample.odorIndex ??
    sample.fields?.gasIndex ??
    sample.fields?.gas_index ??
    sample.fields?.field3;
  const parsed = parseNumericValue(raw);
  if (parsed === null || parsed < GAS_INDEX_THRESHOLDS.minValid) {
    return null;
  }
  return parsed;
}

function extractSampleTimestampMs(sample: {
  timestamp?: string | number | null;
  created_at?: string | null;
}): number | null {
  return parseTimestampMs(sample.timestamp ?? sample.created_at);
}

/**
 * Classifies a single CO2 (ppm) reading:
 * - Normal: <= 800 ppm
 * - Warning: > 800 ppm and <= 1000 ppm (801–1000 ppm)
 * - Critical: > 1000 ppm
 * - Stale: null, undefined, NaN, or < 0
 */
export function classifyCO2(co2Ppm: FieldValue | unknown): TelemetryStatus {
  const value = parseNumericValue(co2Ppm);
  if (value === null || value < CO2_THRESHOLDS.minValid) {
    return 'stale';
  }
  if (value <= CO2_THRESHOLDS.normalMax) {
    return 'normal';
  }
  if (value <= CO2_THRESHOLDS.warningMax) {
    return 'warning';
  }
  return 'critical';
}

/**
 * Classifies ward room temperature (°C):
 * - Normal: 20 – 24 °C
 * - Warning: 18 – 19.99 °C or 24.01 – 27 °C
 * - Critical: < 18 °C or > 27 °C
 */
export function classifyTemperature(tempC: FieldValue | unknown): TelemetryStatus {
  const value = parseNumericValue(tempC);
  if (value === null) {
    return 'stale';
  }
  if (
    value >= TEMPERATURE_THRESHOLDS.normalMin &&
    value <= TEMPERATURE_THRESHOLDS.normalMax
  ) {
    return 'normal';
  }
  if (
    value >= TEMPERATURE_THRESHOLDS.warningLowMin &&
    value <= TEMPERATURE_THRESHOLDS.warningHighMax
  ) {
    return 'warning';
  }
  return 'critical';
}

/**
 * Classifies ward room relative humidity (%):
 * - Normal: 40 – 60%
 * - Warning: 30 – 39.99% or 60.01 – 70%
 * - Critical: < 30% or > 70%
 */
export function classifyHumidity(humidityPct: FieldValue | unknown): TelemetryStatus {
  const value = parseNumericValue(humidityPct);
  if (
    value === null ||
    value < HUMIDITY_THRESHOLDS.minValid ||
    value > HUMIDITY_THRESHOLDS.maxValid
  ) {
    return 'stale';
  }
  if (
    value >= HUMIDITY_THRESHOLDS.normalMin &&
    value <= HUMIDITY_THRESHOLDS.normalMax
  ) {
    return 'normal';
  }
  if (
    value >= HUMIDITY_THRESHOLDS.warningLowMin &&
    value <= HUMIDITY_THRESHOLDS.warningHighMax
  ) {
    return 'warning';
  }
  return 'critical';
}

/**
 * Classifies flammable gas / odor index (PPM, Channel 3499366 field3):
 * - Normal: <= 200 PPM
 * - Warning: > 200 and <= 400 PPM
 * - Critical: > 400 PPM
 */
export function classifyGasIndex(gasPpm: FieldValue | unknown): TelemetryStatus {
  const value = parseNumericValue(gasPpm);
  if (value === null || value < GAS_INDEX_THRESHOLDS.minValid) {
    return 'stale';
  }
  if (value <= GAS_INDEX_THRESHOLDS.normalMax) {
    return 'normal';
  }
  if (value <= GAS_INDEX_THRESHOLDS.warningMax) {
    return 'warning';
  }
  return 'critical';
}

/**
 * Evaluates a stream of CO2 readings using a 5-minute event-time sliding window.
 * Deduplicates by seq_id/entry_id and triggers AC Exhaust + Hygiene alert when avg > 1000 ppm.
 */
export function evaluateCO2Window(
  readings: readonly EnvironmentSample[],
  options: CO2EvaluationOptions = {}
): CO2WindowEvaluation {
  const windowMs = options.windowMs ?? CO2_THRESHOLDS.windowMs;
  const staleAfterMs = options.staleAfterMs ?? CO2_THRESHOLDS.defaultStaleAfterMs;

  if (!readings || readings.length === 0) {
    return {
      status: 'stale',
      latestCo2: null,
      windowAverage: null,
      sampleCount: 0,
      windowSampleCount: 0,
      duplicateCount: 0,
      latestTimestampMs: null,
      isStale: true,
      exhaustTriggered: false,
      hygieneAlertActive: false,
    };
  }

  const { items, duplicateCount } = deduplicateBySeqId(readings);

  const validSamples: { value: number; timestampMs: number | null; order: number }[] = [];
  items.forEach((sample, index) => {
    const value = extractCo2Value(sample);
    if (value !== null) {
      validSamples.push({
        value,
        timestampMs: extractSampleTimestampMs(sample),
        order: index,
      });
    }
  });

  if (validSamples.length === 0) {
    return {
      status: 'stale',
      latestCo2: null,
      windowAverage: null,
      sampleCount: 0,
      windowSampleCount: 0,
      duplicateCount,
      latestTimestampMs: null,
      isStale: true,
      exhaustTriggered: false,
      hygieneAlertActive: false,
    };
  }

  const timestamped = validSamples.filter(
    (entry): entry is { value: number; timestampMs: number; order: number } =>
      entry.timestampMs !== null
  );

  let latestEntry = validSamples[validSamples.length - 1];
  let windowEntries = validSamples;
  let latestTimestampMs: number | null = null;

  if (timestamped.length > 0) {
    timestamped.sort((a, b) => a.timestampMs - b.timestampMs || a.order - b.order);
    const latestTimestamped = timestamped[timestamped.length - 1];
    const windowEndMs = latestTimestamped.timestampMs;
    const windowStartMs = windowEndMs - windowMs;
    latestEntry = latestTimestamped;
    latestTimestampMs = windowEndMs;
    windowEntries = timestamped.filter(
      (entry) => entry.timestampMs >= windowStartMs && entry.timestampMs <= windowEndMs
    );
  }

  const rawAverage =
    windowEntries.reduce((sum, entry) => sum + entry.value, 0) / windowEntries.length;

  // Classify on unrounded average so 1000.01 ppm remains strictly Critical (> 1000 ppm)
  const status = classifyCO2(rawAverage);
  const windowAverage = roundToTwoDecimals(rawAverage);
  const isStale =
    options.nowMs !== undefined &&
    latestTimestampMs !== null &&
    options.nowMs - latestTimestampMs > staleAfterMs;
  const isCritical = status === 'critical';

  return {
    status,
    latestCo2: latestEntry.value,
    windowAverage,
    sampleCount: validSamples.length,
    windowSampleCount: windowEntries.length,
    duplicateCount,
    latestTimestampMs,
    isStale,
    exhaustTriggered: isCritical,
    hygieneAlertActive: isCritical,
  };
}

function getLatestMetricValue(
  samples: readonly EnvironmentSample[],
  extractor: (sample: EnvironmentSample) => number | null
): number | null {
  let latestValue: number | null = null;
  let latestTs: number | null = null;

  for (const sample of samples) {
    const value = extractor(sample);
    if (value === null) {
      continue;
    }
    const ts = extractSampleTimestampMs(sample);
    if (ts === null || latestTs === null || ts >= latestTs) {
      latestValue = value;
      if (ts !== null) {
        latestTs = ts;
      }
    }
  }

  return latestValue;
}

/**
 * Evaluates all room climate and air quality metrics for quarto-204
 * (CO2 5-minute sliding window, Temperature, Humidity, Gas/Odor Index)
 * and produces active hygiene/climate alerts.
 */
export function evaluateEnvironment(
  readings: readonly EnvironmentSample[],
  options: CO2EvaluationOptions = {}
): EnvironmentEvaluation {
  const safeReadings = readings ?? [];
  const co2 = evaluateCO2Window(safeReadings, options);
  const { items } = deduplicateBySeqId(safeReadings);

  const tempVal = getLatestMetricValue(items, extractTemperatureValue);
  const humidityVal = getLatestMetricValue(items, extractHumidityValue);
  const gasVal = getLatestMetricValue(items, extractGasIndexValue);

  const temperature: ScalarMetricEvaluation = {
    value: tempVal,
    status: classifyTemperature(tempVal),
  };
  const humidity: ScalarMetricEvaluation = {
    value: humidityVal,
    status: classifyHumidity(humidityVal),
  };
  const gasIndex: ScalarMetricEvaluation = {
    value: gasVal,
    status: classifyGasIndex(gasVal),
  };

  const alerts: ClinicalAlert[] = [];
  const latestIso =
    co2.latestTimestampMs !== null ? new Date(co2.latestTimestampMs).toISOString() : null;

  if (co2.exhaustTriggered && co2.windowAverage !== null) {
    alerts.push({
      id: 'alert-co2-critical',
      code: 'aumentar_exaustao',
      severity: 'critical',
      targetActuator: 'ar_condicionado_quarto',
      title: 'Alerta de Higiene e Ventilação — CO2 Crítico',
      description: `Média deslizante de CO2 (5 min) em ${co2.windowAverage} ppm (> 1000 ppm) no quarto-204.`,
      timestamp: latestIso,
    });
  } else if (co2.status === 'warning' && co2.windowAverage !== null) {
    alerts.push({
      id: 'alert-co2-warning',
      code: 'atencao_co2',
      severity: 'warning',
      targetActuator: 'ar_condicionado_quarto',
      title: 'Atenção — Qualidade do Ar em Elevação',
      description: `Média deslizante de CO2 (5 min) em ${co2.windowAverage} ppm (faixa de alerta 801–1000 ppm).`,
      timestamp: latestIso,
    });
  }

  if (gasIndex.status === 'critical' && gasIndex.value !== null) {
    alerts.push({
      id: 'alert-gas-critical',
      code: 'alerta_odor_gas',
      severity: 'critical',
      targetActuator: 'ar_condicionado_quarto',
      title: 'Alerta de Salubridade — Gás / Odor Elevado',
      description: `Índice de gás/odor em ${gasIndex.value} PPM no quarto-204.`,
      timestamp: latestIso,
    });
  }

  return {
    co2,
    temperature,
    humidity,
    gasIndex,
    alerts,
  };
}

function resolveSource(
  ruleActive: boolean,
  telemetryActive: boolean | null,
  hasAnyInput: boolean
): ActuatorActivationSource {
  if (!hasAnyInput) {
    return 'stale';
  }
  if (ruleActive && telemetryActive === true) {
    return 'rule+telemetry';
  }
  if (ruleActive) {
    return 'rule';
  }
  if (telemetryActive === true) {
    return 'telemetry';
  }
  return 'standby';
}

/**
 * Computes the operational state of Air Conditioning / Exhaust (ar_condicionado_quarto).
 * Activates on CO2 5-min avg > 1000 ppm, temperature > 24 °C, or backend actuator telemetry (field1/field3 = 1).
 */
export function evaluateAirConditionerActuator(
  environment: EnvironmentEvaluation,
  actuatorTelemetry?: ActuatorTelemetrySample | null
): ActuatorState {
  const acTelemetry = parseBinaryActuatorState(
    actuatorTelemetry?.airConditioner ?? actuatorTelemetry?.fields?.field1
  );
  const ventTelemetry = parseBinaryActuatorState(
    actuatorTelemetry?.ventilation ?? actuatorTelemetry?.fields?.field3
  );
  const telemetryActive =
    acTelemetry === true || ventTelemetry === true
      ? true
      : acTelemetry === false || ventTelemetry === false
        ? false
        : null;

  const co2Critical = environment.co2.exhaustTriggered;
  const tempWarm =
    environment.temperature.value !== null &&
    environment.temperature.value > TEMPERATURE_THRESHOLDS.coolingActivationC;
  const ruleActive = co2Critical || tempWarm;

  const hasAnyInput =
    environment.co2.windowAverage !== null ||
    environment.temperature.value !== null ||
    telemetryActive !== null;

  const source = resolveSource(ruleActive, telemetryActive, hasAnyInput);

  if (!hasAnyInput) {
    return {
      id: 'ar_condicionado_quarto',
      label: 'Ar-condicionado / Exaustão',
      active: false,
      status: 'stale',
      command: 'desligado',
      source: 'stale',
      reason: 'Sem telemetria ambiental ou do atuador disponível.',
    };
  }

  if (co2Critical) {
    return {
      id: 'ar_condicionado_quarto',
      label: 'Ar-condicionado / Exaustão',
      active: true,
      status: 'actuatorActive',
      command: 'aumentar_exaustao',
      source,
      reason: `Exaustão acionada: média CO2 (5 min) em ${environment.co2.windowAverage} ppm (> 1000 ppm).`,
    };
  }

  if (tempWarm) {
    return {
      id: 'ar_condicionado_quarto',
      label: 'Ar-condicionado / Exaustão',
      active: true,
      status: 'actuatorActive',
      command: 'resfriar',
      source,
      reason: `Climatização ativa: temperatura em ${environment.temperature.value} °C (> 24 °C).`,
    };
  }

  if (telemetryActive === true) {
    return {
      id: 'ar_condicionado_quarto',
      label: 'Ar-condicionado / Exaustão',
      active: true,
      status: 'actuatorActive',
      command: 'ligado',
      source,
      reason: 'Atuador reportado como ligado pelo controlador do quarto.',
    };
  }

  return {
    id: 'ar_condicionado_quarto',
    label: 'Ar-condicionado / Exaustão',
    active: false,
    status: 'normal',
    command: 'desligado',
    source: 'standby',
    reason: 'Em espera — CO2 e temperatura dentro dos limites.',
  };
}

/**
 * Computes the operational state of the Ward Humidifier (umidificador_quarto).
 * Activates on humidity < 40%, CO2 5-min avg > 1000 ppm (climate renewal), or backend telemetry (field2 = 1).
 */
export function evaluateHumidifierActuator(
  environment: EnvironmentEvaluation,
  actuatorTelemetry?: ActuatorTelemetrySample | null
): ActuatorState {
  const telemetryActive = parseBinaryActuatorState(
    actuatorTelemetry?.humidifier ?? actuatorTelemetry?.fields?.field2
  );

  const lowHumidity =
    environment.humidity.value !== null &&
    environment.humidity.value < HUMIDITY_THRESHOLDS.humidifierActivationPct;
  const co2Critical = environment.co2.exhaustTriggered;
  const ruleActive = lowHumidity || co2Critical;

  const hasAnyInput =
    environment.humidity.value !== null ||
    environment.co2.windowAverage !== null ||
    telemetryActive !== null;

  const source = resolveSource(ruleActive, telemetryActive, hasAnyInput);

  if (!hasAnyInput) {
    return {
      id: 'umidificador_quarto',
      label: 'Umidificador',
      active: false,
      status: 'stale',
      command: 'desligado',
      source: 'stale',
      reason: 'Sem telemetria de umidade ou do atuador disponível.',
    };
  }

  if (lowHumidity) {
    return {
      id: 'umidificador_quarto',
      label: 'Umidificador',
      active: true,
      status: 'actuatorActive',
      command: 'umidificar',
      source,
      reason: `Umidificação ativa: umidade relativa em ${environment.humidity.value}% (< 40%).`,
    };
  }

  if (co2Critical) {
    return {
      id: 'umidificador_quarto',
      label: 'Umidificador',
      active: true,
      status: 'actuatorActive',
      command: 'umidificar',
      source,
      reason: `Umidificação compensatória ativa com exaustão de CO2 (${environment.co2.windowAverage} ppm).`,
    };
  }

  if (telemetryActive === true) {
    return {
      id: 'umidificador_quarto',
      label: 'Umidificador',
      active: true,
      status: 'actuatorActive',
      command: 'ligado',
      source,
      reason: 'Umidificador reportado como ligado pelo controlador do quarto.',
    };
  }

  return {
    id: 'umidificador_quarto',
    label: 'Umidificador',
    active: false,
    status: 'normal',
    command: 'desligado',
    source: 'standby',
    reason: 'Em espera — umidade relativa em faixa confortável.',
  };
}

/**
 * Computes unified actuator states for Air Conditioning, Humidifier,
 * and Nursing Emergency Call Panel across quarto-204 & paciente-leito-A.
 */
export function evaluateRoomActuators(params: {
  environment: EnvironmentEvaluation;
  spo2?: SpO2WindowEvaluation;
  actuatorTelemetry?: ActuatorTelemetrySample | null;
}): RoomActuatorsEvaluation {
  const defaultSpO2: SpO2WindowEvaluation = {
    status: 'stale',
    latestSpo2: null,
    windowAverage: null,
    sampleCount: 0,
    windowSampleCount: 0,
    duplicateCount: 0,
    latestTimestampMs: null,
    isStale: true,
    nursingEmergencyTriggered: false,
  };

  return {
    airConditioner: evaluateAirConditionerActuator(
      params.environment,
      params.actuatorTelemetry
    ),
    humidifier: evaluateHumidifierActuator(
      params.environment,
      params.actuatorTelemetry
    ),
    nursingCallPanel: evaluateNursingCallPanel(params.spo2 ?? defaultSpO2),
  };
}
