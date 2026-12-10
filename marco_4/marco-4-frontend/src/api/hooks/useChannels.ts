import {
  useQuery,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';

import { useAuthSession } from '../authSession';
import { ApiError, createApiClient, extractApiErrorMessage } from '../client';
import type { Channel } from '../types';

import { CHANNELS_QUERY_KEY } from './queryKeys';

export { CHANNELS_QUERY_KEY };

export async function fetchChannels(signal?: AbortSignal): Promise<Channel[]> {
  const client = createApiClient();
  const { data, error, response } = await client.GET('/api/v1/channels', {
    signal,
  });

  if (!response.ok || error !== undefined) {
    throw new ApiError(
      extractApiErrorMessage(
        error,
        `Failed to load channels (HTTP ${response.status})`
      ),
      response.status,
      error
    );
  }

  if (!Array.isArray(data)) {
    throw new ApiError(
      'Invalid /api/v1/channels response payload',
      response.status,
      data
    );
  }

  return data;
}

export type UseChannelsOptions = Omit<
  UseQueryOptions<Channel[], ApiError, Channel[], typeof CHANNELS_QUERY_KEY>,
  'queryKey' | 'queryFn'
>;

export function useChannels(
  options?: UseChannelsOptions
): UseQueryResult<Channel[], ApiError> {
  const { isAuthenticated } = useAuthSession();
  const { enabled: callerEnabled = true, ...restOptions } = options ?? {};

  return useQuery({
    queryKey: CHANNELS_QUERY_KEY,
    queryFn: ({ signal }) => fetchChannels(signal),
    staleTime: 5 * 60_000,
    retry: 2,
    ...restOptions,
    enabled: isAuthenticated && callerEnabled,
  });
}
