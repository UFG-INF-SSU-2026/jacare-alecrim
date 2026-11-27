import createClient from 'openapi-fetch';
import { Platform } from 'react-native';

import type { paths } from './schema';

const DEFAULT_API_BASE_URL = 'http://localhost:8000';
export const WEB_DEV_API_PROXY_PATH = '/api-proxy';

/**
 * Resolves the FastAPI backend base URL from EXPO_PUBLIC_API_URL,
 * defaulting to http://localhost:8000 when unset or blank.
 */
export function getApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  const baseUrl = configured && configured.length > 0 ? configured : DEFAULT_API_BASE_URL;
  return baseUrl.replace(/\/+$/, '');
}

/**
 * Resolves the effective request base URL for fetch calls.
 * On Expo Web in development (`__DEV__`), routes cross-origin browser requests through
 * Metro's same-origin `/api-proxy` middleware so the read-only FastAPI backend works
 * without browser CORS errors.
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
 * Creates a typed openapi-fetch client targeting EXPO_PUBLIC_API_URL
 * (or the same-origin Metro dev proxy on Web when cross-origin).
 */
export function createApiClient(baseUrl?: string) {
  return createClient<paths>({
    baseUrl: getRequestBaseUrl(baseUrl),
  });
}

export const apiClient = createApiClient();
