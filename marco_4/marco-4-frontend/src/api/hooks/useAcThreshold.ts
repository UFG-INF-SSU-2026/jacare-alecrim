import {
  useQuery,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';

import { useAuthSession } from '../authSession';
import { ApiError, createApiClient, extractApiErrorMessage } from '../client';
import type { AcThresholdStatus } from '../types';

import { AC_THRESHOLD_QUERY_KEY } from './queryKeys';

export { AC_THRESHOLD_QUERY_KEY };

export async function fetchAcThresholdStatus(
  signal?: AbortSignal
): Promise<AcThresholdStatus> {
  const client = createApiClient();
  const { data, error, response } = await client.GET(
    '/api/v1/actuators/ac-threshold',
    { signal }
  );

  if (!response.ok || error !== undefined) {
    throw new ApiError(
      extractApiErrorMessage(
        error,
        `Failed to fetch AC threshold status (HTTP ${response.status})`
      ),
      response.status,
      error
    );
  }

  if (!data || typeof data !== 'object' || typeof data.status !== 'string') {
    throw new ApiError(
      'Invalid /api/v1/actuators/ac-threshold response payload',
      response.status,
      data
    );
  }

  return data;
}

export type UseAcThresholdStatusOptions = Omit<
  UseQueryOptions<
    AcThresholdStatus,
    ApiError,
    AcThresholdStatus,
    typeof AC_THRESHOLD_QUERY_KEY
  >,
  'queryKey' | 'queryFn'
>;

/**
 * Fetches reconciled AC threshold command state from GET /api/v1/actuators/ac-threshold.
 * Polls briefly while a command is in `sent` state awaiting ESP32 confirmation,
 * and stays disabled until authenticated (and combined with any caller `enabled` gate).
 */
export function useAcThresholdStatus(
  options?: UseAcThresholdStatusOptions
): UseQueryResult<AcThresholdStatus, ApiError> {
  const { isAuthenticated } = useAuthSession();
  const { enabled: callerEnabled = true, ...restOptions } = options ?? {};

  return useQuery({
    queryKey: AC_THRESHOLD_QUERY_KEY,
    queryFn: ({ signal }) => fetchAcThresholdStatus(signal),
    staleTime: 3_000,
    refetchInterval: (query) =>
      query.state.data?.status === 'sent' ? 3_000 : false,
    retry: 1,
    ...restOptions,
    enabled: isAuthenticated && callerEnabled,
  });
}
