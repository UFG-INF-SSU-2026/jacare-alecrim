import {
  AC_THRESHOLD_PROTOCOL_LIMITS,
  CLINICAL_ENVIRONMENT_THRESHOLDS,
  CLINICAL_THRESHOLDS,
  CLINICAL_VITAL_THRESHOLDS,
  ESP32_ACTUATOR_THRESHOLDS,
  ESP32_CHANNELS,
  ESP32_SENSOR_LIMITS,
  ESP32_TIMINGS,
  THRESHOLD_DIVERGENCE_NOTES,
  buildCO2TrendSeries,
  buildSpO2TrendSeries,
  classifyCO2,
  classifyCo2Status,
  classifyGasIndex,
  classifyHeartRate,
  classifyHeartRateStatus,
  classifyHumidity,
  classifySpO2,
  classifySpO2Status,
  classifyTemperature,
  computeCO2SlidingWindow,
  computeCo2Window,
  computeSpO2SlidingWindow,
  computeSpO2Window,
  deduplicateBySeqId,
  evaluateAirConditionerActuator,
  evaluateCO2Window,
  evaluateEnvironment,
  evaluateHumidifierActuator,
  evaluateNursingCallPanel,
  evaluateRoomActuators,
  evaluateSpO2Window,
  evaluateVentilationActuator,
  evaluateVitals,
  parseNumericValue,
} from '@/domain';

describe('Domain parsing & deduplication helpers', () => {
  it('safely parses valid numeric values and rejects null/undefined/NaN/booleans', () => {
    expect(parseNumericValue(98)).toBe(98);
    expect(parseNumericValue('94.5')).toBe(94.5);
    expect(parseNumericValue(' 800 ')).toBe(800);
    expect(parseNumericValue(0)).toBe(0);

    expect(parseNumericValue(null)).toBeNull();
    expect(parseNumericValue(undefined)).toBeNull();
    expect(parseNumericValue('')).toBeNull();
    expect(parseNumericValue('   ')).toBeNull();
    expect(parseNumericValue('nan')).toBeNull();
    expect(parseNumericValue('NaN')).toBeNull();
    expect(parseNumericValue(Number.NaN)).toBeNull();
    expect(parseNumericValue(Number.POSITIVE_INFINITY)).toBeNull();
    expect(parseNumericValue(true)).toBeNull();
    expect(parseNumericValue('abc')).toBeNull();
  });

  it('deduplicates readings by seq_id and entry_id while preserving order', () => {
    const result = deduplicateBySeqId([
      { seq_id: 's1', value: 96 },
      { seq_id: 's1', value: 80 },
      { entry_id: 10, value: 95 },
      { entry_id: 10, value: 82 },
      { value: 97 },
    ]);

    expect(result.items).toHaveLength(3);
    expect(result.duplicateCount).toBe(2);
    expect(result.items.map((item) => item.value)).toEqual([96, 95, 97]);
  });
});

describe('vitalsEvaluator — SpO2 & Heart Rate', () => {
  describe('classifySpO2 boundary values', () => {
    it.each([
      [100, 'normal'],
      [98, 'normal'],
      [95, 'normal'],
      ['95.0', 'normal'],
      [94.9, 'warning'],
      [94, 'warning'],
      [92, 'warning'],
      [90, 'warning'],
      ['90', 'warning'],
      [89.9, 'critical'],
      [89, 'critical'],
      [82, 'critical'],
      [0, 'critical'],
    ] as const)('classifies SpO2 %p as %s', (input, expected) => {
      expect(classifySpO2(input)).toBe(expected);
    });

    it.each([null, undefined, '', 'nan', 'NaN', Number.NaN, -1, 100.1, Number.POSITIVE_INFINITY])(
      'returns stale for invalid or missing SpO2 %p',
      (input) => {
        expect(classifySpO2(input)).toBe('stale');
      }
    );
  });

  describe('classifyHeartRate boundary values', () => {
    it.each([
      [60, 'normal'],
      [75, 'normal'],
      [100, 'normal'],
      [50, 'warning'],
      [59, 'warning'],
      [101, 'warning'],
      [120, 'warning'],
      [49, 'critical'],
      [121, 'critical'],
      [null, 'stale'],
      [undefined, 'stale'],
      ['nan', 'stale'],
      [0, 'stale'],
      [-10, 'stale'],
    ] as const)('classifies heart rate %p as %s', (input, expected) => {
      expect(classifyHeartRate(input)).toBe(expected);
    });
  });

  describe('evaluateSpO2Window & evaluateVitals', () => {
    it('handles an empty array safely without triggering emergency', () => {
      const result = evaluateSpO2Window([]);
      expect(result).toEqual({
        status: 'stale',
        latestSpo2: null,
        windowAverage: null,
        sampleCount: 0,
        windowSampleCount: 0,
        duplicateCount: 0,
        latestTimestampMs: null,
        isStale: true,
        nursingEmergencyTriggered: false,
      });

      const panel = evaluateNursingCallPanel(result);
      expect(panel.active).toBe(false);
      expect(panel.status).toBe('stale');
      expect(panel.command).toBe('standby');
    });

    it('handles readings with missing, null, or NaN SpO2 fields gracefully', () => {
      const vitals = evaluateVitals([
        { seq_id: 1, spo2: null, heartRate: null, created_at: '2026-11-27T00:00:00Z' },
        { seq_id: 2, spo2: 'nan', heartRate: 'nan', created_at: '2026-11-27T00:00:10Z' },
        { seq_id: 3, fields: { spo2: null, heart_rate: null } },
      ]);

      expect(vitals.spo2.status).toBe('stale');
      expect(vitals.spo2.windowAverage).toBeNull();
      expect(vitals.spo2.nursingEmergencyTriggered).toBe(false);
      expect(vitals.heartRate).toEqual({ latestBpm: null, status: 'stale' });
      expect(vitals.nursingCallPanel.active).toBe(false);
      expect(vitals.alerts).toHaveLength(0);
    });

    it('computes 30-second sliding-window average and triggers Nursing Emergency Call Panel when < 90%', () => {
      const base = Date.parse('2026-11-27T00:00:00Z');
      const vitals = evaluateVitals(
        [
          // Older than 30s before latest -> excluded from 30s window
          { seq_id: 1, spo2: 99, heartRate: 72, timestamp: base },
          { seq_id: 2, spo2: 98, heartRate: 74, timestamp: base + 10_000 },
          // Within 30s of latest (base + 50_000 -> window [20_000, 50_000])
          { seq_id: 3, spo2: 89, heartRate: 112, timestamp: base + 25_000 },
          { seq_id: 4, spo2: 88, heartRate: 118, timestamp: base + 40_000 },
          // Duplicate seq_id should be ignored
          { seq_id: 4, spo2: 99, heartRate: 70, timestamp: base + 41_000 },
          { seq_id: 5, spo2: 89, heartRate: 122, timestamp: base + 50_000 },
        ],
        { nowMs: base + 55_000 }
      );

      expect(vitals.spo2.duplicateCount).toBe(1);
      expect(vitals.spo2.sampleCount).toBe(5);
      expect(vitals.spo2.windowSampleCount).toBe(3);
      expect(vitals.spo2.windowAverage).toBe(88.67);
      expect(vitals.spo2.status).toBe('critical');
      expect(vitals.spo2.isStale).toBe(false);
      expect(vitals.spo2.nursingEmergencyTriggered).toBe(true);

      expect(vitals.heartRate).toEqual({ latestBpm: 122, status: 'critical' });
      expect(vitals.nursingCallPanel.active).toBe(true);
      expect(vitals.nursingCallPanel.status).toBe('critical');
      expect(vitals.nursingCallPanel.command).toBe('acionar_emergencia');
      expect(vitals.alerts).toHaveLength(1);
      expect(vitals.alerts[0].code).toBe('acionar_emergencia');
    });

    it('keeps 89.99% unrounded window average strictly Critical and 90.0% as Warning', () => {
      const below90 = evaluateSpO2Window([
        { spo2: 89.99 },
        { spo2: 89.99 },
      ]);
      expect(below90.status).toBe('critical');
      expect(below90.nursingEmergencyTriggered).toBe(true);

      const exact90 = evaluateSpO2Window([
        { spo2: 90 },
        { spo2: 90 },
      ]);
      expect(exact90.status).toBe('warning');
      expect(exact90.nursingEmergencyTriggered).toBe(false);

      const exact95 = evaluateSpO2Window([
        { spo2: 95 },
        { spo2: 95 },
      ]);
      expect(exact95.status).toBe('normal');
      expect(exact95.nursingEmergencyTriggered).toBe(false);
    });

    it('flags stale telemetry when latest event timestamp exceeds watermark tolerance', () => {
      const base = Date.parse('2026-11-27T00:00:00Z');
      const result = evaluateSpO2Window(
        [{ seq_id: 1, spo2: 97, timestamp: base }],
        { nowMs: base + 120_000, staleAfterMs: 60_000 }
      );

      expect(result.status).toBe('normal');
      expect(result.isStale).toBe(true);
    });
  });
});

describe('environmentEvaluator — CO2, Room Climate & Actuators', () => {
  describe('classifyCO2 boundary values', () => {
    it.each([
      [0, 'normal'],
      [420, 'normal'],
      [800, 'normal'],
      ['800', 'normal'],
      [800.1, 'warning'],
      [801, 'warning'],
      [950, 'warning'],
      [1000, 'warning'],
      ['1000.0', 'warning'],
      [1000.1, 'critical'],
      [1001, 'critical'],
      [1500, 'critical'],
    ] as const)('classifies CO2 %p ppm as %s', (input, expected) => {
      expect(classifyCO2(input)).toBe(expected);
    });

    it.each([null, undefined, '', 'nan', 'NaN', Number.NaN, -1, Number.POSITIVE_INFINITY])(
      'returns stale for invalid or missing CO2 %p',
      (input) => {
        expect(classifyCO2(input)).toBe('stale');
      }
    );
  });

  describe('Temperature, Humidity, and Gas/Odor boundary values', () => {
    it('classifies temperature boundaries accurately and enforces DHT22 physical limits [-40, 80] °C', () => {
      expect(classifyTemperature(20)).toBe('normal');
      expect(classifyTemperature(24)).toBe('normal');
      expect(classifyTemperature(19.9)).toBe('warning');
      expect(classifyTemperature(18)).toBe('warning');
      expect(classifyTemperature(24.1)).toBe('warning');
      expect(classifyTemperature(27)).toBe('warning');
      expect(classifyTemperature(17.9)).toBe('critical');
      expect(classifyTemperature(27.1)).toBe('critical');
      expect(classifyTemperature(-40)).toBe('critical');
      expect(classifyTemperature(80)).toBe('critical');
      expect(classifyTemperature(-40.1)).toBe('stale');
      expect(classifyTemperature(80.1)).toBe('stale');
      expect(classifyTemperature('nan')).toBe('stale');
      expect(classifyTemperature(null)).toBe('stale');
    });

    it('classifies humidity boundaries accurately and enforces DHT22 physical limits [0, 100] %', () => {
      expect(classifyHumidity(40)).toBe('normal');
      expect(classifyHumidity(60)).toBe('normal');
      expect(classifyHumidity(39.9)).toBe('warning');
      expect(classifyHumidity(30)).toBe('warning');
      expect(classifyHumidity(60.1)).toBe('warning');
      expect(classifyHumidity(70)).toBe('warning');
      expect(classifyHumidity(29.9)).toBe('critical');
      expect(classifyHumidity(70.1)).toBe('critical');
      expect(classifyHumidity(-1)).toBe('stale');
      expect(classifyHumidity(101)).toBe('stale');
      expect(classifyHumidity(undefined)).toBe('stale');
    });

    it('classifies MQ-2 flammable gas boundaries aligned with ESP32_Atuadores (> 2000 PPM) and validity [0.1, 100000] PPM', () => {
      expect(classifyGasIndex(0.1)).toBe('normal');
      expect(classifyGasIndex(400)).toBe('normal');
      expect(classifyGasIndex(400.1)).toBe('warning');
      expect(classifyGasIndex(2000)).toBe('warning');
      expect(classifyGasIndex(2000.1)).toBe('critical');
      expect(classifyGasIndex(100_000)).toBe('critical');
      expect(classifyGasIndex(0)).toBe('stale');
      expect(classifyGasIndex(-5)).toBe('stale');
      expect(classifyGasIndex(100_000.1)).toBe('stale');
      expect(classifyGasIndex(null)).toBe('stale');
    });
  });

  describe('evaluateCO2Window & evaluateEnvironment', () => {
    it('handles an empty array safely', () => {
      const env = evaluateEnvironment([]);
      expect(env.co2).toEqual({
        status: 'stale',
        latestCo2: null,
        windowAverage: null,
        sampleCount: 0,
        windowSampleCount: 0,
        duplicateCount: 0,
        latestTimestampMs: null,
        isStale: true,
        exhaustTriggered: false,
        hygieneAlertActive: false,
      });
      expect(env.temperature).toEqual({ value: null, status: 'stale' });
      expect(env.humidity).toEqual({ value: null, status: 'stale' });
      expect(env.gasIndex).toEqual({ value: null, status: 'stale' });
      expect(env.alerts).toHaveLength(0);
    });

    it('handles backend Channel 3499366 readings with missing/null/nan sensor fields', () => {
      const env = evaluateEnvironment([
        {
          entry_id: 101,
          created_at: '2026-11-27T00:00:00Z',
          fields: {
            field1: 'nan',
            field2: null,
            field3: '150',
          },
        },
      ]);

      expect(env.co2.status).toBe('stale');
      expect(env.temperature).toEqual({ value: null, status: 'stale' });
      expect(env.humidity).toEqual({ value: null, status: 'stale' });
      expect(env.gasIndex).toEqual({ value: 150, status: 'normal' });
    });

    it('computes 5-minute CO2 sliding window, deduplicates seq_id, and triggers exhaust > 1000 ppm', () => {
      const base = Date.parse('2026-11-27T00:00:00Z');
      const env = evaluateEnvironment(
        [
          // Older than 5 minutes before latest (base + 6 min -> window [1 min, 6 min])
          { seq_id: 'c1', co2: 500, timestamp: base },
          { seq_id: 'c2', co2: 1050, temperature: 22.5, humidity: 50, timestamp: base + 120_000 },
          // Duplicate seq_id ignored
          { seq_id: 'c2', co2: 400, timestamp: base + 125_000 },
          { seq_id: 'c3', co2: 1150, temperature: 23.0, humidity: 48, timestamp: base + 360_000 },
        ],
        { nowMs: base + 370_000 }
      );

      expect(env.co2.duplicateCount).toBe(1);
      expect(env.co2.sampleCount).toBe(3);
      expect(env.co2.windowSampleCount).toBe(2);
      expect(env.co2.windowAverage).toBe(1100);
      expect(env.co2.status).toBe('critical');
      expect(env.co2.exhaustTriggered).toBe(true);
      expect(env.co2.hygieneAlertActive).toBe(true);
      expect(env.co2.isStale).toBe(false);
      expect(env.alerts.map((a) => a.code)).toContain('aumentar_exaustao');
    });

    it('keeps exact 1000 ppm average as Warning and 1000.01 ppm as Critical', () => {
      const at1000 = evaluateCO2Window([{ co2: 1000 }, { co2: 1000 }]);
      expect(at1000.status).toBe('warning');
      expect(at1000.exhaustTriggered).toBe(false);

      const above1000 = evaluateCO2Window([{ co2: 1000.01 }, { co2: 1000.01 }]);
      expect(above1000.status).toBe('critical');
      expect(above1000.exhaustTriggered).toBe(true);
    });
  });

  describe('Computed actuator states (AC, Humidifier, Nursing Emergency Call Panel)', () => {
    it('returns stale/inactive for all actuators when no telemetry exists', () => {
      const actuators = evaluateRoomActuators({
        environment: evaluateEnvironment([]),
      });

      expect(actuators.airConditioner.active).toBe(false);
      expect(actuators.airConditioner.status).toBe('stale');
      expect(actuators.humidifier.active).toBe(false);
      expect(actuators.humidifier.status).toBe('stale');
      expect(actuators.nursingCallPanel.active).toBe(false);
      expect(actuators.nursingCallPanel.status).toBe('stale');
    });

    it('keeps all actuators in standby when vitals and room climate are normal', () => {
      const environment = evaluateEnvironment([
        { co2: 620, temperature: 22.0, humidity: 50, gasIndex: 40 },
      ]);
      const spo2 = evaluateSpO2Window([{ spo2: 98 }]);
      const actuators = evaluateRoomActuators({
        environment,
        spo2,
        actuatorTelemetry: { fields: { field1: 0, field2: 0, field3: 0 } },
      });

      expect(actuators.airConditioner.active).toBe(false);
      expect(actuators.airConditioner.status).toBe('normal');
      expect(actuators.airConditioner.source).toBe('standby');

      expect(actuators.humidifier.active).toBe(false);
      expect(actuators.humidifier.status).toBe('normal');

      expect(actuators.nursingCallPanel.active).toBe(false);
      expect(actuators.nursingCallPanel.status).toBe('normal');
    });

    it('separates simulated CO2 exhaust & SpO2 emergency app actions from physical ESP32 relays when temperature/humidity are normal', () => {
      const environment = evaluateEnvironment([
        { co2: 1200, temperature: 22.5, humidity: 48 },
      ]);
      const spo2 = evaluateSpO2Window([{ spo2: 87 }]);
      const actuators = evaluateRoomActuators({
        environment,
        spo2,
        actuatorTelemetry: { fields: { field1: 0, field2: 0, field3: 0 } },
      });

      // Physical ESP32 relays MUST NOT be forced ON by simulated CO2
      expect(actuators.airConditioner.active).toBe(false);
      expect(actuators.airConditioner.source).toBe('standby');
      expect(actuators.humidifier.active).toBe(false);
      expect(actuators.humidifier.source).toBe('standby');
      expect(actuators.ventilation.active).toBe(false);
      expect(actuators.ventilation.source).toBe('standby');

      // Local app-calculated recommendations/alerts are tracked separately
      expect(actuators.co2ExhaustRecommendation.active).toBe(true);
      expect(actuators.co2ExhaustRecommendation.status).toBe('critical');
      expect(actuators.co2ExhaustRecommendation.command).toBe(
        'aumentar_exaustao'
      );
      expect(actuators.co2ExhaustRecommendation.source).toBe('rule');

      expect(actuators.nursingCallPanel.active).toBe(true);
      expect(actuators.nursingCallPanel.status).toBe('critical');
      expect(actuators.nursingCallPanel.command).toBe('acionar_emergencia');
    });

    it('activates AC on temperature > 28.0°C (ESP32 default), respects configurable field4/option limit (16–32°C), Humidifier on < 40%, and Ventilation on > 2000 PPM', () => {
      const belowDefaultLimit = evaluateEnvironment([
        { co2: 650, temperature: 25.5, humidity: 34, gasIndex: 1800 },
      ]);

      // At 25.5°C, default ESP32 AC limit (28.0°C) stays standby
      const acDefault = evaluateAirConditionerActuator(belowDefaultLimit);
      expect(acDefault.active).toBe(false);
      expect(acDefault.source).toBe('standby');

      // When ESP32 field4 (or option) configures AC limit to 24.0°C, 25.5°C activates AC
      const acConfigured = evaluateAirConditionerActuator(belowDefaultLimit, {
        fields: { field1: 0, field4: 24.0 },
      });
      expect(acConfigured.active).toBe(true);
      expect(acConfigured.command).toBe('resfriar');
      expect(acConfigured.source).toBe('rule');

      // Above default 28.0°C activates AC without override
      const aboveDefault = evaluateEnvironment([
        { co2: 650, temperature: 28.5, humidity: 34, gasIndex: 2100 },
      ]);
      const acHot = evaluateAirConditionerActuator(aboveDefault);
      const hum = evaluateHumidifierActuator(aboveDefault);
      const vent = evaluateVentilationActuator(aboveDefault);

      expect(acHot.active).toBe(true);
      expect(acHot.command).toBe('resfriar');
      expect(acHot.source).toBe('rule');

      expect(hum.active).toBe(true);
      expect(hum.command).toBe('umidificar');
      expect(hum.source).toBe('rule');

      expect(vent.active).toBe(true);
      expect(vent.command).toBe('ventilar');
      expect(vent.source).toBe('rule');
    });

    it('reflects live backend Channel 3540202 actuator telemetry states (0/1)', () => {
      const environment = evaluateEnvironment([
        { co2: 600, temperature: 22.0, humidity: 50, gasIndex: 120 },
      ]);

      const ac = evaluateAirConditionerActuator(environment, {
        fields: { field1: 1, field2: 0, field3: 0 },
      });
      const hum = evaluateHumidifierActuator(environment, {
        fields: { field1: 0, field2: 1, field3: 0 },
      });
      const vent = evaluateVentilationActuator(environment, {
        fields: { field1: 0, field2: 0, field3: 1 },
      });

      expect(ac.active).toBe(true);
      expect(ac.source).toBe('telemetry');
      expect(ac.command).toBe('ligado');

      expect(hum.active).toBe(true);
      expect(hum.source).toBe('telemetry');
      expect(hum.command).toBe('ligado');

      expect(vent.active).toBe(true);
      expect(vent.source).toBe('telemetry');
      expect(vent.command).toBe('ligado');
    });
  });
});

describe('thresholds.ts — Wokwi firmware alignment & unified evaluator consistency', () => {
  it('matches ESP32_Sensores, ESP32_Atuadores, and backend/src/constants.py limits verbatim', () => {
    expect(ESP32_CHANNELS).toEqual({
      sensorChannelId: 3499366,
      actuatorChannelId: 3540202,
    });

    expect(ESP32_SENSOR_LIMITS).toEqual({
      temperatureC: { min: -40.0, max: 80.0 },
      humidityPct: { min: 0.0, max: 100.0 },
      gasPpm: { min: 0.1, max: 100_000.0 },
      slidingWindowSize: 5,
    });

    expect(ESP32_ACTUATOR_THRESHOLDS).toEqual({
      acDefaultThresholdC: 28.0,
      acDeviceMinC: 16.0,
      acDeviceMaxC: 32.0,
      humidifierActivationBelowPct: 40.0,
      ventilationGasActivationAbovePpm: 2000.0,
    });

    expect(AC_THRESHOLD_PROTOCOL_LIMITS).toEqual({
      minC: -40.0,
      maxC: 80.0,
    });

    expect(ESP32_TIMINGS).toEqual({
      minPublishIntervalMs: 15_000,
      talkBackPollIntervalMs: 5_000,
      sensorCycleMs: 16_000,
    });

    // Clinical thresholds remain synchronized with single source of truth
    expect(CLINICAL_THRESHOLDS.spo2CriticalBelow).toBe(
      CLINICAL_VITAL_THRESHOLDS.spo2.warningMin
    );
    expect(CLINICAL_THRESHOLDS.spo2NormalMin).toBe(
      CLINICAL_VITAL_THRESHOLDS.spo2.normalMin
    );
    expect(CLINICAL_THRESHOLDS.co2WarningAbove).toBe(
      CLINICAL_ENVIRONMENT_THRESHOLDS.co2.normalMax
    );
    expect(CLINICAL_THRESHOLDS.co2CriticalAbove).toBe(
      CLINICAL_ENVIRONMENT_THRESHOLDS.co2.warningMax
    );
    expect(THRESHOLD_DIVERGENCE_NOTES.acTemperature).toContain('28.0 °C');
    expect(THRESHOLD_DIVERGENCE_NOTES.flammableGas).toContain('2000.0 PPM');
  });

  it('produces identical classifications across clinicalTelemetry, vitalsEvaluator, environmentEvaluator, slidingWindow, and trendSeries', () => {
    const baseMs = Date.parse('2026-12-10T12:00:00Z');
    const spo2Samples = [
      { seq_id: 's1', tempoEvento: new Date(baseMs - 20_000).toISOString(), spo2: 89, heartRate: 121 },
      { seq_id: 's2', tempoEvento: new Date(baseMs - 10_000).toISOString(), spo2: 88, heartRate: 115 },
      { seq_id: 's3', tempoEvento: new Date(baseMs).toISOString(), spo2: 89, heartRate: 72 },
    ];
    const co2Samples = [
      { seq_id: 'c1', tempoEvento: new Date(baseMs - 120_000).toISOString(), co2Ppm: 1020 },
      { seq_id: 'c2', tempoEvento: new Date(baseMs).toISOString(), co2Ppm: 1080 },
    ];

    // SpO2 consistency across all 4 domain entry points
    const spo2Telemetry = computeSpO2Window(spo2Samples);
    const spo2Eval = evaluateSpO2Window(spo2Samples);
    const spo2Sliding = computeSpO2SlidingWindow(spo2Samples);
    const spo2Trend = buildSpO2TrendSeries(spo2Samples, { nowMs: baseMs });

    expect(spo2Telemetry.status).toBe(spo2Eval.status);
    expect(spo2Telemetry.status).toBe(spo2Sliding.status);
    expect(spo2Telemetry.status).toBe(spo2Trend.status);
    expect(spo2Telemetry.windowAverage).toBe(spo2Eval.windowAverage);
    expect(spo2Telemetry.windowAverage).toBe(spo2Sliding.latestAverage);
    expect(spo2Telemetry.windowAverage).toBe(spo2Trend.latestWindowAverage);

    // CO2 consistency across all 4 domain entry points
    const co2Telemetry = computeCo2Window(co2Samples);
    const co2Eval = evaluateCO2Window(co2Samples);
    const co2Sliding = computeCO2SlidingWindow(co2Samples);
    const co2Trend = buildCO2TrendSeries(co2Samples, { nowMs: baseMs });

    expect(co2Telemetry.status).toBe(co2Eval.status);
    expect(co2Telemetry.status).toBe(co2Sliding.status);
    expect(co2Telemetry.status).toBe(co2Trend.status);
    expect(co2Telemetry.windowAverage).toBe(Math.round(co2Eval.windowAverage!));
    expect(co2Telemetry.windowAverage).toBe(Math.round(co2Sliding.latestAverage!));
    expect(co2Telemetry.windowAverage).toBe(co2Trend.latestWindowAverage);

    // Scalar classifiers delegate identically
    for (const spo2 of [85, 89.9, 90, 94.9, 95, 100]) {
      expect(classifySpO2Status(spo2, spo2)).toBe(classifySpO2(spo2));
    }
    for (const bpm of [45, 50, 60, 100, 101, 120, 125]) {
      expect(classifyHeartRateStatus(bpm)).toBe(classifyHeartRate(bpm));
    }
    for (const co2 of [400, 800, 801, 1000, 1001, 1400]) {
      expect(classifyCo2Status(co2, co2)).toBe(classifyCO2(co2));
    }
  });
});
