import type { FieldValue, Reading } from '@/api/types';

import { extractEventTimeMs } from './streamQuality';
import {
  CLINICAL_ENVIRONMENT_THRESHOLDS,
  ESP32_ACTUATOR_THRESHOLDS,
  ESP32_SENSOR_LIMITS,
} from './thresholds';
import {
  deduplicateBySeqId,
  parseBinaryActuatorState,
  parseNumericValue,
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

/** Canonical simulated CO2 clinical thresholds sourced from `src/domain/thresholds.ts` */
export const CO2_THRESHOLDS = CLINICAL_ENVIRONMENT_THRESHOLDS.co2;

/**
 * Canonical temperature thresholds sourced from `src/domain/thresholds.ts`:
 * - Clinical ward comfort severity bands: 20–24 °C normal, 18–27 °C warning
 * - Physical ESP32 AC default activation: > 28.0 °C (configurable 16.0–32.0 °C)
 * - DHT22 physical validity: -40.0..80.0 °C
 */
export const TEMPERATURE_THRESHOLDS = {
  ...CLINICAL_ENVIRONMENT_THRESHOLDS.temperature,
  coolingActivationC: ESP32_ACTUATOR_THRESHOLDS.acDefaultThresholdC,
} as const;

/**
 * Canonical relative humidity thresholds sourced from `src/domain/thresholds.ts`:
 * - Clinical ward comfort severity bands: 40–60% normal, 30–70% warning
 * - Physical ESP32 Humidifier activation: < 40.0%
 * - DHT22 physical validity: 0.0..100.0%
 */
export const HUMIDITY_THRESHOLDS = {
  ...CLINICAL_ENVIRONMENT_THRESHOLDS.humidity,
  humidifierActivationPct: ESP32_ACTUATOR_THRESHOLDS.humidifierActivationBelowPct,
} as const;

/**
 * Canonical flammable gas (MQ-2, Canal 3499366 field3) thresholds sourced from `src/domain/thresholds.ts`:
 * - Clinical severity bands: <= 400 PPM normal, 400.01–2000 PPM warning, > 2000 PPM critical
 * - Physical ESP32 Ventilation activation: > 2000.0 PPM
 * - MQ-2 physical validity: 0.1..100000.0 PPM
 */
export const GAS_INDEX_THRESHOLDS = {
  ...CLINICAL_ENVIRONMENT_THRESHOLDS.gasPpm,
  ventilationActivationPpm: ESP32_ACTUATOR_THRESHOLDS.ventilationGasActivationAbovePpm,
} as const;

export interface EnvironmentSample extends IdentifiableSample {
  co2?: FieldValue;
  co2Ppm?: FieldValue;
  temperature?: FieldValue;
  humidity?: FieldValue;
  gasIndex?: FieldValue;
  odorIndex?: FieldValue;
  tempoEvento?: string | number | null;
  timestamp?: string | number | null;
  created_at?: string | null;
  /** Compatible with backend Reading from Channel 3499366 (field1=Temp, field2=Humidity, field3=Gas PPM) */
  fields?: Reading['fields'];
}

export interface ActuatorTelemetrySample extends IdentifiableSample {
  airConditioner?: FieldValue;
  humidifier?: FieldValue;
  ventilation?: FieldValue;
  acThresholdC?: FieldValue;
  tempoEvento?: string | number | null;
  timestamp?: string | number | null;
  created_at?: string | null;
  /** Compatible with backend Reading from Channel 3540202 (field1=AC, field2=Humidifier, field3=Ventilation, field4=AC limit) */
  fields?: Reading['fields'];
}

export interface AirConditionerEvaluationOptions {
  /** Override active ESP32 AC temperature limit (°C); defaults to telemetry field4 (if in 16–32 °C) or 28.0 °C */
  acThresholdC?: number;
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
  ventilation: ActuatorState;
  /** Local app-calculated CO2 exhaust recommendation (simulated CO2 > 1000 ppm, NOT confirmed by ESP32) */
  co2ExhaustRecommendation: ActuatorState;
  /** Local app-calculated Nursing Emergency Call Panel alert (simulated SpO2 < 90%, NOT confirmed by ESP32) */
  nursingCallPanel: ActuatorState;
}

function extractCo2Value(sample: EnvironmentSample): number | null {
  const raw = sample.co2 ?? sample.co2Ppm ?? sample.fields?.co2 ?? sample.fields?.CO2;
  const parsed = parseNumericValue(raw);
  if (parsed === null || parsed < CO2_THRESHOLDS.minValid) {
    return null;
  }
  return parsed;
}

function extractTemperatureValue(sample: EnvironmentSample): number | null {
  const raw =
    sample.temperature ?? sample.fields?.temperature ?? sample.fields?.field1;
  const parsed = parseNumericValue(raw);
  if (
    parsed === null ||
    parsed < ESP32_SENSOR_LIMITS.temperatureC.min ||
    parsed > ESP32_SENSOR_LIMITS.temperatureC.max
  ) {
    return null;
  }
  return parsed;
}

function extractHumidityValue(sample: EnvironmentSample): number | null {
  const raw =
    sample.humidity ?? sample.fields?.humidity ?? sample.fields?.field2;
  const parsed = parseNumericValue(raw);
  if (
    parsed === null ||
    parsed < ESP32_SENSOR_LIMITS.humidityPct.min ||
    parsed > ESP32_SENSOR_LIMITS.humidityPct.max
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
  if (
    parsed === null ||
    parsed < ESP32_SENSOR_LIMITS.gasPpm.min ||
    parsed > ESP32_SENSOR_LIMITS.gasPpm.max
  ) {
    return null;
  }
  return parsed;
}

function extractSampleTimestampMs(sample: {
  tempoEvento?: string | number | null;
  timestamp?: string | number | null;
  created_at?: string | null;
}): number | null {
  return extractEventTimeMs(sample);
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
 * Classifies ward room temperature (°C) using clinical comfort bands:
 * - Normal: 20 – 24 °C
 * - Warning: 18 – 19.99 °C or 24.01 – 27 °C
 * - Critical: < 18 °C or > 27 °C
 * - Stale: null, undefined, NaN, or outside DHT22 physical limits [-40.0, 80.0] °C
 */
export function classifyTemperature(tempC: FieldValue | unknown): TelemetryStatus {
  const value = parseNumericValue(tempC);
  if (
    value === null ||
    value < TEMPERATURE_THRESHOLDS.minValid ||
    value > TEMPERATURE_THRESHOLDS.maxValid
  ) {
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
 * - Stale: null, undefined, NaN, or outside DHT22 physical limits [0.0, 100.0]%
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
 * Classifies MQ-2 flammable gas reading (PPM, Channel 3499366 field3):
 * - Normal: 0.1 – 400 PPM
 * - Warning: > 400 and <= 2000 PPM
 * - Critical: > 2000 PPM (aligned with ESP32_Atuadores ventilation relay trigger)
 * - Stale: null, undefined, NaN, or outside MQ-2 physical limits [0.1, 100000.0] PPM
 */
export function classifyGasIndex(gasPpm: FieldValue | unknown): TelemetryStatus {
  const value = parseNumericValue(gasPpm);
  if (
    value === null ||
    value < GAS_INDEX_THRESHOLDS.minValid ||
    value > GAS_INDEX_THRESHOLDS.maxValid
  ) {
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

function resolveActiveAcThresholdC(
  actuatorTelemetry?: ActuatorTelemetrySample | null,
  options?: AirConditionerEvaluationOptions
): number {
  const explicit = options?.acThresholdC;
  if (
    explicit !== undefined &&
    Number.isFinite(explicit) &&
    explicit >= ESP32_ACTUATOR_THRESHOLDS.acDeviceMinC &&
    explicit <= ESP32_ACTUATOR_THRESHOLDS.acDeviceMaxC
  ) {
    return explicit;
  }

  const telemetryLimit = parseNumericValue(
    actuatorTelemetry?.acThresholdC ?? actuatorTelemetry?.fields?.field4
  );
  if (
    telemetryLimit !== null &&
    telemetryLimit >= ESP32_ACTUATOR_THRESHOLDS.acDeviceMinC &&
    telemetryLimit <= ESP32_ACTUATOR_THRESHOLDS.acDeviceMaxC
  ) {
    return telemetryLimit;
  }

  return ESP32_ACTUATOR_THRESHOLDS.acDefaultThresholdC;
}

/**
 * Evaluates the physical Air Conditioning relay (ar_condicionado_quarto, Canal 3540202 field1)
 * aligned with `ESP32_Atuadores`: temperature > active ESP32 AC limit (default 28.0 °C,
 * configurable 16.0–32.0 °C via field4/options), or backend actuator telemetry (field1 = 1).
 * Simulated app CO2 rules are intentionally excluded and evaluated separately in
 * `evaluateCo2ExhaustAction`.
 */
export function evaluateAirConditionerActuator(
  environment: EnvironmentEvaluation,
  actuatorTelemetry?: ActuatorTelemetrySample | null,
  options?: AirConditionerEvaluationOptions
): ActuatorState {
  const acThresholdC = resolveActiveAcThresholdC(actuatorTelemetry, options);
  const acTelemetry = parseBinaryActuatorState(
    actuatorTelemetry?.airConditioner ?? actuatorTelemetry?.fields?.field1
  );
  const telemetryActive = acTelemetry;

  const tempWarm =
    environment.temperature.value !== null &&
    environment.temperature.value > acThresholdC;
  const ruleActive = tempWarm;

  const hasAnyInput =
    environment.temperature.value !== null || telemetryActive !== null;

  const source = resolveSource(ruleActive, telemetryActive, hasAnyInput);

  if (!hasAnyInput) {
    return {
      id: 'ar_condicionado_quarto',
      label: 'Ar-condicionado',
      active: false,
      status: 'stale',
      command: 'desligado',
      source: 'stale',
      reason: 'Sem telemetria de temperatura ou do atuador disponível.',
    };
  }

  if (tempWarm) {
    return {
      id: 'ar_condicionado_quarto',
      label: 'Ar-condicionado',
      active: true,
      status: 'actuatorActive',
      command: 'resfriar',
      source,
      reason: `Climatização ativa: temperatura em ${environment.temperature.value} °C (> ${acThresholdC} °C).`,
    };
  }

  if (telemetryActive === true) {
    return {
      id: 'ar_condicionado_quarto',
      label: 'Ar-condicionado',
      active: true,
      status: 'actuatorActive',
      command: 'ligado',
      source,
      reason: 'Atuador reportado como ligado pelo controlador do quarto.',
    };
  }

  return {
    id: 'ar_condicionado_quarto',
    label: 'Ar-condicionado',
    active: false,
    status: 'normal',
    command: 'desligado',
    source: 'standby',
    reason: 'Em espera — temperatura dentro do limite operacional.',
  };
}

/**
 * Evaluates the physical Ward Humidifier relay (umidificador_quarto, Canal 3540202 field2)
 * aligned with `ESP32_Atuadores`: humidity < 40.0% or backend telemetry (field2 = 1).
 * Simulated app CO2 rules are intentionally excluded from physical ESP32 relays.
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
  const ruleActive = lowHumidity;

  const hasAnyInput =
    environment.humidity.value !== null || telemetryActive !== null;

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
 * Evaluates the local app-calculated CO2 exhaustion recommendation (`aumentar_exaustao`)
 * based strictly on the simulated CO2 5-minute sliding window (> 1000 ppm).
 * This is a local app advisory and is NOT confirmed by physical ESP32 relays.
 */
export function evaluateCo2ExhaustAction(
  environment: EnvironmentEvaluation
): ActuatorState {
  if (environment.co2.windowAverage === null) {
    return {
      id: 'ar_condicionado_quarto',
      label: 'Exaustão recomendada (App · CO2 simulado)',
      active: false,
      status: 'stale',
      command: 'standby',
      source: 'stale',
      reason: 'Sem amostras simuladas de CO2 na janela de 5 min.',
    };
  }

  if (environment.co2.exhaustTriggered) {
    return {
      id: 'ar_condicionado_quarto',
      label: 'Exaustão recomendada (App · CO2 simulado)',
      active: true,
      status: 'critical',
      command: 'aumentar_exaustao',
      source: 'rule',
      reason: `Ação calculada no app (não confirmada pelo ESP32): média CO2 (5 min) em ${environment.co2.windowAverage} ppm (> ${CO2_THRESHOLDS.warningMax} ppm).`,
    };
  }

  return {
    id: 'ar_condicionado_quarto',
    label: 'Exaustão recomendada (App · CO2 simulado)',
    active: false,
    status: 'normal',
    command: 'standby',
    source: 'standby',
    reason: 'CO2 simulado dentro do limite (≤ 1000 ppm).',
  };
}

/**
 * Computes the operational state of Room Ventilation (ventilacao_quarto).
 * Aligned with `ESP32_Atuadores`: activates on flammable gas > 2000.0 PPM or backend telemetry (field3 = 1).
 */
export function evaluateVentilationActuator(
  environment: EnvironmentEvaluation,
  actuatorTelemetry?: ActuatorTelemetrySample | null
): ActuatorState {
  const telemetryActive = parseBinaryActuatorState(
    actuatorTelemetry?.ventilation ?? actuatorTelemetry?.fields?.field3
  );

  const highGas =
    environment.gasIndex.value !== null &&
    environment.gasIndex.value >
      ESP32_ACTUATOR_THRESHOLDS.ventilationGasActivationAbovePpm;
  const ruleActive = highGas;

  const hasAnyInput =
    environment.gasIndex.value !== null || telemetryActive !== null;

  const source = resolveSource(ruleActive, telemetryActive, hasAnyInput);

  if (!hasAnyInput) {
    return {
      id: 'ventilacao_quarto',
      label: 'Ventilação do quarto',
      active: false,
      status: 'stale',
      command: 'desligado',
      source: 'stale',
      reason: 'Sem telemetria de gás inflamável ou do atuador disponível.',
    };
  }

  if (highGas) {
    return {
      id: 'ventilacao_quarto',
      label: 'Ventilação do quarto',
      active: true,
      status: 'actuatorActive',
      command: 'ventilar',
      source,
      reason: `Ventilação acionada: gás inflamável em ${environment.gasIndex.value} PPM (> ${ESP32_ACTUATOR_THRESHOLDS.ventilationGasActivationAbovePpm} PPM).`,
    };
  }

  if (telemetryActive === true) {
    return {
      id: 'ventilacao_quarto',
      label: 'Ventilação do quarto',
      active: true,
      status: 'actuatorActive',
      command: 'ligado',
      source,
      reason: 'Ventilação reportada como ligada pelo controlador do quarto.',
    };
  }

  return {
    id: 'ventilacao_quarto',
    label: 'Ventilação do quarto',
    active: false,
    status: 'normal',
    command: 'desligado',
    source: 'standby',
    reason: 'Em espera — concentração de gás inflamável dentro dos limites.',
  };
}

/**
 * Computes unified actuator states for Air Conditioning, Humidifier, Ventilation,
 * and Nursing Emergency Call Panel across quarto-204 & paciente-leito-A.
 */
export function evaluateRoomActuators(params: {
  environment: EnvironmentEvaluation;
  spo2?: SpO2WindowEvaluation;
  actuatorTelemetry?: ActuatorTelemetrySample | null;
  acOptions?: AirConditionerEvaluationOptions;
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
      params.actuatorTelemetry,
      params.acOptions
    ),
    humidifier: evaluateHumidifierActuator(
      params.environment,
      params.actuatorTelemetry
    ),
    ventilation: evaluateVentilationActuator(
      params.environment,
      params.actuatorTelemetry
    ),
    co2ExhaustRecommendation: evaluateCo2ExhaustAction(params.environment),
    nursingCallPanel: evaluateNursingCallPanel(params.spo2 ?? defaultSpO2),
  };
}
