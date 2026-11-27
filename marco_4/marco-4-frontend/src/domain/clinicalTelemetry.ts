import {
  ACTUATOR_CHANNEL_ID,
  SENSOR_CHANNEL_ID,
  type Reading,
  isNanFieldValue,
  parseFiniteFieldNumber,
} from '@/api/types';
import type { ClinicalStatus } from '@/theme';

export const WARD_ROOM_ID = 'quarto-204';
export const WARD_PATIENT_ID = 'paciente-leito-A';

export const CLINICAL_THRESHOLDS = {
  /** SpO2 30-second sliding-window critical threshold (%) */
  spo2CriticalBelow: 90,
  /** SpO2 normal lower bound (%) — Warning is 90..94% */
  spo2NormalMin: 95,
  /** SpO2 sliding window duration (ms) */
  spo2WindowMs: 30_000,
  /** CO2 warning advisory threshold (ppm) — Warning is 801..1000 ppm */
  co2WarningAbove: 800,
  /** CO2 5-minute sliding-window critical threshold (ppm) */
  co2CriticalAbove: 1000,
  /** CO2 sliding window duration (ms) */
  co2WindowMs: 5 * 60_000,
  /** Default event-time watermark tolerance (ms) before flagging stale telemetry */
  watermarkToleranceMs: 2 * 60_000,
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

export interface DeduplicationResult<T extends SequencedEvent> {
  items: T[];
  duplicateCount: number;
}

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

export type ActuatorKey =
  | 'ar_condicionado_quarto'
  | 'umidificador_quarto'
  | 'ventilacao_quarto'
  | 'painel_enfermagem';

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
 * Deduplicates incoming telemetry events by `seq_id`, preserving chronological Event-Time order.
 */
export function deduplicateReadingsBySeqId<T extends SequencedEvent>(
  events: readonly T[]
): DeduplicationResult<T> {
  const seen = new Set<string>();
  const unique: T[] = [];
  let duplicateCount = 0;

  for (const event of events) {
    const key = String(event.seq_id);
    if (seen.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(key);
    unique.push(event);
  }

  unique.sort(
    (a, b) => Date.parse(a.tempoEvento) - Date.parse(b.tempoEvento)
  );

  return { items: unique, duplicateCount };
}

/**
 * Evaluates event-time staleness against the configured watermark tolerance.
 */
export function evaluateWatermarkStaleness(
  latestEventTime: string | null,
  nowMs: number = Date.now(),
  toleranceMs: number = CLINICAL_THRESHOLDS.watermarkToleranceMs
): WatermarkStatus {
  if (!latestEventTime) {
    return { isStale: true, latestEventTime: null, ageSeconds: null };
  }
  const eventMs = Date.parse(latestEventTime);
  if (!Number.isFinite(eventMs)) {
    return { isStale: true, latestEventTime, ageSeconds: null };
  }
  const deltaMs = Math.max(0, nowMs - eventMs);
  return {
    isStale: deltaMs > toleranceMs,
    latestEventTime,
    ageSeconds: Math.round(deltaMs / 1000),
  };
}

export function classifySpO2Status(
  value: number | null,
  windowAvg: number | null,
  isStale = false
): ClinicalStatus {
  if (isStale || value === null) {
    return 'stale';
  }
  const effective = windowAvg ?? value;
  if (effective < CLINICAL_THRESHOLDS.spo2CriticalBelow) {
    return 'critical';
  }
  if (
    value < CLINICAL_THRESHOLDS.spo2NormalMin ||
    effective < CLINICAL_THRESHOLDS.spo2NormalMin
  ) {
    return 'warning';
  }
  return 'normal';
}

export function classifyCo2Status(
  value: number | null,
  windowAvg: number | null,
  isStale = false
): ClinicalStatus {
  if (isStale || value === null) {
    return 'stale';
  }
  const effective = windowAvg ?? value;
  if (effective > CLINICAL_THRESHOLDS.co2CriticalAbove) {
    return 'critical';
  }
  if (
    value > CLINICAL_THRESHOLDS.co2WarningAbove ||
    effective > CLINICAL_THRESHOLDS.co2WarningAbove
  ) {
    return 'warning';
  }
  return 'normal';
}

export function classifyHeartRateStatus(
  bpm: number | null,
  isStale = false
): ClinicalStatus {
  if (isStale || bpm === null) {
    return 'stale';
  }
  if (bpm < 50 || bpm > 120) {
    return 'critical';
  }
  if (bpm < 60 || bpm > 100) {
    return 'warning';
  }
  return 'normal';
}

/**
 * Computes the 30-second Event-Time sliding-window average for SpO2 readings.
 * Critical trigger: 30s average < 90% -> `acionar_emergencia`.
 */
export function computeSpO2Window(
  samples: readonly SpO2Sample[],
  isStale = false
): SlidingWindowEvaluation {
  if (samples.length === 0) {
    return {
      latestValue: null,
      windowAverage: null,
      sampleCount: 0,
      latestEventTime: null,
      status: 'stale',
      triggerAction: null,
    };
  }

  const ordered = [...samples].sort(
    (a, b) => Date.parse(a.tempoEvento) - Date.parse(b.tempoEvento)
  );
  const latest = ordered[ordered.length - 1];
  const latestMs = Date.parse(latest.tempoEvento);
  const windowStartMs = latestMs - CLINICAL_THRESHOLDS.spo2WindowMs;

  const inWindow = ordered.filter((sample) => {
    const t = Date.parse(sample.tempoEvento);
    return Number.isFinite(t) && t >= windowStartMs && t <= latestMs;
  });

  const avg =
    inWindow.length > 0
      ? Number(
          (
            inWindow.reduce((sum, item) => sum + item.spo2, 0) / inWindow.length
          ).toFixed(1)
        )
      : latest.spo2;

  const status = classifySpO2Status(latest.spo2, avg, isStale);

  return {
    latestValue: latest.spo2,
    windowAverage: avg,
    sampleCount: inWindow.length,
    latestEventTime: latest.tempoEvento,
    status,
    triggerAction: status === 'critical' ? 'acionar_emergencia' : null,
  };
}

/**
 * Computes the 5-minute Event-Time sliding-window average for CO2 readings.
 * Critical trigger: 5m average > 1000 ppm -> `aumentar_exaustao`.
 */
export function computeCo2Window(
  samples: readonly AirQualitySample[],
  isStale = false
): SlidingWindowEvaluation {
  if (samples.length === 0) {
    return {
      latestValue: null,
      windowAverage: null,
      sampleCount: 0,
      latestEventTime: null,
      status: 'stale',
      triggerAction: null,
    };
  }

  const ordered = [...samples].sort(
    (a, b) => Date.parse(a.tempoEvento) - Date.parse(b.tempoEvento)
  );
  const latest = ordered[ordered.length - 1];
  const latestMs = Date.parse(latest.tempoEvento);
  const windowStartMs = latestMs - CLINICAL_THRESHOLDS.co2WindowMs;

  const inWindow = ordered.filter((sample) => {
    const t = Date.parse(sample.tempoEvento);
    return Number.isFinite(t) && t >= windowStartMs && t <= latestMs;
  });

  const avg =
    inWindow.length > 0
      ? Math.round(
          inWindow.reduce((sum, item) => sum + item.co2Ppm, 0) / inWindow.length
        )
      : Math.round(latest.co2Ppm);

  const status = classifyCo2Status(latest.co2Ppm, avg, isStale);

  return {
    latestValue: Math.round(latest.co2Ppm),
    windowAverage: avg,
    sampleCount: inWindow.length,
    latestEventTime: latest.tempoEvento,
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
