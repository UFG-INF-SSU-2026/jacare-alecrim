import {
  ACTUATOR_CHANNEL_ID,
  SENSOR_CHANNEL_ID,
  type Reading,
  isNanFieldValue,
  parseFiniteFieldNumber,
} from '@/api/types';
import type { ClinicalStatus } from '@/theme';

import { classifyCO2, evaluateCO2Window } from './environmentEvaluator';
import { checkWatermarkFreshness, deduplicateBySeqId } from './streamQuality';
import {
  CLINICAL_ENVIRONMENT_THRESHOLDS,
  CLINICAL_VITAL_THRESHOLDS,
  WATERMARK_THRESHOLDS,
} from './thresholds';
import type { ActuatorId, DeduplicationResult } from './types';
import {
  classifyHeartRate,
  classifySpO2,
  evaluateSpO2Window,
} from './vitalsEvaluator';

export const WARD_ROOM_ID = 'quarto-204';
export const WARD_PATIENT_ID = 'paciente-leito-A';

/**
 * Convenience aggregate view of clinical thresholds derived directly from
 * `src/domain/thresholds.ts` (zero duplicated threshold literals).
 */
export const CLINICAL_THRESHOLDS = {
  /** SpO2 30-second sliding-window critical threshold (%) */
  spo2CriticalBelow: CLINICAL_VITAL_THRESHOLDS.spo2.warningMin,
  /** SpO2 normal lower bound (%) — Warning is 90..94% */
  spo2NormalMin: CLINICAL_VITAL_THRESHOLDS.spo2.normalMin,
  /** SpO2 sliding window duration (ms) */
  spo2WindowMs: CLINICAL_VITAL_THRESHOLDS.spo2.windowMs,
  /** CO2 warning advisory threshold (ppm) — Warning is 801..1000 ppm */
  co2WarningAbove: CLINICAL_ENVIRONMENT_THRESHOLDS.co2.normalMax,
  /** CO2 5-minute sliding-window critical threshold (ppm) */
  co2CriticalAbove: CLINICAL_ENVIRONMENT_THRESHOLDS.co2.warningMax,
  /** CO2 sliding window duration (ms) */
  co2WindowMs: CLINICAL_ENVIRONMENT_THRESHOLDS.co2.windowMs,
  /** Default event-time watermark tolerance (ms) before flagging stale telemetry */
  watermarkToleranceMs: WATERMARK_THRESHOLDS.dashboardToleranceMs,
} as const;

export interface SequencedEvent {
  seq_id: number | string;
  tempoEvento: string;
}

export interface SpO2Sample extends SequencedEvent {
  spo2: number;
  heartRate?: number;
}

export interface AirQualitySample extends SequencedEvent {
  co2Ppm: number;
  temperatureC?: number | null;
  humidityPct?: number | null;
  gasPpm?: number | null;
}

export type SequencedDeduplicationResult<T extends SequencedEvent> =
  DeduplicationResult<T>;

export interface SlidingWindowEvaluation {
  latestValue: number | null;
  windowAverage: number | null;
  sampleCount: number;
  latestEventTime: string | null;
  status: ClinicalStatus;
  triggerAction: 'acionar_emergencia' | 'aumentar_exaustao' | null;
}

export interface WatermarkStatus {
  isStale: boolean;
  latestEventTime: string | null;
  ageSeconds: number | null;
}

export interface RoomEnvironmentSnapshot {
  co2: SlidingWindowEvaluation;
  temperatureC: number | null;
  humidityPct: number | null;
  gasPpm: number | null;
  hasNanSensorField: boolean;
  source: 'live-api' | 'clinical-baseline';
}

export type ActuatorKey = ActuatorId;

export interface ActuatorStateItem {
  id: ActuatorKey;
  label: string;
  deviceCode: string;
  isOn: boolean;
  stateLabel: string;
  status: ClinicalStatus;
  detail: string;
}

export interface WardTicket {
  id: string;
  role: 'Enfermagem' | 'Higienização';
  severity: 'warning' | 'critical';
  title: string;
  actionCode: 'acionar_emergencia' | 'aumentar_exaustao';
  eventTime: string;
}

export interface WardDashboardSnapshot {
  roomId: string;
  patientId: string;
  overallStatus: ClinicalStatus;
  spo2: SlidingWindowEvaluation;
  heartRateBpm: number | null;
  heartRateStatus: ClinicalStatus;
  environment: RoomEnvironmentSnapshot;
  actuators: ActuatorStateItem[];
  tickets: WardTicket[];
  watermark: WatermarkStatus;
  duplicateSeqIdCount: number;
}

/**
 * Deduplicates incoming telemetry events by `seq_id` via the canonical
 * `deduplicateBySeqId` helper in `streamQuality.ts`, preserving chronological Event-Time order.
 */
export function deduplicateReadingsBySeqId<T extends SequencedEvent>(
  events: readonly T[]
): DeduplicationResult<T> {
  const deduped = deduplicateBySeqId(events);
  const items = [...deduped.items].sort(
    (a, b) => Date.parse(a.tempoEvento) - Date.parse(b.tempoEvento)
  );

  return { items, duplicateCount: deduped.duplicateCount };
}

/**
 * Evaluates event-time staleness against the configured watermark tolerance
 * by delegating to the canonical `checkWatermarkFreshness` helper in `streamQuality.ts`.
 */
export function evaluateWatermarkStaleness(
  latestEventTime: string | null,
  nowMs: number = Date.now(),
  toleranceMs: number = WATERMARK_THRESHOLDS.dashboardToleranceMs
): WatermarkStatus {
  if (!latestEventTime) {
    return { isStale: true, latestEventTime: null, ageSeconds: null };
  }

  const freshness = checkWatermarkFreshness(
    [{ tempoEvento: latestEventTime }],
    nowMs,
    toleranceMs
  );

  return {
    isStale: freshness.isStale,
    latestEventTime,
    ageSeconds:
      freshness.lagMs !== null ? Math.round(freshness.lagMs / 1000) : null,
  };
}

/**
 * Classifies SpO2 status for dashboard display by delegating to canonical `classifySpO2`.
 */
export function classifySpO2Status(
  value: number | null,
  windowAvg: number | null,
  isStale = false
): ClinicalStatus {
  if (isStale || value === null) {
    return 'stale';
  }
  const avgStatus = classifySpO2(windowAvg ?? value);
  const rawStatus = classifySpO2(value);
  if (avgStatus === 'stale' || rawStatus === 'stale') {
    return 'stale';
  }
  if (avgStatus === 'critical') {
    return 'critical';
  }
  if (avgStatus === 'warning' || rawStatus !== 'normal') {
    return 'warning';
  }
  return 'normal';
}

/**
 * Classifies CO2 status for dashboard display by delegating to canonical `classifyCO2`.
 */
export function classifyCo2Status(
  value: number | null,
  windowAvg: number | null,
  isStale = false
): ClinicalStatus {
  if (isStale || value === null) {
    return 'stale';
  }
  const avgStatus = classifyCO2(windowAvg ?? value);
  const rawStatus = classifyCO2(value);
  if (avgStatus === 'stale' || rawStatus === 'stale') {
    return 'stale';
  }
  if (avgStatus === 'critical') {
    return 'critical';
  }
  if (avgStatus === 'warning' || rawStatus !== 'normal') {
    return 'warning';
  }
  return 'normal';
}

/**
 * Classifies Heart Rate status by delegating directly to canonical `classifyHeartRate`.
 */
export function classifyHeartRateStatus(
  bpm: number | null,
  isStale = false
): ClinicalStatus {
  if (isStale) {
    return 'stale';
  }
  return classifyHeartRate(bpm);
}

/**
 * Computes the 30-second Event-Time sliding-window average for SpO2 readings
 * by delegating to canonical `evaluateSpO2Window` in `vitalsEvaluator.ts`.
 * Critical trigger: 30s average < 90% -> `acionar_emergencia`.
 */
export function computeSpO2Window(
  samples: readonly SpO2Sample[],
  isStale = false
): SlidingWindowEvaluation {
  const evaluated = evaluateSpO2Window(samples);

  if (evaluated.windowSampleCount === 0 || evaluated.latestSpo2 === null) {
    return {
      latestValue: null,
      windowAverage: null,
      sampleCount: 0,
      latestEventTime: null,
      status: 'stale',
      triggerAction: null,
    };
  }

  const status: ClinicalStatus = isStale
    ? 'stale'
    : evaluated.status === 'critical'
      ? 'critical'
      : classifySpO2Status(evaluated.latestSpo2, evaluated.windowAverage, false);

  return {
    latestValue: evaluated.latestSpo2,
    windowAverage: evaluated.windowAverage,
    sampleCount: evaluated.windowSampleCount,
    latestEventTime:
      evaluated.latestTimestampMs !== null
        ? new Date(evaluated.latestTimestampMs).toISOString()
        : null,
    status,
    triggerAction: status === 'critical' ? 'acionar_emergencia' : null,
  };
}

/**
 * Computes the 5-minute Event-Time sliding-window average for CO2 readings
 * by delegating to canonical `evaluateCO2Window` in `environmentEvaluator.ts`.
 * Critical trigger: 5m average > 1000 ppm -> `aumentar_exaustao`.
 */
export function computeCo2Window(
  samples: readonly AirQualitySample[],
  isStale = false
): SlidingWindowEvaluation {
  const evaluated = evaluateCO2Window(samples);

  if (evaluated.windowSampleCount === 0 || evaluated.latestCo2 === null) {
    return {
      latestValue: null,
      windowAverage: null,
      sampleCount: 0,
      latestEventTime: null,
      status: 'stale',
      triggerAction: null,
    };
  }

  const status: ClinicalStatus = isStale
    ? 'stale'
    : evaluated.status === 'critical'
      ? 'critical'
      : classifyCo2Status(evaluated.latestCo2, evaluated.windowAverage, false);

  return {
    latestValue: Math.round(evaluated.latestCo2),
    windowAverage:
      evaluated.windowAverage !== null ? Math.round(evaluated.windowAverage) : null,
    sampleCount: evaluated.windowSampleCount,
    latestEventTime:
      evaluated.latestTimestampMs !== null
        ? new Date(evaluated.latestTimestampMs).toISOString()
        : null,
    status,
    triggerAction: status === 'critical' ? 'aumentar_exaustao' : null,
  };
}

export function deriveActuatorsAndTickets(params: {
  latestActuatorReading: Reading | null;
  spo2Eval: SlidingWindowEvaluation;
  co2Eval: SlidingWindowEvaluation;
  nowIso: string;
}): { actuators: ActuatorStateItem[]; tickets: WardTicket[] } {
  const { latestActuatorReading, spo2Eval, co2Eval, nowIso } = params;

  const acRaw = parseFiniteFieldNumber(latestActuatorReading?.fields.field1);
  const humRaw = parseFiniteFieldNumber(latestActuatorReading?.fields.field2);
  const ventRaw = parseFiniteFieldNumber(latestActuatorReading?.fields.field3);

  const isCo2Critical = co2Eval.status === 'critical';
  const isSpo2Critical = spo2Eval.status === 'critical';

  const acOn = acRaw === 1 || isCo2Critical;
  const humOn = humRaw === 1;
  const ventOn = ventRaw === 1 || isCo2Critical;

  const actuators: ActuatorStateItem[] = [
    {
      id: 'ar_condicionado_quarto',
      label: 'Ar-condicionado / Exaustão',
      deviceCode: 'ar_condicionado_quarto',
      isOn: acOn,
      stateLabel: isCo2Critical
        ? 'Exaustão máxima'
        : acOn
          ? 'Ligado'
          : 'Desligado',
      status: isCo2Critical ? 'critical' : acOn ? 'actuatorActive' : 'stale',
      detail: isCo2Critical
        ? 'Ação automática: aumentar_exaustao (CO2 > 1000 ppm)'
        : acOn
          ? `Canal ${ACTUATOR_CHANNEL_ID} · field1 ativo`
          : `Canal ${ACTUATOR_CHANNEL_ID} · em espera`,
    },
    {
      id: 'umidificador_quarto',
      label: 'Umidificador',
      deviceCode: `canal-${ACTUATOR_CHANNEL_ID}-f2`,
      isOn: humOn,
      stateLabel: humOn ? 'Ligado' : 'Desligado',
      status: humOn ? 'actuatorActive' : 'stale',
      detail: humOn
        ? 'Controle de umidade relativa ativo'
        : 'Umidade dentro da faixa operacional',
    },
    {
      id: 'ventilacao_quarto',
      label: 'Ventilação do quarto',
      deviceCode: `canal-${ACTUATOR_CHANNEL_ID}-f3`,
      isOn: ventOn,
      stateLabel: ventOn ? 'Ligado' : 'Desligado',
      status: isCo2Critical ? 'warning' : ventOn ? 'actuatorActive' : 'stale',
      detail: ventOn
        ? 'Renovação contínua de ar em quarto-204'
        : 'Renovação passiva',
    },
    {
      id: 'painel_enfermagem',
      label: 'Painel de enfermagem',
      deviceCode: 'painel_enfermagem',
      isOn: isSpo2Critical,
      stateLabel: isSpo2Critical ? 'Emergência ativa' : 'Em espera',
      status: isSpo2Critical ? 'critical' : 'normal',
      detail: isSpo2Critical
        ? 'SpO2 média 30s < 90% · acionar_emergencia'
        : 'Monitoramento contínuo sem alarmes críticos',
    },
  ];

  const tickets: WardTicket[] = [];
  if (isSpo2Critical) {
    tickets.push({
      id: 'ticket-spo2-emergency',
      role: 'Enfermagem',
      severity: 'critical',
      title: `Dessaturação crítica em ${WARD_PATIENT_ID} (Média 30s: ${spo2Eval.windowAverage ?? '--'}%)`,
      actionCode: 'acionar_emergencia',
      eventTime: spo2Eval.latestEventTime ?? nowIso,
    });
  }
  if (isCo2Critical) {
    tickets.push({
      id: 'ticket-co2-hygiene',
      role: 'Higienização',
      severity: 'critical',
      title: `CO2 acima de 1000 ppm em ${WARD_ROOM_ID} (Média 5m: ${co2Eval.windowAverage ?? '--'} ppm)`,
      actionCode: 'aumentar_exaustao',
      eventTime: co2Eval.latestEventTime ?? nowIso,
    });
  }

  return { actuators, tickets };
}

/**
 * Generates deterministic baseline physiological (SpO2 / HR) and CO2 window samples
 * anchored to `nowMs` when the ThingSpeak hardware channels only emit DHT + Gas + Actuators.
 */
export function buildClinicalBaselineStreams(nowMs: number): {
  spo2Samples: SpO2Sample[];
  co2Samples: AirQualitySample[];
} {
  const spo2Values = [97, 98, 97, 98];
  const spo2Samples: SpO2Sample[] = spo2Values.map((spo2, idx) => ({
    seq_id: `spo2-base-${idx + 1}`,
    tempoEvento: new Date(nowMs - (spo2Values.length - 1 - idx) * 8_000).toISOString(),
    spo2,
    heartRate: 72 + (idx % 2),
  }));

  const co2Values = [615, 628, 634, 642, 638];
  const co2Samples: AirQualitySample[] = co2Values.map((co2Ppm, idx) => ({
    seq_id: `co2-base-${idx + 1}`,
    tempoEvento: new Date(nowMs - (co2Values.length - 1 - idx) * 60_000).toISOString(),
    co2Ppm,
  }));

  return { spo2Samples, co2Samples };
}

function highestSeverity(statuses: readonly ClinicalStatus[]): ClinicalStatus {
  if (statuses.includes('critical')) return 'critical';
  if (statuses.includes('warning')) return 'warning';
  if (statuses.includes('stale')) return 'stale';
  return 'normal';
}

/**
 * Builds the complete Slice 1 dashboard snapshot by merging live backend channel readings
 * (`3499366` Sensores & `3540202` Atuadores) with Event-Time sliding-window evaluators.
 */
export function buildWardDashboardSnapshot(params: {
  sensorReadings: readonly Reading[];
  actuatorReadings: readonly Reading[];
  spo2Samples?: readonly SpO2Sample[];
  co2Samples?: readonly AirQualitySample[];
  nowMs?: number;
}): WardDashboardSnapshot {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Deduplicate live hardware readings by entry_id (seq_id equivalent from ThingSpeak)
  const sequencedSensorReadings = params.sensorReadings
    .filter((r) => r.channel_id === SENSOR_CHANNEL_ID)
    .map((r, idx) => ({
      seq_id: r.entry_id ?? `sensor-${r.created_at ?? idx}`,
      tempoEvento: r.created_at ?? nowIso,
      reading: r,
    }));
  const dedupSensors = deduplicateReadingsBySeqId(sequencedSensorReadings);
  const latestSensor =
    dedupSensors.items.length > 0
      ? dedupSensors.items[dedupSensors.items.length - 1].reading
      : null;

  const sequencedActuatorReadings = params.actuatorReadings
    .filter((r) => r.channel_id === ACTUATOR_CHANNEL_ID)
    .map((r, idx) => ({
      seq_id: r.entry_id ?? `actuator-${r.created_at ?? idx}`,
      tempoEvento: r.created_at ?? nowIso,
      reading: r,
    }));
  const dedupActuators = deduplicateReadingsBySeqId(sequencedActuatorReadings);
  const latestActuator =
    dedupActuators.items.length > 0
      ? dedupActuators.items[dedupActuators.items.length - 1].reading
      : null;

  const baseline = buildClinicalBaselineStreams(nowMs);
  const dedupSpo2 = deduplicateReadingsBySeqId(
    params.spo2Samples ?? baseline.spo2Samples
  );
  const dedupCo2 = deduplicateReadingsBySeqId(
    params.co2Samples ?? baseline.co2Samples
  );

  // Latest event timestamp uses real live backend hardware timestamps when present
  // (never masked by synthetic baseline Date.now() clocks), plus any explicit clinical streams.
  const liveHardwareTimestamps = [
    latestSensor?.created_at ?? null,
    latestActuator?.created_at ?? null,
  ].filter((t): t is string => t !== null && Number.isFinite(Date.parse(t)));

  const explicitClinicalTimestamps = [
    params.spo2Samples ? dedupSpo2.items[dedupSpo2.items.length - 1]?.tempoEvento ?? null : null,
    params.co2Samples ? dedupCo2.items[dedupCo2.items.length - 1]?.tempoEvento ?? null : null,
  ].filter((t): t is string => t !== null && Number.isFinite(Date.parse(t)));

  const fallbackTimestamps = [
    dedupSpo2.items[dedupSpo2.items.length - 1]?.tempoEvento ?? null,
    dedupCo2.items[dedupCo2.items.length - 1]?.tempoEvento ?? null,
  ].filter((t): t is string => t !== null && Number.isFinite(Date.parse(t)));

  const candidateTimestamps =
    liveHardwareTimestamps.length > 0 || explicitClinicalTimestamps.length > 0
      ? [...liveHardwareTimestamps, ...explicitClinicalTimestamps]
      : fallbackTimestamps;

  const latestEventTime =
    candidateTimestamps.length > 0
      ? candidateTimestamps.reduce((a, b) =>
          Date.parse(a) >= Date.parse(b) ? a : b
        )
      : null;

  const watermark = evaluateWatermarkStaleness(latestEventTime, nowMs);

  const spo2Eval = computeSpO2Window(dedupSpo2.items, watermark.isStale);
  const latestHeartRate =
    dedupSpo2.items[dedupSpo2.items.length - 1]?.heartRate ?? null;
  const heartRateStatus = classifyHeartRateStatus(
    latestHeartRate,
    watermark.isStale
  );

  const co2Eval = computeCo2Window(dedupCo2.items, watermark.isStale);

  const hasLiveSensor = latestSensor !== null;
  const hasNanSensorField = hasLiveSensor
    ? isNanFieldValue(latestSensor.fields.field1) ||
      isNanFieldValue(latestSensor.fields.field2) ||
      isNanFieldValue(latestSensor.fields.field3)
    : false;

  const temperatureC = hasLiveSensor
    ? parseFiniteFieldNumber(latestSensor.fields.field1)
    : 22.4;
  const humidityPct = hasLiveSensor
    ? parseFiniteFieldNumber(latestSensor.fields.field2)
    : 51.0;
  const gasPpm = hasLiveSensor
    ? parseFiniteFieldNumber(latestSensor.fields.field3)
    : 12.0;

  const { actuators, tickets } = deriveActuatorsAndTickets({
    latestActuatorReading: latestActuator,
    spo2Eval,
    co2Eval,
    nowIso,
  });

  const overallStatus = highestSeverity([
    spo2Eval.status,
    heartRateStatus,
    co2Eval.status,
    watermark.isStale ? 'stale' : 'normal',
  ]);

  return {
    roomId: WARD_ROOM_ID,
    patientId: WARD_PATIENT_ID,
    overallStatus,
    spo2: spo2Eval,
    heartRateBpm: latestHeartRate,
    heartRateStatus,
    environment: {
      co2: co2Eval,
      temperatureC,
      humidityPct,
      gasPpm,
      hasNanSensorField,
      source: hasLiveSensor ? 'live-api' : 'clinical-baseline',
    },
    actuators,
    tickets,
    watermark,
    duplicateSeqIdCount:
      dedupSensors.duplicateCount +
      dedupActuators.duplicateCount +
      dedupSpo2.duplicateCount +
      dedupCo2.duplicateCount,
  };
}

/** Formats an ISO-8601 Event-Time timestamp as HH:mm:ss for tabular telemetry display */
export function formatEventClock(iso: string | null): string {
  if (!iso) return '--:--:--';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--:--';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}
