import type { FieldValue, Reading } from '@/api/types';

import { extractEventTimeMs } from './streamQuality';
import { CLINICAL_VITAL_THRESHOLDS } from './thresholds';
import {
  deduplicateBySeqId,
  parseNumericValue,
  roundToTwoDecimals,
  type ActuatorState,
  type ClinicalAlert,
  type IdentifiableSample,
  type TelemetryStatus,
} from './types';

/** Canonical SpO2 clinical thresholds sourced from `src/domain/thresholds.ts` */
export const SPO2_THRESHOLDS = CLINICAL_VITAL_THRESHOLDS.spo2;

/** Canonical adult Heart Rate clinical thresholds sourced from `src/domain/thresholds.ts` */
export const HEART_RATE_THRESHOLDS = CLINICAL_VITAL_THRESHOLDS.heartRate;

export interface VitalSample extends IdentifiableSample {
  spo2?: FieldValue;
  /** Alternative value key for LeituraSpO2 payloads */
  value?: FieldValue;
  heartRate?: FieldValue;
  heart_rate?: FieldValue;
  tempoEvento?: string | number | null;
  timestamp?: string | number | null;
  created_at?: string | null;
  fields?: Reading['fields'];
}

export interface SpO2EvaluationOptions {
  /** Sliding-window duration in milliseconds (default: 30_000 ms / 30s) */
  windowMs?: number;
  /** Current clock in epoch milliseconds for watermark staleness checks */
  nowMs?: number;
  /** Event-time watermark tolerance in milliseconds (default: 60_000 ms) */
  staleAfterMs?: number;
}

export interface SpO2WindowEvaluation {
  status: TelemetryStatus;
  latestSpo2: number | null;
  windowAverage: number | null;
  sampleCount: number;
  windowSampleCount: number;
  duplicateCount: number;
  latestTimestampMs: number | null;
  isStale: boolean;
  nursingEmergencyTriggered: boolean;
}

export interface HeartRateEvaluation {
  status: TelemetryStatus;
  latestBpm: number | null;
}

export interface VitalsEvaluation {
  spo2: SpO2WindowEvaluation;
  heartRate: HeartRateEvaluation;
  nursingCallPanel: ActuatorState;
  alerts: ClinicalAlert[];
}

function extractSpO2Value(sample: VitalSample): number | null {
  const raw = sample.spo2 ?? sample.value ?? sample.fields?.spo2 ?? sample.fields?.SpO2;
  const parsed = parseNumericValue(raw);
  if (
    parsed === null ||
    parsed < SPO2_THRESHOLDS.minValid ||
    parsed > SPO2_THRESHOLDS.maxValid
  ) {
    return null;
  }
  return parsed;
}

function extractHeartRateValue(sample: VitalSample): number | null {
  const raw =
    sample.heartRate ??
    sample.heart_rate ??
    sample.fields?.heart_rate ??
    sample.fields?.heartRate ??
    sample.fields?.bpm;
  const parsed = parseNumericValue(raw);
  if (
    parsed === null ||
    parsed < HEART_RATE_THRESHOLDS.minValid ||
    parsed > HEART_RATE_THRESHOLDS.maxValid
  ) {
    return null;
  }
  return parsed;
}

function extractSampleTimestampMs(sample: VitalSample): number | null {
  return extractEventTimeMs(sample);
}

/**
 * Classifies a single SpO2 (%) reading:
 * - Normal: >= 95%
 * - Warning: 90% – 94.99% (>= 90% and < 95%)
 * - Critical: < 90%
 * - Stale: null, undefined, NaN, out of [0, 100] range
 */
export function classifySpO2(spo2: FieldValue | unknown): TelemetryStatus {
  const value = parseNumericValue(spo2);
  if (
    value === null ||
    value < SPO2_THRESHOLDS.minValid ||
    value > SPO2_THRESHOLDS.maxValid
  ) {
    return 'stale';
  }
  if (value >= SPO2_THRESHOLDS.normalMin) {
    return 'normal';
  }
  if (value >= SPO2_THRESHOLDS.warningMin) {
    return 'warning';
  }
  return 'critical';
}

/**
 * Classifies a single adult Heart Rate (bpm) reading:
 * - Normal: 60 – 100 bpm
 * - Warning: 50 – 59 bpm or 101 – 120 bpm
 * - Critical: < 50 bpm or > 120 bpm
 * - Stale: null, undefined, NaN, or out of [1, 300] range
 */
export function classifyHeartRate(bpm: FieldValue | unknown): TelemetryStatus {
  const value = parseNumericValue(bpm);
  if (
    value === null ||
    value < HEART_RATE_THRESHOLDS.minValid ||
    value > HEART_RATE_THRESHOLDS.maxValid
  ) {
    return 'stale';
  }
  if (
    value >= HEART_RATE_THRESHOLDS.normalMin &&
    value <= HEART_RATE_THRESHOLDS.normalMax
  ) {
    return 'normal';
  }
  if (
    value >= HEART_RATE_THRESHOLDS.warningLowMin &&
    value <= HEART_RATE_THRESHOLDS.warningHighMax
  ) {
    return 'warning';
  }
  return 'critical';
}

/**
 * Evaluates a stream of SpO2 readings using a 30-second event-time sliding window.
 * Deduplicates by seq_id/entry_id and flags critical emergency when window average < 90%.
 */
export function evaluateSpO2Window(
  readings: readonly VitalSample[],
  options: SpO2EvaluationOptions = {}
): SpO2WindowEvaluation {
  const windowMs = options.windowMs ?? SPO2_THRESHOLDS.windowMs;
  const staleAfterMs = options.staleAfterMs ?? SPO2_THRESHOLDS.defaultStaleAfterMs;

  if (!readings || readings.length === 0) {
    return {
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
  }

  const { items, duplicateCount } = deduplicateBySeqId(readings);

  const validSamples: { value: number; timestampMs: number | null; order: number }[] = [];
  items.forEach((sample, index) => {
    const value = extractSpO2Value(sample);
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
      latestSpo2: null,
      windowAverage: null,
      sampleCount: 0,
      windowSampleCount: 0,
      duplicateCount,
      latestTimestampMs: null,
      isStale: true,
      nursingEmergencyTriggered: false,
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

  // Classify on unrounded average so 89.99% remains strictly Critical (< 90%)
  const status = classifySpO2(rawAverage);
  const windowAverage = roundToTwoDecimals(rawAverage);
  const isStale =
    options.nowMs !== undefined &&
    latestTimestampMs !== null &&
    options.nowMs - latestTimestampMs > staleAfterMs;

  return {
    status,
    latestSpo2: latestEntry.value,
    windowAverage,
    sampleCount: validSamples.length,
    windowSampleCount: windowEntries.length,
    duplicateCount,
    latestTimestampMs,
    isStale,
    nursingEmergencyTriggered: status === 'critical',
  };
}

/**
 * Computes the Nursing Emergency Call Panel (painel_enfermagem) operational state
 * from the 30-second SpO2 sliding-window evaluation.
 */
export function evaluateNursingCallPanel(spo2: SpO2WindowEvaluation): ActuatorState {
  if (spo2.windowAverage === null || spo2.status === 'stale') {
    return {
      id: 'painel_enfermagem',
      label: 'Painel de Enfermagem',
      active: false,
      status: 'stale',
      command: 'standby',
      source: 'stale',
      reason: 'Sem telemetria válida de SpO2 para avaliação clínica.',
    };
  }

  if (spo2.nursingEmergencyTriggered) {
    return {
      id: 'painel_enfermagem',
      label: 'Painel de Enfermagem',
      active: true,
      status: 'critical',
      command: 'acionar_emergencia',
      source: 'rule',
      reason: `Média SpO2 (30s) em ${spo2.windowAverage}% (< 90%) — emergência acionada.`,
    };
  }

  return {
    id: 'painel_enfermagem',
    label: 'Painel de Enfermagem',
    active: false,
    status: 'normal',
    command: 'standby',
    source: 'standby',
    reason: 'Em espera — saturação dentro da faixa segura.',
  };
}

/**
 * Evaluates patient vital signs (SpO2 30s window + latest Heart Rate),
 * Nursing Emergency Call Panel state, and open clinical vital alerts.
 */
export function evaluateVitals(
  readings: readonly VitalSample[],
  options: SpO2EvaluationOptions = {}
): VitalsEvaluation {
  const spo2 = evaluateSpO2Window(readings, options);

  const { items } = deduplicateBySeqId(readings ?? []);
  let latestBpm: number | null = null;
  let latestHrTimestampMs: number | null = null;

  for (const sample of items) {
    const bpm = extractHeartRateValue(sample);
    if (bpm === null) {
      continue;
    }
    const ts = extractSampleTimestampMs(sample);
    if (ts === null || latestHrTimestampMs === null || ts >= latestHrTimestampMs) {
      latestBpm = bpm;
      if (ts !== null) {
        latestHrTimestampMs = ts;
      }
    }
  }

  const heartRate: HeartRateEvaluation = {
    latestBpm,
    status: classifyHeartRate(latestBpm),
  };

  const nursingCallPanel = evaluateNursingCallPanel(spo2);
  const alerts: ClinicalAlert[] = [];
  const latestIso =
    spo2.latestTimestampMs !== null ? new Date(spo2.latestTimestampMs).toISOString() : null;

  if (spo2.nursingEmergencyTriggered && spo2.windowAverage !== null) {
    alerts.push({
      id: 'alert-spo2-critical',
      code: 'acionar_emergencia',
      severity: 'critical',
      targetActuator: 'painel_enfermagem',
      title: 'Emergência de Enfermagem — Hipoxemia Crítica',
      description: `Média deslizante de SpO2 (30s) em ${spo2.windowAverage}% (< 90%) para paciente-leito-A.`,
      timestamp: latestIso,
    });
  } else if (spo2.status === 'warning' && spo2.windowAverage !== null) {
    alerts.push({
      id: 'alert-spo2-warning',
      code: 'atencao_spo2',
      severity: 'warning',
      targetActuator: 'painel_enfermagem',
      title: 'Atenção — Saturação de Oxigênio Reduzida',
      description: `Média deslizante de SpO2 (30s) em ${spo2.windowAverage}% (faixa de alerta 90–94%).`,
      timestamp: latestIso,
    });
  }

  return {
    spo2,
    heartRate,
    nursingCallPanel,
    alerts,
  };
}
