import * as Haptics from 'expo-haptics';
import React, { useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Text, View } from 'react-native';
import { LineChart } from 'react-native-gifted-charts';

import {
  CLINICAL_ENVIRONMENT_THRESHOLDS,
  type CO2TrendPoint,
  type CO2TrendSeriesResult,
} from '@/domain';
import {
  continuousRadius,
  typography,
  useClinicalTheme,
  useResponsiveLayout,
} from '@/theme';

import { TelemetryChartFrame } from './TelemetryChartFrame';

export interface CO2TrendChartProps {
  series: CO2TrendSeriesResult;
  roomId?: string;
  testID?: string;
}

const Y_AXIS_OFFSET = 400;
const Y_AXIS_LABEL_WIDTH = 48;

function co2StatusLabel(status: CO2TrendSeriesResult['status']): string {
  switch (status) {
    case 'critical':
      return 'Crítico (> 1000 ppm)';
    case 'warning':
      return 'Atenção (801–1000)';
    case 'stale':
      return 'Desatualizado';
    case 'normal':
    default:
      return 'Normal (≤ 800 ppm)';
  }
}

export function CO2TrendChart({
  series,
  roomId = 'quarto-204',
  testID = 'co2-trend-chart',
}: CO2TrendChartProps) {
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

  const yAxisMaxCeiling = useMemo(() => {
    const peak = points.reduce(
      (max, pt) => Math.max(max, pt.rawCo2, pt.slidingAvg5m),
      1000
    );
    return Math.max(1200, Math.ceil((peak + 100) / 200) * 200);
  }, [points]);

  const yAxisMaxValue = yAxisMaxCeiling - Y_AXIS_OFFSET;

  const spacing = useMemo(() => {
    if (points.length <= 1) return 40;
    const usable = chartAreaWidth - initialSpacing - endSpacing;
    return Math.max(24, Math.floor(usable / (points.length - 1)));
  }, [chartAreaWidth, points.length]);

  const labelStep = effectivePlotWidth < 400 ? 3 : 2;

  const { rawData, avgData } = useMemo(() => {
    const raw = points.map((pt, idx) => {
      const showLabel =
        idx === 0 || idx === points.length - 1 || idx % labelStep === 0;
      return {
        value: Math.max(Y_AXIS_OFFSET, pt.rawCo2),
        label: showLabel ? pt.clockLabel : '',
        dataPointColor:
          pt.rawCo2 > CLINICAL_ENVIRONMENT_THRESHOLDS.co2.warningMax
            ? colors.status.critical.solid
            : colors.chart.rawSeries,
        meta: pt,
      };
    });

    const avg = points.map((pt) => ({
      value: Math.max(Y_AXIS_OFFSET, pt.slidingAvg5m),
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
      title="Tendência CO2 (Janela 5 min)"
      subtitle={`${roomId} · LeituraQualidadeAr · avaliação a cada 1 min`}
      origin="simulated"
      status={series.status}
      statusLabel={co2StatusLabel(series.status)}
      summaryLabel="Média 5 min"
      summaryValue={
        series.latestWindowAverage !== null
          ? `${series.latestWindowAverage} ppm`
          : '--'
      }
      legend={[
        { label: 'Leitura bruta (ppm)', color: colors.chart.rawSeries },
        { label: 'Média móvel 5 min', color: colors.chart.windowAverageSeries },
        {
          label: 'Limite crítico (1000 ppm)',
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
              Aguardando leituras de qualidade do ar em tempo de evento para
              traçar a janela de 5 min.
            </Text>
          </View>
        ) : (
          <LineChart
            data={rawData}
            data2={avgData}
            width={chartAreaWidth}
            height={chartHeight}
            yAxisOffset={Y_AXIS_OFFSET}
            maxValue={yAxisMaxValue}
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
            formatYLabel={(label) => `${Math.round(Number(label))}`}
            yAxisTextStyle={{
              ...typography.chartAxis,
              color: colors.chart.axisLabel,
            }}
            xAxisLabelTextStyle={{
              ...typography.chartAxis,
              color: colors.chart.axisLabel,
              width: 46,
              textAlign: 'center',
            }}
            xAxisLabelsHeight={22}
            labelsExtraHeight={6}
            showReferenceLine1
            referenceLine1Position={CLINICAL_ENVIRONMENT_THRESHOLDS.co2.warningMax}
            referenceLine1Config={{
              color: colors.chart.criticalThreshold,
              dashWidth: 6,
              dashGap: 4,
              thickness: 1.5,
              type: 'dashed',
              labelText: `Crítico ${CLINICAL_ENVIRONMENT_THRESHOLDS.co2.warningMax} ppm`,
              labelTextStyle: {
                ...typography.chartAxis,
                color: colors.chart.criticalThreshold,
                fontWeight: '600',
              },
            }}
            showReferenceLine2
            referenceLine2Position={CLINICAL_ENVIRONMENT_THRESHOLDS.co2.normalMax}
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
              pointerLabelWidth: 176,
              pointerLabelHeight: 88,
              activatePointersOnLongPress: false,
              activatePointersInstantlyOnTouch: true,
              autoAdjustPointerLabelPosition: true,
              persistPointer: true,
              pointerLabelComponent: (
                items: { meta?: CO2TrendPoint }[],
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
                      Bruto: {point.rawCo2} ppm · 5m: {point.slidingAvg5m} ppm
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
                        ? 'Crítico · aumentar_exaustao'
                        : point.status === 'warning'
                          ? 'Atenção (801–1000 ppm)'
                          : 'Normal (≤ 800 ppm)'}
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
