# Product Domain: Smart Private Hospital Ward Room (`quarto-204` / `paciente-leito-A`)

- **Target Users:** Nurses, physicians, and hospital hygiene staff monitoring patient vitals, room salubrity, and physical ward actuators in real time.
- **Platform Requirement:** Single universal React Native + Expo codebase running on Android/iOS (`pnpm start`, `pnpm android`, `pnpm ios`) and Web (`pnpm web`).
- **Transport & Security Baseline:** Authenticated **HTTPS/WSS** FastAPI backend (`../backend`) listening on `https://localhost:8443` / `https://127.0.0.1:8443` and `wss://localhost:8443/api/v1/ws/readings?token=<access_token>`, using local TLS certificates in `../certs/cert.pem` & `../certs/key.pem` (generated via `docker compose up -d` `cert-init` or `bash ../scripts/generate_certs.sh` + `mkcert -install`), plus the Metro Web dev proxy (`/api-proxy` in `metro.config.js`) trusting `../certs/cert.pem`.

---

# Slice 1: Live Vital Signs, Room Climate & Actuator Status Dashboard

- **Backend Endpoints:**
  - Public: `GET /health`, `POST /api/v1/auth/login`
  - Protected (`Authorization: Bearer <token>`, `viewer` or `operator`): `GET /api/v1/channels`, `GET /api/v1/channels/{channel_id}/readings`, `GET /api/v1/channels/{channel_id}/latest`, `GET /api/v1/actuators/ac-threshold`, `WSS /api/v1/ws/readings?token=<access_token>`
  - Operator-only (`Authorization: Bearer <token>`, `operator`): `POST /api/v1/actuators/ac-threshold`
- **Vital Signs (`paciente-leito-A` — explicitly labeled `Simulado`):**
  - **SpO2 (%)** card (`Normal >= 95%`, `Warning 90–94%`, `CRITICAL < 90%` 30-second sliding average).
  - **Heart Rate (bpm)** card (`Normal 60–100 bpm`, `Warning 50–59 / 101–120 bpm`, `Critical < 50 / > 120 bpm`).
- **Room Environment (`quarto-204` — split by provenance):**
  - **CO2 Level (ppm)** block explicitly labeled **`Simulado`** (`Normal <= 800 ppm`, `Warning 801–1000 ppm`, `CRITICAL > 1000 ppm` 5-minute sliding average).
  - **Clima & Gás (`Canal 3499366` — `ESP32_Sensores`):** **Temperature (°C, `field1`)**, **Relative Humidity (%, `field2`)**, and **Flammable Gas / Odor (`PPM`, `field3`)** displaying real provenance (`Ao vivo`, `Última leitura · HH:mm:ss`, or `Indisponível` with `--` — zero synthetic numeric fallbacks).
- **Actuators & Ward Operations Panel:**
  - Primary section displays **only** confirmed physical relays from **`Canal 3540202` (`field1..field3`)**: **Air Conditioner**, **Humidifier**, and **Ventilation**, with explicit provenance (`Ao vivo` / `Última leitura · HH:mm:ss` / `Indisponível`).
  - Secondary visually distinct section (**"Ações/Alertas calculados no App (não confirmados pelo ESP32)"**) displays local clinical/hygiene actions (`acionar_emergencia` on `painel_enfermagem`, `aumentar_exaustao`) and ward tickets without ever mutating or masking ESP32 relay telemetry.
- **Cross-Platform UX:** Responsive multi-column workstation grid on Web (`1440x900` wide/expanded); single-column zero-overflow scrollable layout (`390x844` compact) with pull-to-refresh (`RefreshControl`) on Mobile.

---

# Slice 2: Sliding-Window Trend Charts & Clinical Event Log

- **Visualizations (`react-native-gifted-charts`):**
  1. **SpO2 Time-Series Chart** (`Simulado` badge) showing raw points, the **30-second sliding-window average**, and a dashed crimson critical threshold line at `90%`.
  2. **CO2 Time-Series Chart** (`Simulado` badge) showing raw points, the **5-minute sliding-window average**, and a dashed crimson critical threshold line at `1000 ppm`.
- **Event & Quality Stream:**
  - Chronological log of triggered `LeituraSpO2` and `LeituraQualidadeAr` alerts.
  - Displays duplicate `seq_id` / `entry_id` packets filtered out, preserves DHT `"nan"` / `null` readings without inventing values, and shows a stale-data event-time watermark banner when telemetry stops arriving.

---

# Slice 3: Mobile Device Sensor — Bedside Circadian Light & Motion Context

- **Primary Sensor (`LightSensor` from `expo-sensors`):**
  - Reads ambient room light (`lux`) continuously on mobile devices.
  - When `lux < 30`, automatically activates **Night Rest Mode** (low-glare theme) and sets ward context to `"Contexto: Repouso (Baixa Luminosidade)"` (hysteresis back to Daylight at `>= 45 lux`).
  - If ambient light spikes above `250 lux` while Rest Mode is active, displays a sleep-disturbance warning banner and triggers `Haptics.notificationAsync()`.
- **Universal Hardware Companion (`Accelerometer`) + Web Simulator:**
  - Uses `Accelerometer` to detect bedside phone pick-up (`Δ >= 0.35g`) and nurse shake-to-acknowledge (`>= 2.2g`) for non-critical hygiene/climate alerts (never silencing critical SpO2/CO2 alarms).
  - On Web (`Platform.OS === 'web'`) or devices without a hardware lux sensor, renders an interactive Lux & Motion Simulator toolbar.

---

# Slice 4: Authentication (JWT/RBAC), Provenance Honesty, Unified Thresholds & End-to-End AC Control

Addresses all 4 professor review points end-to-end:

1. **JWT HS256 + RBAC + HTTPS/WSS (`AuthSessionPanel`, `src/api/auth.ts`, `src/api/client.ts`, `src/api/wsClient.ts`):**
   - Login form (`POST /api/v1/auth/login`) with `viewer` and `operator` quick-select username presets (never hardcoded passwords), explicit `401 Unauthorized` error display (`"Usuário ou senha inválidos"`), active session bar with role badge and `"Trocar usuário / perfil"` switcher, and automatic session invalidation on `401` or WebSocket policy violation (`1008`).
   - All protected TanStack Query hooks (`useChannels`, `useLatestReadings`, `useAcThresholdStatus`, `useReadingsWebSocket`) stay gated behind `enabled: isHealthOk && isAuthenticated`.
2. **Explicit Telemetry Provenance (`ProvenanceBadge`, `src/domain/clinicalTelemetry.ts`):**
   - Four explicit origin states: `'live'` (`Ao vivo`), `'cached'` (`Última leitura · HH:mm:ss` preserving last valid reading & real `created_at` in memory on API errors), `'unavailable'` (`Indisponível` with `null`/`--`), and `'simulated'` (`Simulado`).
   - Removed all synthetic numeric fallbacks (`22.4`, `51.0`, `12.0`) and `nowIso` timestamp fallbacks.
3. **Unified Thresholds & Canonical Modules (`src/domain/thresholds.ts`, `src/api/hooks/`):**
   - Single source of truth for firmware physical limits, backend protocol limits, and clinical monitoring rules (summary table below).
   - Canonical API query hooks live in `src/api/hooks/` (`src/api/queries.ts` is strictly a re-export facade).
4. **App → TalkBack → ESP32 AC Threshold Remote Control (`AcThresholdControlCard`, `useAcThresholdStatus`, `useUpdateAcThreshold`):**
   - Displays confirmed device value (`applied_threshold_c` / `Canal 3540202` `field4`), recommended operating range (`16.0 °C – 32.0 °C`), and `field5`/`field6` reconciliation metadata.
   - Allows `viewer` submission attempts to demonstrate explicit **`403 Forbidden`** (`"Permissão insuficiente: requer papel operator"`).
   - Allows `operator` to submit valid (`16.0–32.0 °C`), out-of-device-range (`< 16.0` or `> 32.0 °C` within `-40..80 °C`, to demonstrate hardware rejection `field6 = 0`), or out-of-protocol (`> 80 °C` -> backend `422`) values.
   - Clearly distinguishes command confirmation lifecycle states:
     - `sent`: `"Configuração enviada (<requested> °C · aguardando confirmação do ESP32)"` (keeps prior `applied_threshold_c` visible; triggers 3s short polling + immediate WSS Canal `3540202` invalidation).
     - `applied`: `"Configuração aplicada pelo dispositivo (<applied> °C às <confirmed_at>)"`.
     - `rejected`: `"Configuração rejeitada pelo dispositivo (limite <requested> °C fora da faixa 16.0–32.0 °C; mantido <applied> °C)"`.

### Unified Threshold Alignment Table (`src/domain/thresholds.ts` vs. Wokwi & Backend)

| Signal / Rule | Wokwi Firmware / Backend | App `src/domain/thresholds.ts` | Justification |
| --- | --- | --- | --- |
| DHT22 Temp validity | `-40.0..80.0 °C` (`ESP32_Sensores`, window `5`) | `ESP32_SENSOR_LIMITS.temperatureC` (`-40..80 °C`) | 1:1 hardware match |
| AC Relay vs. Ward Thermal Comfort | Relay ON if `t > limiteTempAC` (default `28.0 °C`, device range `16.0–32.0 °C`) | `CLINICAL_ENVIRONMENT_THRESHOLDS.temperature`: normal `20–24 °C`, warning `18–27 °C`, critical `< 18` or `> 27 °C` | Hospital ward comfort badges warn earlier without overriding physical ESP32 relay state |
| AC Protocol vs. Device Bounds | API `[-40.0, 80.0] °C` (`422` outside); ESP32 `[16.0, 32.0] °C` (`field6 = 0` outside) | `AC_THRESHOLD_PROTOCOL_LIMITS` vs. `ESP32_ACTUATOR_THRESHOLDS` | Wider API bounds intentionally allow testing hardware-side validation/rejection |
| Relative Humidity (`field2`) | Validity `0–100%`; Humidifier ON if `h < 40.0%` | Normal `40–60%`, warning `30–39.99%` / `60.01–70%`, critical `< 30%` or `> 70%` | Lower normal bound matches humidifier trigger (`40%`); upper/severe bands add clinical warnings |
| Flammable Gas MQ-2 (`field3`) | Validity `0.1–100000 PPM`; Ventilation ON if `ppm > 2000 PPM` | Normal `<= 400 PPM`, warning `400.01–2000 PPM`, critical `> 2000 PPM` | Critical aligns 1:1 with ventilation relay (`> 2000 PPM`); warning gives early hygiene notice |
| SpO2 / Heart Rate / CO2 | Not emitted by Wokwi ESP32 channels | SpO2 `< 90%` (30s avg), HR `60–100 bpm`, CO2 `> 1000 ppm` (5m avg) | App-level simulated clinical telemetry, explicitly badged `Simulado` and isolated from ESP32 relays |

---

# Slice 5: Verification, Testing Gates, Browser Audit & Demo Script

- **Unit Test Suite (`pnpm test`):** Jest + `@testing-library/react-native` covering evaluators, unified thresholds, auth/RBAC middleware, WebSocket client, hooks, components (`AuthSessionPanel`, `AcThresholdControlCard`, `ActuatorStatusPanel`, `VitalCard`, `EnvironmentCard`, `WardContextBanner`), charts, and circadian theme.
- **Live HTTPS/WSS Integration Suite (`pnpm test:integration`):** `scripts/run-integration.js` + `scripts/start-backend.js` launch the real FastAPI app from `../backend` over TLS (`../certs/cert.pem`, trusted via `NODE_EXTRA_CA_CERTS`) with an embedded ThingSpeak/TalkBack stub and execute real HTTPS + WSS tests for `/health` (`200`), unauthenticated `/channels` (`401`), bad login (`401`), `viewer` reads (`200`) + write rejection (`403`), `operator` AC threshold (`202 sent` + `422`), WSS handshake rejection & authenticated open, and live `useWardTelemetry` / `WardDashboardScreen` hydration.
- **All Run & Quality Commands:** `pnpm start`, `pnpm web`, `pnpm android`, `pnpm ios`, `pnpm generate:api`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`.
- **Live Presenter Demo Script (4 Review Points):**
  1. **Point 1 (JWT/RBAC/HTTPS/WSS):** Show public `/health` OK → submit wrong password (`401 "Usuário ou senha inválidos"`) → log in as `viewer` → click AC apply (`403 Forbidden · "Permissão insuficiente: requer papel operator"`) → note authenticated `wss://.../api/v1/ws/readings?token=...` & `1008`/403 rejection without valid token.
  2. **Point 2 (Provenance & Separation):** Point out `Simulado` badges on SpO2/HR/CO2/charts, `Ao vivo` / `Última leitura · HH:mm:ss` / `Indisponível` badges on Canal `3499366`/`3540202`, toggle `Simular anomalia` to prove physical ESP32 relays stay unaffected while local actions appear in `"Ações/Alertas calculados no App (não confirmados pelo ESP32)"`.
  3. **Point 3 (Unified Thresholds & Canonical Code):** Reference `src/domain/thresholds.ts` justification table and canonical `src/api/hooks/` structure.
  4. **Point 4 (App → TalkBack → ESP32 AC Control):** Click `"Trocar usuário / perfil"` → log in as `operator` → send `24.5 °C` (`202 Accepted` → `"Configuração enviada (24.5 °C · aguardando confirmação do ESP32)"` while `applied_threshold_c` stays visible) → reconcile `applied` (`field6=1`), hardware `rejected` (`35.0 °C`, `field6=0`), and protocol `422` (`95 °C`).
