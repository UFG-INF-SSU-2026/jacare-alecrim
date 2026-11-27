import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { StatusBadge } from '@/components/clinical';
import { formatEventClock } from '@/domain/clinicalTelemetry';
import type {
  ClinicalEventFeedResult,
  ClinicalEventStream,
} from '@/domain/trendSeries';
import {
  continuousRadius,
  touchTarget,
  typography,
  useClinicalTheme,
} from '@/theme';

export interface ClinicalEventLogProps {
  feed: ClinicalEventFeedResult;
  testID?: string;
}

type EventFilter = 'all' | ClinicalEventStream;

const FILTER_OPTIONS: { id: EventFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'LeituraSpO2', label: 'LeituraSpO2 (< 90%)' },
  { id: 'LeituraQualidadeAr', label: 'LeituraQualidadeAr (> 1000 ppm)' },
];

export function ClinicalEventLog({
  feed,
  testID = 'clinical-event-log',
}: ClinicalEventLogProps) {
  const { colors } = useClinicalTheme();
  const [filter, setFilter] = useState<EventFilter>('all');

  const filteredEvents = useMemo(() => {
    if (filter === 'all') return feed.events;
    return feed.events.filter((item) => item.stream === filter);
  }, [feed.events, filter]);

  const { dataQuality } = feed;
  const watermarkLabel = dataQuality.isWatermarkStale
    ? `Desatualizado · ${dataQuality.duplicateSeqIdCount} duplicados seq_id`
    : `Watermark ao vivo · ${dataQuality.duplicateSeqIdCount} duplicados seq_id`;

  const qualityCells = [
    {
      key: 'dedup',
      label: 'Duplicados seq_id',
      value: `${dataQuality.duplicateSeqIdCount} filtrados`,
    },
    {
      key: 'watermark',
      label: "Marca d'água (Event Time)",
      value: `${formatEventClock(dataQuality.latestEventTimeIso)}${
        dataQuality.watermarkAgeSeconds !== null
          ? ` (${dataQuality.watermarkAgeSeconds}s)`
          : ''
      }`,
    },
    {
      key: 'samples',
      label: 'Pontos avaliados / NaN',
      value: `${dataQuality.totalEvaluatedPoints} / ${dataQuality.nanFieldCount} NaN`,
    },
  ];

  return (
    <View
      testID={testID}
      className="border overflow-hidden"
      style={[
        continuousRadius('md'),
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}>
      <View
        className="px-4 pt-3.5 pb-3 flex-row flex-wrap items-start justify-between gap-2 border-b"
        style={{ borderBottomColor: colors.border }}>
        <View className="flex-1 min-w-[200px] gap-0.5">
          <Text style={[typography.sectionTitle, { color: colors.textPrimary }]}>
            Registro clínico e integridade do fluxo
          </Text>
          <Text
            className="tabular-nums"
            style={[typography.telemetryMeta, { color: colors.textMuted }]}>
            LeituraSpO2 · LeituraQualidadeAr · ordenação por tempoEvento
          </Text>
        </View>
        <StatusBadge
          testID="event-log-watermark-pill"
          status={dataQuality.isWatermarkStale ? 'stale' : 'normal'}
          label={watermarkLabel}
        />
      </View>

      {/* Stream Data Quality Strip */}
      <View
        className="flex-row flex-wrap border-b"
        style={{
          borderBottomColor: colors.border,
          backgroundColor: colors.surfaceMuted,
        }}>
        {qualityCells.map((cell, index) => (
          <View
            key={cell.key}
            className="flex-1 min-w-[140px] px-4 py-2.5 gap-0.5"
            style={
              index > 0
                ? {
                    borderLeftWidth: 1,
                    borderLeftColor: colors.border,
                  }
                : undefined
            }>
            <Text style={[typography.caption, { color: colors.textSecondary }]}>
              {cell.label}
            </Text>
            <Text
              className="tabular-nums"
              style={[typography.telemetryMeta, { color: colors.textPrimary }]}>
              {cell.value}
            </Text>
          </View>
        ))}
      </View>

      {/* Stream Filter Bar */}
      <View
        className="px-4 py-2.5 flex-row flex-wrap items-center gap-2 border-b"
        style={{ borderBottomColor: colors.border }}>
        {FILTER_OPTIONS.map((opt) => {
          const isSelected = filter === opt.id;
          return (
            <Pressable
              key={opt.id}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              onPress={() => setFilter(opt.id)}
              className="border px-3 justify-center items-center active:opacity-75"
              style={[
                continuousRadius('sm'),
                {
                  minHeight: touchTarget.minHeight - 6,
                  backgroundColor: isSelected
                    ? colors.accentSoft
                    : colors.surface,
                  borderColor: isSelected ? colors.accent : colors.border,
                },
              ]}>
              <Text
                style={[
                  typography.label,
                  { color: isSelected ? colors.accent : colors.textSecondary },
                ]}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Chronological Event Feed */}
      {filteredEvents.length === 0 ? (
        <View className="p-5">
          <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
            Nenhum alerta de janela móvel registrado para o filtro atual em
            quarto-204 e paciente-leito-A.
          </Text>
        </View>
      ) : (
        <View>
          {filteredEvents.map((event, index) => {
            const palette = colors.status[event.severity];
            return (
              <View
                key={event.id}
                testID={`clinical-event-row-${index}`}
                className="px-4 py-3 flex-row flex-wrap items-start justify-between gap-3"
                style={[
                  {
                    borderLeftWidth: 3,
                    borderLeftColor: palette.solid,
                  },
                  index > 0
                    ? {
                        borderTopWidth: 1,
                        borderTopColor: colors.border,
                      }
                    : undefined,
                ]}>
                <View className="flex-1 min-w-[210px] gap-1">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text
                      className="tabular-nums"
                      style={[
                        typography.telemetryMeta,
                        { color: colors.textPrimary },
                      ]}>
                      {event.clockLabel}
                    </Text>
                    <Text
                      className="px-1.5 py-0.5"
                      style={[
                        typography.eventCode,
                        continuousRadius('xs'),
                        {
                          backgroundColor: palette.bg,
                          color: palette.fg,
                        },
                      ]}>
                      {event.stream}
                    </Text>
                    <Text
                      style={[
                        typography.telemetryMeta,
                        { color: colors.textMuted },
                      ]}>
                      {event.entityId} · {event.targetActuator}
                    </Text>
                  </View>

                  <Text
                    style={[typography.cardTitle, { color: colors.textPrimary }]}>
                    {event.title}
                  </Text>
                  <Text
                    className="tabular-nums"
                    style={[
                      typography.bodySmall,
                      { color: colors.textSecondary },
                    ]}>
                    {event.detail}
                  </Text>
                </View>

                <View className="items-end gap-1">
                  <StatusBadge
                    status={event.severity}
                    label={event.actionCode}
                    solid={event.severity === 'critical'}
                  />
                  <Text
                    className="tabular-nums"
                    style={[
                      typography.telemetryMeta,
                      { color: colors.textMuted },
                    ]}>
                    seq_id #{event.seqId}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}
