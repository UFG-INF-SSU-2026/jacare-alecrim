/**
 * Single Source of Truth for Physical ESP32 Firmware Limits, Backend Protocol Limits,
 * and Clinical / Simulated App Monitoring Thresholds.
 *
 * Ground-truth references in this repository:
 * - `wokwi/ESP32_Sensores/src/main.cpp` (DHT22 + MQ-2 sensor validity & sliding window)
 * - `wokwi/ESP32_Atuadores/src/main.cpp` (AC / Humidifier / Ventilation physical relays & TalkBack)
 * - `backend/src/constants.py` (Channel IDs, AC protocol & device threshold bounds)
 *
 * Intentional distinctions between firmware physical actuation rules and app clinical/simulated rules:
 * 1. **Air Conditioning (Canal 3540202 `field1`) vs Ward Thermal Comfort:**
 *    - Firmware (`ESP32_Atuadores`) physically turns the AC relay ON strictly when `t > limiteTempAC`
 *      (default `LIMITE_AC_PADRAO = 28.0 °C`, remotely configurable in `16.0–32.0 °C` via TalkBack).
 *    - App clinical monitoring (`CLINICAL_ENVIRONMENT_THRESHOLDS.temperature`) uses tighter hospital
 *      ward comfort bands (`20–24 °C` normal, `18–27 °C` warning, `< 18` or `> 27 °C` critical)
 *      solely for clinical UI severity badges, never overriding the ESP32 relay rule.
 * 2. **Humidifier (Canal 3540202 `field2`) vs Ward Humidity Comfort:**
 *    - Firmware physically turns the Humidifier relay ON when `h < 40.0 %`, which matches the lower
 *      bound of the ward clinical normal band (`40–60 %`). Clinical severity additionally flags
 *      excessive humidity (`60.01–70 %` warning, `> 70 %` critical) and severe dryness (`< 30 %`).
 * 3. **Ventilation / Flammable Gas MQ-2 (Canal 3499366 `field3` & Canal 3540202 `field3`):**
 *    - Firmware validates MQ-2 readings in `[0.1, 100000.0] PPM` and turns the physical Ventilation
 *      relay ON when `ppm > 2000.0 PPM` (flammable gas safety threshold).
 *    - Clinical severity badges flag `<= 400 PPM` as normal, `400.01–2000.0 PPM` as early warning,
 *      and `> 2000.0 PPM` as critical (aligned 1:1 with the ESP32 physical ventilation activation).
 * 4. **Clinical / Simulated Streams (`SpO2`, `Heart Rate`, `CO2`):**
 *    - These streams are not produced by the physical Wokwi ESP32 channels (which only publish
 *      DHT22 temperature, DHT22 humidity, and MQ-2 flammable gas). Their rules (`SpO2 < 90%` 30s
 *      sliding average -> `acionar_emergencia`, `SpO2 90–94%` warning, `HR 60–100 bpm` normal,
 *      `CO2 > 1000 ppm` 5m sliding average -> `aumentar_exaustao`) are app-level clinical
 *      monitoring rules clearly separated from physical ESP32 hardware control.
 */

export const ESP32_CHANNELS = {
  /** ThingSpeak channel for ESP32_Sensores (field1=Temp °C, field2=Humidity %, field3=Gas PPM) */
  sensorChannelId: 3499366,
  /** ThingSpeak channel for ESP32_Atuadores (field1=AC, field2=Humidifier, field3=Vent, field4=AC limit, field5=cmdId, field6=cmdStatus) */
  actuatorChannelId: 3540202,
} as const;

/**
 * Physical sensor validity ranges and sampling parameters matching
 * `wokwi/ESP32_Sensores/src/main.cpp` and `wokwi/ESP32_Atuadores/src/main.cpp`.
 */
export const ESP32_SENSOR_LIMITS = {
  /** DHT22 temperature valid range (`t >= -40.0 && t <= 80.0`) */
  temperatureC: {
    min: -40.0,
    max: 80.0,
  },
  /** DHT22 relative humidity valid range (`h >= 0.0 && h <= 100.0`) */
  humidityPct: {
    min: 0.0,
    max: 100.0,
  },
  /** MQ-2 flammable gas valid range (`ppm >= 0.1 && ppm <= 100000.0`) */
  gasPpm: {
    min: 0.1,
    max: 100_000.0,
  },
  /** Circular sliding-window buffer size in `ESP32_Sensores` (`#define WINDOW_SIZE 5`) */
  slidingWindowSize: 5,
} as const;

/**
 * Physical actuator control thresholds matching `wokwi/ESP32_Atuadores/src/main.cpp`
 * and `backend/src/constants.py`.
 */
export const ESP32_ACTUATOR_THRESHOLDS = {
  /** Default AC relay turn-on threshold (`t > limiteTempAC`, `LIMITE_AC_PADRAO = 28.0f`) */
  acDefaultThresholdC: 28.0,
  /** Minimum AC threshold accepted by ESP32_Atuadores (`LIMITE_AC_MIN = 16.0f`) */
  acDeviceMinC: 16.0,
  /** Maximum AC threshold accepted by ESP32_Atuadores (`LIMITE_AC_MAX = 32.0f`) */
  acDeviceMaxC: 32.0,
  /** Humidifier relay turns ON strictly below 40.0% (`h < 40.0`) */
  humidifierActivationBelowPct: 40.0,
  /** Ventilation relay turns ON strictly above 2000.0 PPM (`ppm > 2000.0`) */
  ventilationGasActivationAbovePpm: 2000.0,
} as const;

/**
 * Backend REST protocol bounds for `POST /api/v1/actuators/ac-threshold`
 * matching `backend/src/constants.py` (`MIN_PROTOCOL_THRESHOLD_C`, `MAX_PROTOCOL_THRESHOLD_C`).
 * Intentionally wider than `ESP32_ACTUATOR_THRESHOLDS.acDeviceMinC..acDeviceMaxC` so commands
 * outside `16–32 °C` can reach the ESP32 and demonstrate device-side rejection (`field6 = 0`).
 */
export const AC_THRESHOLD_PROTOCOL_LIMITS = {
  minC: -40.0,
  maxC: 80.0,
} as const;

/**
 * Firmware publication and polling intervals matching `wokwi/ESP32_Atuadores/src/main.cpp`
 * and `wokwi/ESP32_Sensores/src/main.cpp`.
 */
export const ESP32_TIMINGS = {
  /** Minimum interval between ThingSpeak MQTT publishes in `ESP32_Atuadores` (`INTERVALO_MIN_PUBLICACAO_MS`) */
  minPublishIntervalMs: 15_000,
  /** TalkBack HTTPS polling interval in `ESP32_Atuadores` (`INTERVALO_POLL_TALKBACK_MS`) */
  talkBackPollIntervalMs: 5_000,
  /** Sensor publish + verification cycle duration in `ESP32_Sensores` (`8000 + 8000` ms) */
  sensorCycleMs: 16_000,
} as const;

/**
 * Clinical vital-sign monitoring thresholds (app-level simulated patient telemetry).
 */
export const CLINICAL_VITAL_THRESHOLDS = {
  spo2: {
    /** Normal lower bound (%) — Normal: >= 95% */
    normalMin: 95,
    /** Warning lower bound / Critical cutoff (%) — Warning: 90–94.99%, Critical: < 90% */
    warningMin: 90,
    minValid: 0,
    maxValid: 100,
    /** 30-second event-time sliding window (ms) */
    windowMs: 30_000,
    /** Event-time watermark staleness tolerance (ms) */
    defaultStaleAfterMs: 60_000,
  },
  heartRate: {
    /** Normal resting adult range (bpm): 60–100 */
    normalMin: 60,
    normalMax: 100,
    /** Warning range (bpm): 50–59 or 101–120; Critical: < 50 or > 120 */
    warningLowMin: 50,
    warningHighMax: 120,
    minValid: 1,
    maxValid: 300,
  },
} as const;

/**
 * Clinical ward environment monitoring thresholds (UI severity bands and simulated CO2 rules).
 * Physical ESP32 validity bounds are inherited directly from `ESP32_SENSOR_LIMITS`.
 */
export const CLINICAL_ENVIRONMENT_THRESHOLDS = {
  /** Simulated indoor CO2 quality stream (`LeituraQualidadeAr`) */
  co2: {
    /** Normal upper bound (ppm) — Normal: <= 800 ppm */
    normalMax: 800,
    /** Warning upper bound / Critical cutoff (ppm) — Warning: 801–1000 ppm, Critical: > 1000 ppm */
    warningMax: 1000,
    minValid: 0,
    /** 5-minute event-time sliding window (ms) */
    windowMs: 5 * 60_000,
    /** Event-time watermark staleness tolerance (ms) */
    defaultStaleAfterMs: 10 * 60_000,
  },
  /** Hospital ward thermal comfort severity bands for DHT22 `field1` (distinct from ESP32 AC trigger > 28 °C) */
  temperature: {
    normalMin: 20,
    normalMax: 24,
    warningLowMin: 18,
    warningHighMax: 27,
    minValid: ESP32_SENSOR_LIMITS.temperatureC.min,
    maxValid: ESP32_SENSOR_LIMITS.temperatureC.max,
  },
  /** Hospital ward relative humidity severity bands for DHT22 `field2` */
  humidity: {
    normalMin: ESP32_ACTUATOR_THRESHOLDS.humidifierActivationBelowPct,
    normalMax: 60,
    warningLowMin: 30,
    warningHighMax: 70,
    minValid: ESP32_SENSOR_LIMITS.humidityPct.min,
    maxValid: ESP32_SENSOR_LIMITS.humidityPct.max,
  },
  /** MQ-2 flammable gas severity bands for `field3` (critical > 2000 PPM matches ESP32 ventilation trigger) */
  gasPpm: {
    normalMax: 400,
    warningMax: ESP32_ACTUATOR_THRESHOLDS.ventilationGasActivationAbovePpm,
    minValid: ESP32_SENSOR_LIMITS.gasPpm.min,
    maxValid: ESP32_SENSOR_LIMITS.gasPpm.max,
  },
} as const;

/**
 * Event-time watermark freshness tolerances.
 */
export const WATERMARK_THRESHOLDS = {
  /** Default stream-level watermark tolerance (ms) */
  streamDefaultToleranceMs: 60_000,
  /** Dashboard & event-feed watermark tolerance (ms) */
  dashboardToleranceMs: 2 * 60_000,
} as const;

/**
 * Structured reference documenting each intentional distinction between firmware actuation
 * rules and app-level clinical monitoring rules.
 */
export const THRESHOLD_DIVERGENCE_NOTES = {
  acTemperature:
    'ESP32_Atuadores activates the physical AC relay when t > limiteTempAC (default 28.0 °C, configurable 16.0–32.0 °C). Clinical ward UI badges flag thermal comfort deviations earlier (normal 20–24 °C, warning 18–27 °C, critical < 18 °C or > 27 °C).',
  acProtocolVsDevice:
    'Backend POST /api/v1/actuators/ac-threshold accepts -40.0..80.0 °C so out-of-range values (< 16.0 °C or > 32.0 °C) can be queued via TalkBack and explicitly rejected by ESP32_Atuadores (field6 = 0).',
  humidity:
    'ESP32_Atuadores activates the physical Humidifier relay when h < 40.0%, matching the clinical normal lower bound (40–60%). Clinical badges additionally warn on 30–39.99% / 60.01–70% and flag < 30% or > 70% as critical.',
  flammableGas:
    'ESP32_Sensores validates MQ-2 readings in 0.1–100000.0 PPM and ESP32_Atuadores activates Ventilation above 2000.0 PPM. Clinical UI severity aligns critical strictly with > 2000.0 PPM while flagging 400.01–2000.0 PPM as early warning.',
  simulatedClinicalStreams:
    'SpO2 (< 90% 30s avg critical, 90–94% warning, >= 95% normal), Heart Rate (60–100 bpm normal), and CO2 (> 1000 ppm 5m avg critical, 801–1000 ppm warning) are app-level simulated clinical monitoring rules not emitted by Wokwi ESP32 channels.',
} as const;
