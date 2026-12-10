import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { clearAuthSession, useAuthSession } from '../authSession';
import { ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID } from '../types';
import {
  type WebSocketConnectionState,
  type WebSocketConstructor,
  applyIncomingReadingToCache,
  createReadingsWebSocket,
  getWebSocketUrl,
} from '../wsClient';

import { AC_THRESHOLD_QUERY_KEY } from './queryKeys';

export interface UseReadingsWebSocketOptions {
  /** Should be `isHealthOk && isAuthenticated` */
  enabled: boolean;
  /** Optional explicit access token override (defaults to current auth session token) */
  accessToken?: string | null;
  /** Optional explicit HTTP/HTTPS backend base URL override */
  baseUrl?: string;
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  /** Injectable WebSocket constructor for deterministic unit tests */
  WebSocketImpl?: WebSocketConstructor;
}

export interface UseReadingsWebSocketResult {
  connectionState: WebSocketConnectionState;
  lastMessageAt: string | null;
}

/**
 * Connects to `wss://.../api/v1/ws/readings?token=<access_token>` only when
 * `enabled && Boolean(accessToken)`, updates TanStack Query caches in real time,
 * clears the auth session on close code 1008, and triggers REST resync on reconnect.
 */
export function useReadingsWebSocket(
  options: UseReadingsWebSocketOptions
): UseReadingsWebSocketResult {
  const {
    enabled,
    accessToken: explicitToken,
    baseUrl,
    baseReconnectDelayMs,
    maxReconnectDelayMs,
    WebSocketImpl,
  } = options;

  const queryClient = useQueryClient();
  const { session, authPromptReason } = useAuthSession();
  const effectiveToken = explicitToken ?? session?.accessToken ?? null;

  const [connectionState, setConnectionState] =
    useState<WebSocketConnectionState>('disconnected');
  const [lastMessageAt, setLastMessageAt] = useState<string | null>(null);
  const authRejectedRef = useRef(false);

  useEffect(() => {
    if (!enabled && authRejectedRef.current && !authPromptReason) {
      authRejectedRef.current = false;
      setConnectionState('disconnected');
    }
  }, [enabled, authPromptReason]);

  useEffect(() => {
    if (!enabled || !effectiveToken) {
      if (!authRejectedRef.current) {
        setConnectionState('disconnected');
      }
      return;
    }

    authRejectedRef.current = false;
    const url = getWebSocketUrl(effectiveToken, baseUrl);

    const controller = createReadingsWebSocket({
      url,
      baseReconnectDelayMs,
      maxReconnectDelayMs,
      WebSocketImpl,
      onStateChange: (nextState) => {
        setConnectionState(nextState);
      },
      onReading: (reading) => {
        applyIncomingReadingToCache(queryClient, reading);
        setLastMessageAt(reading.created_at ?? new Date().toISOString());
      },
      onReconnect: () => {
        void queryClient.invalidateQueries({
          queryKey: ['channels', SENSOR_CHANNEL_ID],
        });
        void queryClient.invalidateQueries({
          queryKey: ['channels', ACTUATOR_CHANNEL_ID],
        });
        void queryClient.invalidateQueries({
          queryKey: AC_THRESHOLD_QUERY_KEY,
        });
      },
      onAuthRejected: (reason) => {
        authRejectedRef.current = true;
        setConnectionState('auth_rejected');
        clearAuthSession(reason);
      },
    });

    controller.start();

    return () => {
      controller.stop();
    };
  }, [
    enabled,
    effectiveToken,
    baseUrl,
    baseReconnectDelayMs,
    maxReconnectDelayMs,
    WebSocketImpl,
    queryClient,
  ]);

  return {
    connectionState,
    lastMessageAt,
  };
}
