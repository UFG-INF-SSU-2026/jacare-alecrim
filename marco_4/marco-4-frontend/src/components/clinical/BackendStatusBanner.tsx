import React from 'react';
import { Pressable, Text, View } from 'react-native';

import type { BackendConnectionState } from '@/api/hooks';
import type { WebSocketConnectionState } from '@/api/wsClient';
import {
  type WardTicket,
  type WatermarkStatus,
  formatEventClock,
} from '@/domain/clinicalTelemetry';
import {
  type ClinicalStatus,
  continuousRadius,
  touchTarget,
  typography,
  useClinicalTheme,
} from '@/theme';

import { StatusBadge } from './StatusBadge';

export interface BackendStatusBannerProps {
  connectionState: BackendConnectionState;
  wsConnectionState?: WebSocketConnectionState;
  channelCount: number;
  watermark: WatermarkStatus;
  duplicateSeqIdCount: number;
  activeTickets: readonly WardTicket[];
  errorMessage: string | null;
  isRefreshing?: boolean;
  onRetry?: () => void;
  testID?: string;
}

function wsStatusMeta(state: WebSocketConnectionState): {
  status: ClinicalStatus;
  label: string;
} {
  switch (state) {
    case 'connected':
      return { status: 'normal', label: 'WSS ao vivo' };
    case 'connecting':
      return { status: 'stale', label: 'WSS conectando' };
    case 'reconnecting':
      return { status: 'warning', label: 'WSS reconectando' };
    case 'auth_rejected':
      return { status: 'critical', label: 'WSS recusado (1008)' };
    case 'disconnected':
    default:
      return { status: 'stale', label: 'WSS inativo' };
  }
}

function connectionStatusMeta(state: BackendConnectionState): {
  status: ClinicalStatus;
  label: string;
  description: string;
} {
  switch (state) {
    case 'online':
      return {
        status: 'normal',
        label: 'API conectada',
        description: 'FastAPI e canais de telemetria sincronizados.',
      };
    case 'degraded':
      return {
        status: 'warning',
        label: 'Leitura parcial',
        description:
          'Falha parcial ao consultar canais ESP32; exibindo última leitura em cache ou estado indisponível.',
      };
    case 'checking':
      return {
        status: 'stale',
        label: 'Verificando API',
        description: 'Consultando /health e canais do quarto-204.',
      };
    case 'offline':
    default:
      return {
        status: 'stale',
        label: 'Modo local',
        description:
          'Backend FastAPI indisponível; sensores ESP32 exibem última leitura em cache ou estado indisponível.',
      };
  }
}

export function BackendStatusBanner({
  connectionState,
  wsConnectionState,
  channelCount,
  watermark,
  duplicateSeqIdCount,
  activeTickets,
  errorMessage,
  isRefreshing = false,
  onRetry,
  testID = 'backend-status-banner',
}: BackendStatusBannerProps) {
  const { colors, shadows } = useClinicalTheme();
  const meta = connectionStatusMeta(connectionState);
  const wsMeta = wsConnectionState ? wsStatusMeta(wsConnectionState) : null;
  const criticalTickets = activeTickets.filter(
    (ticket) => ticket.severity === 'critical'
  );
  const clock = formatEventClock(watermark.latestEventTime);
  const ageText =
    watermark.ageSeconds !== null ? `há ${watermark.ageSeconds}s` : 'sem evento';

  return (
    <View testID={testID} className="gap-2.5">
      {criticalTickets.length > 0 && (
        <View
          accessibilityRole="alert"
          testID="critical-emergency-banner"
          className="border p-3.5 gap-2"
          style={[
            continuousRadius('md'),
            {
              backgroundColor: colors.status.critical.solid,
              borderColor: colors.status.critical.solid,
              boxShadow: shadows.raised,
            },
          ]}>
          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <Text
              style={[
                typography.cardTitle,
                { color: colors.status.critical.onSolid },
              ]}>
              Alerta clínico crítico ativo
            </Text>
            <Text
              className="tabular-nums"
              style={[
                typography.eventCode,
                { color: colors.status.critical.onSolid },
              ]}>
              {criticalTickets.map((t) => t.actionCode).join(' · ')}
            </Text>
          </View>
          {criticalTickets.map((ticket) => (
            <Text
              key={ticket.id}
              style={[
                typography.bodySmall,
                { color: colors.status.critical.onSolid },
              ]}>
              {ticket.role}: {ticket.title}
            </Text>
          ))}
        </View>
      )}

      {watermark.isStale && (
        <View
          accessibilityRole="alert"
          testID="stale-watermark-banner"
          className="border-l-4 border p-3 flex-row flex-wrap items-center justify-between gap-2"
          style={[
            continuousRadius('md'),
            {
              backgroundColor: colors.status.stale.bg,
              borderColor: colors.status.stale.border,
              borderLeftColor: colors.status.stale.solid,
            },
          ]}>
          <View className="flex-1 min-w-0 gap-0.5">
            <Text
              style={[
                typography.cardTitle,
                { color: colors.status.stale.fg },
              ]}>
              Telemetria desatualizada (marca d&apos;água excedida)
            </Text>
            <Text
              className="tabular-nums"
              style={[
                typography.bodySmall,
                { color: colors.textSecondary },
              ]}>
              Último evento em tempo de evento: {clock} ({ageText}). Verifique a
              conexão dos sensores do quarto-204.
            </Text>
          </View>
          <StatusBadge status="stale" label="Desatualizado" />
        </View>
      )}

      <View
        className="border px-4 py-3 flex-row flex-wrap items-center justify-between gap-3"
        style={[
          continuousRadius('md'),
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}>
        <View className="flex-1 min-w-[220px] gap-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <StatusBadge
              status={meta.status}
              label={meta.label}
              testID="backend-connection-badge"
            />
            {wsMeta && (
              <StatusBadge
                status={wsMeta.status}
                label={wsMeta.label}
                testID="ws-connection-badge"
              />
            )}
            <Text
              className="tabular-nums"
              style={[typography.telemetryMeta, { color: colors.textSecondary }]}>
              {channelCount > 0 ? `${channelCount} canais` : '2 canais'} · Evento{' '}
              {clock} ({ageText}) · {duplicateSeqIdCount} duplicados seq_id
            </Text>
          </View>
          <Text
            style={[typography.bodySmall, { color: colors.textSecondary }]}>
            {errorMessage ?? meta.description}
          </Text>
        </View>

        {onRetry && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Atualizar telemetria"
            onPress={onRetry}
            disabled={isRefreshing}
            className="border px-3.5 justify-center items-center active:opacity-75"
            style={[
              continuousRadius('sm'),
              {
                minHeight: touchTarget.minHeight,
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.borderStrong,
                opacity: isRefreshing ? 0.55 : 1,
              },
            ]}>
            <Text style={[typography.label, { color: colors.textPrimary }]}>
              {isRefreshing ? 'Atualizando...' : 'Atualizar'}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
