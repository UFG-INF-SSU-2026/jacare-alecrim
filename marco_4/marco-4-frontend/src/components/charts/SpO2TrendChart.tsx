import * as Haptics from 'expo-haptics';
import React, { useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Text, View } from 'react-native';
import { LineChart } from 'react-native-gifted-charts';

import {
  CLINICAL_VITAL_THRESHOLDS,
  type SpO2TrendPoint,
  type SpO2TrendSeriesResult,
} from '@/domain';
import {
  continuousRadius,
  typography,
  useClinicalTheme,
  useResponsiveLayout,
} from '@/theme';

import { TelemetryChartFrame } from './TelemetryChartFrame';

export interface SpO2TrendChartProps {
  series: SpO2TrendSeriesResult;
  patientId?: string;
  testID?: string;
}

const Y_AXIS_OFFSET = 80;
const Y_AXIS_MAX_VALUE = 20; // 80%..100%
const Y_AXIS_LABEL_WIDTH = 44;

function spo2StatusLabel(status: SpO2TrendSeriesResult['status']): string {
  switch (status) {
    case 'critical':
      return 'Crítico (< 90%)';
    case 'warning':
      return 'Atenção (90–94%)';
    case 'stale':
      return 'Desatualizado';
    case 'normal':
    default:
      return 'Normal (≥ 95%)';
  }
}

export function SpO2TrendChart({
  series,
  patientId = 'paciente-leito-A',
  testID = 'spo2-trend-chart',
}: SpO2TrendChartProps) {
  const { colors } = useClinicalTheme();
  const layout = useResponsiveLayout();
  const [plotWidth, setPlotWidth] = useState(0);
  const lastHapticIdx = useRef<number | null>(null);

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.floor(event.nativeEvent.layout.width);
    if (nextWidth > 0 && Math.abs(nextWidth - plotWidth) > 2) {
      setPlotWidth(nextWidth);
    }
  };

  const points = series.points;
  const chartHeight = layout.chartHeight;
  const effectivePlotWidth = plotWidth > 0 ? plotWidth : layout.isCompact ? 310 : 520;
  const chartAreaWidth = Math.max(180, effectivePlotWidth - Y_AXIS_LABEL_WIDTH - 10);
  const initialSpacing = 16;
  const endSpacing = 22;

  const spacing = useMemo(() => {
    if (points.length <= 1) return 40;
    const usable = chartAreaWidth - initialSpacing - endSpacing;
    return Math.max(22, Math.floor(usable / (points.length - 1)));
  }, [chartAreaWidth, points.length]);

  const labelStep = effectivePlotWidth < 400 ? 3 : 2;

  const { rawData, avgData } = useMemo(() => {
    const raw = points.map((pt, idx) => {
      const showLabel =
        idx === 0 || idx === points.length - 1 || idx % labelStep === 0;
      return {
        value: Math.min(100, Math.max(Y_AXIS_OFFSET, pt.rawSpo2)),
        label: showLabel ? pt.clockLabel.slice(3) : '',
        dataPointColor:
          pt.rawSpo2 < CLINICAL_VITAL_THRESHOLDS.spo2.warningMin
            ? colors.status.critical.solid
            : colors.chart.rawSeries,
        meta: pt,
      };
    });

    const avg = points.map((pt) => ({
      value: Math.min(100, Math.max(Y_AXIS_OFFSET, pt.slidingAvg30s)),
      dataPointColor: pt.isCritical
        ? colors.status.critical.solid
        : colors.chart.windowAverageSeries,
      meta: pt,
    }));

    return { rawData: raw, avgData: avg };
  }, [points, labelStep, colors]);

  const triggerSelectionTick = (index: number) => {
    if (Platform.OS === 'web') return;
    if (lastHapticIdx.current !== index) {
      lastHapticIdx.current = index;
      void Haptics.selectionAsync().catch(() => {});
    }
  };

  return (
    <TelemetryChartFrame
      testID={testID}
      title="Tendência SpO2 (Janela 30s)"
      subtitle={`${patientId} · LeituraSpO2 · avaliação a cada 10s`}
      origin="simulated"
      status={series.status}
      statusLabel={spo2StatusLabel(series.status)}
      summaryLabel="Média 30s"
      summaryValue={
        series.latestWindowAverage !== null
          ? `${series.latestWindowAverage.toFixed(1)}%`
          : '--'
      }
      legend={[
        { label: 'Leitura bruta', color: colors.chart.rawSeries },
        { label: 'Média móvel 30s', color: colors.chart.windowAverageSeries },
        {
          label: 'Limite crítico (90%)',
          color: colors.chart.criticalThreshold,
          dashed: true,
        },
      ]}>
      <View
        onLayout={handleLayout}
        className="w-full pt-2 pb-1 overflow-hidden"
        style={[
          continuousRadius('sm'),
          { backgroundColor: colors.surfaceMuted, paddingHorizontal: 6 },
        ]}>
        {points.length === 0 ? (
          <View
            className="items-center justify-center px-4"
            style={{ height: chartHeight }}>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
              Aguardando leituras de SpO2 em tempo de evento para traçar a janela
              de 30s.
            </Text>
          </View>
        ) : (
          <LineChart
            data={rawData}
            data2={avgData}
            width={chartAreaWidth}
            height={chartHeight}
            yAxisOffset={Y_AXIS_OFFSET}
            maxValue={Y_AXIS_MAX_VALUE}
            noOfSections={4}
            spacing={spacing}
            initialSpacing={initialSpacing}
            endSpacing={endSpacing}
            disableScroll
            areaChart
            curved
            curvature={0.18}
            color1={colors.chart.rawSeries}
            color2={colors.chart.windowAverageSeries}
            thickness1={1.5}
            thickness2={2.5}
            startFillColor1={colors.chart.rawAreaStart}
            endFillColor1={colors.chart.rawAreaEnd}
            startOpacity1={0.35}
            endOpacity1={0.02}
            startOpacity2={0}
            endOpacity2={0}
            dataPointsRadius1={3}
            dataPointsRadius2={4}
            rulesColor={colors.chart.gridline}
            rulesType="solid"
            yAxisColor={colors.border}
            xAxisColor={colors.border}
            yAxisLabelWidth={Y_AXIS_LABEL_WIDTH}
            formatYLabel={(label) => `${Math.round(Number(label))}%`}
            yAxisTextStyle={{
              ...typography.chartAxis,
              color: colors.chart.axisLabel,
            }}
            xAxisLabelTextStyle={{
              ...typography.chartAxis,
              color: colors.chart.axisLabel,
              width: 48,
              textAlign: 'center',
            }}
            xAxisLabelsHeight={22}
            labelsExtraHeight={6}
            showReferenceLine1
            referenceLine1Position={CLINICAL_VITAL_THRESHOLDS.spo2.warningMin}
            referenceLine1Config={{
              color: colors.chart.criticalThreshold,
              dashWidth: 6,
              dashGap: 4,
              thickness: 1.5,
              type: 'dashed',
              labelText: `Crítico ${CLINICAL_VITAL_THRESHOLDS.spo2.warningMin}%`,
              labelTextStyle: {
                ...typography.chartAxis,
                color: colors.chart.criticalThreshold,
                fontWeight: '600',
              },
            }}
            showReferenceLine2
            referenceLine2Position={CLINICAL_VITAL_THRESHOLDS.spo2.normalMin}
            referenceLine2Config={{
              color: colors.status.warning.border,
              dashWidth: 3,
              dashGap: 4,
              thickness: 1,
              type: 'dashed',
            }}
            pointerConfig={{
              pointerStripHeight: chartHeight,
              pointerStripColor: colors.borderStrong,
              pointerStripWidth: 1,
              pointer1Color: colors.chart.rawSeries,
              pointer2Color: colors.chart.windowAverageSeries,
              radius: 5,
              pointerLabelWidth: 168,
              pointerLabelHeight: 88,
              activatePointersOnLongPress: false,
              activatePointersInstantlyOnTouch: true,
              autoAdjustPointerLabelPosition: true,
              persistPointer: true,
              pointerLabelComponent: (
                items: { meta?: SpO2TrendPoint }[],
                _secondary: unknown,
                pointerIndex: number
              ) => {
                const point = items?.[0]?.meta ?? points[pointerIndex];
                if (!point) return null;
                triggerSelectionTick(pointerIndex);

                return (
                  <View
                    className="p-2.5 border gap-1"
                    style={[
                      continuousRadius('sm'),
                      {
                        backgroundColor: colors.chart.tooltipBg,
                        borderColor: colors.chart.tooltipBorder,
                      },
                    ]}>
                    <Text
                      className="tabular-nums"
                      style={[
                        typography.telemetryMeta,
                        { color: colors.chart.tooltipText },
                      ]}>
                      {point.clockLabel} · #{point.seqId}
                    </Text>
                    <Text
                      className="tabular-nums"
                      style={[
                        typography.caption,
                        { color: colors.chart.tooltipText },
                      ]}>
                      Bruto: {point.rawSpo2}% · Média 30s: {point.slidingAvg30s}%
                    </Text>
                    <Text
                      style={[
                        typography.caption,
                        {
                          color: point.isCritical
                            ? colors.status.critical.fg
                            : colors.status.normal.fg,
                          fontWeight: '600',
                        },
                      ]}>
                      {point.isCritical
                        ? 'Crítico · acionar_emergencia'
                        : point.status === 'warning'
                          ? 'Atenção (90–94%)'
                          : 'Normal (≥ 95%)'}
                    </Text>
                  </View>
                );
              },
            }}
          />
        )}
      </View>
    </TelemetryChartFrame>
  );
}
