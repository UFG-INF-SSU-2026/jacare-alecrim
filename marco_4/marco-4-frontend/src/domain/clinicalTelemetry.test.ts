import { ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID } from '@/api/types';

import {
  buildWardDashboardSnapshot,
  computeCo2Window,
  computeSpO2Window,
  deduplicateReadingsBySeqId,
  evaluateWatermarkStaleness,
  formatEventClock,
  formatProvenanceLabel,
} from './clinicalTelemetry';

describe('deduplicateReadingsBySeqId', () => {
  it('removes duplicate seq_id entries and preserves chronological Event-Time order', () => {
    const result = deduplicateReadingsBySeqId([
      { seq_id: 2, tempoEvento: '2026-11-27T00:00:20Z' },
      { seq_id: 1, tempoEvento: '2026-11-27T00:00:10Z' },
      { seq_id: 2, tempoEvento: '2026-11-27T00:00:20Z' },
    ]);

    expect(result.duplicateCount).toBe(1);
    expect(result.items.map((i) => i.seq_id)).toEqual([1, 2]);
  });

  it('preserves null tempoEvento without fabricating synthetic timestamps', () => {
    const result = deduplicateReadingsBySeqId([
      { seq_id: 1, tempoEvento: null },
      { seq_id: 2, tempoEvento: '2026-11-27T00:00:10Z' },
    ]);

    expect(result.items).toHaveLength(2);
    expect(result.items[0].tempoEvento).toBeNull();
    expect(result.items[1].tempoEvento).toBe('2026-11-27T00:00:10Z');
  });
});

describe('computeSpO2Window (30-second sliding window)', () => {
  it('triggers critical acionar_emergencia when 30s average falls below 90% and marks origin as simulated', () => {
    const base = Date.parse('2026-11-27T00:01:00Z');
    const result = computeSpO2Window([
      // Outside 30s window — must not dilute current hypoxemia
      { seq_id: 1, tempoEvento: new Date(base - 45_000).toISOString(), spo2: 99 },
      { seq_id: 2, tempoEvento: new Date(base - 20_000).toISOString(), spo2: 88 },
      { seq_id: 3, tempoEvento: new Date(base - 10_000).toISOString(), spo2: 89 },
      { seq_id: 4, tempoEvento: new Date(base).toISOString(), spo2: 88 },
    ]);

    expect(result.origin).toBe('simulated');
    expect(result.sampleCount).toBe(3);
    expect(result.windowAverage).toBeLessThan(90);
    expect(result.status).toBe('critical');
    expect(result.triggerAction).toBe('acionar_emergencia');
  });

  it('classifies 90-94% as warning and >= 95% as normal', () => {
    const t = '2026-11-27T00:01:00Z';
    expect(
      computeSpO2Window([{ seq_id: 1, tempoEvento: t, spo2: 92 }]).status
    ).toBe('warning');
    expect(
      computeSpO2Window([{ seq_id: 2, tempoEvento: t, spo2: 96 }]).status
    ).toBe('normal');
  });
});

describe('computeCo2Window (5-minute sliding window)', () => {
  it('triggers critical aumentar_exaustao when 5m average exceeds 1000 ppm and marks origin as simulated', () => {
    const base = Date.parse('2026-11-27T00:10:00Z');
    const result = computeCo2Window([
      // Outside 5m window — excluded
      { seq_id: 1, tempoEvento: new Date(base - 7 * 60_000).toISOString(), co2Ppm: 500 },
      { seq_id: 2, tempoEvento: new Date(base - 3 * 60_000).toISOString(), co2Ppm: 1080 },
      { seq_id: 3, tempoEvento: new Date(base).toISOString(), co2Ppm: 1120 },
    ]);

    expect(result.origin).toBe('simulated');
    expect(result.sampleCount).toBe(2);
    expect(result.windowAverage).toBe(1100);
    expect(result.status).toBe('critical');
    expect(result.triggerAction).toBe('aumentar_exaustao');
  });
});

describe('evaluateWatermarkStaleness & buildWardDashboardSnapshot provenance', () => {
  it('flags stale telemetry when latest event exceeds watermark tolerance', () => {
    const now = Date.parse('2026-11-27T00:10:00Z');
    const stale = evaluateWatermarkStaleness(
      '2026-11-27T00:05:00Z',
      now,
      2 * 60_000
    );
    expect(stale.isStale).toBe(true);
    expect(stale.ageSeconds).toBe(300);
  });

  it('marks hardware sensors and actuators as unavailable with null values (zero fake fallbacks or nowIso) when no readings exist', () => {
    const nowMs = Date.parse('2026-11-27T00:10:00Z');
    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorReadings: [],
      actuatorReadings: [],
    });

    expect(snapshot.spo2.origin).toBe('simulated');
    expect(snapshot.heartRateOrigin).toBe('simulated');
    expect(snapshot.environment.co2.origin).toBe('simulated');

    // Canal 3499366 unavailable — NEVER 22.4, 51.0, or 12.0
    expect(snapshot.environment.sensorOrigin).toBe('unavailable');
    expect(snapshot.environment.sensorCreatedAt).toBeNull();
    expect(snapshot.environment.temperatureC).toBeNull();
    expect(snapshot.environment.humidityPct).toBeNull();
    expect(snapshot.environment.gasPpm).toBeNull();
    expect(snapshot.environment.temperature).toEqual({
      value: null,
      origin: 'unavailable',
      createdAt: null,
      isNan: false,
    });
    expect(snapshot.environment.humidity.origin).toBe('unavailable');
    expect(snapshot.environment.gas.origin).toBe('unavailable');

    // Canal 3540202 unavailable — ONLY 3 physical relays, all Indisponível
    expect(snapshot.actuatorOrigin).toBe('unavailable');
    expect(snapshot.actuatorCreatedAt).toBeNull();
    expect(snapshot.esp32Actuators.map((a) => a.id)).toEqual([
      'ar_condicionado_quarto',
      'umidificador_quarto',
      'ventilacao_quarto',
    ]);
    for (const actuator of snapshot.esp32Actuators) {
      expect(actuator.origin).toBe('unavailable');
      expect(actuator.state).toBe('unavailable');
      expect(actuator.isOn).toBeNull();
      expect(actuator.createdAt).toBeNull();
      expect(actuator.stateLabel).toBe('Indisponível');
    }
  });

  it('never fabricates nowIso when server readings omit created_at', () => {
    const nowMs = Date.parse('2026-11-27T00:10:00Z');
    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorReadings: [
        {
          channel_id: SENSOR_CHANNEL_ID,
          entry_id: 200,
          fields: { field1: 23.1, field2: 49.0, field3: 110.0 },
        },
      ],
      actuatorReadings: [
        {
          channel_id: ACTUATOR_CHANNEL_ID,
          entry_id: 201,
          fields: { field1: 0, field2: 1, field3: 0 },
        },
      ],
    });

    expect(snapshot.environment.sensorCreatedAt).toBeNull();
    expect(snapshot.environment.temperature.createdAt).toBeNull();
    expect(snapshot.actuatorCreatedAt).toBeNull();
    expect(snapshot.esp32Actuators[0].createdAt).toBeNull();
  });

  it('preserves cached origin and real created_at timestamps on API failure after valid readings', () => {
    const nowMs = Date.parse('2026-12-10T14:20:00Z');
    const sensorTs = '2026-12-10T14:15:42Z';
    const actuatorTs = '2026-12-10T14:15:50Z';

    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorOrigin: 'cached',
      actuatorOrigin: 'cached',
      sensorReadings: [
        {
          channel_id: SENSOR_CHANNEL_ID,
          entry_id: 301,
          created_at: sensorTs,
          fields: { field1: 26.4, field2: 44.0, field3: 220.0 },
        },
      ],
      actuatorReadings: [
        {
          channel_id: ACTUATOR_CHANNEL_ID,
          entry_id: 302,
          created_at: actuatorTs,
          fields: { field1: 1, field2: 0, field3: 0 },
        },
      ],
    });

    expect(snapshot.environment.sensorOrigin).toBe('cached');
    expect(snapshot.environment.sensorCreatedAt).toBe(sensorTs);
    expect(snapshot.environment.temperature).toEqual({
      value: 26.4,
      origin: 'cached',
      createdAt: sensorTs,
      isNan: false,
    });
    expect(snapshot.environment.humidity.origin).toBe('cached');
    expect(snapshot.environment.gas.origin).toBe('cached');

    expect(snapshot.actuatorOrigin).toBe('cached');
    expect(snapshot.actuatorCreatedAt).toBe(actuatorTs);
    expect(snapshot.esp32Actuators[0].origin).toBe('cached');
    expect(snapshot.esp32Actuators[0].isOn).toBe(true);
    expect(snapshot.esp32Actuators[0].createdAt).toBe(actuatorTs);
    expect(formatProvenanceLabel('cached', sensorTs)).toBe(
      `Última leitura · ${formatEventClock(sensorTs)}`
    );
  });

  it('marks partial null/nan sensor fields as unavailable while keeping valid fields live, and strictly separates ESP32 relays from app-calculated actions', () => {
    const nowMs = Date.parse('2026-11-27T00:10:00Z');
    const sensorTs = new Date(nowMs - 5_000).toISOString();
    const actuatorTs = new Date(nowMs - 4_000).toISOString();

    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorReadings: [
        {
          channel_id: SENSOR_CHANNEL_ID,
          entry_id: 101,
          created_at: sensorTs,
          fields: { field1: 'nan', field2: 54.0, field3: null },
        },
        {
          channel_id: SENSOR_CHANNEL_ID,
          entry_id: 101,
          created_at: sensorTs,
          fields: { field1: 'nan', field2: 54.0, field3: null },
        },
      ],
      actuatorReadings: [
        {
          channel_id: ACTUATOR_CHANNEL_ID,
          entry_id: 55,
          created_at: actuatorTs,
          // Physical ESP32 relays are ALL OFF (0, 0, 0) despite simulated CO2 > 1000 ppm & SpO2 < 90%
          fields: { field1: 0, field2: 0, field3: 0 },
        },
      ],
      spo2Samples: [
        {
          seq_id: 's1',
          tempoEvento: new Date(nowMs - 10_000).toISOString(),
          spo2: 87,
          heartRate: 112,
        },
      ],
      co2Samples: [
        {
          seq_id: 'c1',
          tempoEvento: new Date(nowMs - 20_000).toISOString(),
          co2Ppm: 1150,
        },
      ],
    });

    expect(snapshot.duplicateSeqIdCount).toBe(1);
    expect(snapshot.environment.sensorOrigin).toBe('live');
    expect(snapshot.environment.temperatureC).toBeNull();
    expect(snapshot.environment.temperature.origin).toBe('unavailable');
    expect(snapshot.environment.temperature.isNan).toBe(true);
    expect(snapshot.environment.humidityPct).toBe(54.0);
    expect(snapshot.environment.humidity.origin).toBe('live');
    expect(snapshot.environment.gasPpm).toBeNull();
    expect(snapshot.environment.gas.origin).toBe('unavailable');
    expect(snapshot.environment.hasNanSensorField).toBe(true);

    expect(snapshot.overallStatus).toBe('critical');
    expect(snapshot.tickets).toHaveLength(2);

    // Physical ESP32 relays MUST remain Desligado when field1=0 & field3=0 (NO CO2/SpO2 override!)
    expect(snapshot.esp32Actuators).toHaveLength(3);
    expect(
      snapshot.esp32Actuators.some((a) => (a.id as string) === 'painel_enfermagem')
    ).toBe(false);
    expect(
      snapshot.esp32Actuators.find((a) => a.id === 'ar_condicionado_quarto')
    ).toMatchObject({
      isOn: false,
      state: 'off',
      stateLabel: 'Desligado',
      origin: 'live',
    });
    expect(
      snapshot.esp32Actuators.find((a) => a.id === 'ventilacao_quarto')
    ).toMatchObject({
      isOn: false,
      state: 'off',
      stateLabel: 'Desligado',
      origin: 'live',
    });

    // Local app-calculated actions appear ONLY in appCalculatedActions
    expect(snapshot.appCalculatedActions.map((a) => a.actionCode)).toEqual([
      'acionar_emergencia',
      'aumentar_exaustao',
    ]);
    expect(snapshot.appCalculatedActions[0]).toMatchObject({
      target: 'painel_enfermagem',
      origin: 'simulated',
      stateLabel: 'Emergência ativa',
    });
    expect(snapshot.appCalculatedActions[1]).toMatchObject({
      target: 'ar_condicionado_quarto',
      origin: 'simulated',
      stateLabel: 'Exaustão sugerida',
    });
  });

  it('preserves live hardware created_at watermark instead of masking it with baseline Date.now()', () => {
    const nowMs = Date.parse('2026-11-27T03:30:00Z');
    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorReadings: [
        {
          channel_id: SENSOR_CHANNEL_ID,
          entry_id: 904,
          created_at: '2026-11-27T02:56:16Z',
          fields: { field1: 58.6, field2: 8.0, field3: 365.0 },
        },
      ],
      actuatorReadings: [
        {
          channel_id: ACTUATOR_CHANNEL_ID,
          entry_id: 824,
          created_at: '2026-11-27T02:57:07Z',
          fields: { field1: 1, field2: 1, field3: 0 },
        },
      ],
    });

    expect(snapshot.environment.sensorOrigin).toBe('live');
    expect(snapshot.environment.temperatureC).toBe(58.6);
    expect(snapshot.environment.humidityPct).toBe(8.0);
    expect(snapshot.environment.gasPpm).toBe(365.0);
    expect(snapshot.watermark.latestEventTime).toBe('2026-11-27T02:57:07Z');
    expect(snapshot.watermark.isStale).toBe(true);
    expect(
      snapshot.esp32Actuators.find((a) => a.id === 'ar_condicionado_quarto')
        ?.isOn
    ).toBe(true);
    expect(
      snapshot.esp32Actuators.find((a) => a.id === 'umidificador_quarto')?.isOn
    ).toBe(true);
    expect(
      snapshot.esp32Actuators.find((a) => a.id === 'ventilacao_quarto')?.isOn
    ).toBe(false);
  });
});
