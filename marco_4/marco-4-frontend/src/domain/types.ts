import type { FieldValue } from '@/api/types';
import type { ClinicalStatus } from '@/theme/colors';

/** Telemetry severity aligned with src/theme/colors.ts ClinicalStatus */
export type TelemetryStatus = Exclude<ClinicalStatus, 'actuatorActive'>;

/**
 * Explicit data provenance for every telemetry metric and actuator state:
 * - `live`: freshly confirmed from backend REST/WSS (Canal 3499366 / Canal 3540202)
 * - `cached`: last valid hardware reading preserved in memory after an API/network failure
 * - `unavailable`: never received, or backend reported null / "nan" / out-of-range value
 * - `simulated`: locally generated/evaluated app telemetry (SpO2, Heart Rate, CO2, app alerts)
 */
export type TelemetryOrigin = 'live' | 'cached' | 'unavailable' | 'simulated';

/** Provenance subset applicable to real ESP32 hardware channels (3499366 & 3540202) */
export type HardwareTelemetryOrigin = Exclude<TelemetryOrigin, 'simulated'>;

/** Physical relays published on Canal 3540202 (field1..field3) */
export type Esp32ActuatorId =
  | 'ar_condicionado_quarto'
  | 'umidificador_quarto'
  | 'ventilacao_quarto';

export type ActuatorRelayState = 'on' | 'off' | 'unavailable';

export type ActuatorId = Esp32ActuatorId | 'painel_enfermagem';

export type ActuatorActivationSource =
  | 'rule'
  | 'telemetry'
  | 'rule+telemetry'
  | 'standby'
  | 'stale';

export interface ActuatorState {
  id: ActuatorId;
  label: string;
  active: boolean;
  /** Semantic status used by UI badges/rails */
  status: ClinicalStatus;
  command: string;
  source: ActuatorActivationSource;
  reason: string;
}

export interface ClinicalAlert {
  id: string;
  code: string;
  severity: 'warning' | 'critical';
  targetActuator: ActuatorId;
  title: string;
  description: string;
  timestamp: string | null;
}

export interface IdentifiableSample {
  seq_id?: string | number | null;
  entry_id?: number | null;
}

export interface DeduplicationResult<T> {
  items: T[];
  duplicateCount: number;
}

/**
 * Safely parses sensor field values (number or numeric string) into a finite number.
 * Returns null for null, undefined, booleans, empty strings, "nan", NaN, or Infinity.
 */
export function parseNumericValue(value: FieldValue | unknown): number | null {
  if (value === null || value === undefined || typeof value === 'boolean') {
    return null;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

/**
 * Parses an ISO-8601 string or epoch millisecond number into epoch milliseconds.
 * Returns null if missing or invalid.
 */
export function parseTimestampMs(timestamp: string | number | null | undefined): number | null {
  if (timestamp === null || timestamp === undefined) {
    return null;
  }

  if (typeof timestamp === 'number') {
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  if (typeof timestamp === 'string') {
    const trimmed = timestamp.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

/**
 * Parses a binary actuator telemetry field (0 or 1).
 * Returns null when the field is missing, null, or invalid.
 */
export function parseBinaryActuatorState(value: FieldValue | unknown): boolean | null {
  const numeric = parseNumericValue(value);
  if (numeric === 1) {
    return true;
  }
  if (numeric === 0) {
    return false;
  }
  return null;
}

export function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export { deduplicateBySeqId } from './streamQuality';
