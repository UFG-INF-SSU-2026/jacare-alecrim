import { render, screen } from '@testing-library/react-native';
import React from 'react';

import { buildWardDashboardSnapshot } from '@/domain/clinicalTelemetry';
import { ClinicalThemeProvider } from '@/theme';

import {
  ActuatorStatusPanel,
  BackendStatusBanner,
  EnvironmentCard,
  VitalCard,
} from './index';

function renderWithTheme(ui: React.ReactElement) {
  return render(
    <ClinicalThemeProvider initialMode="daylight">{ui}</ClinicalThemeProvider>
  );
}

describe('Slice 1 Clinical Dashboard Components', () => {
  const nowMs = Date.parse('2026-11-27T00:10:00Z');

  it('renders VitalCard with SpO2 value, 30s sliding-window avg, and status badge', async () => {
    await renderWithTheme(
      <VitalCard
        testID="vital-spo2"
        title="Saturação de oxigênio (SpO2)"
        subtitle="LeituraSpO2 · janela móvel 30s"
        value={98}
        unit="%"
        status="normal"
        statusLabel="Normal (≥ 95%)"
        windowLabel="Média móvel 30s"
        windowValue={97.5}
        thresholdHint="Normal ≥ 95% · Atenção 90–94% · Crítico < 90%"
        eventTime={new Date(nowMs).toISOString()}
      />
    );

    expect(screen.getByText('Saturação de oxigênio (SpO2)')).toBeTruthy();
    expect(screen.getByText('98')).toBeTruthy();
    expect(screen.getByText('97.5%')).toBeTruthy();
    expect(screen.getByText('Normal (≥ 95%)')).toBeTruthy();
  });

  it('renders EnvironmentCard with CO2 5m average and room climate metrics', async () => {
    const snapshot = buildWardDashboardSnapshot({ nowMs, sensorReadings: [], actuatorReadings: [] });
    await renderWithTheme(
      <EnvironmentCard
        roomId={snapshot.roomId}
        environment={snapshot.environment}
      />
    );

    expect(screen.getByText('Ambiente e salubridade')).toBeTruthy();
    expect(screen.getByText('CO2 / Qualidade do ar')).toBeTruthy();
    expect(screen.getByText('Temperatura')).toBeTruthy();
    expect(screen.getByText('Umidade')).toBeTruthy();
    expect(screen.getByText('Gás / Odor')).toBeTruthy();
  });

  it('renders ActuatorStatusPanel and BackendStatusBanner in critical emergency state', async () => {
    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorReadings: [],
      actuatorReadings: [],
      spo2Samples: [
        {
          seq_id: 'crit-1',
          tempoEvento: new Date(nowMs - 5_000).toISOString(),
          spo2: 86,
          heartRate: 118,
        },
      ],
      co2Samples: [
        {
          seq_id: 'crit-co2',
          tempoEvento: new Date(nowMs - 5_000).toISOString(),
          co2Ppm: 1180,
        },
      ],
    });

    await renderWithTheme(
      <>
        <BackendStatusBanner
          connectionState="online"
          channelCount={2}
          watermark={snapshot.watermark}
          duplicateSeqIdCount={0}
          activeTickets={snapshot.tickets}
          errorMessage={null}
        />
        <ActuatorStatusPanel
          roomId={snapshot.roomId}
          actuators={snapshot.actuators}
          tickets={snapshot.tickets}
        />
      </>
    );

    expect(screen.getByTestId('critical-emergency-banner')).toBeTruthy();
    expect(screen.getByText('Emergência ativa')).toBeTruthy();
    expect(screen.getByText('Exaustão máxima')).toBeTruthy();
    expect(screen.getByTestId('ward-ticket-ticket-spo2-emergency')).toBeTruthy();
    expect(screen.getByTestId('ward-ticket-ticket-co2-hygiene')).toBeTruthy();
  });
});
