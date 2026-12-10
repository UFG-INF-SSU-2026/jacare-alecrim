import type { ReadingsQueryParams } from '../types';

export const HEALTH_QUERY_KEY = ['health'] as const;
export const CHANNELS_QUERY_KEY = ['channels'] as const;
export const AC_THRESHOLD_QUERY_KEY = ['actuators', 'ac-threshold'] as const;

export function readingsQueryKey(
  channelId: number,
  params?: ReadingsQueryParams
) {
  return ['channels', channelId, 'readings', params ?? {}] as const;
}

export function latestReadingQueryKey(channelId: number) {
  return ['channels', channelId, 'latest'] as const;
}

/**
 * Canonical TanStack Query key registry for all FastAPI endpoints.
 */
export const queryKeys = {
  health: HEALTH_QUERY_KEY,
  channels: CHANNELS_QUERY_KEY,
  readings: readingsQueryKey,
  latestReading: latestReadingQueryKey,
  acThreshold: AC_THRESHOLD_QUERY_KEY,
} as const;
