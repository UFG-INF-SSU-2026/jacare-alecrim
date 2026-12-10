import { QueryClientContext } from '@tanstack/react-query';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  type AuthSession,
  clearAuthPromptReason,
  clearAuthSession,
  setAuthSession,
  useAuthSession,
} from './authSession';
import { ApiError, createApiClient, extractApiErrorMessage } from './client';
import { HEALTH_QUERY_KEY } from './hooks/queryKeys';
import type { LoginPayload, Role, TokenResponse } from './types';

export interface AuthContextValue {
  session: AuthSession | null;
  isAuthenticated: boolean;
  role: Role | null;
  username: string | null;
  authPromptReason: string | null;
  loginError: string | null;
  isSubmitting: boolean;
  login: (payload: LoginPayload) => Promise<AuthSession>;
  logout: () => void;
  clearLoginError: () => void;
  clearPromptReason: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isProtectedQueryKey(queryKey: readonly unknown[]): boolean {
  return queryKey[0] !== HEALTH_QUERY_KEY[0];
}

/**
 * Authenticates against POST /api/v1/auth/login via the typed openapi-fetch client,
 * persists the returned JWT session in the synchronous auth bridge, and surfaces
 * exact FastAPI 401/503 error messages without swallowing `detail`.
 */
export async function loginWithCredentials(
  payload: LoginPayload,
  baseUrl?: string
): Promise<AuthSession> {
  const client = createApiClient(baseUrl);

  const postLogin = async () => {
    try {
      return await client.POST('/api/v1/auth/login', {
        body: {
          username: payload.username.trim(),
          password: payload.password,
        },
      });
    } catch (networkError) {
      const message = extractApiErrorMessage(
        networkError,
        'Não foi possível conectar ao servidor de autenticação.'
      );
      throw new ApiError(message, 0, networkError);
    }
  };

  const { data, error, response } = await postLogin();

  if (!response.ok || error !== undefined) {
    const fallback =
      response.status === 401
        ? 'Usuário ou senha inválidos'
        : response.status === 503
          ? 'Autenticação não configurada no servidor'
          : `Falha ao autenticar (HTTP ${response.status})`;
    const message = extractApiErrorMessage(error, fallback);
    throw new ApiError(message, response.status, error);
  }

  if (
    !data ||
    typeof data.access_token !== 'string' ||
    data.access_token.length === 0 ||
    (data.role !== 'viewer' && data.role !== 'operator') ||
    typeof data.username !== 'string'
  ) {
    throw new ApiError(
      'Resposta inválida de /api/v1/auth/login',
      response.status,
      data
    );
  }

  return setAuthSession(data);
}

export interface AuthProviderProps {
  children: React.ReactNode;
  /** Optional initial session (primarily for unit tests or previews) */
  initialSession?: AuthSession | TokenResponse | null;
}

export function AuthProvider({ children, initialSession }: AuthProviderProps) {
  const queryClient = useContext(QueryClientContext);
  const { session, isAuthenticated, role, authPromptReason } = useAuthSession();
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const prevTokenRef = useRef<string | null>(session?.accessToken ?? null);

  useEffect(() => {
    if (initialSession) {
      setAuthSession(initialSession);
    }
  }, [initialSession]);

  // Synchronize TanStack Query caches whenever session clears or switches users,
  // preserving the public /health query cache intact.
  useEffect(() => {
    const prevToken = prevTokenRef.current;
    const nextToken = session?.accessToken ?? null;
    prevTokenRef.current = nextToken;

    if (!queryClient || prevToken === nextToken) {
      return;
    }

    if (nextToken === null) {
      queryClient.removeQueries({
        predicate: (query) => isProtectedQueryKey(query.queryKey),
      });
      return;
    }

    if (prevToken !== null && prevToken !== nextToken) {
      void queryClient.invalidateQueries({
        predicate: (query) => isProtectedQueryKey(query.queryKey),
      });
    }
  }, [queryClient, session?.accessToken]);

  const login = useCallback(async (payload: LoginPayload): Promise<AuthSession> => {
    setIsSubmitting(true);
    setLoginError(null);
    try {
      const nextSession = await loginWithCredentials(payload);
      return nextSession;
    } catch (err) {
      const message = extractApiErrorMessage(
        err,
        'Falha ao autenticar. Verifique suas credenciais.'
      );
      setLoginError(message);
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  const logout = useCallback(() => {
    setLoginError(null);
    clearAuthSession(null);
    if (queryClient) {
      queryClient.removeQueries({
        predicate: (query) => isProtectedQueryKey(query.queryKey),
      });
    }
  }, [queryClient]);

  const clearLoginError = useCallback(() => {
    setLoginError(null);
  }, []);

  const clearPromptReason = useCallback(() => {
    clearAuthPromptReason();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isAuthenticated,
      role,
      username: session?.username ?? null,
      authPromptReason,
      loginError,
      isSubmitting,
      login,
      logout,
      clearLoginError,
      clearPromptReason,
    }),
    [
      session,
      isAuthenticated,
      role,
      authPromptReason,
      loginError,
      isSubmitting,
      login,
      logout,
      clearLoginError,
      clearPromptReason,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
