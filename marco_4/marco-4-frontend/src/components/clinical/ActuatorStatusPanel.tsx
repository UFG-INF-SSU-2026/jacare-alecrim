import React from 'react';
import { Text, View } from 'react-native';

import {
  type ActuatorStateItem,
  type AppCalculatedAction,
  type WardTicket,
  formatEventClock,
} from '@/domain/clinicalTelemetry';
import type { HardwareTelemetryOrigin } from '@/domain/types';
import {
  continuousRadius,
  typography,
  useClinicalTheme,
} from '@/theme';

import { ProvenanceBadge } from './ProvenanceBadge';
import { StatusBadge } from './StatusBadge';

export interface ActuatorStatusPanelProps {
  roomId: string;
  /** Confirmed physical ESP32 relays from Canal 3540202 (field1..field3 only) */
  actuators: readonly ActuatorStateItem[];
  actuatorOrigin?: HardwareTelemetryOrigin;
  actuatorCreatedAt?: string | null;
  /** Local app-calculated actions/alerts (NOT confirmed by ESP32) */
  appCalculatedActions?: readonly AppCalculatedAction[];
  tickets: readonly WardTicket[];
  /** Reserved extension slot for Stage 4 AC threshold remote control UI */
  acThresholdControlSlot?: React.ReactNode;
  testID?: string;
}

function inferActuatorOrigin(
  actuators: readonly ActuatorStateItem[]
): { origin: HardwareTelemetryOrigin; createdAt: string | null } {
  const firstAvailable = actuators.find((item) => item.origin !== 'unavailable');
  if (!firstAvailable) {
    return { origin: 'unavailable', createdAt: null };
  }
  return {
    origin: firstAvailable.origin,
    createdAt: firstAvailable.createdAt,
  };
}

export function ActuatorStatusPanel({
  roomId,
  actuators,
  actuatorOrigin,
  actuatorCreatedAt,
  appCalculatedActions = [],
  tickets,
  acThresholdControlSlot,
  testID = 'actuator-status-panel',
}: ActuatorStatusPanelProps) {
  const { colors } = useClinicalTheme();
  const inferred = inferActuatorOrigin(actuators);
  const resolvedOrigin = actuatorOrigin ?? inferred.origin;
  const resolvedCreatedAt =
    actuatorCreatedAt !== undefined ? actuatorCreatedAt : inferred.createdAt;

  const hasAppCritical =
    appCalculatedActions.some((item) => item.status === 'critical') ||
    tickets.some((ticket) => ticket.severity === 'critical');

  return (
    <View
      testID={testID}
      className="border overflow-hidden"
      style={[
        continuousRadius('md'),
        {
          backgroundColor: colors.surface,
          borderColor: hasAppCritical
            ? colors.status.critical.border
            : colors.border,
          borderLeftWidth: hasAppCritical ? 4 : 1,
          borderLeftColor: hasAppCritical
            ? colors.status.critical.solid
            : colors.border,
        },
      ]}>
      {/* Primary Section Header: Confirmed Physical ESP32 Actuators (Canal 3540202) */}
      <View
        className="px-4 pt-3.5 pb-2.5 flex-row flex-wrap items-start justify-between gap-2 border-b"
        style={{
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
        }}>
        <View className="flex-1 min-w-[160px] gap-0.5">
          <Text style={[typography.sectionTitle, { color: colors.textPrimary }]}>
            Atuadores ESP32 (Canal 3540202)
          </Text>
          <Text
            className="tabular-nums"
            style={[typography.telemetryMeta, { color: colors.textMuted }]}>
            {roomId} · Relés físicos confirmados (field1–field3)
          </Text>
        </View>
        <ProvenanceBadge
          origin={resolvedOrigin}
          createdAt={resolvedCreatedAt}
          testID="esp32-actuators-origin"
        />
      </View>

      {/* Primary Section Rows: ONLY Canal 3540202 field1..field3 relays */}
      <View testID="esp32-actuators-section">
        {actuators.map((actuator, index) => (
          <View
            key={actuator.id}
            testID={`actuator-row-${actuator.id}`}
            className="px-4 py-3 flex-row items-center justify-between gap-3"
            style={[
              { minHeight: 60 },
              index > 0
                ? {
                    borderTopWidth: 1,
                    borderTopColor: colors.border,
                  }
                : undefined,
            ]}>
            <View className="flex-1 min-w-0 gap-1">
              <View className="flex-row flex-wrap items-center gap-2">
                <Text
                  style={[typography.cardTitle, { color: colors.textPrimary }]}>
                  {actuator.label}
                </Text>
                <Text
                  className="tabular-nums"
                  style={[typography.telemetryMeta, { color: colors.textMuted }]}>
                  {actuator.field}
                </Text>
                <ProvenanceBadge
                  origin={actuator.origin}
                  createdAt={actuator.createdAt}
                  compact
                  testID={`actuator-origin-${actuator.id}`}
                />
              </View>
              <Text
                numberOfLines={2}
                style={[typography.bodySmall, { color: colors.textSecondary }]}>
                {actuator.detail}
              </Text>
            </View>
            <StatusBadge
              status={actuator.status}
              label={actuator.stateLabel}
              testID={`actuator-state-${actuator.id}`}
            />
          </View>
        ))}
      </View>

      {/* Extension Slot reserved for Stage 4 AC Threshold Remote Control UI */}
      {acThresholdControlSlot ? (
        <View
          testID="ac-threshold-control-slot"
          className="p-4 border-t"
          style={{ borderTopColor: colors.border }}>
          {acThresholdControlSlot}
        </View>
      ) : null}

      {/* Visually Distinct Secondary Section: Local App-Calculated Actions & Alerts */}
      <View
        testID="app-calculated-actions-section"
        className="p-4 gap-3"
        style={{
          borderTopWidth: 2,
          borderTopColor: hasAppCritical
            ? colors.status.critical.border
            : colors.borderStrong,
          backgroundColor: colors.surfaceMuted,
        }}>
        <View className="gap-1">
          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <Text
              style={[
                typography.cardTitle,
                {
                  color: hasAppCritical
                    ? colors.status.critical.fg
                    : colors.textPrimary,
                },
              ]}>
              Ações/Alertas calculados no App (não confirmados pelo ESP32)
            </Text>
            <ProvenanceBadge
              origin="simulated"
              compact
              testID="app-actions-origin"
            />
          </View>
          <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
            Avaliações locais baseadas em sinais simulados (SpO2 / CO2). Não
            representam atuação física confirmada pelos relés do ESP32.
          </Text>
        </View>

        {appCalculatedActions.length === 0 ? (
          <View
            className="p-3 border"
            style={[
              continuousRadius('sm'),
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              Nenhuma ação ou alerta local ativo no momento (SpO2 ≥ 90% e CO2 ≤
              1000 ppm).
            </Text>
          </View>
        ) : (
          <View className="gap-2">
            {appCalculatedActions.map((action) => {
              const palette = colors.status[action.status];
              return (
                <View
                  key={action.id}
                  testID={`app-action-${action.id}`}
                  className="p-3 border gap-1.5"
                  style={[
                    continuousRadius('sm'),
                    {
                      backgroundColor: palette.bg,
                      borderColor: palette.border,
                    },
                  ]}>
                  <View className="flex-row flex-wrap items-center justify-between gap-2">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text
                        style={[
                          typography.cardTitle,
                          { color: colors.textPrimary },
                        ]}>
                        {action.label}
                      </Text>
                      <Text
                        className="tabular-nums"
                        style={[typography.eventCode, { color: palette.fg }]}>
                        {action.actionCode}
                      </Text>
                    </View>
                    <StatusBadge
                      status={action.status}
                      label={action.stateLabel}
                      solid={action.status === 'critical'}
                    />
                  </View>
                  <Text
                    style={[
                      typography.bodySmall,
                      { color: colors.textPrimary },
                    ]}>
                    {action.detail}
                  </Text>
                  <Text
                    className="tabular-nums"
                    style={[typography.telemetryMeta, { color: colors.textMuted }]}>
                    Alvo lógico: {action.target} · {formatEventClock(action.eventTime)}
                  </Text>
                </View>
              );
            })}
          </View>
        )}

        {/* Local Clinical & Hygiene Dispatch Tickets */}
        <View
          className="pt-3 border-t gap-2"
          style={{ borderTopColor: colors.border }}>
          <Text style={[typography.cardTitle, { color: colors.textPrimary }]}>
            Chamados de enfermagem e higienização
          </Text>

          {tickets.length === 0 ? (
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              Nenhum chamado de emergência ou higienização aberto para {roomId}.
            </Text>
          ) : (
            <View className="gap-2">
              {tickets.map((ticket) => {
                const palette = colors.status[ticket.severity];
                return (
                  <View
                    key={ticket.id}
                    testID={`ward-ticket-${ticket.id}`}
                    className="p-3 border gap-1"
                    style={[
                      continuousRadius('sm'),
                      {
                        backgroundColor: palette.bg,
                        borderColor: palette.border,
                      },
                    ]}>
                    <View className="flex-row flex-wrap items-center justify-between gap-2">
                      <Text style={[typography.label, { color: palette.fg }]}>
                        {ticket.role}
                      </Text>
                      <Text
                        className="tabular-nums"
                        style={[typography.eventCode, { color: palette.fg }]}>
                        {ticket.actionCode} · {formatEventClock(ticket.eventTime)}
                      </Text>
                    </View>
                    <Text
                      style={[
                        typography.bodySmall,
                        { color: colors.textPrimary },
                      ]}>
                      {ticket.title}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </View>
    </View>
  );
}
