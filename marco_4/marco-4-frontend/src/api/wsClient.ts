import type { QueryClient } from '@tanstack/react-query';

import { getApiBaseUrl } from './client';
import {
  AC_THRESHOLD_QUERY_KEY,
  latestReadingQueryKey,
} from './hooks/queryKeys';
import {
  ACTUATOR_CHANNEL_ID,
  SENSOR_CHANNEL_ID,
  type Reading,
  type ReadingsQueryParams,
} from './types';

export const WS_READINGS_PATH = '/api/v1/ws/readings';
export const WS_CLOSE_POLICY_VIOLATION = 1008;
export const WS_AUTH_REJECTED_REASON =
  'Conexão WebSocket rejeitada por autenticação inválida ou expirada (1008). Faça login novamente.';

export const DEFAULT_WS_BASE_RECONNECT_DELAY_MS = 1_000;
export const DEFAULT_WS_MAX_RECONNECT_DELAY_MS = 30_000;

export type WebSocketConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'auth_rejected';

const SUPPORTED_CHANNEL_IDS = new Set<number>([
  SENSOR_CHANNEL_ID,
  ACTUATOR_CHANNEL_ID,
]);

/**
 * Derives `wss://.../api/v1/ws/readings?token=<encodedToken>` from `https://...`
 * (or `ws://...` from `http://...`), using `getApiBaseUrl()` by default.
 */
export function getWebSocketUrl(
  accessToken: string,
  explicitBaseUrl?: string
): string {
  const baseUrl = (explicitBaseUrl ?? getApiBaseUrl()).trim().replace(/\/+$/, '');
  const url = new URL(baseUrl);

  if (url.protocol === 'https:') {
    url.protocol = 'wss:';
  } else if (url.protocol === 'http:') {
    url.protocol = 'ws:';
  }

  const normalizedPrefix = url.pathname.replace(/\/+$/, '');
  url.pathname = `${normalizedPrefix}${WS_READINGS_PATH}`;
  url.search = '';
  url.searchParams.set('token', accessToken);

  return url.toString();
}

/**
 * Bounded exponential backoff delay for transient WebSocket disconnects.
 */
export function computeReconnectDelayMs(
  attempt: number,
  baseDelayMs: number = DEFAULT_WS_BASE_RECONNECT_DELAY_MS,
  maxDelayMs: number = DEFAULT_WS_MAX_RECONNECT_DELAY_MS
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const raw = baseDelayMs * Math.pow(2, safeAttempt);
  return Math.min(maxDelayMs, raw);
}

/**
 * Safely parses and validates incoming WebSocket JSON payloads as backend `Reading` events
 * for channels 3499366 (Sensores) and 3540202 (Atuadores).
 */
export function parseReadingEvent(raw: unknown): Reading | null {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const candidate = parsed as Record<string, unknown>;
  if (
    typeof candidate.channel_id !== 'number' ||
    !Number.isInteger(candidate.channel_id) ||
    !SUPPORTED_CHANNEL_IDS.has(candidate.channel_id)
  ) {
    return null;
  }

  if (
    !candidate.fields ||
    typeof candidate.fields !== 'object' ||
    Array.isArray(candidate.fields)
  ) {
    return null;
  }

  const fieldsRecord: Reading['fields'] = {};
  for (const [key, value] of Object.entries(
    candidate.fields as Record<string, unknown>
  )) {
    if (
      value === null ||
      typeof value === 'number' ||
      typeof value === 'string'
    ) {
      fieldsRecord[key] = value;
    }
  }

  const reading: Reading = {
    channel_id: candidate.channel_id,
    fields: fieldsRecord,
  };

  if (
    typeof candidate.entry_id === 'number' &&
    Number.isInteger(candidate.entry_id)
  ) {
    reading.entry_id = candidate.entry_id;
  }

  if (
    typeof candidate.created_at === 'string' &&
    candidate.created_at.trim().length > 0
  ) {
    reading.created_at = candidate.created_at;
  }

  return reading;
}

/**
 * Appends/deduplicates an incoming reading into a chronological reading list,
 * preserving the configured query `limit`.
 */
export function mergeReadingIntoList(
  existing: readonly Reading[] | undefined,
  incoming: Reading,
  maxLimit: number = 100
): Reading[] {
  const base = existing ? [...existing] : [];

  const existingIndex = base.findIndex((item) => {
    if (
      incoming.entry_id !== undefined &&
      item.entry_id !== undefined &&
      item.entry_id === incoming.entry_id
    ) {
      return true;
    }
    if (
      incoming.entry_id === undefined &&
      item.entry_id === undefined &&
      incoming.created_at !== undefined &&
      item.created_at === incoming.created_at
    ) {
      return true;
    }
    return false;
  });

  if (existingIndex >= 0) {
    base[existingIndex] = incoming;
  } else {
    base.push(incoming);
  }

  if (maxLimit > 0 && base.length > maxLimit) {
    return base.slice(base.length - maxLimit);
  }

  return base;
}

/**
 * Immediately propagates a live WebSocket reading into TanStack Query caches:
 * - updates `latestReadingQueryKey(channel_id)`
 * - merges/deduplicates into every `['channels', channel_id, 'readings', ...]` cache entry
 * - invalidates `AC_THRESHOLD_QUERY_KEY` when `channel_id === 3540202` (Atuadores)
 */
export function applyIncomingReadingToCache(
  queryClient: QueryClient,
  reading: Reading
): void {
  queryClient.setQueryData(latestReadingQueryKey(reading.channel_id), reading);

  const matchingLists = queryClient.getQueriesData<Reading[]>({
    queryKey: ['channels', reading.channel_id, 'readings'],
  });

  for (const [queryKey, currentData] of matchingLists) {
    const maybeParams = queryKey[3] as ReadingsQueryParams | undefined;
    const limit =
      typeof maybeParams?.limit === 'number' && maybeParams.limit > 0
        ? maybeParams.limit
        : 100;
    queryClient.setQueryData<Reading[]>(
      queryKey,
      mergeReadingIntoList(currentData, reading, limit)
    );
  }

  if (reading.channel_id === ACTUATOR_CHANNEL_ID) {
    void queryClient.invalidateQueries({ queryKey: AC_THRESHOLD_QUERY_KEY });
  }
}

export interface WebSocketLike {
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  close(code?: number, reason?: string): void;
}

export type WebSocketConstructor = new (url: string) => WebSocketLike;

export interface ReadingsWebSocketOptions {
  url: string;
  onReading: (reading: Reading) => void;
  onStateChange?: (state: WebSocketConnectionState) => void;
  onReconnect?: () => void;
  onAuthRejected?: (reason: string) => void;
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  WebSocketImpl?: WebSocketConstructor;
}

export interface ReadingsWebSocketController {
  start: () => void;
  stop: () => void;
  getState: () => WebSocketConnectionState;
}

/**
 * Stateful WebSocket connection controller for `WSS /api/v1/ws/readings`.
 * - Stops immediately and reports `auth_rejected` on close code 1008.
 * - Uses bounded exponential backoff for transient disconnects and invokes
 *   `onReconnect` after re-establishing a connection so REST state can resync.
 */
export function createReadingsWebSocket(
  options: ReadingsWebSocketOptions
): ReadingsWebSocketController {
  const {
    url,
    onReading,
    onStateChange,
    onReconnect,
    onAuthRejected,
    baseReconnectDelayMs = DEFAULT_WS_BASE_RECONNECT_DELAY_MS,
    maxReconnectDelayMs = DEFAULT_WS_MAX_RECONNECT_DELAY_MS,
    WebSocketImpl,
  } = options;

  let socket: WebSocketLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let attempt = 0;
  let needsResyncOnOpen = false;
  let state: WebSocketConnectionState = 'disconnected';

  function setState(next: WebSocketConnectionState) {
    if (state === next) {
      return;
    }
    state = next;
    onStateChange?.(next);
  }

  function clearReconnectTimer() {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function teardownSocket(closeSocket: boolean) {
    if (!socket) {
      return;
    }
    const active = socket;
    socket = null;
    active.onopen = null;
    active.onmessage = null;
    active.onclose = null;
    active.onerror = null;
    if (closeSocket) {
      try {
        active.close(1000, 'client_disconnect');
      } catch {
        // Ignore close errors on already-closed sockets.
      }
    }
  }

  function connect(isReconnect: boolean) {
    if (stopped) {
      return;
    }

    const Ctor =
      WebSocketImpl ??
      (typeof globalThis.WebSocket === 'function'
        ? (globalThis.WebSocket as unknown as WebSocketConstructor)
        : undefined);

    if (!Ctor) {
      setState('disconnected');
      return;
    }

    setState(isReconnect ? 'reconnecting' : 'connecting');

    let instance: WebSocketLike;
    try {
      instance = new Ctor(url);
    } catch {
      scheduleReconnect();
      return;
    }

    socket = instance;

    instance.onopen = () => {
      if (stopped || socket !== instance) {
        try {
          instance.close(1000, 'stale_socket');
        } catch {
          // Ignore
        }
        return;
      }

      const shouldResync = needsResyncOnOpen;
      needsResyncOnOpen = false;
      attempt = 0;
      setState('connected');

      if (shouldResync) {
        onReconnect?.();
      }
    };

    instance.onmessage = (event) => {
      if (stopped || socket !== instance) {
        return;
      }
      const reading = parseReadingEvent(event.data);
      if (reading) {
        onReading(reading);
      }
    };

    instance.onclose = (event) => {
      if (socket !== instance) {
        return;
      }
      teardownSocket(false);

      if (stopped) {
        setState('disconnected');
        return;
      }

      if (event.code === WS_CLOSE_POLICY_VIOLATION) {
        stopped = true;
        clearReconnectTimer();
        setState('auth_rejected');
        const reason =
          typeof event.reason === 'string' && event.reason.trim().length > 0
            ? event.reason.trim()
            : WS_AUTH_REJECTED_REASON;
        onAuthRejected?.(reason);
        return;
      }

      needsResyncOnOpen = true;
      scheduleReconnect();
    };

    instance.onerror = () => {
      // Standard WebSocket lifecycle emits `onclose` after `onerror`.
    };
  }

  function scheduleReconnect() {
    if (stopped) {
      return;
    }
    clearReconnectTimer();
    setState('reconnecting');
    const delayMs = computeReconnectDelayMs(
      attempt,
      baseReconnectDelayMs,
      maxReconnectDelayMs
    );
    attempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect(true);
    }, delayMs);
  }

  return {
    start() {
      stopped = false;
      attempt = 0;
      needsResyncOnOpen = false;
      clearReconnectTimer();
      teardownSocket(true);
      connect(false);
    },
    stop() {
      stopped = true;
      clearReconnectTimer();
      teardownSocket(true);
      if (state !== 'auth_rejected') {
        setState('disconnected');
      }
    },
    getState() {
      return state;
    },
  };
}
