import {
  ACTUATOR_CHANNEL_ID,
  SENSOR_CHANNEL_ID,
  type FieldValue,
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
  ESP32_SENSOR_LIMITS,
  WATERMARK_THRESHOLDS,
} from './thresholds';
import {
  parseBinaryActuatorState,
  type ActuatorRelayState,
  type DeduplicationResult,
  type Esp32ActuatorId,
  type HardwareTelemetryOrigin,
  type TelemetryOrigin,
} from './types';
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
  tempoEvento: string | null;
}

export interface SpO2Sample extends SequencedEvent {
  tempoEvento: string;
  spo2: number;
  heartRate?: number;
}

export interface AirQualitySample extends SequencedEvent {
  tempoEvento: string;
  co2Ppm: number;
  temperatureC?: number | null;
  humidityPct?: number | null;
  gasPpm?: number | null;
}

export type SequencedDeduplicationResult<T extends SequencedEvent> =
  DeduplicationResult<T>;

export interface SlidingWindowEvaluation {
  origin: 'simulated';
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

export interface SensorMetricReading {
  value: number | null;
  origin: HardwareTelemetryOrigin;
  createdAt: string | null;
  isNan: boolean;
}

export interface RoomEnvironmentSnapshot {
  /** Simulated indoor CO2 stream (`LeituraQualidadeAr`) */
  co2: SlidingWindowEvaluation;
  /** Physical DHT22 temperature (`Canal 3499366 · field1`) */
  temperature: SensorMetricReading;
  /** Physical DHT22 relative humidity (`Canal 3499366 · field2`) */
  humidity: SensorMetricReading;
  /** Physical MQ-2 flammable gas (`Canal 3499366 · field3`) */
  gas: SensorMetricReading;
  /** Scalar convenience aliases mirroring `temperature.value` / `humidity.value` / `gas.value` (null when unavailable) */
  temperatureC: number | null;
  humidityPct: number | null;
  gasPpm: number | null;
  /** Channel 3499366 provenance state (`live` | `cached` | `unavailable`) */
  sensorOrigin: HardwareTelemetryOrigin;
  /** Real server `created_at` timestamp from Canal 3499366 (never fabricated) */
  sensorCreatedAt: string | null;
  hasNanSensorField: boolean;
}

export type ActuatorKey = Esp32ActuatorId;

export interface ActuatorStateItem {
  id: Esp32ActuatorId;
  field: 'field1' | 'field2' | 'field3';
  label: string;
  deviceCode: string;
  /** Confirmed relay state from Canal 3540202: `true` = Ligado, `false` = Desligado, `null` = Indisponível */
  isOn: boolean | null;
  state: ActuatorRelayState;
  origin: HardwareTelemetryOrigin;
  createdAt: string | null;
  stateLabel: 'Ligado' | 'Desligado' | 'Indisponível';
  status: ClinicalStatus;
  detail: string;
}

export interface AppCalculatedAction {
  id: 'app-action-spo2-emergency' | 'app-action-co2-exhaust';
  target: 'painel_enfermagem' | 'ar_condicionado_quarto';
  label: string;
  actionCode: 'acionar_emergencia' | 'aumentar_exaustao';
  origin: 'simulated';
  active: boolean;
  status: ClinicalStatus;
  stateLabel: string;
  detail: string;
  eventTime: string | null;
}

export interface WardTicket {
  id: string;
  role: 'Enfermagem' | 'Higienização';
  severity: 'warning' | 'critical';
  title: string;
  actionCode: 'acionar_emergencia' | 'aumentar_exaustao';
  eventTime: string | null;
}

export interface WardDashboardSnapshot {
  roomId: string;
  patientId: string;
  overallStatus: ClinicalStatus;
  spo2: SlidingWindowEvaluation;
  heartRateBpm: number | null;
  heartRateStatus: ClinicalStatus;
  heartRateOrigin: 'simulated';
  environment: RoomEnvironmentSnapshot;
  /** Confirmed physical ESP32 relays from Canal 3540202 (field1..field3 only) */
  esp32Actuators: ActuatorStateItem[];
  /** Alias for `esp32Actuators` containing ONLY confirmed Canal 3540202 relays */
  actuators: ActuatorStateItem[];
  actuatorOrigin: HardwareTelemetryOrigin;
  actuatorCreatedAt: string | null;
  /** Local app-calculated actions/alerts from simulated SpO2 & CO2 (NOT confirmed by ESP32) */
  appCalculatedActions: AppCalculatedAction[];
  tickets: WardTicket[];
  watermark: WatermarkStatus;
  duplicateSeqIdCount: number;
}

/**
 * Deduplicates incoming telemetry events by `seq_id` via the canonical
 * `deduplicateBySeqId` helper in `streamQuality.ts`, preserving chronological Event-Time order
 * without fabricating synthetic timestamps when `tempoEvento` is null.
 */
export function deduplicateReadingsBySeqId<T extends SequencedEvent>(
  events: readonly T[]
): DeduplicationResult<T> {
  const deduped = deduplicateBySeqId(events);
  const indexed = deduped.items.map((item, order) => ({
    item,
    order,
    ts: item.tempoEvento ? Date.parse(item.tempoEvento) : Number.NaN,
  }));

  indexed.sort((a, b) => {
    const aValid = Number.isFinite(a.ts);
    const bValid = Number.isFinite(b.ts);
    if (aValid && bValid) {
      return a.ts - b.ts || a.order - b.order;
    }
    if (aValid && !bValid) return 1;
    if (!aValid && bValid) return -1;
    return a.order - b.order;
  });

  return {
    items: indexed.map((entry) => entry.item),
    duplicateCount: deduped.duplicateCount,
  };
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
 * Computes the 30-second Event-Time sliding-window average for simulated SpO2 readings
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
      origin: 'simulated',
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
    origin: 'simulated',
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
 * Computes the 5-minute Event-Time sliding-window average for simulated CO2 readings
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
      origin: 'simulated',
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
    origin: 'simulated',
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

function buildEsp32RelayItem(params: {
  id: Esp32ActuatorId;
  field: 'field1' | 'field2' | 'field3';
  label: string;
  deviceCode: string;
  rawValue: FieldValue | undefined;
  channelOrigin: HardwareTelemetryOrigin;
  createdAt: string | null;
}): ActuatorStateItem {
  const { id, field, label, deviceCode, rawValue, channelOrigin, createdAt } =
    params;

  if (channelOrigin === 'unavailable') {
    return {
      id,
      field,
      label,
      deviceCode,
      isOn: null,
      state: 'unavailable',
      origin: 'unavailable',
      createdAt: null,
      stateLabel: 'Indisponível',
      status: 'stale',
      detail: `Canal ${ACTUATOR_CHANNEL_ID} · ${field} sem leitura confirmada`,
    };
  }

  const binary = parseBinaryActuatorState(rawValue);
  if (binary === null) {
    return {
      id,
      field,
      label,
      deviceCode,
      isOn: null,
      state: 'unavailable',
      origin: 'unavailable',
      createdAt,
      stateLabel: 'Indisponível',
      status: 'stale',
      detail: `Canal ${ACTUATOR_CHANNEL_ID} · ${field} ausente ou inválido`,
    };
  }

  if (binary) {
    return {
      id,
      field,
      label,
      deviceCode,
      isOn: true,
      state: 'on',
      origin: channelOrigin,
      createdAt,
      stateLabel: 'Ligado',
      status: 'actuatorActive',
      detail: `Canal ${ACTUATOR_CHANNEL_ID} · ${field} confirmado ligado pelo ESP32`,
    };
  }

  return {
    id,
    field,
    label,
    deviceCode,
    isOn: false,
    state: 'off',
    origin: channelOrigin,
    createdAt,
    stateLabel: 'Desligado',
    status: 'stale',
    detail: `Canal ${ACTUATOR_CHANNEL_ID} · ${field} confirmado desligado pelo ESP32`,
  };
}

/**
 * Separates confirmed physical ESP32 actuators (Canal 3540202 `field1..field3` ONLY)
 * from local app-calculated clinical/environmental actions (`aumentar_exaustao` and
 * `acionar_emergencia` on `painel_enfermagem`) and clinical tickets.
 */
export function deriveActuatorsAndTickets(params: {
  latestActuatorReading: Reading | null;
  actuatorOrigin?: HardwareTelemetryOrigin;
  spo2Eval: SlidingWindowEvaluation;
  co2Eval: SlidingWindowEvaluation;
}): {
  esp32Actuators: ActuatorStateItem[];
  actuators: ActuatorStateItem[];
  actuatorOrigin: HardwareTelemetryOrigin;
  actuatorCreatedAt: string | null;
  appCalculatedActions: AppCalculatedAction[];
  tickets: WardTicket[];
} {
  const { latestActuatorReading, spo2Eval, co2Eval } = params;

  const requestedOrigin: HardwareTelemetryOrigin =
    params.actuatorOrigin ?? (latestActuatorReading ? 'live' : 'unavailable');
  const effectiveChannelOrigin: HardwareTelemetryOrigin =
    latestActuatorReading === null ? 'unavailable' : requestedOrigin;
  const actuatorCreatedAt =
    effectiveChannelOrigin === 'unavailable'
      ? null
      : (latestActuatorReading?.created_at ?? null);

  const esp32Actuators: ActuatorStateItem[] = [
    buildEsp32RelayItem({
      id: 'ar_condicionado_quarto',
      field: 'field1',
      label: 'Ar-condicionado',
      deviceCode: `canal-${ACTUATOR_CHANNEL_ID}-f1`,
      rawValue: latestActuatorReading?.fields.field1,
      channelOrigin: effectiveChannelOrigin,
      createdAt: actuatorCreatedAt,
    }),
    buildEsp32RelayItem({
      id: 'umidificador_quarto',
      field: 'field2',
      label: 'Umidificador',
      deviceCode: `canal-${ACTUATOR_CHANNEL_ID}-f2`,
      rawValue: latestActuatorReading?.fields.field2,
      channelOrigin: effectiveChannelOrigin,
      createdAt: actuatorCreatedAt,
    }),
    buildEsp32RelayItem({
      id: 'ventilacao_quarto',
      field: 'field3',
      label: 'Ventilação do quarto',
      deviceCode: `canal-${ACTUATOR_CHANNEL_ID}-f3`,
      rawValue: latestActuatorReading?.fields.field3,
      channelOrigin: effectiveChannelOrigin,
      createdAt: actuatorCreatedAt,
    }),
  ];

  const hasAnyValidActuator = esp32Actuators.some((a) => a.isOn !== null);
  const resolvedActuatorOrigin: HardwareTelemetryOrigin = hasAnyValidActuator
    ? effectiveChannelOrigin
    : 'unavailable';

  const isCo2Critical = co2Eval.status === 'critical';
  const isSpo2Critical = spo2Eval.status === 'critical';

  const appCalculatedActions: AppCalculatedAction[] = [];
  const tickets: WardTicket[] = [];

  if (isSpo2Critical) {
    appCalculatedActions.push({
      id: 'app-action-spo2-emergency',
      target: 'painel_enfermagem',
      label: 'Painel de enfermagem',
      actionCode: 'acionar_emergencia',
      origin: 'simulated',
      active: true,
      status: 'critical',
      stateLabel: 'Emergência ativa',
      detail: `SpO2 média 30s em ${spo2Eval.windowAverage ?? '--'}% (< 90%) · alerta calculado localmente no app (não confirmado pelo ESP32)`,
      eventTime: spo2Eval.latestEventTime,
    });
    tickets.push({
      id: 'ticket-spo2-emergency',
      role: 'Enfermagem',
      severity: 'critical',
      title: `Dessaturação crítica em ${WARD_PATIENT_ID} (Média 30s: ${spo2Eval.windowAverage ?? '--'}%)`,
      actionCode: 'acionar_emergencia',
      eventTime: spo2Eval.latestEventTime,
    });
  }

  if (isCo2Critical) {
    appCalculatedActions.push({
      id: 'app-action-co2-exhaust',
      target: 'ar_condicionado_quarto',
      label: 'Recomendação de exaustão (CO2)',
      actionCode: 'aumentar_exaustao',
      origin: 'simulated',
      active: true,
      status: 'critical',
      stateLabel: 'Exaustão sugerida',
      detail: `CO2 média 5 min em ${co2Eval.windowAverage ?? '--'} ppm (> 1000 ppm) · ação calculada localmente no app (não confirmada pelo ESP32)`,
      eventTime: co2Eval.latestEventTime,
    });
    tickets.push({
      id: 'ticket-co2-hygiene',
      role: 'Higienização',
      severity: 'critical',
      title: `CO2 acima de 1000 ppm em ${WARD_ROOM_ID} (Média 5m: ${co2Eval.windowAverage ?? '--'} ppm)`,
      actionCode: 'aumentar_exaustao',
      eventTime: co2Eval.latestEventTime,
    });
  }

  return {
    esp32Actuators,
    actuators: esp32Actuators,
    actuatorOrigin: resolvedActuatorOrigin,
    actuatorCreatedAt,
    appCalculatedActions,
    tickets,
  };
}

/**
 * Generates deterministic simulated baseline physiological (SpO2 / HR) and CO2 window samples
 * anchored to `nowMs` when the ThingSpeak hardware channels only emit DHT + Gas + Actuators.
 */
export function buildClinicalBaselineStreams(nowMs: number): {
  spo2Samples: SpO2Sample[];
  co2Samples: AirQualitySample[];
} {
  const spo2Values = [97, 98, 97, 98];
  const spo2Samples: SpO2Sample[] = spo2Values.map((spo2, idx) => ({
    seq_id: `spo2-base-${idx + 1}`,
    tempoEvento: new Date(
      nowMs - (spo2Values.length - 1 - idx) * 8_000
    ).toISOString(),
    spo2,
    heartRate: 72 + (idx % 2),
  }));

  const co2Values = [615, 628, 634, 642, 638];
  const co2Samples: AirQualitySample[] = co2Values.map((co2Ppm, idx) => ({
    seq_id: `co2-base-${idx + 1}`,
    tempoEvento: new Date(
      nowMs - (co2Values.length - 1 - idx) * 60_000
    ).toISOString(),
    co2Ppm,
  }));

  return { spo2Samples, co2Samples };
}

function parseSensorMetric(params: {
  raw: FieldValue | undefined;
  min: number;
  max: number;
  channelOrigin: HardwareTelemetryOrigin;
  createdAt: string | null;
}): SensorMetricReading {
  const { raw, min, max, channelOrigin, createdAt } = params;

  if (channelOrigin === 'unavailable') {
    return {
      value: null,
      origin: 'unavailable',
      createdAt: null,
      isNan: false,
    };
  }

  const isNan = isNanFieldValue(raw);
  const parsed = parseFiniteFieldNumber(raw);

  if (parsed === null || parsed < min || parsed > max) {
    return {
      value: null,
      origin: 'unavailable',
      createdAt,
      isNan,
    };
  }

  return {
    value: parsed,
    origin: channelOrigin,
    createdAt,
    isNan: false,
  };
}

function highestSeverity(statuses: readonly ClinicalStatus[]): ClinicalStatus {
  if (statuses.includes('critical')) return 'critical';
  if (statuses.includes('warning')) return 'warning';
  if (statuses.includes('stale')) return 'stale';
  return 'normal';
}

/**
 * Builds the complete ward dashboard snapshot by merging real ESP32 channel readings
 * (`3499366` Sensores & `3540202` Atuadores) with explicit provenance states
 * (`live` | `cached` | `unavailable`) and simulated Event-Time clinical streams (`simulated`).
 * Never invents numeric sensor fallbacks or fabricated `created_at` timestamps.
 */
export function buildWardDashboardSnapshot(params: {
  sensorReadings: readonly Reading[];
  actuatorReadings: readonly Reading[];
  sensorOrigin?: HardwareTelemetryOrigin;
  actuatorOrigin?: HardwareTelemetryOrigin;
  spo2Samples?: readonly SpO2Sample[];
  co2Samples?: readonly AirQualitySample[];
  nowMs?: number;
}): WardDashboardSnapshot {
  const nowMs = params.nowMs ?? Date.now();

  // Deduplicate hardware readings by entry_id preserving real server created_at (never nowIso)
  const sequencedSensorReadings = params.sensorReadings
    .filter((r) => r.channel_id === SENSOR_CHANNEL_ID)
    .map((r, idx) => ({
      seq_id: r.entry_id ?? `sensor-${r.created_at ?? idx}`,
      tempoEvento: r.created_at ?? null,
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
      tempoEvento: r.created_at ?? null,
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

  // Latest event timestamp uses real hardware timestamps when present
  // (never masked by synthetic baseline Date.now() clocks), plus any explicit clinical streams.
  const hardwareTimestamps = [
    latestSensor?.created_at ?? null,
    latestActuator?.created_at ?? null,
  ].filter((t): t is string => t !== null && Number.isFinite(Date.parse(t)));

  const explicitClinicalTimestamps = [
    params.spo2Samples
      ? (dedupSpo2.items[dedupSpo2.items.length - 1]?.tempoEvento ?? null)
      : null,
    params.co2Samples
      ? (dedupCo2.items[dedupCo2.items.length - 1]?.tempoEvento ?? null)
      : null,
  ].filter((t): t is string => t !== null && Number.isFinite(Date.parse(t)));

  const fallbackTimestamps = [
    dedupSpo2.items[dedupSpo2.items.length - 1]?.tempoEvento ?? null,
    dedupCo2.items[dedupCo2.items.length - 1]?.tempoEvento ?? null,
  ].filter((t): t is string => t !== null && Number.isFinite(Date.parse(t)));

  const candidateTimestamps =
    hardwareTimestamps.length > 0 || explicitClinicalTimestamps.length > 0
      ? [...hardwareTimestamps, ...explicitClinicalTimestamps]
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

  const requestedSensorOrigin: HardwareTelemetryOrigin =
    params.sensorOrigin ?? (latestSensor ? 'live' : 'unavailable');
  const effectiveSensorChannelOrigin: HardwareTelemetryOrigin =
    latestSensor === null ? 'unavailable' : requestedSensorOrigin;
  const sensorCreatedAt =
    effectiveSensorChannelOrigin === 'unavailable'
      ? null
      : (latestSensor?.created_at ?? null);

  const temperature = parseSensorMetric({
    raw: latestSensor?.fields.field1,
    min: ESP32_SENSOR_LIMITS.temperatureC.min,
    max: ESP32_SENSOR_LIMITS.temperatureC.max,
    channelOrigin: effectiveSensorChannelOrigin,
    createdAt: sensorCreatedAt,
  });
  const humidity = parseSensorMetric({
    raw: latestSensor?.fields.field2,
    min: ESP32_SENSOR_LIMITS.humidityPct.min,
    max: ESP32_SENSOR_LIMITS.humidityPct.max,
    channelOrigin: effectiveSensorChannelOrigin,
    createdAt: sensorCreatedAt,
  });
  const gas = parseSensorMetric({
    raw: latestSensor?.fields.field3,
    min: ESP32_SENSOR_LIMITS.gasPpm.min,
    max: ESP32_SENSOR_LIMITS.gasPpm.max,
    channelOrigin: effectiveSensorChannelOrigin,
    createdAt: sensorCreatedAt,
  });

  const hasAnyValidSensorField =
    temperature.value !== null ||
    humidity.value !== null ||
    gas.value !== null;
  const resolvedSensorOrigin: HardwareTelemetryOrigin = hasAnyValidSensorField
    ? effectiveSensorChannelOrigin
    : 'unavailable';

  const hasNanSensorField =
    effectiveSensorChannelOrigin !== 'unavailable' &&
    (temperature.isNan || humidity.isNan || gas.isNan);

  const {
    esp32Actuators,
    actuators,
    actuatorOrigin,
    actuatorCreatedAt,
    appCalculatedActions,
    tickets,
  } = deriveActuatorsAndTickets({
    latestActuatorReading: latestActuator,
    actuatorOrigin: params.actuatorOrigin,
    spo2Eval,
    co2Eval,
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
    heartRateOrigin: 'simulated',
    environment: {
      co2: co2Eval,
      temperature,
      humidity,
      gas,
      temperatureC: temperature.value,
      humidityPct: humidity.value,
      gasPpm: gas.value,
      sensorOrigin: resolvedSensorOrigin,
      sensorCreatedAt,
      hasNanSensorField,
    },
    esp32Actuators,
    actuators,
    actuatorOrigin,
    actuatorCreatedAt,
    appCalculatedActions,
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

/** Formats a TelemetryOrigin badge label preserving real `createdAt` clock for cached readings */
export function formatProvenanceLabel(
  origin: TelemetryOrigin,
  createdAt?: string | null
): string {
  switch (origin) {
    case 'simulated':
      return 'Simulado';
    case 'live':
      return 'Ao vivo';
    case 'cached':
      return createdAt
        ? `Última leitura · ${formatEventClock(createdAt)}`
        : 'Última leitura';
    case 'unavailable':
    default:
      return 'Indisponível';
  }
}
