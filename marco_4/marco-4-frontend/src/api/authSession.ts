import { useSyncExternalStore } from 'react';

import type { Role, TokenResponse } from './types';

export interface AuthSession {
  accessToken: string;
  tokenType: 'bearer';
  role: Role;
  username: string;
  expiresIn: number;
  authenticatedAt: string;
}

export interface AuthSessionState {
  session: AuthSession | null;
  authPromptReason: string | null;
}

type AuthSessionListener = () => void;

let currentState: AuthSessionState = {
  session: null,
  authPromptReason: null,
};

const listeners = new Set<AuthSessionListener>();

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function isTokenResponse(
  input: AuthSession | TokenResponse
): input is TokenResponse {
  return 'access_token' in input;
}

export function normalizeAuthSession(
  input: AuthSession | TokenResponse,
  nowIso: string = new Date().toISOString()
): AuthSession {
  if (isTokenResponse(input)) {
    return {
      accessToken: input.access_token,
      tokenType: input.token_type,
      role: input.role,
      username: input.username,
      expiresIn: input.expires_in,
      authenticatedAt: nowIso,
    };
  }
  return {
    ...input,
    authenticatedAt: input.authenticatedAt || nowIso,
  };
}

export function getAuthSessionState(): AuthSessionState {
  return currentState;
}

export function getAuthSession(): AuthSession | null {
  return currentState.session;
}

export function getAccessToken(): string | null {
  return currentState.session?.accessToken ?? null;
}

export function getAuthPromptReason(): string | null {
  return currentState.authPromptReason;
}

export function setAuthSession(
  input: AuthSession | TokenResponse,
  nowIso?: string
): AuthSession {
  const session = normalizeAuthSession(input, nowIso);
  currentState = {
    session,
    authPromptReason: null,
  };
  emitChange();
  return session;
}

export function clearAuthSession(reason?: string | null): void {
  const nextReason =
    typeof reason === 'string' && reason.trim().length > 0
      ? reason.trim()
      : null;

  if (currentState.session === null && currentState.authPromptReason === nextReason) {
    return;
  }

  currentState = {
    session: null,
    authPromptReason: nextReason,
  };
  emitChange();
}

export function clearAuthPromptReason(): void {
  if (currentState.authPromptReason === null) {
    return;
  }
  currentState = {
    ...currentState,
    authPromptReason: null,
  };
  emitChange();
}

export function resetAuthSessionStore(): void {
  if (currentState.session === null && currentState.authPromptReason === null) {
    return;
  }
  currentState = {
    session: null,
    authPromptReason: null,
  };
  emitChange();
}

export function subscribeAuthSession(listener: AuthSessionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface UseAuthSessionResult {
  session: AuthSession | null;
  isAuthenticated: boolean;
  role: Role | null;
  authPromptReason: string | null;
}

export function useAuthSession(): UseAuthSessionResult {
  const state = useSyncExternalStore(
    subscribeAuthSession,
    getAuthSessionState,
    getAuthSessionState
  );

  return {
    session: state.session,
    isAuthenticated: state.session !== null,
    role: state.session?.role ?? null,
    authPromptReason: state.authPromptReason,
  };
}
