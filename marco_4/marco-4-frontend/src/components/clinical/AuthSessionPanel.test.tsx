import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import React from 'react';

import {
  AuthProvider,
  clearAuthSession,
  resetAuthSessionStore,
} from '@/api/auth';
import { WardThemeProvider } from '@/theme';

import { AuthSessionPanel } from './AuthSessionPanel';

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

function renderPanel() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <WardThemeProvider initialMode="daylight">
          <AuthSessionPanel />
        </WardThemeProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

describe('AuthSessionPanel — Login, 401 error feedback & RBAC role switch', () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = process.env.EXPO_PUBLIC_API_URL;

  beforeEach(() => {
    resetAuthSessionStore();
    process.env.EXPO_PUBLIC_API_URL = 'https://localhost:8443';
  });

  afterEach(async () => {
    await cleanup();
    resetAuthSessionStore();
    globalThis.fetch = originalFetch;
    process.env.EXPO_PUBLIC_API_URL = originalEnv;
    jest.restoreAllMocks();
  });

  it('displays exact backend 401 error message on invalid credentials', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(
        createJsonResponse({ detail: 'Usuário ou senha inválidos' }, 401)
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await renderPanel();

    expect(screen.getByTestId('auth-login-panel')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('auth-preset-operator'));
    expect(screen.getByTestId('auth-username-input').props.value).toBe(
      'operator'
    );
    // Quick-fill never hardcodes any password
    expect(screen.getByTestId('auth-password-input').props.value).toBe('');

    await fireEvent.changeText(
      screen.getByTestId('auth-password-input'),
      'wrong-password'
    );
    await fireEvent.press(screen.getByTestId('auth-submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-error-alert')).toHaveTextContent(
        'Usuário ou senha inválidos'
      );
    });
  });

  it('logs in as viewer, switches role to operator, and logs out cleanly', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        createJsonResponse(
          {
            access_token: 'jwt-viewer-1',
            token_type: 'bearer',
            expires_in: 3600,
            role: 'viewer',
            username: 'viewer',
          },
          200
        )
      )
      .mockResolvedValueOnce(
        createJsonResponse(
          {
            access_token: 'jwt-operator-2',
            token_type: 'bearer',
            expires_in: 3600,
            role: 'operator',
            username: 'operator',
          },
          200
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await renderPanel();

    // 1. Login as viewer
    await fireEvent.press(screen.getByTestId('auth-preset-viewer'));
    await fireEvent.changeText(
      screen.getByTestId('auth-password-input'),
      'viewer-pass'
    );
    await fireEvent.press(screen.getByTestId('auth-submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-session-bar')).toBeTruthy();
    });
    expect(screen.getByTestId('auth-session-role-badge')).toHaveTextContent(
      /viewer/i
    );
    expect(screen.getByTestId('auth-session-username')).toHaveTextContent(
      /viewer/i
    );

    // 2. Open "Trocar usuário / perfil" and switch to operator
    await fireEvent.press(screen.getByTestId('auth-switch-user-btn'));
    expect(screen.getByTestId('auth-login-panel')).toBeTruthy();
    expect(screen.getByTestId('auth-username-input').props.value).toBe(
      'operator'
    );

    await fireEvent.changeText(
      screen.getByTestId('auth-password-input'),
      'operator-pass'
    );
    await fireEvent.press(screen.getByTestId('auth-submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-session-role-badge')).toHaveTextContent(
        /operator/i
      );
    });

    // 3. Logout returns to unauthenticated login form
    await fireEvent.press(screen.getByTestId('auth-logout-btn'));
    expect(screen.getByTestId('auth-login-panel')).toBeTruthy();
  });

  it('displays session prompt reason when cleared by 401 or WS 1008', async () => {
    clearAuthSession(
      'Conexão WebSocket rejeitada por autenticação inválida ou expirada (1008).'
    );

    await renderPanel();

    expect(screen.getByTestId('auth-prompt-reason')).toHaveTextContent(
      /1008/
    );
  });
});
