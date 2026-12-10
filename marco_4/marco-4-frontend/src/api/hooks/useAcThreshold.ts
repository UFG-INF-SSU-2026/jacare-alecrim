import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationOptions,
  type UseMutationResult,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';

import { useAuthSession } from '../authSession';
import { ApiError, createApiClient, extractApiErrorMessage } from '../client';
import type { AcThresholdStatus } from '../types';

import { AC_THRESHOLD_QUERY_KEY } from './queryKeys';

export { AC_THRESHOLD_QUERY_KEY };

/** Short polling cadence while a TalkBack command is awaiting ESP32 confirmation (`status === 'sent'`) */
export const AC_THRESHOLD_SENT_POLL_INTERVAL_MS = 3_000;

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

/**
 * Enqueues a new AC temperature threshold command on `POST /api/v1/actuators/ac-threshold`
 * (requires `operator` role; returns `202 Accepted` with `status: 'sent'`).
 * Surfaces structured `ApiError` preserving HTTP status (`403`, `422`, `401`, `502`/`503`)
 * and exact FastAPI `detail` messages.
 */
export async function updateAcThreshold(
  thresholdC: number,
  baseUrl?: string
): Promise<AcThresholdStatus> {
  const client = createApiClient(baseUrl);

  const postThreshold = async () => {
    try {
      return await client.POST('/api/v1/actuators/ac-threshold', {
        body: { threshold_c: thresholdC },
      });
    } catch (networkError) {
      const message = extractApiErrorMessage(
        networkError,
        'Não foi possível conectar ao servidor para enviar o limite do ar-condicionado.'
      );
      throw new ApiError(message, 0, networkError);
    }
  };

  const { data, error, response } = await postThreshold();

  if (!response.ok || error !== undefined) {
    const fallback =
      response.status === 403
        ? 'Permissão insuficiente: requer papel operator'
        : response.status === 422
          ? 'Valor fora da faixa de protocolo permitida (-40.0 °C a 80.0 °C).'
          : response.status === 401
            ? 'Sessão expirada ou não autorizada (401).'
            : `Falha ao enviar limite do ar-condicionado (HTTP ${response.status})`;
    throw new ApiError(
      extractApiErrorMessage(error, fallback),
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
 * stops automatically once `applied`, `rejected`, or `idle`,
 * and stays disabled until authenticated (combined with any caller `enabled` gate).
 */
export function useAcThresholdStatus(
  options?: UseAcThresholdStatusOptions
): UseQueryResult<AcThresholdStatus, ApiError> {
  const { isAuthenticated } = useAuthSession();
  const { enabled: callerEnabled = true, ...restOptions } = options ?? {};

  return useQuery({
    queryKey: AC_THRESHOLD_QUERY_KEY,
    queryFn: ({ signal }) => fetchAcThresholdStatus(signal),
    staleTime: AC_THRESHOLD_SENT_POLL_INTERVAL_MS,
    refetchInterval: (query) =>
      query.state.data?.status === 'sent'
        ? AC_THRESHOLD_SENT_POLL_INTERVAL_MS
        : false,
    retry: 1,
    ...restOptions,
    enabled: isAuthenticated && callerEnabled,
  });
}

export type UseUpdateAcThresholdOptions = Omit<
  UseMutationOptions<AcThresholdStatus, ApiError, number>,
  'mutationFn'
>;

/**
 * Submits a new AC temperature limit to `POST /api/v1/actuators/ac-threshold`.
 * On `202 Accepted`, writes the returned `AcThresholdStatus` (`status: 'sent'`)
 * directly into `AC_THRESHOLD_QUERY_KEY` so UI confirmation states and short polling
 * activate immediately without waiting for the next poll cycle.
 */
export function useUpdateAcThreshold(
  options?: UseUpdateAcThresholdOptions
): UseMutationResult<AcThresholdStatus, ApiError, number> {
  const queryClient = useQueryClient();
  const { onSuccess, ...restOptions } = options ?? {};

  return useMutation<AcThresholdStatus, ApiError, number>({
    mutationFn: (thresholdC: number) => updateAcThreshold(thresholdC),
    ...restOptions,
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.setQueryData<AcThresholdStatus>(AC_THRESHOLD_QUERY_KEY, data);
      onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}
