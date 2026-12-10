import type { Reading } from '@/api/types';

import type { EnvironmentSample } from './environmentEvaluator';
import {
  computeCO2SlidingWindow,
  computeSpO2SlidingWindow,
} from './slidingWindow';
import {
  CLINICAL_ENVIRONMENT_THRESHOLDS,
  CLINICAL_VITAL_THRESHOLDS,
  WATERMARK_THRESHOLDS,
} from './thresholds';
import type { ActuatorId, TelemetryStatus } from './types';
import type { VitalSample } from './vitalsEvaluator';

export interface SpO2TrendPoint {
  seqId: string;
  timestampIso: string;
  timestampMs: number;
  clockLabel: string;
  rawSpo2: number;
  slidingAvg30s: number;
  status: TelemetryStatus;
  isCritical: boolean;
}

export interface SpO2TrendSeriesResult {
  points: SpO2TrendPoint[];
  latestRaw: number | null;
  latestWindowAverage: number | null;
  status: TelemetryStatus;
  duplicateCount: number;
  latestTimestampMs: number | null;
  isStale: boolean;
}

export interface CO2TrendPoint {
  seqId: string;
  timestampIso: string;
  timestampMs: number;
  clockLabel: string;
  rawCo2: number;
  slidingAvg5m: number;
  status: TelemetryStatus;
  isCritical: boolean;
}

export interface CO2TrendSeriesResult {
  points: CO2TrendPoint[];
  latestRaw: number | null;
  latestWindowAverage: number | null;
  status: TelemetryStatus;
  duplicateCount: number;
  latestTimestampMs: number | null;
  isStale: boolean;
}

export type ClinicalEventStream = 'LeituraSpO2' | 'LeituraQualidadeAr';

export type ClinicalEventActionCode =
  | 'acionar_emergencia'
  | 'atencao_spo2'
  | 'aumentar_exaustao'
  | 'atencao_co2';

export interface ClinicalEventItem {
  id: string;
  stream: ClinicalEventStream;
  entityId: 'paciente-leito-A' | 'quarto-204';
  severity: 'warning' | 'critical';
  actionCode: ClinicalEventActionCode;
  targetActuator: ActuatorId;
  title: string;
  detail: string;
  windowAverage: number;
  rawValue: number;
  unit: '%' | 'ppm';
  seqId: string;
  timestampIso: string;
  timestampMs: number;
  clockLabel: string;
}

export interface StreamDataQuality {
  totalEvaluatedPoints: number;
  duplicateSeqIdCount: number;
  nanFieldCount: number;
  latestEventTimeIso: string | null;
  watermarkAgeSeconds: number | null;
  isWatermarkStale: boolean;
}

export interface ClinicalEventFeedResult {
  events: ClinicalEventItem[];
  dataQuality: StreamDataQuality;
}

export function formatClockLabel(timestampMs: number, includeSeconds: boolean): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) {
    return includeSeconds ? '--:--:--' : '--:--';
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  if (!includeSeconds) {
    return `${hh}:${mm}`;
  }
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * Builds a chronological SpO2 time-series with per-point 30-second Event-Time
 * sliding-window averages by delegating to `computeSpO2SlidingWindow`.
 * Thresholds: Critical < 90%, Warning 90–94%, Normal >= 95%.
 */
export function buildSpO2TrendSeries(
  samples: readonly VitalSample[],
  options: {
    windowMs?: number;
    nowMs?: number;
    staleAfterMs?: number;
  } = {}
): SpO2TrendSeriesResult {
  const windowMs = options.windowMs ?? CLINICAL_VITAL_THRESHOLDS.spo2.windowMs;
  const staleAfterMs =
    options.staleAfterMs ?? CLINICAL_VITAL_THRESHOLDS.spo2.defaultStaleAfterMs;

  if (!samples || samples.length === 0) {
    return {
      points: [],
      latestRaw: null,
      latestWindowAverage: null,
      status: 'stale',
      duplicateCount: 0,
      latestTimestampMs: null,
      isStale: true,
    };
  }

  const sliding = computeSpO2SlidingWindow(samples, { windowMs });

  if (sliding.points.length === 0) {
    return {
      points: [],
      latestRaw: null,
      latestWindowAverage: null,
      status: 'stale',
      duplicateCount: sliding.discardedDuplicateCount,
      latestTimestampMs: null,
      isStale: true,
    };
  }

  const points: SpO2TrendPoint[] = sliding.points.map((pt, idx) => ({
    seqId: String(pt.seq_id ?? `spo2-${idx + 1}`),
    timestampIso: pt.eventTimeIso,
    timestampMs: pt.eventTimeMs,
    clockLabel: formatClockLabel(pt.eventTimeMs, true),
    rawSpo2: pt.rawValue,
    slidingAvg30s: pt.windowAverage,
    status: pt.status,
    isCritical: pt.triggered,
  }));

  const latest = points[points.length - 1];
  const isStale =
    options.nowMs !== undefined &&
    options.nowMs - latest.timestampMs > staleAfterMs;

  return {
    points,
    latestRaw: latest.rawSpo2,
    latestWindowAverage: latest.slidingAvg30s,
    status: isStale ? 'stale' : latest.status,
    duplicateCount: sliding.discardedDuplicateCount,
    latestTimestampMs: latest.timestampMs,
    isStale,
  };
}

/**
 * Builds a chronological CO2 time-series with per-point 5-minute Event-Time
 * sliding-window averages by delegating to `computeCO2SlidingWindow`.
 * Thresholds: Critical > 1000 ppm, Warning 801–1000 ppm, Normal <= 800 ppm.
 */
export function buildCO2TrendSeries(
  samples: readonly EnvironmentSample[],
  options: {
    windowMs?: number;
    nowMs?: number;
    staleAfterMs?: number;
  } = {}
): CO2TrendSeriesResult {
  const windowMs =
    options.windowMs ?? CLINICAL_ENVIRONMENT_THRESHOLDS.co2.windowMs;
  const staleAfterMs =
    options.staleAfterMs ??
    CLINICAL_ENVIRONMENT_THRESHOLDS.co2.defaultStaleAfterMs;

  if (!samples || samples.length === 0) {
    return {
      points: [],
      latestRaw: null,
      latestWindowAverage: null,
      status: 'stale',
      duplicateCount: 0,
      latestTimestampMs: null,
      isStale: true,
    };
  }

  const sliding = computeCO2SlidingWindow(samples, { windowMs });

  if (sliding.points.length === 0) {
    return {
      points: [],
      latestRaw: null,
      latestWindowAverage: null,
      status: 'stale',
      duplicateCount: sliding.discardedDuplicateCount,
      latestTimestampMs: null,
      isStale: true,
    };
  }

  const points: CO2TrendPoint[] = sliding.points.map((pt, idx) => ({
    seqId: String(pt.seq_id ?? `co2-${idx + 1}`),
    timestampIso: pt.eventTimeIso,
    timestampMs: pt.eventTimeMs,
    clockLabel: formatClockLabel(pt.eventTimeMs, false),
    rawCo2: Math.round(pt.rawValue),
    slidingAvg5m: Math.round(pt.windowAverage),
    status: pt.status,
    isCritical: pt.triggered,
  }));

  const latest = points[points.length - 1];
  const isStale =
    options.nowMs !== undefined &&
    options.nowMs - latest.timestampMs > staleAfterMs;

  return {
    points,
    latestRaw: latest.rawCo2,
    latestWindowAverage: latest.slidingAvg5m,
    status: isStale ? 'stale' : latest.status,
    duplicateCount: sliding.discardedDuplicateCount,
    latestTimestampMs: latest.timestampMs,
    isStale,
  };
}

/**
 * Counts string "nan" values preserved in normalized backend Reading objects.
 */
export function countNanFieldsInReadings(readings: readonly Reading[]): number {
  let count = 0;
  for (const reading of readings) {
    for (const value of Object.values(reading.fields)) {
      if (typeof value === 'string' && value.trim().toLowerCase() === 'nan') {
        count += 1;
      }
    }
  }
  return count;
}

/**
 * Builds the chronological (newest-first) Clinical & Hygiene Event Feed from SpO2
 * and CO2 sliding-window series alongside stream deduplication & watermark health.
 */
export function buildClinicalEventFeed(params: {
  spo2Series: SpO2TrendSeriesResult;
  co2Series: CO2TrendSeriesResult;
  extraDuplicateCount?: number;
  nanFieldCount?: number;
  nowMs?: number;
  watermarkToleranceMs?: number;
}): ClinicalEventFeedResult {
  const {
    spo2Series,
    co2Series,
    extraDuplicateCount = 0,
    nanFieldCount = 0,
    nowMs = Date.now(),
    watermarkToleranceMs = WATERMARK_THRESHOLDS.dashboardToleranceMs,
  } = params;

  const events: ClinicalEventItem[] = [];

  for (const pt of spo2Series.points) {
    if (pt.status === 'critical') {
      events.push({
        id: `spo2-${pt.seqId}-${pt.timestampMs}`,
        stream: 'LeituraSpO2',
        entityId: 'paciente-leito-A',
        severity: 'critical',
        actionCode: 'acionar_emergencia',
        targetActuator: 'painel_enfermagem',
        title: 'Emergência de enfermagem — SpO2 crítico',
        detail: `Média móvel 30s em ${pt.slidingAvg30s}% (leitura ${pt.rawSpo2}%) < 90%.`,
        windowAverage: pt.slidingAvg30s,
        rawValue: pt.rawSpo2,
        unit: '%',
        seqId: pt.seqId,
        timestampIso: pt.timestampIso,
        timestampMs: pt.timestampMs,
        clockLabel: pt.clockLabel,
      });
    } else if (pt.status === 'warning') {
      events.push({
        id: `spo2-${pt.seqId}-${pt.timestampMs}`,
        stream: 'LeituraSpO2',
        entityId: 'paciente-leito-A',
        severity: 'warning',
        actionCode: 'atencao_spo2',
        targetActuator: 'painel_enfermagem',
        title: 'Atenção — saturação de oxigênio reduzida',
        detail: `Média móvel 30s em ${pt.slidingAvg30s}% (leitura ${pt.rawSpo2}%) na faixa 90–94%.`,
        windowAverage: pt.slidingAvg30s,
        rawValue: pt.rawSpo2,
        unit: '%',
        seqId: pt.seqId,
        timestampIso: pt.timestampIso,
        timestampMs: pt.timestampMs,
        clockLabel: pt.clockLabel,
      });
    }
  }

  for (const pt of co2Series.points) {
    if (pt.status === 'critical') {
      events.push({
        id: `co2-${pt.seqId}-${pt.timestampMs}`,
        stream: 'LeituraQualidadeAr',
        entityId: 'quarto-204',
        severity: 'critical',
        actionCode: 'aumentar_exaustao',
        targetActuator: 'ar_condicionado_quarto',
        title: 'Alerta de higiene e exaustão — CO2 crítico',
        detail: `Média móvel 5 min em ${pt.slidingAvg5m} ppm (leitura ${pt.rawCo2} ppm) > 1000 ppm.`,
        windowAverage: pt.slidingAvg5m,
        rawValue: pt.rawCo2,
        unit: 'ppm',
        seqId: pt.seqId,
        timestampIso: pt.timestampIso,
        timestampMs: pt.timestampMs,
        clockLabel: formatClockLabel(pt.timestampMs, true),
      });
    } else if (pt.status === 'warning') {
      events.push({
        id: `co2-${pt.seqId}-${pt.timestampMs}`,
        stream: 'LeituraQualidadeAr',
        entityId: 'quarto-204',
        severity: 'warning',
        actionCode: 'atencao_co2',
        targetActuator: 'ar_condicionado_quarto',
        title: 'Atenção — CO2 em elevação no quarto',
        detail: `Média móvel 5 min em ${pt.slidingAvg5m} ppm (leitura ${pt.rawCo2} ppm) entre 801–1000 ppm.`,
        windowAverage: pt.slidingAvg5m,
        rawValue: pt.rawCo2,
        unit: 'ppm',
        seqId: pt.seqId,
        timestampIso: pt.timestampIso,
        timestampMs: pt.timestampMs,
        clockLabel: formatClockLabel(pt.timestampMs, true),
      });
    }
  }

  events.sort((a, b) => b.timestampMs - a.timestampMs);

  const latestTimestamps = [
    spo2Series.latestTimestampMs,
    co2Series.latestTimestampMs,
  ].filter((t): t is number => t !== null);

  const latestMs =
    latestTimestamps.length > 0 ? Math.max(...latestTimestamps) : null;
  const ageSeconds =
    latestMs !== null ? Math.max(0, Math.round((nowMs - latestMs) / 1000)) : null;
  const isWatermarkStale =
    latestMs === null || nowMs - latestMs > watermarkToleranceMs;

  return {
    events,
    dataQuality: {
      totalEvaluatedPoints: spo2Series.points.length + co2Series.points.length,
      duplicateSeqIdCount:
        spo2Series.duplicateCount +
        co2Series.duplicateCount +
        extraDuplicateCount,
      nanFieldCount,
      latestEventTimeIso: latestMs !== null ? new Date(latestMs).toISOString() : null,
      watermarkAgeSeconds: ageSeconds,
      isWatermarkStale,
    },
  };
}

/**
 * Builds deterministic multi-point SpO2 (10s intervals over 2m) and CO2 (1m intervals over 11m)
 * clinical streams anchored to `nowMs`. Includes one duplicate seq_id in 'anomaly' mode so
 * clinicians/evaluators can inspect threshold breaches and deduplication live on screen.
 */
export function buildClinicalTrendStreams(
  nowMs: number,
  scenario: 'baseline' | 'anomaly' = 'baseline'
): {
  spo2Samples: VitalSample[];
  co2Samples: EnvironmentSample[];
} {
  const spo2Values =
    scenario === 'anomaly'
      ? [96, 95, 93, 91, 89, 88, 87, 88, 89, 91, 93, 95]
      : [97, 98, 97, 96, 95, 94, 95, 96, 97, 98, 97, 98];

  const spo2Samples: VitalSample[] = spo2Values.map((spo2, idx) => ({
    seq_id: `spo2-${scenario}-${100 + idx}`,
    timestamp: new Date(
      nowMs - (spo2Values.length - 1 - idx) * 10_000
    ).toISOString(),
    spo2,
    heartRate: scenario === 'anomaly' && spo2 < 90 ? 114 : 72 + (idx % 3),
  }));

  // Inject a realistic retransmitted MQTT packet with duplicate seq_id to demonstrate deduplication
  if (spo2Samples.length >= 2) {
    spo2Samples.push({ ...spo2Samples[spo2Samples.length - 2] });
  }

  const co2Values =
    scenario === 'anomaly'
      ? [720, 790, 860, 940, 1020, 1090, 1140, 1120, 1080, 1030, 980]
      : [590, 610, 625, 640, 665, 690, 710, 685, 660, 645, 638];

  const co2Samples: EnvironmentSample[] = co2Values.map((co2, idx) => ({
    seq_id: `co2-${scenario}-${200 + idx}`,
    timestamp: new Date(
      nowMs - (co2Values.length - 1 - idx) * 60_000
    ).toISOString(),
    co2,
  }));

  if (co2Samples.length >= 2) {
    co2Samples.push({ ...co2Samples[co2Samples.length - 2] });
  }

  return { spo2Samples, co2Samples };
}
