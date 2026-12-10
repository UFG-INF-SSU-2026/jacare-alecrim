import {
  useQuery,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';

import { useAuthSession } from '../authSession';
import { ApiError, createApiClient, extractApiErrorMessage } from '../client';
import {
  SENSOR_CHANNEL_ID,
  type Reading,
  type ReadingsQueryParams,
} from '../types';

import { latestReadingQueryKey, readingsQueryKey } from './queryKeys';

export { latestReadingQueryKey, readingsQueryKey };

export async function fetchChannelReadings(
  channelId: number,
  params?: ReadingsQueryParams,
  signal?: AbortSignal
): Promise<Reading[]> {
  const client = createApiClient();
  const { data, error, response } = await client.GET(
    '/api/v1/channels/{channel_id}/readings',
    {
      params: {
        path: { channel_id: channelId },
        query: params,
      },
      signal,
    }
  );

  if (!response.ok || error !== undefined) {
    throw new ApiError(
      extractApiErrorMessage(
        error,
        `Failed to fetch readings for channel ${channelId} (HTTP ${response.status})`
      ),
      response.status,
      error
    );
  }

  if (!Array.isArray(data)) {
    throw new ApiError(
      `Invalid readings payload for channel ${channelId}`,
      response.status,
      data
    );
  }

  return data;
}

export async function fetchLatestChannelReading(
  channelId: number,
  signal?: AbortSignal
): Promise<Reading> {
  const client = createApiClient();
  const { data, error, response } = await client.GET(
    '/api/v1/channels/{channel_id}/latest',
    {
      params: {
        path: { channel_id: channelId },
      },
      signal,
    }
  );

  if (!response.ok || error !== undefined) {
    throw new ApiError(
      extractApiErrorMessage(
        error,
        `Failed to fetch latest reading for channel ${channelId} (HTTP ${response.status})`
      ),
      response.status,
      error
    );
  }

  if (!data || typeof data !== 'object' || !Number.isInteger(data.channel_id)) {
    throw new ApiError(
      `Invalid latest reading payload for channel ${channelId}`,
      response.status,
      data
    );
  }

  return data;
}

export type UseLatestReadingsOptions = Omit<
  UseQueryOptions<
    Reading[],
    ApiError,
    Reading[],
    ReturnType<typeof readingsQueryKey>
  >,
  'queryKey' | 'queryFn'
>;

/**
 * Fetches recent readings from GET /api/v1/channels/{channel_id}/readings
 * using EXPO_PUBLIC_API_URL. Defaults to the ward sensor channel (3499366).
 * Gated on authentication so unauthenticated screens never spam 401 responses.
 */
export function useLatestReadings(
  channelId: number = SENSOR_CHANNEL_ID,
  params?: ReadingsQueryParams,
  options?: UseLatestReadingsOptions
): UseQueryResult<Reading[], ApiError> {
  const { isAuthenticated } = useAuthSession();
  const isValidChannel = Number.isInteger(channelId) && channelId > 0;
  const queryParams: ReadingsQueryParams = { limit: 100, ...params };
  const { enabled: callerEnabled = true, ...restOptions } = options ?? {};

  return useQuery({
    queryKey: readingsQueryKey(channelId, queryParams),
    queryFn: ({ signal }) => fetchChannelReadings(channelId, queryParams, signal),
    staleTime: 3_000,
    refetchInterval: 5_000,
    retry: 1,
    ...restOptions,
    enabled: isValidChannel && isAuthenticated && callerEnabled,
  });
}

export type UseLatestChannelReadingOptions = Omit<
  UseQueryOptions<
    Reading,
    ApiError,
    Reading,
    ReturnType<typeof latestReadingQueryKey>
  >,
  'queryKey' | 'queryFn'
>;

/**
 * Fetches the single most recent reading from GET /api/v1/channels/{channel_id}/latest.
 * Gated on authentication.
 */
export function useLatestChannelReading(
  channelId: number = SENSOR_CHANNEL_ID,
  options?: UseLatestChannelReadingOptions
): UseQueryResult<Reading, ApiError> {
  const { isAuthenticated } = useAuthSession();
  const isValidChannel = Number.isInteger(channelId) && channelId > 0;
  const { enabled: callerEnabled = true, ...restOptions } = options ?? {};

  return useQuery({
    queryKey: latestReadingQueryKey(channelId),
    queryFn: ({ signal }) => fetchLatestChannelReading(channelId, signal),
    staleTime: 3_000,
    refetchInterval: 5_000,
    retry: 1,
    ...restOptions,
    enabled: isValidChannel && isAuthenticated && callerEnabled,
  });
}
