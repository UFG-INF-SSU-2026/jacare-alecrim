import { ESP32_CHANNELS } from '@/domain/thresholds';

import type { components, operations, paths } from './schema';

export const SENSOR_CHANNEL_ID = ESP32_CHANNELS.sensorChannelId;
export const ACTUATOR_CHANNEL_ID = ESP32_CHANNELS.actuatorChannelId;

export type FieldValue = components['schemas']['FieldValue'];
export type FieldMetadata = components['schemas']['FieldMetadata'];
export type Channel = components['schemas']['Channel'];
export type Reading = components['schemas']['Reading'];
export type Role = components['schemas']['Role'];
export type LoginPayload = components['schemas']['LoginPayload'];
export type TokenResponse = components['schemas']['TokenResponse'];
export type AcConfigStatus = components['schemas']['AcConfigStatus'];
export type AcThresholdPayload = components['schemas']['AcThresholdPayload'];
export type AcThresholdStatus = components['schemas']['AcThresholdStatus'];
export type HTTPValidationError = components['schemas']['HTTPValidationError'];
export type ValidationError = components['schemas']['ValidationError'];

export type HealthResponsePayload =
  paths['/health']['get']['responses'][200]['content']['application/json'];
export type HealthStatusResponse = HealthResponsePayload & { status: string };
export type HealthResponse = HealthStatusResponse;

export type ReadingsQueryParams = NonNullable<
  operations['readings_api_v1_channels__channel_id__readings_get']['parameters']['query']
>;

/**
 * Parses a backend field value to a finite number, or null if absent / "nan" / non-finite.
 * Preserves backend DHT "nan" semantics without inventing synthetic measurements.
 */
export function parseFiniteFieldNumber(value: FieldValue | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const trimmed = value.trim().toLowerCase();
  if (trimmed === '' || trimmed === 'nan') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isNanFieldValue(value: FieldValue | undefined): boolean {
  return typeof value === 'string' && value.trim().toLowerCase() === 'nan';
}
