import type { FieldValue, Reading } from '@/api/types';

import { classifyCO2 } from './environmentEvaluator';
import {
  countOutOfOrderArrivals,
  deduplicateBySeqId,
  extractEventTimeMs,
  type StreamEvent,
} from './streamQuality';
import {
  CLINICAL_ENVIRONMENT_THRESHOLDS,
  CLINICAL_VITAL_THRESHOLDS,
} from './thresholds';
import {
  parseNumericValue,
  roundToTwoDecimals,
  type TelemetryStatus,
} from './types';
import { classifySpO2 } from './vitalsEvaluator';

export const SPO2_SLIDING_WINDOW_MS = CLINICAL_VITAL_THRESHOLDS.spo2.windowMs; // 30_000 ms (30 seconds)
export const SPO2_EMERGENCY_THRESHOLD_PCT = CLINICAL_VITAL_THRESHOLDS.spo2.warningMin; // < 90%

export const CO2_SLIDING_WINDOW_MS = CLINICAL_ENVIRONMENT_THRESHOLDS.co2.windowMs; // 300_000 ms (5 minutes)
export const CO2_EXHAUST_THRESHOLD_PPM = CLINICAL_ENVIRONMENT_THRESHOLDS.co2.warningMax; // > 1000 ppm

export type SlidingWindowAction = 'acionar_emergencia' | 'aumentar_exaustao';
export type SlidingWindowActuator = 'painel_enfermagem' | 'ar_condicionado_quarto';
export type ClinicalStreamName = 'LeituraSpO2' | 'LeituraQualidadeAr';

export interface SpO2StreamEvent extends StreamEvent {
  spo2?: FieldValue;
  value?: FieldValue;
  fields?: Reading['fields'];
}

export interface CO2StreamEvent extends StreamEvent {
  co2?: FieldValue;
  co2Ppm?: FieldValue;
  value?: FieldValue;
  fields?: Reading['fields'];
}

export interface SlidingWindowPoint {
  seq_id: string | number | null;
  eventTimeIso: string;
  eventTimeMs: number;
  rawValue: number;
  windowAverage: number;
  windowSampleCount: number;
  status: TelemetryStatus;
  triggered: boolean;
  action: SlidingWindowAction | null;
  targetActuator: SlidingWindowActuator | null;
}

export interface SlidingWindowTriggerEvent {
  id: string;
  seq_id: string | number | null;
  stream: ClinicalStreamName;
  eventTimeIso: string;
  eventTimeMs: number;
  rawValue: number;
  windowAverage: number;
  threshold: number;
  action: SlidingWindowAction;
  targetActuator: SlidingWindowActuator;
  severity: 'critical';
  message: string;
}

export interface SlidingWindowResult {
  stream: ClinicalStreamName;
  windowMs: number;
  threshold: number;
  status: TelemetryStatus;
  latestRawValue: number | null;
  latestAverage: number | null;
  latestEventTimeIso: string | null;
  triggered: boolean;
  action: SlidingWindowAction | null;
  targetActuator: SlidingWindowActuator | null;
  sampleCount: number;
  windowSampleCount: number;
  discardedDuplicateCount: number;
  outOfOrderCount: number;
  points: SlidingWindowPoint[];
  triggeredEvents: SlidingWindowTriggerEvent[];
}

export interface SlidingWindowOptions {
  /** Override sliding window duration in milliseconds */
  windowMs?: number;
}

interface ValidTimedSample {
  seq_id: string | number | null;
  eventTimeMs: number;
  value: number;
  arrivalIndex: number;
}

function extractSpO2(event: SpO2StreamEvent): number | null {
  const raw = event.spo2 ?? event.value ?? event.fields?.spo2 ?? event.fields?.SpO2;
  const parsed = parseNumericValue(raw);
  if (
    parsed === null ||
    parsed < CLINICAL_VITAL_THRESHOLDS.spo2.minValid ||
    parsed > CLINICAL_VITAL_THRESHOLDS.spo2.maxValid
  ) {
    return null;
  }
  return parsed;
}

function extractCO2(event: CO2StreamEvent): number | null {
  const raw =
    event.co2 ?? event.co2Ppm ?? event.value ?? event.fields?.co2 ?? event.fields?.CO2;
  const parsed = parseNumericValue(raw);
  if (parsed === null || parsed < CLINICAL_ENVIRONMENT_THRESHOLDS.co2.minValid) {
    return null;
  }
  return parsed;
}

function emptySlidingWindowResult(params: {
  stream: ClinicalStreamName;
  windowMs: number;
  threshold: number;
  discardedDuplicateCount: number;
  outOfOrderCount: number;
}): SlidingWindowResult {
  return {
    stream: params.stream,
    windowMs: params.windowMs,
    threshold: params.threshold,
    status: 'stale',
    latestRawValue: null,
    latestAverage: null,
    latestEventTimeIso: null,
    triggered: false,
    action: null,
    targetActuator: null,
    sampleCount: 0,
    windowSampleCount: 0,
    discardedDuplicateCount: params.discardedDuplicateCount,
    outOfOrderCount: params.outOfOrderCount,
    points: [],
    triggeredEvents: [],
  };
}

function computeEventTimeSlidingWindow<T extends StreamEvent>(params: {
  events: readonly T[];
  stream: ClinicalStreamName;
  windowMs: number;
  threshold: number;
  action: SlidingWindowAction;
  targetActuator: SlidingWindowActuator;
  extractValue: (event: T) => number | null;
  classify: (value: number) => TelemetryStatus;
  isTriggered: (rawAverage: number) => boolean;
  formatTriggerMessage: (windowAverage: number) => string;
}): SlidingWindowResult {
  const {
    events,
    stream,
    windowMs,
    threshold,
    action,
    targetActuator,
    extractValue,
    classify,
    isTriggered,
    formatTriggerMessage,
  } = params;

  const deduped = deduplicateBySeqId(events ?? []);
  const outOfOrderCount = countOutOfOrderArrivals(deduped.events);

  const validSamples: ValidTimedSample[] = [];
  deduped.events.forEach((event, arrivalIndex) => {
    const value = extractValue(event);
    const eventTimeMs = extractEventTimeMs(event);
    if (value === null || eventTimeMs === null) {
      return;
    }
    validSamples.push({
      seq_id: event.seq_id ?? event.entry_id ?? null,
      eventTimeMs,
      value,
      arrivalIndex,
    });
  });

  if (validSamples.length === 0) {
    return emptySlidingWindowResult({
      stream,
      windowMs,
      threshold,
      discardedDuplicateCount: deduped.discardedCount,
      outOfOrderCount,
    });
  }

  // Sort strictly by Event Time ascending (stable via arrivalIndex) so out-of-order arrivals
  // are placed in their true temporal window before computing averages.
  validSamples.sort(
    (a, b) => a.eventTimeMs - b.eventTimeMs || a.arrivalIndex - b.arrivalIndex
  );

  const points: SlidingWindowPoint[] = [];
  const triggeredEvents: SlidingWindowTriggerEvent[] = [];

  // Two-pointer sliding window over sorted event times: [t_i - windowMs, t_i]
  // Sum directly over [left, right] to prevent floating-point subtraction drift at exact thresholds.
  let left = 0;

  for (let right = 0; right < validSamples.length; right += 1) {
    const current = validSamples[right];

    const windowStartMs = current.eventTimeMs - windowMs;
    while (left < right && validSamples[left].eventTimeMs < windowStartMs) {
      left += 1;
    }

    let windowSum = 0;
    for (let i = left; i <= right; i += 1) {
      windowSum += validSamples[i].value;
    }

    const windowSampleCount = right - left + 1;
    const rawAverage = windowSum / windowSampleCount;
    const windowAverage = roundToTwoDecimals(rawAverage);
    const triggered = isTriggered(rawAverage);
    const status = classify(rawAverage);
    const eventTimeIso = new Date(current.eventTimeMs).toISOString();

    points.push({
      seq_id: current.seq_id,
      eventTimeIso,
      eventTimeMs: current.eventTimeMs,
      rawValue: current.value,
      windowAverage,
      windowSampleCount,
      status,
      triggered,
      action: triggered ? action : null,
      targetActuator: triggered ? targetActuator : null,
    });

    if (triggered) {
      triggeredEvents.push({
        id: `${stream}-${current.seq_id ?? right}-${current.eventTimeMs}`,
        seq_id: current.seq_id,
        stream,
        eventTimeIso,
        eventTimeMs: current.eventTimeMs,
        rawValue: current.value,
        windowAverage,
        threshold,
        action,
        targetActuator,
        severity: 'critical',
        message: formatTriggerMessage(windowAverage),
      });
    }
  }

  const latestPoint = points[points.length - 1];

  return {
    stream,
    windowMs,
    threshold,
    status: latestPoint.status,
    latestRawValue: latestPoint.rawValue,
    latestAverage: latestPoint.windowAverage,
    latestEventTimeIso: latestPoint.eventTimeIso,
    triggered: latestPoint.triggered,
    action: latestPoint.action,
    targetActuator: latestPoint.targetActuator,
    sampleCount: validSamples.length,
    windowSampleCount: latestPoint.windowSampleCount,
    discardedDuplicateCount: deduped.discardedCount,
    outOfOrderCount,
    points,
    triggeredEvents,
  };
}

/**
 * Computes 30-second event-time sliding-window SpO2 averages over deduplicated,
 * chronologically ordered events. Triggers `acionar_emergencia` on `painel_enfermagem`
 * whenever the 30-second sliding-window average drops strictly below 90%.
 */
export function computeSpO2SlidingWindow(
  events: readonly SpO2StreamEvent[],
  options: SlidingWindowOptions = {}
): SlidingWindowResult {
  const windowMs = options.windowMs ?? SPO2_SLIDING_WINDOW_MS;

  return computeEventTimeSlidingWindow({
    events,
    stream: 'LeituraSpO2',
    windowMs,
    threshold: SPO2_EMERGENCY_THRESHOLD_PCT,
    action: 'acionar_emergencia',
    targetActuator: 'painel_enfermagem',
    extractValue: extractSpO2,
    classify: classifySpO2,
    isTriggered: (rawAverage) => rawAverage < SPO2_EMERGENCY_THRESHOLD_PCT,
    formatTriggerMessage: (avg) =>
      `Média móvel SpO2 (30s) em ${avg}% (< 90%) — acionar_emergencia em painel_enfermagem.`,
  });
}

/**
 * Computes 5-minute event-time sliding-window CO2 averages over deduplicated,
 * chronologically ordered events. Triggers `aumentar_exaustao` on `ar_condicionado_quarto`
 * whenever the 5-minute sliding-window average rises strictly above 1000 ppm.
 */
export function computeCO2SlidingWindow(
  events: readonly CO2StreamEvent[],
  options: SlidingWindowOptions = {}
): SlidingWindowResult {
  const windowMs = options.windowMs ?? CO2_SLIDING_WINDOW_MS;

  return computeEventTimeSlidingWindow({
    events,
    stream: 'LeituraQualidadeAr',
    windowMs,
    threshold: CO2_EXHAUST_THRESHOLD_PPM,
    action: 'aumentar_exaustao',
    targetActuator: 'ar_condicionado_quarto',
    extractValue: extractCO2,
    classify: classifyCO2,
    isTriggered: (rawAverage) => rawAverage > CO2_EXHAUST_THRESHOLD_PPM,
    formatTriggerMessage: (avg) =>
      `Média móvel CO2 (5m) em ${avg} ppm (> 1000 ppm) — aumentar_exaustao em ar_condicionado_quarto.`,
  });
}
