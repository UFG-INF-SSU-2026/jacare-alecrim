import createClient, { type Middleware } from 'openapi-fetch';
import { Platform } from 'react-native';

import { clearAuthSession, getAccessToken } from './authSession';
import type { paths } from './schema';

export const DEFAULT_API_BASE_URL = 'https://localhost:8443';
export const WEB_DEV_API_PROXY_PATH = '/api-proxy';
export const UNAUTHORIZED_SESSION_REASON =
  'Sessão expirada ou não autorizada (401). Faça login novamente.';

const PUBLIC_API_PATHS = new Set(['/health', '/api/v1/auth/login']);

/**
 * Resolves the FastAPI backend base URL from EXPO_PUBLIC_API_URL,
 * defaulting to https://localhost:8443 when unset or blank.
 */
export function getApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  const baseUrl =
    configured && configured.length > 0 ? configured : DEFAULT_API_BASE_URL;
  return baseUrl.replace(/\/+$/, '');
}

/**
 * Resolves the effective request base URL for fetch calls.
 * On Expo Web in development (`__DEV__`), routes cross-origin browser requests through
 * Metro's same-origin `/api-proxy` middleware so the FastAPI backend works
 * without browser CORS or self-signed cert prompts during local dev.
 */
export function getRequestBaseUrl(explicitBaseUrl?: string): string {
  const targetBaseUrl = (explicitBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');

  if (
    !explicitBaseUrl &&
    Platform.OS === 'web' &&
    typeof __DEV__ !== 'undefined' &&
    __DEV__ &&
    typeof window !== 'undefined' &&
    typeof window.location?.origin === 'string' &&
    window.location.origin.startsWith('http')
  ) {
    try {
      const targetOrigin = new URL(targetBaseUrl).origin;
      if (targetOrigin !== window.location.origin) {
        return `${window.location.origin}${WEB_DEV_API_PROXY_PATH}`;
      }
    } catch {
      return targetBaseUrl;
    }
  }

  return targetBaseUrl;
}

export const API_BASE_URL = getApiBaseUrl();

export class ApiError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

/**
 * Parses FastAPI error payloads (`{ detail: string }` or `HTTPValidationError`
 * `{ detail: ValidationError[] }`) into a human-readable message.
 */
export function extractApiErrorMessage(
  error: unknown,
  fallback: string
): string {
  if (typeof error === 'string') {
    const trimmed = error.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  if (error instanceof Error) {
    const trimmed = error.message.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  if (error && typeof error === 'object' && 'detail' in error) {
    const detail = (error as { detail?: unknown }).detail;
    if (typeof detail === 'string' && detail.trim().length > 0) {
      return detail.trim();
    }
    if (Array.isArray(detail)) {
      const messages = detail
        .map((item) => {
          if (typeof item === 'string') {
            return item.trim();
          }
          if (item && typeof item === 'object' && 'msg' in item) {
            const msg = (item as { msg?: unknown }).msg;
            if (typeof msg === 'string' && msg.trim().length > 0) {
              return msg.trim();
            }
          }
          return '';
        })
        .filter((msg) => msg.length > 0);
      if (messages.length > 0) {
        return messages.join('; ');
      }
    }
  }

  return fallback;
}

function normalizeRequestPath(schemaPath: string, requestUrl: string): string {
  if (schemaPath && schemaPath.trim().length > 0) {
    return schemaPath.trim();
  }
  try {
    const pathname = new URL(requestUrl).pathname;
    if (pathname.startsWith(`${WEB_DEV_API_PROXY_PATH}/`)) {
      return pathname.slice(WEB_DEV_API_PROXY_PATH.length);
    }
    return pathname;
  } catch {
    return requestUrl;
  }
}

function isPublicApiPath(path: string): boolean {
  return PUBLIC_API_PATHS.has(path);
}

const authMiddleware: Middleware = {
  onRequest({ request, schemaPath }) {
    const path = normalizeRequestPath(schemaPath, request.url);
    if (isPublicApiPath(path)) {
      return request;
    }

    if (!request.headers.has('Authorization')) {
      const token = getAccessToken();
      if (token) {
        request.headers.set('Authorization', `Bearer ${token}`);
      }
    }

    return request;
  },

  onResponse({ request, response, schemaPath }) {
    const path = normalizeRequestPath(schemaPath, request.url);
    if (response.status === 401 && !isPublicApiPath(path)) {
      clearAuthSession(UNAUTHORIZED_SESSION_REASON);
    }
  },
};

/**
 * Creates a typed openapi-fetch client targeting EXPO_PUBLIC_API_URL
 * (or the same-origin Metro dev proxy on Web when cross-origin),
 * with JWT Bearer auth injection and automatic 401 session invalidation.
 */
export function createApiClient(baseUrl?: string) {
  const client = createClient<paths>({
    baseUrl: getRequestBaseUrl(baseUrl),
  });
  client.use(authMiddleware);
  return client;
}

export const apiClient = createApiClient();
