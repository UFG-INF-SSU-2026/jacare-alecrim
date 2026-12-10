import { useQuery, type UseQueryOptions, type UseQueryResult } from '@tanstack/react-query';

import { ApiError, createApiClient } from '../client';
import type { HealthStatusResponse } from '../types';

import { HEALTH_QUERY_KEY } from './queryKeys';

export { HEALTH_QUERY_KEY };

export async function fetchHealthStatus(signal?: AbortSignal): Promise<HealthStatusResponse> {
  const client = createApiClient();
  const { data, error, response } = await client.GET('/health', { signal });

  if (!response.ok || error !== undefined) {
    throw new ApiError(
      `Health check failed with status ${response.status}`,
      response.status,
      error
    );
  }

  if (!data || typeof data.status !== 'string') {
    throw new ApiError('Invalid /health response payload', response.status, data);
  }

  return { ...data, status: data.status };
}

export type UseHealthStatusOptions = Omit<
  UseQueryOptions<HealthStatusResponse, ApiError, HealthStatusResponse, typeof HEALTH_QUERY_KEY>,
  'queryKey' | 'queryFn'
>;

export function useHealthStatus(
  options?: UseHealthStatusOptions
): UseQueryResult<HealthStatusResponse, ApiError> {
  return useQuery({
    queryKey: HEALTH_QUERY_KEY,
    queryFn: ({ signal }) => fetchHealthStatus(signal),
    staleTime: 10_000,
    refetchInterval: 15_000,
    retry: 1,
    ...options,
  });
}
