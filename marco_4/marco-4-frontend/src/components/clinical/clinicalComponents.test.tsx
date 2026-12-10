import { render, screen, within } from '@testing-library/react-native';
import React from 'react';

import { ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID } from '@/api/types';
import {
  buildWardDashboardSnapshot,
  formatEventClock,
} from '@/domain/clinicalTelemetry';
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

describe('Clinical Dashboard Components & Provenance Rendering', () => {
  const nowMs = Date.parse('2026-11-27T00:10:00Z');

  it('renders VitalCard with SpO2 value, 30s sliding-window avg, status badge, and explicit Simulado badge', async () => {
    await renderWithTheme(
      <VitalCard
        testID="vital-spo2"
        title="Saturação de oxigênio (SpO2)"
        subtitle="LeituraSpO2 · janela móvel 30s"
        origin="simulated"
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
    expect(screen.getByTestId('vital-spo2-origin')).toHaveTextContent(
      'Simulado'
    );
  });

  it('renders EnvironmentCard with separated CO2 (Simulado) block and unavailable Canal 3499366 metrics showing -- / Indisponível (never fake fallbacks)', async () => {
    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorReadings: [],
      actuatorReadings: [],
    });
    await renderWithTheme(
      <EnvironmentCard
        roomId={snapshot.roomId}
        environment={snapshot.environment}
      />
    );

    expect(screen.getByText('Ambiente e salubridade')).toBeTruthy();

    const co2Block = screen.getByTestId('environment-co2-block');
    expect(within(co2Block).getByText('CO2 / Qualidade do ar')).toBeTruthy();
    expect(within(co2Block).getByTestId('environment-co2-origin')).toHaveTextContent(
      'Simulado'
    );

    const esp32Block = screen.getByTestId('environment-esp32-block');
    expect(
      within(esp32Block).getByText('Clima & Gás (Canal 3499366)')
    ).toBeTruthy();
    expect(
      within(esp32Block).getByTestId('environment-esp32-origin')
    ).toHaveTextContent('Indisponível');

    expect(screen.getByTestId('env-metric-temperature-value')).toHaveTextContent(
      '--'
    );
    expect(screen.getByTestId('env-metric-humidity-value')).toHaveTextContent(
      '--'
    );
    expect(screen.getByTestId('env-metric-gas-value')).toHaveTextContent('--');
    expect(
      screen.getByTestId('env-metric-temperature-origin')
    ).toHaveTextContent('Indisponível');
    expect(screen.getByTestId('env-metric-humidity-origin')).toHaveTextContent(
      'Indisponível'
    );
    expect(screen.getByTestId('env-metric-gas-origin')).toHaveTextContent(
      'Indisponível'
    );

    // Zero hardcoded fake fallback values (22.4, 51, 12)
    expect(screen.queryByText('22.4')).toBeNull();
    expect(screen.queryByText('51')).toBeNull();
    expect(screen.queryByText('12')).toBeNull();
  });

  it('renders EnvironmentCard cached provenance with real created_at clock (Última leitura · HH:mm:ss)', async () => {
    const sensorTs = '2026-11-27T00:08:15Z';
    const expectedLabel = `Última leitura · ${formatEventClock(sensorTs)}`;
    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorOrigin: 'cached',
      sensorReadings: [
        {
          channel_id: SENSOR_CHANNEL_ID,
          entry_id: 41,
          created_at: sensorTs,
          fields: { field1: 24.8, field2: 47.0, field3: 155.0 },
        },
      ],
      actuatorReadings: [],
    });

    await renderWithTheme(
      <EnvironmentCard
        roomId={snapshot.roomId}
        environment={snapshot.environment}
      />
    );

    expect(screen.getByTestId('environment-esp32-origin')).toHaveTextContent(
      expectedLabel
    );
    expect(screen.getByTestId('env-metric-temperature-value')).toHaveTextContent(
      '24.8'
    );
    expect(
      screen.getByTestId('env-metric-temperature-origin')
    ).toHaveTextContent(expectedLabel);
    expect(screen.getByTestId('env-metric-humidity-value')).toHaveTextContent(
      '47'
    );
    expect(screen.getByTestId('env-metric-gas-value')).toHaveTextContent('155');
  });

  it('renders partial DHT NaN field as -- / Indisponível while keeping valid sibling fields Ao vivo', async () => {
    const sensorTs = new Date(nowMs - 4_000).toISOString();
    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorOrigin: 'live',
      sensorReadings: [
        {
          channel_id: SENSOR_CHANNEL_ID,
          entry_id: 42,
          created_at: sensorTs,
          fields: { field1: 'nan', field2: 53.0, field3: 190.0 },
        },
      ],
      actuatorReadings: [],
    });

    await renderWithTheme(
      <EnvironmentCard
        roomId={snapshot.roomId}
        environment={snapshot.environment}
      />
    );

    expect(screen.getByTestId('env-metric-temperature-value')).toHaveTextContent(
      '--'
    );
    expect(
      screen.getByTestId('env-metric-temperature-origin')
    ).toHaveTextContent('Indisponível');
    expect(screen.getByTestId('env-metric-humidity-value')).toHaveTextContent(
      '53'
    );
    expect(screen.getByTestId('env-metric-humidity-origin')).toHaveTextContent(
      'Ao vivo'
    );
    expect(screen.getByTestId('env-metric-gas-value')).toHaveTextContent('190');
    expect(screen.getByTestId('env-metric-gas-origin')).toHaveTextContent(
      'Ao vivo'
    );
  });

  it('strictly separates ESP32 Canal 3540202 relays (Desligado when field1=0, field3=0) from app-calculated CO2/SpO2 actions even during critical anomalies', async () => {
    const actuatorTs = new Date(nowMs - 3_000).toISOString();
    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorReadings: [],
      actuatorOrigin: 'live',
      actuatorReadings: [
        {
          channel_id: ACTUATOR_CHANNEL_ID,
          entry_id: 90,
          created_at: actuatorTs,
          fields: { field1: 0, field2: 1, field3: 0 },
        },
      ],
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
          actuators={snapshot.esp32Actuators}
          actuatorOrigin={snapshot.actuatorOrigin}
          actuatorCreatedAt={snapshot.actuatorCreatedAt}
          appCalculatedActions={snapshot.appCalculatedActions}
          tickets={snapshot.tickets}
        />
      </>
    );

    expect(screen.getByTestId('critical-emergency-banner')).toBeTruthy();

    // Primary section: ONLY the 3 physical ESP32 relays from Canal 3540202
    const esp32Section = screen.getByTestId('esp32-actuators-section');
    expect(
      within(esp32Section).getByTestId('actuator-state-ar_condicionado_quarto')
    ).toHaveTextContent('Desligado');
    expect(
      within(esp32Section).getByTestId('actuator-state-umidificador_quarto')
    ).toHaveTextContent('Ligado');
    expect(
      within(esp32Section).getByTestId('actuator-state-ventilacao_quarto')
    ).toHaveTextContent('Desligado');
    // App-calculated alerts MUST NEVER appear inside the ESP32 relays section
    expect(within(esp32Section).queryByText('painel_enfermagem')).toBeNull();
    expect(within(esp32Section).queryByText('aumentar_exaustao')).toBeNull();
    expect(within(esp32Section).queryByText('acionar_emergencia')).toBeNull();
    expect(within(esp32Section).queryByText('Exaustão máxima')).toBeNull();

    // Secondary section: exact required heading + app-calculated actions
    const appSection = screen.getByTestId('app-calculated-actions-section');
    expect(
      within(appSection).getByText(
        'Ações/Alertas calculados no App (não confirmados pelo ESP32)'
      )
    ).toBeTruthy();
    expect(within(appSection).getByTestId('app-actions-origin')).toHaveTextContent(
      'Simulado'
    );
    expect(
      within(appSection).getByTestId('app-action-app-action-spo2-emergency')
    ).toBeTruthy();
    expect(
      within(appSection).getByTestId('app-action-app-action-co2-exhaust')
    ).toBeTruthy();
    expect(within(appSection).getByText('Emergência ativa')).toBeTruthy();
    expect(within(appSection).getByText('aumentar_exaustao')).toBeTruthy();
    expect(within(appSection).getByText('acionar_emergencia')).toBeTruthy();
    expect(
      within(appSection).getByTestId('ward-ticket-ticket-spo2-emergency')
    ).toBeTruthy();
    expect(
      within(appSection).getByTestId('ward-ticket-ticket-co2-hygiene')
    ).toBeTruthy();
  });

  it('renders ActuatorStatusPanel cached provenance with real created_at clock when actuator API fails after prior readings', async () => {
    const actuatorTs = '2026-11-27T00:07:30Z';
    const expectedLabel = `Última leitura · ${formatEventClock(actuatorTs)}`;
    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorReadings: [],
      actuatorOrigin: 'cached',
      actuatorReadings: [
        {
          channel_id: ACTUATOR_CHANNEL_ID,
          entry_id: 91,
          created_at: actuatorTs,
          fields: { field1: 1, field2: 0, field3: 1 },
        },
      ],
    });

    await renderWithTheme(
      <ActuatorStatusPanel
        roomId={snapshot.roomId}
        actuators={snapshot.esp32Actuators}
        actuatorOrigin={snapshot.actuatorOrigin}
        actuatorCreatedAt={snapshot.actuatorCreatedAt}
        appCalculatedActions={snapshot.appCalculatedActions}
        tickets={snapshot.tickets}
      />
    );

    expect(screen.getByTestId('esp32-actuators-origin')).toHaveTextContent(
      expectedLabel
    );
    expect(
      screen.getByTestId('actuator-state-ar_condicionado_quarto')
    ).toHaveTextContent('Ligado');
    expect(
      screen.getByTestId('actuator-state-ventilacao_quarto')
    ).toHaveTextContent('Ligado');
  });
});
