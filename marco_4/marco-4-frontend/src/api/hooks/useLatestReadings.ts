import { useQuery, type UseQueryOptions, type UseQueryResult } from '@tanstack/react-query';

import { ApiError, createApiClient } from '../client';
import {
  SENSOR_CHANNEL_ID,
  normalizeReading,
  normalizeReadingsResponse,
  type Reading,
  type ReadingsQueryParams,
} from '../types';

export function readingsQueryKey(channelId: number, params?: ReadingsQueryParams) {
  return ['channels', channelId, 'readings', params ?? {}] as const;
}

export function latestReadingQueryKey(channelId: number) {
  return ['channels', channelId, 'latest'] as const;
}

export async function fetchChannelReadings(
  channelId: number,
  params?: ReadingsQueryParams,
  signal?: AbortSignal
): Promise<Reading[]> {
  const client = createApiClient();
  const { data, error, response } = await client.GET('/api/v1/channels/{channel_id}/readings', {
    params: {
      path: { channel_id: channelId },
      query: params,
    },
    signal,
  });

  if (!response.ok || error !== undefined) {
    throw new ApiError(
      `Failed to fetch readings for channel ${channelId} (HTTP ${response.status})`,
      response.status,
      error
    );
  }

  try {
    return normalizeReadingsResponse(data);
  } catch {
    throw new ApiError(
      `Invalid readings payload for channel ${channelId}`,
      response.status,
      data
    );
  }
}

export async function fetchLatestChannelReading(
  channelId: number,
  signal?: AbortSignal
): Promise<Reading> {
  const client = createApiClient();
  const { data, error, response } = await client.GET('/api/v1/channels/{channel_id}/latest', {
    params: {
      path: { channel_id: channelId },
    },
    signal,
  });

  if (!response.ok || error !== undefined) {
    throw new ApiError(
      `Failed to fetch latest reading for channel ${channelId} (HTTP ${response.status})`,
      response.status,
      error
    );
  }

  try {
    return normalizeReading(data);
  } catch {
    throw new ApiError(
      `Invalid latest reading payload for channel ${channelId}`,
      response.status,
      data
    );
  }
}

export type UseLatestReadingsOptions = Omit<
  UseQueryOptions<Reading[], ApiError, Reading[], ReturnType<typeof readingsQueryKey>>,
  'queryKey' | 'queryFn'
>;

/**
 * Fetches recent readings from GET /api/v1/channels/{channel_id}/readings
 * using EXPO_PUBLIC_API_URL. Defaults to the ward sensor channel (3499366).
 */
export function useLatestReadings(
  channelId: number = SENSOR_CHANNEL_ID,
  params?: ReadingsQueryParams,
  options?: UseLatestReadingsOptions
): UseQueryResult<Reading[], ApiError> {
  const isValidChannel = Number.isInteger(channelId) && channelId > 0;
  const queryParams: ReadingsQueryParams = { limit: 100, ...params };

  return useQuery({
    queryKey: readingsQueryKey(channelId, queryParams),
    queryFn: ({ signal }) => fetchChannelReadings(channelId, queryParams, signal),
    enabled: isValidChannel && (options?.enabled ?? true),
    staleTime: 3_000,
    refetchInterval: 5_000,
    retry: 1,
    ...options,
  });
}

export type UseLatestChannelReadingOptions = Omit<
  UseQueryOptions<Reading, ApiError, Reading, ReturnType<typeof latestReadingQueryKey>>,
  'queryKey' | 'queryFn'
>;

/**
 * Fetches the single most recent reading from GET /api/v1/channels/{channel_id}/latest.
 */
export function useLatestChannelReading(
  channelId: number = SENSOR_CHANNEL_ID,
  options?: UseLatestChannelReadingOptions
): UseQueryResult<Reading, ApiError> {
  const isValidChannel = Number.isInteger(channelId) && channelId > 0;

  return useQuery({
    queryKey: latestReadingQueryKey(channelId),
    queryFn: ({ signal }) => fetchLatestChannelReading(channelId, signal),
    enabled: isValidChannel && (options?.enabled ?? true),
    staleTime: 3_000,
    refetchInterval: 5_000,
    retry: 1,
    ...options,
  });
}
