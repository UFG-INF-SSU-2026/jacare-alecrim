import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { useAuth } from '@/api/auth';
import type { Role } from '@/api/types';
import {
  continuousRadius,
  touchTarget,
  typography,
  useWardTheme,
} from '@/theme';

import { StatusBadge } from './StatusBadge';

export interface AuthSessionPanelProps {
  testID?: string;
}

const ROLE_PRESETS: readonly {
  role: Role;
  label: string;
  hint: string;
}[] = [
  {
    role: 'viewer',
    label: 'viewer',
    hint: 'Somente leitura',
  },
  {
    role: 'operator',
    label: 'operator',
    hint: 'Leitura + controle AC',
  },
];

export function AuthSessionPanel({
  testID = 'auth-session-panel',
}: AuthSessionPanelProps) {
  const { colors } = useWardTheme();
  const {
    session,
    isAuthenticated,
    role,
    authPromptReason,
    loginError,
    isSubmitting,
    login,
    logout,
    clearLoginError,
  } = useAuth();

  const [isSwitchOpen, setIsSwitchOpen] = useState(false);
  const [username, setUsername] = useState<string>('viewer');
  const [password, setPassword] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);

  const activeError = localError ?? loginError;
  const showLoginForm = !isAuthenticated || isSwitchOpen;

  const handleSelectPreset = (presetRole: Role) => {
    setUsername(presetRole);
    setLocalError(null);
    clearLoginError();
  };

  const handleOpenSwitchForm = () => {
    const suggestedRole: Role = role === 'operator' ? 'viewer' : 'operator';
    setUsername(suggestedRole);
    setPassword('');
    setLocalError(null);
    clearLoginError();
    setIsSwitchOpen(true);
  };

  const handleCancelSwitch = () => {
    setPassword('');
    setLocalError(null);
    clearLoginError();
    setIsSwitchOpen(false);
  };

  const handleLogout = () => {
    setIsSwitchOpen(false);
    setPassword('');
    setLocalError(null);
    logout();
  };

  const handleSubmit = async () => {
    const trimmedUser = username.trim();
    if (!trimmedUser || password.length === 0) {
      setLocalError('Informe usuário e senha para autenticar.');
      return;
    }

    setLocalError(null);
    try {
      await login({ username: trimmedUser, password });
      setPassword('');
      setIsSwitchOpen(false);
    } catch {
      // Exact backend error (e.g. 401 "Usuário ou senha inválidos") is already
      // surfaced via `loginError` in AuthProvider.
    }
  };

  if (!showLoginForm && session) {
    const roleLabel =
      session.role === 'operator'
        ? 'operator · Leitura e controle'
        : 'viewer · Somente leitura';

    return (
      <View
        testID={testID}
        className="border px-4 py-3 flex-row flex-wrap items-center justify-between gap-3"
        style={[
          continuousRadius('md'),
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}>
        <View
          testID="auth-session-bar"
          className="flex-1 min-w-[210px] gap-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text style={[typography.cardTitle, { color: colors.textPrimary }]}>
              Sessão autenticada
            </Text>
            <StatusBadge
              testID="auth-session-role-badge"
              status={session.role === 'operator' ? 'actuatorActive' : 'normal'}
              label={roleLabel}
            />
          </View>
          <Text
            testID="auth-session-username"
            className="tabular-nums"
            style={[typography.telemetryMeta, { color: colors.textSecondary }]}>
            Usuário: {session.username} · Perfil: {session.role} · JWT TTL:{' '}
            {session.expiresIn}s
          </Text>
        </View>

        <View className="flex-row flex-wrap items-center gap-2">
          <Pressable
            testID="auth-switch-user-btn"
            accessibilityRole="button"
            accessibilityLabel="Trocar usuário ou perfil RBAC"
            onPress={handleOpenSwitchForm}
            className="border px-3 justify-center items-center active:opacity-75"
            style={[
              continuousRadius('sm'),
              {
                minHeight: touchTarget.minHeight,
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.borderStrong,
              },
            ]}>
            <Text style={[typography.label, { color: colors.textPrimary }]}>
              Trocar usuário / perfil
            </Text>
          </Pressable>

          <Pressable
            testID="auth-logout-btn"
            accessibilityRole="button"
            accessibilityLabel="Sair da sessão atual"
            onPress={handleLogout}
            className="border px-3 justify-center items-center active:opacity-75"
            style={[
              continuousRadius('sm'),
              {
                minHeight: touchTarget.minHeight,
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
              },
            ]}>
            <Text style={[typography.label, { color: colors.textSecondary }]}>
              Sair
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View
      testID={testID}
      className="border p-4 gap-3"
      style={[
        continuousRadius('md'),
        {
          backgroundColor: colors.surface,
          borderColor: authPromptReason
            ? colors.status.warning.border
            : colors.borderStrong,
        },
      ]}>
      <View
        testID="auth-login-panel"
        className="gap-3">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <View className="flex-1 min-w-[200px] gap-0.5">
            <Text
              style={[typography.sectionTitle, { color: colors.textPrimary }]}>
              {isAuthenticated
                ? 'Trocar usuário / perfil'
                : 'Autenticação clínica (JWT)'}
            </Text>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              {isAuthenticated
                ? `Sessão atual: ${session?.username} (${session?.role}). Autentique outro perfil para testar RBAC.`
                : 'Informe suas credenciais para acessar canais protegidos e telemetria WSS.'}
            </Text>
          </View>
          <StatusBadge
            status={isAuthenticated ? 'actuatorActive' : 'stale'}
            label={isAuthenticated ? 'Troca de perfil' : 'Não autenticado'}
          />
        </View>

        {authPromptReason && (
          <View
            testID="auth-prompt-reason"
            accessibilityRole="alert"
            className="border-l-4 border px-3 py-2.5"
            style={[
              continuousRadius('sm'),
              {
                backgroundColor: colors.status.warning.bg,
                borderColor: colors.status.warning.border,
                borderLeftColor: colors.status.warning.solid,
              },
            ]}>
            <Text
              style={[
                typography.bodySmall,
                { color: colors.status.warning.fg },
              ]}>
              {authPromptReason}
            </Text>
          </View>
        )}

        {/* Quick-fill RBAC username presets (never hardcodes passwords) */}
        <View className="gap-1.5">
          <Text style={[typography.caption, { color: colors.textMuted }]}>
            Selecionar usuário de referência (RBAC)
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {ROLE_PRESETS.map((preset) => {
              const isSelected = username.trim() === preset.role;
              return (
                <Pressable
                  key={preset.role}
                  testID={`auth-preset-${preset.role}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Preencher usuário ${preset.role}`}
                  onPress={() => handleSelectPreset(preset.role)}
                  className="border px-3 py-2 justify-center active:opacity-75"
                  style={[
                    continuousRadius('sm'),
                    {
                      minHeight: touchTarget.minHeight,
                      backgroundColor: isSelected
                        ? colors.accentSoft
                        : colors.surfaceMuted,
                      borderColor: isSelected
                        ? colors.accent
                        : colors.borderStrong,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.label,
                      {
                        color: isSelected ? colors.accent : colors.textPrimary,
                      },
                    ]}>
                    {preset.label} · {preset.hint}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Credentials form */}
        <View className="flex-row flex-wrap gap-3">
          <View className="flex-1 min-w-[180px] gap-1">
            <Text style={[typography.label, { color: colors.textSecondary }]}>
              Usuário
            </Text>
            <TextInput
              testID="auth-username-input"
              accessibilityLabel="Usuário"
              value={username}
              onChangeText={(next) => {
                setUsername(next);
                setLocalError(null);
                clearLoginError();
              }}
              placeholder="viewer ou operator"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!isSubmitting}
              className="border px-3 min-w-0"
              style={[
                continuousRadius('sm'),
                typography.body,
                {
                  minWidth: 0,
                  minHeight: touchTarget.minHeight,
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.borderStrong,
                  color: colors.textPrimary,
                },
              ]}
            />
          </View>

          <View className="flex-1 min-w-[180px] gap-1">
            <Text style={[typography.label, { color: colors.textSecondary }]}>
              Senha
            </Text>
            <TextInput
              testID="auth-password-input"
              accessibilityLabel="Senha"
              value={password}
              onChangeText={(next) => {
                setPassword(next);
                setLocalError(null);
                clearLoginError();
              }}
              placeholder="Digite a senha do perfil"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              editable={!isSubmitting}
              onSubmitEditing={handleSubmit}
              className="border px-3 min-w-0"
              style={[
                continuousRadius('sm'),
                typography.body,
                {
                  minWidth: 0,
                  minHeight: touchTarget.minHeight,
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.borderStrong,
                  color: colors.textPrimary,
                },
              ]}
            />
          </View>
        </View>

        {activeError && (
          <View
            testID="auth-error-alert"
            accessibilityRole="alert"
            className="border-l-4 border px-3 py-2.5"
            style={[
              continuousRadius('sm'),
              {
                backgroundColor: colors.status.critical.bg,
                borderColor: colors.status.critical.border,
                borderLeftColor: colors.status.critical.solid,
              },
            ]}>
            <Text
              style={[
                typography.bodySmall,
                { color: colors.status.critical.fg },
              ]}>
              {activeError}
            </Text>
          </View>
        )}

        <View className="flex-row flex-wrap items-center gap-2">
          <Pressable
            testID="auth-submit-btn"
            accessibilityRole="button"
            accessibilityLabel="Entrar com credenciais JWT"
            onPress={handleSubmit}
            disabled={isSubmitting}
            className="px-4 justify-center items-center active:opacity-80"
            style={[
              continuousRadius('sm'),
              {
                minHeight: touchTarget.minHeight,
                backgroundColor: colors.accent,
                opacity: isSubmitting ? 0.65 : 1,
              },
            ]}>
            <Text style={[typography.label, { color: colors.accentOnSolid }]}>
              {isSubmitting ? 'Autenticando...' : 'Entrar'}
            </Text>
          </Pressable>

          {isAuthenticated && isSwitchOpen && (
            <Pressable
              testID="auth-cancel-switch-btn"
              accessibilityRole="button"
              accessibilityLabel="Cancelar troca de usuário"
              onPress={handleCancelSwitch}
              disabled={isSubmitting}
              className="border px-4 justify-center items-center active:opacity-75"
              style={[
                continuousRadius('sm'),
                {
                  minHeight: touchTarget.minHeight,
                  backgroundColor: colors.surface,
                  borderColor: colors.borderStrong,
                },
              ]}>
              <Text style={[typography.label, { color: colors.textSecondary }]}>
                Cancelar
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}
