import { ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID } from '@/api/types';

import {
  buildWardDashboardSnapshot,
  computeCo2Window,
  computeSpO2Window,
  deduplicateReadingsBySeqId,
  evaluateWatermarkStaleness,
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
});

describe('computeSpO2Window (30-second sliding window)', () => {
  it('triggers critical acionar_emergencia when 30s average falls below 90%', () => {
    const base = Date.parse('2026-11-27T00:01:00Z');
    const result = computeSpO2Window([
      // Outside 30s window — must not dilute current hypoxemia
      { seq_id: 1, tempoEvento: new Date(base - 45_000).toISOString(), spo2: 99 },
      { seq_id: 2, tempoEvento: new Date(base - 20_000).toISOString(), spo2: 88 },
      { seq_id: 3, tempoEvento: new Date(base - 10_000).toISOString(), spo2: 89 },
      { seq_id: 4, tempoEvento: new Date(base).toISOString(), spo2: 88 },
    ]);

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
  it('triggers critical aumentar_exaustao when 5m average exceeds 1000 ppm', () => {
    const base = Date.parse('2026-11-27T00:10:00Z');
    const result = computeCo2Window([
      // Outside 5m window — excluded
      { seq_id: 1, tempoEvento: new Date(base - 7 * 60_000).toISOString(), co2Ppm: 500 },
      { seq_id: 2, tempoEvento: new Date(base - 3 * 60_000).toISOString(), co2Ppm: 1080 },
      { seq_id: 3, tempoEvento: new Date(base).toISOString(), co2Ppm: 1120 },
    ]);

    expect(result.sampleCount).toBe(2);
    expect(result.windowAverage).toBe(1100);
    expect(result.status).toBe('critical');
    expect(result.triggerAction).toBe('aumentar_exaustao');
  });
});

describe('evaluateWatermarkStaleness & buildWardDashboardSnapshot', () => {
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

  it('merges live sensor/actuator readings, preserves DHT NaN, and derives tickets', () => {
    const nowMs = Date.parse('2026-11-27T00:10:00Z');
    const snapshot = buildWardDashboardSnapshot({
      nowMs,
      sensorReadings: [
        {
          channel_id: SENSOR_CHANNEL_ID,
          entry_id: 101,
          created_at: new Date(nowMs - 5_000).toISOString(),
          fields: { field1: 'nan', field2: 54.0, field3: 18.0 },
        },
        {
          channel_id: SENSOR_CHANNEL_ID,
          entry_id: 101,
          created_at: new Date(nowMs - 5_000).toISOString(),
          fields: { field1: 'nan', field2: 54.0, field3: 18.0 },
        },
      ],
      actuatorReadings: [
        {
          channel_id: ACTUATOR_CHANNEL_ID,
          entry_id: 55,
          created_at: new Date(nowMs - 4_000).toISOString(),
          fields: { field1: 1, field2: 0, field3: 1 },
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
    expect(snapshot.environment.source).toBe('live-api');
    expect(snapshot.environment.temperatureC).toBeNull();
    expect(snapshot.environment.hasNanSensorField).toBe(true);
    expect(snapshot.overallStatus).toBe('critical');
    expect(snapshot.tickets).toHaveLength(2);
    expect(
      snapshot.actuators.find((a) => a.id === 'painel_enfermagem')?.stateLabel
    ).toBe('Emergência ativa');
    expect(
      snapshot.actuators.find((a) => a.id === 'ar_condicionado_quarto')?.stateLabel
    ).toBe('Exaustão máxima');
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

    expect(snapshot.environment.source).toBe('live-api');
    expect(snapshot.environment.temperatureC).toBe(58.6);
    expect(snapshot.environment.humidityPct).toBe(8.0);
    expect(snapshot.environment.gasPpm).toBe(365.0);
    expect(snapshot.watermark.latestEventTime).toBe('2026-11-27T02:57:07Z');
    expect(snapshot.watermark.isStale).toBe(true);
    expect(
      snapshot.actuators.find((a) => a.id === 'ar_condicionado_quarto')?.isOn
    ).toBe(true);
    expect(
      snapshot.actuators.find((a) => a.id === 'umidificador_quarto')?.isOn
    ).toBe(true);
    expect(
      snapshot.actuators.find((a) => a.id === 'ventilacao_quarto')?.isOn
    ).toBe(false);
  });
});
