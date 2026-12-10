import { Platform } from 'react-native';

import { loginWithCredentials } from './auth';
import {
  getAuthPromptReason,
  getAuthSession,
  resetAuthSessionStore,
  setAuthSession,
} from './authSession';
import {
  API_BASE_URL,
  ApiError,
  DEFAULT_API_BASE_URL,
  UNAUTHORIZED_SESSION_REASON,
  WEB_DEV_API_PROXY_PATH,
  apiClient,
  createApiClient,
  extractApiErrorMessage,
  getApiBaseUrl,
  getRequestBaseUrl,
} from './client';

function createJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function getRequestedRequest(fetchMock: jest.Mock, callIndex = 0): Request {
  const arg = fetchMock.mock.calls[callIndex][0];
  expect(arg).toBeInstanceOf(Request);
  return arg as Request;
}

describe('apiClient configuration and JWT auth middleware', () => {
  const originalEnv = process.env.EXPO_PUBLIC_API_URL;
  const originalOS = Platform.OS;
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetAuthSessionStore();
  });

  afterEach(() => {
    resetAuthSessionStore();
    process.env.EXPO_PUBLIC_API_URL = originalEnv;
    globalThis.fetch = originalFetch;
    Object.defineProperty(Platform, 'OS', {
      value: originalOS,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    jest.restoreAllMocks();
  });

  it('defaults API_BASE_URL to https://localhost:8443 when EXPO_PUBLIC_API_URL is unset', () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    expect(DEFAULT_API_BASE_URL).toBe('https://localhost:8443');
    expect(getApiBaseUrl()).toBe('https://localhost:8443');
    expect(API_BASE_URL).toMatch(/^https?:\/\//);
    expect(typeof apiClient.GET).toBe('function');
  });

  it('routes cross-origin browser requests through /api-proxy on Web in __DEV__', () => {
    process.env.EXPO_PUBLIC_API_URL = 'https://localhost:8443';
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    Object.defineProperty(globalThis, 'window', {
      value: { location: { origin: 'http://localhost:8081' } },
      configurable: true,
      writable: true,
    });

    expect(getRequestBaseUrl()).toBe(
      `http://localhost:8081${WEB_DEV_API_PROXY_PATH}`
    );
  });

  it('uses EXPO_PUBLIC_API_URL directly on native platforms', () => {
    process.env.EXPO_PUBLIC_API_URL = 'https://192.168.1.42:8443';
    Object.defineProperty(Platform, 'OS', {
      value: 'android',
      configurable: true,
    });

    expect(getRequestBaseUrl()).toBe('https://192.168.1.42:8443');
  });

  it('attaches Bearer token on protected endpoints and omits it on /health and /api/v1/auth/login', async () => {
    setAuthSession({
      access_token: 'jwt-viewer-token',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(createJsonResponse({ status: 'ok' }, 200))
      .mockResolvedValueOnce(
        createJsonResponse(
          {
            access_token: 'jwt-new',
            token_type: 'bearer',
            expires_in: 3600,
            role: 'operator',
            username: 'operator',
          },
          200
        )
      )
      .mockResolvedValueOnce(createJsonResponse([], 200))
      .mockResolvedValueOnce(
        createJsonResponse(
          {
            status: 'idle',
            command_id: null,
            requested_threshold_c: null,
            applied_threshold_c: 26,
            device_min_c: 16,
            device_max_c: 32,
            sent_at: null,
            confirmed_at: null,
            device_entry_id: null,
          },
          200
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const client = createApiClient('https://localhost:8443');

    await client.GET('/health');
    await client.POST('/api/v1/auth/login', {
      body: { username: 'operator', password: 'secret' },
    });
    await client.GET('/api/v1/channels');
    await client.GET('/api/v1/actuators/ac-threshold');

    const healthReq = getRequestedRequest(fetchMock, 0);
    const loginReq = getRequestedRequest(fetchMock, 1);
    const channelsReq = getRequestedRequest(fetchMock, 2);
    const acReq = getRequestedRequest(fetchMock, 3);

    expect(healthReq.headers.get('Authorization')).toBeNull();
    expect(loginReq.headers.get('Authorization')).toBeNull();
    expect(channelsReq.headers.get('Authorization')).toBe(
      'Bearer jwt-viewer-token'
    );
    expect(acReq.headers.get('Authorization')).toBe('Bearer jwt-viewer-token');
  });

  it('clears auth session and sets prompt reason when a protected endpoint returns 401', async () => {
    setAuthSession({
      access_token: 'expired-token',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });

    const fetchMock = jest
      .fn()
      .mockResolvedValue(
        createJsonResponse({ detail: 'Token inválido ou expirado' }, 401)
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const client = createApiClient('https://localhost:8443');
    const result = await client.GET('/api/v1/channels');

    expect(result.response.status).toBe(401);
    expect(getAuthSession()).toBeNull();
    expect(getAuthPromptReason()).toBe(UNAUTHORIZED_SESSION_REASON);
  });

  it('surfaces backend 401 detail on /api/v1/auth/login without clearing an existing session', async () => {
    setAuthSession({
      access_token: 'active-viewer-token',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });

    const fetchMock = jest
      .fn()
      .mockResolvedValue(
        createJsonResponse({ detail: 'Usuário ou senha inválidos' }, 401)
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      loginWithCredentials(
        { username: 'operator', password: 'wrong' },
        'https://localhost:8443'
      )
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: 'Usuário ou senha inválidos',
    });

    // Existing viewer session remains intact because the 401 came from /auth/login itself
    expect(getAuthSession()?.accessToken).toBe('active-viewer-token');
    expect(getAuthPromptReason()).toBeNull();
  });

  it('surfaces backend 503 detail on /api/v1/auth/login cleanly', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(
        createJsonResponse(
          { detail: 'Autenticação não configurada no servidor' },
          503
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      loginWithCredentials(
        { username: 'viewer', password: 'any' },
        'https://localhost:8443'
      )
    ).rejects.toEqual(
      expect.objectContaining({
        status: 503,
        message: 'Autenticação não configurada no servidor',
      })
    );
  });

  it('extractApiErrorMessage handles FastAPI detail strings, validation arrays, Errors, and fallbacks', () => {
    expect(
      extractApiErrorMessage({ detail: 'Usuário ou senha inválidos' }, 'fallback')
    ).toBe('Usuário ou senha inválidos');
    expect(
      extractApiErrorMessage(
        {
          detail: [
            { loc: ['body', 'username'], msg: 'Field required', type: 'missing' },
            { loc: ['body', 'password'], msg: 'Too short', type: 'string_too_short' },
          ],
        },
        'fallback'
      )
    ).toBe('Field required; Too short');
    expect(extractApiErrorMessage(new ApiError('Custom error', 403), 'fallback')).toBe(
      'Custom error'
    );
    expect(extractApiErrorMessage(null, 'fallback')).toBe('fallback');
  });
});
