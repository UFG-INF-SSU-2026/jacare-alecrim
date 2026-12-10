import React, { useState } from 'react';
import { Platform, Pressable, Text, TextInput, View } from 'react-native';

import { useAuthSession } from '@/api/authSession';
import { ApiError } from '@/api/client';
import {
  ACTUATOR_CHANNEL_ID,
  type AcConfigStatus,
  type AcThresholdStatus,
  type Reading,
  type Role,
  parseFiniteFieldNumber,
} from '@/api/types';
import { formatEventClock } from '@/domain/clinicalTelemetry';
import {
  AC_THRESHOLD_PROTOCOL_LIMITS,
  ESP32_ACTUATOR_THRESHOLDS,
} from '@/domain/thresholds';
import {
  type ClinicalStatus,
  continuousRadius,
  touchTarget,
  typography,
  useWardTheme,
} from '@/theme';

import { StatusBadge } from './StatusBadge';

export const AC_THRESHOLD_STEP_C = 0.5;

export interface AcThresholdControlCardProps {
  status?: AcThresholdStatus;
  latestActuatorReading?: Reading | null;
  isLoading?: boolean;
  isSubmitting?: boolean;
  submitError?: ApiError | Error | null;
  onSubmitThreshold: (thresholdC: number) => void | Promise<unknown>;
  onResetError?: () => void;
  /** Optional explicit auth overrides; defaults to live `useAuthSession()` state */
  isAuthenticated?: boolean;
  userRole?: Role | null;
  testID?: string;
}

const VALID_DECIMAL_PATTERN = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

export function parseThresholdInput(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!VALID_DECIMAL_PATTERN.test(normalized)) {
    return null;
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatThresholdNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '--';
  }
  return value.toFixed(1);
}

function formatThresholdWithUnit(value: number | null | undefined): string {
  const formatted = formatThresholdNumber(value);
  return formatted === '--' ? '--' : `${formatted} °C`;
}

function getApiErrorStatus(error: ApiError | Error | null | undefined): number | null {
  if (!error) {
    return null;
  }
  if (error instanceof ApiError) {
    return error.status;
  }
  if (
    typeof error === 'object' &&
    'status' in error &&
    typeof (error as { status?: unknown }).status === 'number'
  ) {
    return (error as { status: number }).status;
  }
  return null;
}

function getErrorBadgeLabel(statusCode: number | null): string {
  if (statusCode === 403) {
    return '403 Forbidden';
  }
  if (statusCode === 422) {
    return '422 Validação';
  }
  if (statusCode === 401) {
    return '401 Não autorizado';
  }
  if (statusCode !== null && statusCode > 0) {
    return `HTTP ${statusCode}`;
  }
  return 'Erro de comunicação';
}

interface LifecyclePresentation {
  badgeStatus: ClinicalStatus;
  badgeLabel: string;
  badgeSolid: boolean;
  message: string;
  subMessage: string | null;
  tone: 'neutral' | 'warning' | 'normal' | 'critical';
}

function buildLifecyclePresentation(params: {
  lifecycleStatus: AcConfigStatus;
  status: AcThresholdStatus | undefined;
  confirmedThresholdC: number | null;
  deviceMinC: number;
  deviceMaxC: number;
  commandId: number | null;
}): LifecyclePresentation {
  const {
    lifecycleStatus,
    status,
    confirmedThresholdC,
    deviceMinC,
    deviceMaxC,
    commandId,
  } = params;

  const appliedLabel = formatThresholdWithUnit(confirmedThresholdC);
  const requestedLabel = formatThresholdWithUnit(status?.requested_threshold_c);
  const minStr = formatThresholdNumber(deviceMinC);
  const maxStr = formatThresholdNumber(deviceMaxC);

  switch (lifecycleStatus) {
    case 'sent': {
      const metaParts: string[] = [
        `Último limite confirmado pelo ESP32: ${appliedLabel}`,
      ];
      if (commandId !== null) {
        metaParts.push(`Comando #${commandId}`);
      }
      if (status?.sent_at) {
        metaParts.push(`Enviado às ${formatEventClock(status.sent_at)}`);
      }
      return {
        badgeStatus: 'warning',
        badgeLabel: 'Aguardando ESP32',
        badgeSolid: false,
        message: `Configuração enviada (${requestedLabel} · aguardando confirmação do ESP32)`,
        subMessage: metaParts.join(' · '),
        tone: 'warning',
      };
    }

    case 'applied': {
      const confirmedAtStr = status?.confirmed_at
        ? formatEventClock(status.confirmed_at)
        : null;
      const timeSuffix =
        confirmedAtStr && confirmedAtStr !== '--:--:--'
          ? ` às ${confirmedAtStr}`
          : '';
      const metaParts: string[] = [];
      if (commandId !== null) {
        metaParts.push(`Comando #${commandId}`);
      }
      if (status?.device_entry_id !== null && status?.device_entry_id !== undefined) {
        metaParts.push(`entry_id #${status.device_entry_id}`);
      }
      return {
        badgeStatus: 'normal',
        badgeLabel: 'Aplicado',
        badgeSolid: false,
        message: `Configuração aplicada pelo dispositivo (${appliedLabel}${timeSuffix})`,
        subMessage: metaParts.length > 0 ? metaParts.join(' · ') : null,
        tone: 'normal',
      };
    }

    case 'rejected': {
      const hasRequested =
        typeof status?.requested_threshold_c === 'number' &&
        Number.isFinite(status.requested_threshold_c);
      const message = hasRequested
        ? `Configuração rejeitada pelo dispositivo (limite ${requestedLabel} fora da faixa ${minStr}–${maxStr} °C; mantido ${appliedLabel})`
        : `Configuração rejeitada pelo dispositivo (valor fora da faixa ${minStr}–${maxStr} °C; mantido ${appliedLabel})`;
      const metaParts: string[] = [];
      if (commandId !== null) {
        metaParts.push(`Comando #${commandId}`);
      }
      if (status?.confirmed_at) {
        metaParts.push(`Resposta às ${formatEventClock(status.confirmed_at)}`);
      }
      if (status?.device_entry_id !== null && status?.device_entry_id !== undefined) {
        metaParts.push(`entry_id #${status.device_entry_id}`);
      }
      return {
        badgeStatus: 'critical',
        badgeLabel: 'Rejeitado',
        badgeSolid: true,
        message,
        subMessage: metaParts.length > 0 ? metaParts.join(' · ') : null,
        tone: 'critical',
      };
    }

    case 'idle':
    default: {
      return {
        badgeStatus: 'stale',
        badgeLabel: 'Em espera',
        badgeSolid: false,
        message:
          confirmedThresholdC !== null
            ? `Nenhum comando pendente. Limite confirmado no dispositivo: ${appliedLabel}.`
            : `Nenhum comando pendente. Aguardando primeira leitura confirmada do Canal ${ACTUATOR_CHANNEL_ID}.`,
        subMessage: null,
        tone: 'neutral',
      };
    }
  }
}

export function AcThresholdControlCard({
  status,
  latestActuatorReading = null,
  isLoading = false,
  isSubmitting = false,
  submitError = null,
  onSubmitThreshold,
  onResetError,
  isAuthenticated: explicitIsAuthenticated,
  userRole: explicitUserRole,
  testID = 'ac-threshold-control-card',
}: AcThresholdControlCardProps) {
  const { colors } = useWardTheme();
  const authSession = useAuthSession();

  const resolvedIsAuthenticated =
    explicitIsAuthenticated ?? authSession.isAuthenticated;
  const resolvedRole =
    explicitUserRole !== undefined ? explicitUserRole : authSession.role;

  const deviceMinC =
    status?.device_min_c ?? ESP32_ACTUATOR_THRESHOLDS.acDeviceMinC;
  const deviceMaxC =
    status?.device_max_c ?? ESP32_ACTUATOR_THRESHOLDS.acDeviceMaxC;

  const channelField4 = parseFiniteFieldNumber(
    latestActuatorReading?.fields.field4
  );
  const channelField5 = parseFiniteFieldNumber(
    latestActuatorReading?.fields.field5
  );
  const channelField6 = parseFiniteFieldNumber(
    latestActuatorReading?.fields.field6
  );

  const confirmedThresholdC = status?.applied_threshold_c ?? channelField4;
  const effectiveCommandId =
    status?.command_id ??
    (channelField5 !== null ? Math.trunc(channelField5) : null);

  const field6Label =
    channelField6 === 1
      ? '1 (aplicado)'
      : channelField6 === 0
        ? '0 (rejeitado)'
        : status?.status === 'applied'
          ? '1 (aplicado)'
          : status?.status === 'rejected'
            ? '0 (rejeitado)'
            : null;

  const lifecycleStatus: AcConfigStatus = status?.status ?? 'idle';

  const [draftText, setDraftText] = useState<string | null>(null);
  const [localInputError, setLocalInputError] = useState<string | null>(null);

  const inputText =
    draftText ??
    (
      confirmedThresholdC ?? ESP32_ACTUATOR_THRESHOLDS.acDefaultThresholdC
    ).toFixed(1);

  const parsedValue = parseThresholdInput(inputText);
  const isOutOfRecommendedRange =
    parsedValue !== null &&
    (parsedValue < deviceMinC || parsedValue > deviceMaxC) &&
    parsedValue >= AC_THRESHOLD_PROTOCOL_LIMITS.minC &&
    parsedValue <= AC_THRESHOLD_PROTOCOL_LIMITS.maxC;
  const isOutOfProtocolRange =
    parsedValue !== null &&
    (parsedValue < AC_THRESHOLD_PROTOCOL_LIMITS.minC ||
      parsedValue > AC_THRESHOLD_PROTOCOL_LIMITS.maxC);

  const lifecycle = buildLifecyclePresentation({
    lifecycleStatus,
    status,
    confirmedThresholdC,
    deviceMinC,
    deviceMaxC,
    commandId: effectiveCommandId,
  });

  const handleStep = (delta: number) => {
    const baseValue =
      parsedValue ??
      confirmedThresholdC ??
      ESP32_ACTUATOR_THRESHOLDS.acDefaultThresholdC;
    const nextValue = roundToTenth(baseValue + delta);
    setLocalInputError(null);
    onResetError?.();
    setDraftText(nextValue.toFixed(1));
  };

  const handleChangeText = (next: string) => {
    setLocalInputError(null);
    onResetError?.();
    setDraftText(next);
  };

  const handleSubmit = () => {
    if (!resolvedIsAuthenticated || isSubmitting) {
      return;
    }
    if (parsedValue === null) {
      setLocalInputError(
        'Informe um valor numérico válido em °C (ex.: 24.5 ou 35.0).'
      );
      return;
    }
    setLocalInputError(null);
    void Promise.resolve(onSubmitThreshold(parsedValue)).catch(() => {
      // Mutation errors are surfaced cleanly via `submitError`.
    });
  };

  const invalidFormatHint =
    localInputError ??
    (inputText.trim().length > 0 && parsedValue === null
      ? 'Informe um valor numérico válido em °C (ex.: 24.5 ou 35.0).'
      : null);

  const isSubmitDisabled =
    !resolvedIsAuthenticated || isSubmitting || parsedValue === null;

  const lifecycleContainerStyle =
    lifecycle.tone === 'neutral'
      ? {
          backgroundColor: colors.surfaceMuted,
          borderColor: colors.border,
          borderLeftWidth: 1,
          borderLeftColor: colors.border,
        }
      : {
          backgroundColor: colors.status[lifecycle.tone].bg,
          borderColor: colors.status[lifecycle.tone].border,
          borderLeftWidth: 4,
          borderLeftColor: colors.status[lifecycle.tone].solid,
        };

  const lifecycleTextColor =
    lifecycle.tone === 'neutral'
      ? colors.textPrimary
      : colors.status[lifecycle.tone].fg;

  const errorStatusCode = getApiErrorStatus(submitError);
  const errorBadgeLabel = getErrorBadgeLabel(errorStatusCode);

  const channelMetaParts: string[] = [
    `field4: ${confirmedThresholdC !== null ? `${confirmedThresholdC.toFixed(1)} °C` : '--'}`,
  ];
  if (effectiveCommandId !== null) {
    channelMetaParts.push(`field5 (cmd): #${effectiveCommandId}`);
  }
  if (field6Label !== null) {
    channelMetaParts.push(`field6: ${field6Label}`);
  }

  return (
    <View testID={testID} className="gap-3">
      {/* Section Header */}
      <View className="flex-row flex-wrap items-start justify-between gap-2">
        <View className="flex-1 min-w-[180px] gap-0.5">
          <Text style={[typography.cardTitle, { color: colors.textPrimary }]}>
            Controle do limite do ar-condicionado
          </Text>
          <Text
            className="tabular-nums"
            style={[typography.telemetryMeta, { color: colors.textMuted }]}>
            App → TalkBack → ESP32_Atuadores (Canal {ACTUATOR_CHANNEL_ID})
          </Text>
        </View>
        <StatusBadge
          status={lifecycle.badgeStatus}
          label={lifecycle.badgeLabel}
          solid={lifecycle.badgeSolid}
          testID="ac-threshold-status-badge"
        />
      </View>

      {/* Current Confirmed Device Value & Operating Range Readout */}
      <View
        testID="ac-threshold-confirmed-readout"
        className="border p-3 gap-2"
        style={[
          continuousRadius('sm'),
          {
            backgroundColor: colors.surfaceMuted,
            borderColor: colors.border,
          },
        ]}>
        <View className="flex-row flex-wrap items-baseline justify-between gap-2">
          <View className="gap-0.5">
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Limite atual confirmado no ESP32
            </Text>
            <Text
              testID="ac-threshold-applied-value"
              className="tabular-nums"
              style={[typography.vitalSecondary, { color: colors.textPrimary }]}>
              {confirmedThresholdC !== null
                ? `${confirmedThresholdC.toFixed(1)} °C`
                : isLoading
                  ? 'Carregando...'
                  : '-- (Indisponível)'}
            </Text>
          </View>

          <View className="gap-0.5">
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              Faixa recomendada do dispositivo
            </Text>
            <Text
              testID="ac-threshold-recommended-range"
              className="tabular-nums"
              style={[typography.label, { color: colors.textPrimary }]}>
              {deviceMinC.toFixed(1)} °C – {deviceMaxC.toFixed(1)} °C
            </Text>
          </View>
        </View>

        <Text
          testID="ac-threshold-channel-meta"
          className="tabular-nums"
          style={[typography.telemetryMeta, { color: colors.textMuted }]}>
          Canal {ACTUATOR_CHANNEL_ID} · {channelMetaParts.join(' · ')}
        </Text>
      </View>

      {/* Explicit Confirmation Lifecycle Banner (idle | sent | applied | rejected) */}
      <View
        testID="ac-threshold-lifecycle-banner"
        accessibilityRole={lifecycleStatus === 'rejected' ? 'alert' : 'summary'}
        style={[
          continuousRadius('sm'),
          {
            borderWidth: 1,
            paddingHorizontal: 12,
            paddingVertical: 10,
            gap: 4,
          },
          lifecycleContainerStyle,
        ]}>
        <Text
          testID="ac-threshold-lifecycle-message"
          style={[
            typography.bodySmall,
            {
              fontVariant: ['tabular-nums'],
              color: lifecycleTextColor,
              fontWeight: '600',
            },
          ]}>
          {lifecycle.message}
        </Text>
        {lifecycle.subMessage ? (
          <Text
            testID="ac-threshold-lifecycle-submessage"
            style={[
              typography.telemetryMeta,
              {
                fontVariant: ['tabular-nums'],
                color: colors.textSecondary,
              },
            ]}>
            {lifecycle.subMessage}
          </Text>
        ) : null}
      </View>

      {/* Unauthenticated or Viewer RBAC Demo Notice */}
      {!resolvedIsAuthenticated ? (
        <View
          testID="ac-threshold-unauth-notice"
          className="border px-3 py-2"
          style={[
            continuousRadius('sm'),
            {
              backgroundColor: colors.status.stale.bg,
              borderColor: colors.status.stale.border,
            },
          ]}>
          <Text
            style={[typography.bodySmall, { color: colors.status.stale.fg }]}>
            Faça login no painel de autenticação acima para consultar ou alterar
            o limite do ar-condicionado.
          </Text>
        </View>
      ) : resolvedRole === 'viewer' ? (
        <View
          testID="ac-threshold-viewer-notice"
          className="border-l-4 border px-3 py-2"
          style={[
            continuousRadius('sm'),
            {
              backgroundColor: colors.status.warning.bg,
              borderColor: colors.status.warning.border,
              borderLeftColor: colors.status.warning.solid,
            },
          ]}>
          <Text
            style={[typography.bodySmall, { color: colors.status.warning.fg }]}>
            Sessão atual: viewer (somente leitura). O envio permanece habilitado
            para demonstração RBAC — o backend rejeitará a ação com 403
            Forbidden.
          </Text>
        </View>
      ) : null}

      {/* Numeric Control: - / TextInput / + */}
      <View className="gap-1.5">
        <Text style={[typography.label, { color: colors.textSecondary }]}>
          Novo limite de acionamento (°C)
        </Text>
        <View className="flex-row items-center gap-2">
          <Pressable
            testID="ac-threshold-decrement-btn"
            accessibilityRole="button"
            accessibilityLabel="Diminuir limite do ar-condicionado em 0,5 graus Celsius"
            onPress={() => handleStep(-AC_THRESHOLD_STEP_C)}
            disabled={isSubmitting || !resolvedIsAuthenticated}
            className="border justify-center items-center active:opacity-75"
            style={[
              continuousRadius('sm'),
              {
                flexShrink: 0,
                minHeight: touchTarget.minHeight,
                minWidth: touchTarget.minHeight,
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.borderStrong,
                opacity: isSubmitting || !resolvedIsAuthenticated ? 0.5 : 1,
              },
            ]}>
            <Text style={[typography.sectionTitle, { color: colors.textPrimary }]}>
              −
            </Text>
          </Pressable>

          <TextInput
            testID="ac-threshold-input"
            accessibilityLabel="Novo limite de temperatura do ar-condicionado em graus Celsius"
            value={inputText}
            onChangeText={handleChangeText}
            onSubmitEditing={handleSubmit}
            placeholder="28.0"
            placeholderTextColor={colors.textMuted}
            keyboardType={
              Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default'
            }
            autoCapitalize="none"
            autoCorrect={false}
            editable={!isSubmitting && resolvedIsAuthenticated}
            className="flex-1 min-w-0 border px-3 tabular-nums"
            style={[
              continuousRadius('sm'),
              typography.vitalSecondary,
              {
                flex: 1,
                minWidth: 0,
                minHeight: touchTarget.minHeight,
                backgroundColor: colors.surfaceMuted,
                borderColor:
                  invalidFormatHint !== null
                    ? colors.status.critical.border
                    : isOutOfRecommendedRange || isOutOfProtocolRange
                      ? colors.status.warning.border
                      : colors.borderStrong,
                color: colors.textPrimary,
                textAlign: 'center',
              },
            ]}
          />

          <Pressable
            testID="ac-threshold-increment-btn"
            accessibilityRole="button"
            accessibilityLabel="Aumentar limite do ar-condicionado em 0,5 graus Celsius"
            onPress={() => handleStep(AC_THRESHOLD_STEP_C)}
            disabled={isSubmitting || !resolvedIsAuthenticated}
            className="border justify-center items-center active:opacity-75"
            style={[
              continuousRadius('sm'),
              {
                flexShrink: 0,
                minHeight: touchTarget.minHeight,
                minWidth: touchTarget.minHeight,
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.borderStrong,
                opacity: isSubmitting || !resolvedIsAuthenticated ? 0.5 : 1,
              },
            ]}>
            <Text style={[typography.sectionTitle, { color: colors.textPrimary }]}>
              +
            </Text>
          </Pressable>
        </View>

        {invalidFormatHint ? (
          <Text
            testID="ac-threshold-input-error"
            style={[typography.bodySmall, { color: colors.status.critical.fg }]}>
            {invalidFormatHint}
          </Text>
        ) : null}
      </View>

      {/* Non-blocking Out-of-Recommended-Range Warning (allows ESP32 rejection demo) */}
      {isOutOfRecommendedRange ? (
        <View
          testID="ac-threshold-range-warning"
          accessibilityRole="alert"
          className="border-l-4 border px-3 py-2"
          style={[
            continuousRadius('sm'),
            {
              backgroundColor: colors.status.warning.bg,
              borderColor: colors.status.warning.border,
              borderLeftColor: colors.status.warning.solid,
            },
          ]}>
          <Text
            className="tabular-nums"
            style={[typography.bodySmall, { color: colors.status.warning.fg }]}>
            Valor fora da faixa recomendada do dispositivo ({deviceMinC.toFixed(1)}{' '}
            °C – {deviceMaxC.toFixed(1)} °C). O envio continua liberado para
            demonstrar a rejeição no hardware ESP32_Atuadores (field6 = 0).
          </Text>
        </View>
      ) : null}

      {/* Non-blocking Out-of-Protocol-Range Warning (allows backend 422 validation demo) */}
      {isOutOfProtocolRange ? (
        <View
          testID="ac-threshold-protocol-warning"
          accessibilityRole="alert"
          className="border-l-4 border px-3 py-2"
          style={[
            continuousRadius('sm'),
            {
              backgroundColor: colors.status.warning.bg,
              borderColor: colors.status.warning.border,
              borderLeftColor: colors.status.warning.solid,
            },
          ]}>
          <Text
            className="tabular-nums"
            style={[typography.bodySmall, { color: colors.status.warning.fg }]}>
            Valor fora da faixa de protocolo da API (
            {AC_THRESHOLD_PROTOCOL_LIMITS.minC.toFixed(1)} °C –{' '}
            {AC_THRESHOLD_PROTOCOL_LIMITS.maxC.toFixed(1)} °C). Ao enviar, o
            backend retornará erro de validação HTTP 422.
          </Text>
        </View>
      ) : null}

      {/* Dedicated API Submission Error Alert (403 Forbidden, 422 Validation, 502/503, network) */}
      {submitError ? (
        <View
          testID="ac-threshold-error-alert"
          accessibilityRole="alert"
          className="border-l-4 border px-3 py-2.5 gap-1.5"
          style={[
            continuousRadius('sm'),
            {
              backgroundColor: colors.status.critical.bg,
              borderColor: colors.status.critical.border,
              borderLeftColor: colors.status.critical.solid,
            },
          ]}>
          <View className="flex-row flex-wrap items-center gap-2">
            <StatusBadge
              status="critical"
              label={errorBadgeLabel}
              solid
              testID="ac-threshold-error-badge"
            />
            <Text
              style={[
                typography.label,
                { color: colors.status.critical.fg },
              ]}>
              Falha ao aplicar limite do ar-condicionado
            </Text>
          </View>
          <Text
            testID="ac-threshold-error-message"
            style={[typography.bodySmall, { color: colors.status.critical.fg }]}>
            {submitError.message}
          </Text>
        </View>
      ) : null}

      {/* Primary Submit Action */}
      <Pressable
        testID="ac-threshold-submit-btn"
        accessibilityRole="button"
        accessibilityLabel="Aplicar limite do ar-condicionado"
        onPress={handleSubmit}
        disabled={isSubmitDisabled}
        className="px-4 justify-center items-center active:opacity-80"
        style={[
          continuousRadius('sm'),
          {
            minHeight: touchTarget.minHeight,
            backgroundColor: colors.accent,
            opacity: isSubmitDisabled ? 0.55 : 1,
          },
        ]}>
        <Text style={[typography.label, { color: colors.accentOnSolid }]}>
          {isSubmitting
            ? 'Enviando comando...'
            : 'Aplicar limite do ar-condicionado'}
        </Text>
      </Pressable>
    </View>
  );
}
