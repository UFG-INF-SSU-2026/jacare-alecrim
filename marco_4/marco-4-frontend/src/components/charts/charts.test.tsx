import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import {
  buildCO2TrendSeries,
  buildClinicalEventFeed,
  buildClinicalTrendStreams,
  buildSpO2TrendSeries,
} from '@/domain/trendSeries';
import { ClinicalThemeProvider } from '@/theme';

import { CO2TrendChart, ClinicalEventLog, SpO2TrendChart } from './index';

function renderWithTheme(ui: React.ReactElement) {
  return render(
    <ClinicalThemeProvider initialMode="daylight">{ui}</ClinicalThemeProvider>
  );
}

describe('Slice 2 Universal Charts & Clinical Event Log', () => {
  const nowMs = Date.parse('2026-11-27T01:00:00Z');

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('renders SpO2TrendChart and CO2TrendChart with sliding-window summaries and legends', async () => {
    const streams = buildClinicalTrendStreams(nowMs, 'anomaly');
    const spo2Series = buildSpO2TrendSeries(streams.spo2Samples, { nowMs });
    const co2Series = buildCO2TrendSeries(streams.co2Samples, { nowMs });

    const { unmount } = await renderWithTheme(
      <>
        <SpO2TrendChart series={spo2Series} />
        <CO2TrendChart series={co2Series} />
      </>
    );

    expect(screen.getByTestId('spo2-trend-chart')).toBeTruthy();
    expect(screen.getByTestId('co2-trend-chart')).toBeTruthy();
    expect(screen.getByTestId('spo2-trend-chart-origin')).toHaveTextContent(
      'Simulado'
    );
    expect(screen.getByTestId('co2-trend-chart-origin')).toHaveTextContent(
      'Simulado'
    );
    expect(screen.getByText('Tendência SpO2 (Janela 30s)')).toBeTruthy();
    expect(screen.getByText('Limite crítico (90%)')).toBeTruthy();
    expect(screen.getByText('Tendência CO2 (Janela 5 min)')).toBeTruthy();
    expect(screen.getByText('Limite crítico (1000 ppm)')).toBeTruthy();

    await unmount();
  });

  it('renders ClinicalEventLog with watermark/dedup pill and stream filtering', async () => {
    const streams = buildClinicalTrendStreams(nowMs, 'anomaly');
    const spo2Series = buildSpO2TrendSeries(streams.spo2Samples, { nowMs });
    const co2Series = buildCO2TrendSeries(streams.co2Samples, { nowMs });
    const feed = buildClinicalEventFeed({
      spo2Series,
      co2Series,
      nanFieldCount: 1,
      nowMs,
    });

    const { unmount } = await renderWithTheme(<ClinicalEventLog feed={feed} />);

    expect(screen.getByTestId('clinical-event-log')).toBeTruthy();
    expect(screen.getByTestId('event-log-watermark-pill')).toBeTruthy();
    expect(screen.getByText(/2 duplicados seq_id/)).toBeTruthy();
    expect(screen.getAllByText('acionar_emergencia').length).toBeGreaterThan(0);
    expect(screen.getAllByText('aumentar_exaustao').length).toBeGreaterThan(0);

    // Filter down to LeituraQualidadeAr only
    await fireEvent.press(screen.getByText('LeituraQualidadeAr (> 1000 ppm)'));
    expect(screen.queryAllByText('acionar_emergencia')).toHaveLength(0);
    expect(screen.getAllByText('aumentar_exaustao').length).toBeGreaterThan(0);

    await unmount();
  });
});
