# Design System: Enfermaria Inteligente (`quarto-204` / `paciente-leito-A`)

A clinical telemetry interface specification for **Enfermaria Inteligente**, a universal Expo (iOS, Android, Web) application monitoring private hospital ward room **`quarto-204`** and hospitalized patient **`paciente-leito-A`**.

Built for **nurses**, **physicians**, and **hospital hygiene staff** who require rapid anomaly detection, honest data provenance, role-safe actuator control, zero numerical jitter during live updates, low cognitive load under 12-hour shifts, and sleep-safe bedside operation.

---

## 1. Visual Direction & Clinical Principles

### Aesthetic Point of View: Precision Clinical Instrument
Inspired by Swiss bedside physiological monitors (Dräger, Nihon Kohden) translated into calm modern typography. Instead of wrapping every metric in identical shadowed SaaS cards, the interface separates **primary telemetry bays** (hairline-framed instrument panels with a semantic status rail that activates *only* on Warning/Critical/Active states) from **grouped operational strips** (confirmed ESP32 relays, remote AC threshold control, app-calculated alerts, and chronological clinical events separated by 1px clinical hairlines).

### Core Design Principles
1. **Color Means Status, Never Decoration:** Neutral surfaces stay quiet (`#F3F5F7` / `#FFFFFF` in Daylight; `#0B121B` / `#131E2B` in Night Rest). High-chroma colors appear exclusively to encode clinical state (`Normal`, `Warning`, `Critical`, `Stale`, or `Actuator Active`) aligned with IEC 60601-1-8 alarm hierarchies.
2. **Zero Horizontal Jitter (`tabular-nums`):** Every live physiological value, environmental reading, sliding-window average, timestamp, `seq_id`, command ID, and chart axis enforces fixed-width tabular figures (`fontVariant: ['tabular-nums']` / CSS `font-variant-numeric: tabular-nums`).
3. **Circadian Respect:** Bedside devices automatically shift from **Daylight Clinical Mode** to low-glare **Night Rest Mode** (`Contexto: Repouso`) when ambient illuminance drops below `30 lux`, replacing cool white light with deep nocturnal navy and warm parchment/amber tones that protect patient melatonin cycles.
4. **Honest Telemetry & Explicit Provenance:** Every metric and actuator explicitly declares whether it is **`Ao vivo`** (`live`), **`Última leitura · HH:mm:ss`** (`cached`), **`Indisponível`** (`unavailable`), or **`Simulado`** (`simulated`). Missing or `"nan"` sensor values render as `--` in neutral muted slate — never masked as `Normal` emerald or fabricated defaults.
5. **Physical vs. App-Calculated Separation:** Confirmed physical ESP32 relays (`Canal 3540202`, `field1..field3`) are visually isolated from local app-calculated recommendations (`Ações/Alertas calculados no App (não confirmados pelo ESP32)`), and remote AC commands explicitly distinguish **`sent`** (pending confirmation) from **`applied`** and **`rejected`**.
6. **Restraint in Motion & Chrome:** No decorative card entrance animations, no ALL-CAPS tracked eyebrows, and no generic gradients. Motion is reserved for calm circadian transitions (`350ms`), direct user actions (`150ms`), and an unacknowledged critical alarm indicator (honoring `prefers-reduced-motion`).

---

## 2. Backend, TLS & Unified Threshold Mapping

The UI consumes the authenticated HTTPS/WSS FastAPI backend (`docs/openapi.json` — *Jacaré Alecrim*) at `EXPO_PUBLIC_API_URL` (default `https://localhost:8443`, `wss://localhost:8443/api/v1/ws/readings?token=<access_token>`). Local TLS certificates in `../certs/cert.pem` & `../certs/key.pem` are generated via `docker compose up -d` (`cert-init`) or `bash ../scripts/generate_certs.sh` + `mkcert -install`, and Metro Web dev routes cross-origin REST calls through `/api-proxy` (`metro.config.js`) trusting `../certs/cert.pem`.

All thresholds live in [`src/domain/thresholds.ts`](../src/domain/thresholds.ts) as the single source of truth aligned with `../wokwi/ESP32_Sensores/src/main.cpp`, `../wokwi/ESP32_Atuadores/src/main.cpp`, and `../backend/src/constants.py`:

| Domain Group | Backend Channel / Origin | Monitored Signals | Firmware / Protocol Rule | Clinical App UI Rule (`thresholds.ts`) |
|---|---|---|---|---|
| **Patient Vitals (`paciente-leito-A`)** | App-level (`Simulado`) | SpO2 (`%`), Heart Rate (`bpm`) | Not emitted by Wokwi ESP32 | **SpO2:** Normal `>= 95%`, Warning `90–94.99%`, Critical `< 90%` (30s avg → `acionar_emergencia`)<br>**HR:** Normal `60–100 bpm`, Warning `50–59 / 101–120`, Critical `< 50 / > 120` |
| **CO2 Air Quality (`quarto-204`)** | App-level (`Simulado`) | CO2 (`ppm`) | Not emitted by Wokwi ESP32 | Normal `<= 800 ppm`, Warning `801–1000 ppm`, Critical `> 1000 ppm` (5m avg → `aumentar_exaustao`) |
| **Room Climate & Gas (`quarto-204`)** | Canal `3499366` (`ESP32_Sensores` — `live`/`cached`/`unavailable`) | Temperature (`°C`, `field1`), Humidity (`%`, `field2`), Flammable Gas (`PPM`, `field3`) | Valid bounds: Temp `-40..80 °C`, Hum `0..100%`, Gas `0.1..100000 PPM` (window `5`) | **Temp:** Normal `20–24 °C`, Warning `18–27 °C`, Critical `< 18 / > 27 °C` (earlier ward comfort badge)<br>**Hum:** Normal `40–60%`, Warning `30–39.99 / 60.01–70%`, Critical `< 30 / > 70%`<br>**Gas:** Normal `<= 400 PPM`, Warning `400.01–2000 PPM`, Critical `> 2000 PPM` (matches ESP32 vent trigger) |
| **Physical ESP32 Actuators (`quarto-204`)** | Canal `3540202` (`ESP32_Atuadores` — `live`/`cached`/`unavailable`) | AC (`field1`), Humidifier (`field2`), Ventilation (`field3`), Confirmed AC Limit (`field4`), Command ID (`field5`), Config Status (`field6`) | AC ON `t > limiteTempAC` (default `28.0 °C`, device `16.0–32.0 °C`, API protocol `-40.0..80.0 °C`); Humidifier ON `h < 40.0%`; Vent ON `ppm > 2000.0 PPM` | Binary relays (`0 = Desligado`, `1 = Ligado`, missing = `Indisponível`); AC remote control tracks `idle` → `sent` → `applied` (`field6=1`) / `rejected` (`field6=0`) |
| **Bedside Circadian Context** | `expo-sensors` (`LightSensor`, `Accelerometer`) + Web Simulator | Illuminance (`lux`), Device motion / shake | `< 30 lux` → Night Rest, `>= 45 lux` → Daylight, `> 250 lux` in rest → Sleep warning | Circadian palette transition (`350ms`), haptic feedback, shake-to-acknowledge non-critical alerts |

---

## 3. Dual Adaptive Color System

All foreground/background pairings meet **WCAG 2.1 AA (>= 4.5:1)**; primary vital readouts exceed **AAA (>= 12:1)** in both modes.

### 3.1 Daylight Clinical Mode (`mode: 'daylight'`)
Optimized for bright hospital fluorescent lighting (400–600 lux) on nursing station monitors and daytime handheld rounds.

| Token | Hex | Role |
|---|---|---|
| `canvas` | `#F3F5F7` | App background / nursing workstation desk surface |
| `surface` | `#FFFFFF` | Primary telemetry bay & grouped list background |
| `surfaceElevated` | `#FFFFFF` | Popovers, floating Web Sensor Simulator bar, emergency banners |
| `surfaceMuted` | `#E9EEF3` | Chart plot well, inactive actuator chip, `Simulado` badge, code/ID pill |
| `border` | `#D8E0E8` | 1px instrument bay hairline |
| `borderStrong` | `#B8C5D2` | Focused input, section divider, active control outline |
| `textPrimary` | `#0F1C26` | Vital numbers, headings, primary clinical copy (16.9:1 on `#FFFFFF`) |
| `textSecondary` | `#475B6B` | Units, labels, secondary metadata (6.9:1 on `#FFFFFF`) |
| `textMuted` | `#5C6F7E` | Watermark timestamps, axis ticks, inactive captions (5.1:1 on `#FFFFFF`) |
| `accent` | `#0B6E75` | Primary clinical interactive accent (surgical scrub teal; distinct from alarms) |
| `accentSoft` | `#E6F3F4` | Tinted background for active filter/tab, selected RBAC preset, or active actuator |
| `accentOnSolid` | `#FFFFFF` | Text/icons on solid `accent` buttons (`Entrar`, `Aplicar limite do ar-condicionado`) |

### 3.2 Night Rest Mode (`mode: 'nightRest'`)
Engaged automatically when `LightSensor` detects **`< 30 lux`** (with hysteresis back to Daylight at `>= 45 lux`).

| Token | Hex | Role |
|---|---|---|
| `canvas` | `#0B121B` | Low-glare nocturnal navy canvas |
| `surface` | `#131E2B` | Primary telemetry bay & grouped operational surface |
| `surfaceElevated` | `#1A2838` | Overlays, floating simulator bar, sleep-disturbance notice |
| `surfaceMuted` | `#0F1824` | Chart plot well, recessed metadata well, `Simulado` pill |
| `border` | `#233345` | Subtle 1px instrument bay hairline |
| `borderStrong` | `#354B63` | Focused input and active structural dividers |
| `textPrimary` | `#EAE2D3` | Warm parchment-ivory text (12.8:1 on `#131E2B`) |
| `textSecondary` | `#A3B0BD` | Units, labels, secondary clinical descriptions (7.4:1 on `#131E2B`) |
| `textMuted` | `#7E8E9E` | Axis ticks, event timestamps, `seq_id` counters (4.8:1 on `#131E2B`) |
| `accent` | `#E0A458` | Warm bedside amber-ochre interactive/operational accent |
| `accentSoft` | `#282015` | Subtle amber wash for active actuators & selected controls |
| `accentOnSolid` | `#0B121B` | High-contrast ink on solid warm amber controls |

### 3.3 Semantic Alert & Telemetry Status Colors

Every status token defines 5 coordinated roles: `fg`, `bg`, `border`, `solid`, and `onSolid`.

| Semantic Status | Clinical Meaning | Daylight (`fg` / `bg` / `border` / `solid`) | Night Rest (`fg` / `bg` / `border` / `solid`) |
|---|---|---|---|
| **`normal`** | SpO2 `>= 95%`, CO2 `<= 800 ppm`, `Ao vivo` provenance, AC `Aplicado` | `#0E7454` / `#E6F4EF` / `#9AD7C1` / `#0E7454` | `#45C49B` / `#102924` / `#1F5445` / `#16795A` |
| **`warning`** | SpO2 `90–94%`, CO2 `801–1000 ppm`, `Última leitura` cache, AC `Aguardando ESP32` (`sent`), `viewer` RBAC notice | `#9A4A06` / `#FEF4E5` / `#EFC072` / `#A44D04` | `#F2B441` / `#2B200F` / `#6E4E18` / `#C97A10` |
| **`critical`** | SpO2 `< 90%` (30s avg), CO2 `> 1000 ppm` (5m avg), AC `Rejeitado`, `401`/`403`/`422` errors | `#B41E22` / `#FDECEC` / `#F0A3A5` / `#C62828` | `#F87171` / `#2F1418` / `#85252B` / `#C82834` |
| **`stale`** | `Indisponível` reading, unauthenticated state, AC `Em espera` (`idle`), offline API | `#4E5A68` / `#ECEFF3` / `#C4CDD8` / `#5B6776` | `#94A3B8` / `#19222E` / `#374659` / `#475569` |
| **`actuatorActive`** | Physical ESP32 relay ON (`state === 1`), `operator` session badge | `#0B6E75` / `#E6F3F4` / `#93CDD1` / `#0B6E75` | `#E0A458` / `#282015` / `#6B5028` / `#C88B3E` |

### 3.4 Chart Series Palette (`react-native-gifted-charts` + `react-native-svg`)

| Chart Element | Daylight | Night Rest | Stroke & Style |
|---|---|---|---|
| Raw SpO2 / CO2 readings | `#7B93A8` | `#637B92` | `1.5px` solid, subtle area gradient (`0.12` → `0.00`) |
| Sliding-window average (30s SpO2 / 5m CO2) | `#0B6E75` | `#E0A458` | `2.5px` solid primary trend line |
| Critical threshold line (`90%` SpO2 / `1000 ppm` CO2) | `#C62828` | `#F87171` | `1.5px` dashed (`[6, 4]`), labeled at right axis |
| Warning advisory band (`90–94%` SpO2) | `rgba(199, 104, 8, 0.08)` | `rgba(242, 180, 65, 0.10)` | Soft horizontal reference zone |
| Gridlines & axis rules | `#DDE4EC` | `#1F2E40` | `1px` hairline |

---

## 4. Typography & Tabular Numerals

- **Clinical Sans:** Platform-native precision sans (`SF Pro Text` / `Roboto` / `Inter, system-ui`).
- **Telemetry Monospace:** `ui-monospace` / `SF Mono` / `monospace` used strictly for identifiers (`quarto-204`, `paciente-leito-A`, `Canal 3499366`, `field4`, `#401`, `seq_id`, `HH:mm:ss`, `acionar_emergencia`).
- **Mandatory `tabular-nums`:** Applied to all vital values, climate figures, AC temperature limits, timestamps, and chart axes.
- **Sentence case everywhere:** No tracked ALL-CAPS headers; plain clinical Portuguese labels throughout.

| Style Token | Size / Line Height | Weight | Tabular Nums | Usage |
|---|---|---|---|---|
| `vitalHero` | `44 / 48` | `700` | **Required** | Primary SpO2 (`%`) & CO2 (`ppm`) live figures |
| `vitalPrimary` | `32 / 36` | `700` | **Required** | Heart Rate (`bpm`), Temperature (`°C`), Humidity (`%`) |
| `vitalSecondary` | `20 / 26` | `600` | **Required** | Sliding-window averages, confirmed AC limit (`28.0 °C`), AC numeric input, Lux reading |
| `screenTitle` | `22 / 28` | `600` | Optional | Station header title (`Quarto 204`) |
| `sectionTitle` | `17 / 24` | `600` | Optional | Major bay titles (`Sinais vitais`, `Atuadores ESP32 (Canal 3540202)`) |
| `cardTitle` | `15 / 20` | `600` | Optional | Card & strip titles (`Controle do limite do ar-condicionado`, `Sessão autenticada`) |
| `body` / `bodySmall` | `15 / 22`, `13 / 18` | `400` | Optional | Lifecycle explanations, RBAC notices, alert details |
| `label` | `13 / 18` | `600` | Optional | Status pills, CTA buttons, preset chips |
| `caption` / `telemetryMeta` | `12 / 16` | `500` | **Required** | Provenance badges, `field4..field6` metadata, timestamps |
| `eventCode` | `12 / 16` | `600` (Mono) | **Required** | `acionar_emergencia`, `aumentar_exaustao`, channel IDs |

---

## 5. New Clinical UI Component Patterns

### 5.1 `AuthSessionPanel` (`src/components/clinical/AuthSessionPanel.tsx`)
- **Unauthenticated / Switch-User Mode (`auth-login-panel`):**
  - Header with `Não autenticado` (`stale`) or `Troca de perfil` (`actuatorActive`) status pill.
  - Optional `warning` left-rail banner (`auth-prompt-reason`) surfaced automatically on `401` session expiry or `1008` WebSocket auth rejection.
  - RBAC quick-fill username preset chips (`viewer · Somente leitura` and `operator · Leitura e controle`) that populate the username only (passwords are never hardcoded).
  - Responsive two-column credential inputs (`minWidth: 0` for narrow viewports), inline `critical` left-rail error alert (`auth-error-alert`) displaying exact FastAPI `401`/`503` detail messages, and primary solid-`accent` **Entrar** button (`44px+` touch target).
- **Authenticated Session Bar (`auth-session-bar`):**
  - Compact horizontal strip showing **`Sessão autenticada`**, role `StatusBadge` (`viewer · Somente leitura` in `normal` or `operator · Leitura e controle` in `actuatorActive`), username/role/TTL metadata in `telemetryMeta`, and action buttons **`Trocar usuário / perfil`** (`auth-switch-user-btn`) and **`Sair`** (`auth-logout-btn`).

### 5.2 `ProvenanceBadge` (`src/components/clinical/ProvenanceBadge.tsx`)
Compact bordered capsule with leading indicator geometry distinguishing hardware telemetry from simulated streams:

| Origin | Label | Indicator Shape | Semantic Palette |
|---|---|---|---|
| `'live'` | `Ao vivo` | Circular dot (`rounded-full`) | `status.normal` (emerald) |
| `'cached'` | `Última leitura · HH:mm:ss` | Circular dot (`rounded-full`) | `status.warning` (amber) |
| `'unavailable'` | `Indisponível` | Circular dot (`rounded-full`) | `status.stale` (slate) |
| `'simulated'` | `Simulado` | Square marker (`6x6` sharp) | `surfaceMuted` / `borderStrong` / `textSecondary` |

- **`Simulado` badges** appear consistently on `VitalCard` (SpO2, Heart Rate), the CO2 block inside `EnvironmentCard`, `SpO2TrendChart`, `CO2TrendChart`, and the `Ações/Alertas calculados no App` section of `ActuatorStatusPanel`.

### 5.3 `ActuatorStatusPanel` — Physical ESP32 vs. App-Calculated Actions (`src/components/clinical/ActuatorStatusPanel.tsx`)
- **Primary Upper Bay (`esp32-actuators-section`):** White/surface background framed by `1px` hairlines. Renders **strictly** the 3 physical relays from `Canal 3540202` (`field1` Ar-condicionado, `field2` Umidificador, `field3` Ventilação) with per-row `ProvenanceBadge` and confirmed binary `StatusBadge` (`Ligado` / `Desligado` / `Indisponível`).
- **Embedded Extension Slot (`ac-threshold-control-slot`):** Houses `AcThresholdControlCard` separated by a `1px` divider.
- **Secondary Lower Bay (`app-calculated-actions-section`):** Visually separated by a `2px` stronger divider (`borderStrong` or `status.critical.border`) and recessed `surfaceMuted` background, explicitly titled **"Ações/Alertas calculados no App (não confirmados pelo ESP32)"** with a **`Simulado`** `ProvenanceBadge`, listing local clinical recommendations (`acionar_emergencia`, `aumentar_exaustao`) and nursing/hygiene tickets.

### 5.4 `AcThresholdControlCard` (`src/components/clinical/AcThresholdControlCard.tsx`)
- **Confirmed Device Readout (`ac-threshold-confirmed-readout`):** Recessed `surfaceMuted` summary displaying `Limite atual confirmado no ESP32` (`applied_threshold_c` in `vitalSecondary` tabular-nums), `Faixa recomendada do dispositivo` (`16.0 °C – 32.0 °C`), and raw `Canal 3540202` metadata (`field4`, `field5 (cmd)`, `field6`).
- **Explicit Confirmation Lifecycle Banner (`ac-threshold-lifecycle-banner`):** Pure style-driven surface (`4px` left rail when active) cleanly transitioning across:
  - `idle` (`stale` / neutral `surfaceMuted`): *"Nenhum comando pendente. Limite confirmado no dispositivo: ..."*
  - `sent` (`warning` amber, badge `Aguardando ESP32`): *"Configuração enviada (`<requested> °C` · aguardando confirmação do ESP32)"* with sub-message preserving the last confirmed ESP32 limit (`applied_threshold_c`), command `#id`, and `sent_at` clock.
  - `applied` (`normal` emerald, badge `Aplicado`): *"Configuração aplicada pelo dispositivo (`<applied> °C` às `<HH:mm:ss>`)"*.
  - `rejected` (`critical` crimson solid badge `Rejeitado`): *"Configuração rejeitada pelo dispositivo (limite `<requested> °C` fora da faixa `16.0–32.0 °C`; mantido `<applied> °C`)"*.
- **RBAC & Validation Affordances:**
  - `viewer` role notice (`warning` rail): keeps submit enabled so presenters can trigger and display the live **`403 Forbidden`** error alert (`ac-threshold-error-alert` with solid `403 Forbidden` badge and `"Permissão insuficiente: requer papel operator"`).
  - Non-blocking warnings for out-of-recommended-range (`< 16.0` or `> 32.0 °C`, allowing hardware rejection demos) and out-of-protocol (`< -40.0` or `> 80.0 °C`, allowing backend `422` validation demos).
  - Responsive stepper row (`−` / `TextInput` with `flex: 1, minWidth: 0` / `+` with `flexShrink: 0` and `44px` minimum touch targets) verified zero-clipping down to `390x844` mobile viewports.

---

## 6. Spatial Rhythm & Responsive Layout Architecture

Layouts adapt via `useWindowDimensions()` + `getResponsiveLayout(width)`:

| Tier | Width (`px`) | Target Device | Grid & Chrome |
|---|---|---|---|
| **`compact`** | `< 640` (audited at `390x844`) | Handheld phone | 1-column vertical scroll, `16px` padding, `12px` gap, `RefreshControl`, `minWidth: 0` flex inputs preventing horizontal clipping, stacked charts (`200px`). |
| **`medium`** | `640 – 1023` | Bedside tablet / landscape phone | 2-column vitals/environment grid, `20px` padding, `16px` gap, stacked charts (`220px`). |
| **`expanded`** | `1024 – 1399` | Nursing station laptop | 12-column grid (`maxWidth: 1280`), `24px` padding, `20px` gap, side-by-side 7/5 telemetry & actuator bays, dual charts (`240px`). |
| **`wide`** | `>= 1400` (audited at `1440x900`) | Wall monitor / nursing workstation | 12-column grid (`maxWidth: 1440`), `32px` padding, `24px` gap, side-by-side telemetry (`7`) + actuators/AC control/app actions (`5`) and side-by-side SpO2/CO2 charts (`260px`). |

**Touch targets:** All interactive controls (`Entrar`, `Trocar usuário / perfil`, `−`, `+`, `Aplicar limite do ar-condicionado`, simulator presets, tabs) enforce `minHeight >= 44px` (`48px` on Android).

---

## 7. Sensor-Driven Modes, Motion & Haptics

| Context Trigger | UI Adaptation | Motion / Haptic Feedback |
|---|---|---|
| `lux < 30` | Auto-switch to `nightRest` palette; badge reads `Contexto: Repouso (Baixa Luminosidade)` | Calm `350ms` palette transition (`motion.circadian`) |
| `lux >= 45` | Return to `daylight` palette (hysteresis band `30–44 lux`) | Calm `350ms` transition |
| `lux > 250` while in Night Rest | Show `warning` sleep-disturbance banner | `Haptics.notificationAsync(Warning)` on native |
| `Accelerometer` shake (`>= 2.2g`) / pick-up (`Δ >= 0.35g`) | Acknowledge non-critical climate/hygiene alerts (never silences critical SpO2 `< 90%` or CO2 `> 1000 ppm`) | `Haptics.impactAsync(Medium)` + confirmation state |

---

## 8. Commands & Live Demo Reference

```bash
pnpm start              # Expo Go (Android / iOS)
pnpm web                # React Native Web (http://localhost:8081 + /api-proxy -> HTTPS)
pnpm android            # Android Emulator
pnpm ios                # iOS Simulator
pnpm generate:api       # OpenAPI 3.1 -> src/api/schema.d.ts
pnpm lint               # Expo ESLint
pnpm typecheck          # TypeScript static check
pnpm test               # Unit test suite (jest-expo)
pnpm test:integration   # Live HTTPS/WSS front-to-back integration suite
```

For the complete step-by-step live demo script covering all 4 professor review points (JWT/RBAC `401`/`403`/WSS `1008`, provenance states & ESP32 vs. App separation, unified `thresholds.ts`, and TalkBack AC threshold `sent` → `applied`/`rejected`), see [`README.md`](../README.md).
