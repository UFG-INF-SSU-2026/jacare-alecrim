import React from 'react';
import { Text, View } from 'react-native';

import {
  type ActuatorStateItem,
  type WardTicket,
  formatEventClock,
} from '@/domain/clinicalTelemetry';
import {
  continuousRadius,
  typography,
  useClinicalTheme,
} from '@/theme';

import { StatusBadge } from './StatusBadge';

export interface ActuatorStatusPanelProps {
  roomId: string;
  actuators: readonly ActuatorStateItem[];
  tickets: readonly WardTicket[];
  testID?: string;
}

export function ActuatorStatusPanel({
  roomId,
  actuators,
  tickets,
  testID = 'actuator-status-panel',
}: ActuatorStatusPanelProps) {
  const { colors } = useClinicalTheme();
  const hasCritical = actuators.some((item) => item.status === 'critical');

  return (
    <View
      testID={testID}
      className="border overflow-hidden"
      style={[
        continuousRadius('md'),
        {
          backgroundColor: colors.surface,
          borderColor: hasCritical
            ? colors.status.critical.border
            : colors.border,
          borderLeftWidth: hasCritical ? 4 : 1,
          borderLeftColor: hasCritical
            ? colors.status.critical.solid
            : colors.border,
        },
      ]}>
      <View
        className="px-4 pt-3.5 pb-2.5 flex-row flex-wrap items-start justify-between gap-2 border-b"
        style={{
          backgroundColor: hasCritical
            ? colors.status.critical.bg
            : colors.surface,
          borderBottomColor: colors.border,
        }}>
        <View className="flex-1 min-w-[160px] gap-0.5">
          <Text style={[typography.sectionTitle, { color: colors.textPrimary }]}>
            Atuadores e chamados
          </Text>
          <Text
            className="tabular-nums"
            style={[typography.telemetryMeta, { color: colors.textMuted }]}>
            {roomId} · Canal 3540202 · painel_enfermagem
          </Text>
        </View>
        <StatusBadge
          status={hasCritical ? 'critical' : 'normal'}
          label={
            tickets.length > 0
              ? `${tickets.length} chamado${tickets.length > 1 ? 's' : ''}`
              : 'Operação estável'
          }
          solid={hasCritical}
        />
      </View>

      <View>
        {actuators.map((actuator, index) => (
          <View
            key={actuator.id}
            testID={`actuator-row-${actuator.id}`}
            className="px-4 py-3 flex-row items-center justify-between gap-3"
            style={[
              { minHeight: 56 },
              index > 0
                ? {
                    borderTopWidth: 1,
                    borderTopColor: colors.border,
                  }
                : undefined,
            ]}>
            <View className="flex-1 min-w-0 gap-0.5">
              <Text
                style={[typography.cardTitle, { color: colors.textPrimary }]}>
                {actuator.label}
              </Text>
              <Text
                numberOfLines={2}
                style={[typography.bodySmall, { color: colors.textSecondary }]}>
                {actuator.detail}
              </Text>
            </View>
            <StatusBadge
              status={actuator.status}
              label={actuator.stateLabel}
              solid={actuator.status === 'critical'}
            />
          </View>
        ))}
      </View>

      <View
        className="p-4 border-t gap-2.5"
        style={{
          borderTopColor: colors.border,
          backgroundColor: colors.surfaceMuted,
        }}>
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
                    <Text
                      style={[typography.label, { color: palette.fg }]}>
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
  );
}
