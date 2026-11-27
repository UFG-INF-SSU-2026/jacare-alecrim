# Design System: Enfermaria Inteligente (`quarto-204` / `paciente-leito-A`)

A clinical telemetry interface specification for **Enfermaria Inteligente**, a universal Expo (iOS, Android, Web) application monitoring private hospital ward room **`quarto-204`** and hospitalized patient **`paciente-leito-A`**.

Built for **nurses**, **physicians**, and **hospital hygiene staff** who require rapid anomaly detection, zero numerical jitter during live updates, low cognitive load under 12-hour shifts, and sleep-safe bedside operation.

---

## 1. Visual Direction & Clinical Principles

### Aesthetic Point of View: Precision Clinical Instrument
Inspired by Swiss bedside physiological monitors (Dräger, Nihon Kohden) translated into calm modern typography. Instead of wrapping every metric in identical shadowed SaaS cards, the interface separates **primary telemetry bays** (hairline-framed instrument panels with a 3px semantic status rail that activates *only* on Warning/Critical/Active states) from **grouped operational strips** (actuators, hygiene tickets, and chronological clinical events separated by 1px clinical hairlines).

### Core Design Principles
1. **Color Means Status, Never Decoration:** Neutral surfaces stay quiet (`#F3F5F7` / `#FFFFFF` in Daylight; `#0B121B` / `#131E2B` in Night Rest). High-chroma colors appear exclusively to encode clinical state (`Normal`, `Warning`, `Critical`, `Stale`, or `Actuator Active`) aligned with IEC 60601-1-8 alarm hierarchies.
2. **Zero Horizontal Jitter (`tabular-nums`):** Every live physiological value, environmental reading, sliding-window average, timestamp, `seq_id`, and chart axis enforces fixed-width tabular figures (`fontVariant: ['tabular-nums']` / CSS `font-variant-numeric: tabular-nums`).
3. **Circadian Respect:** Bedside devices automatically shift from **Daylight Clinical Mode** to low-glare **Night Rest Mode** (`Contexto: Repouso`) when ambient illuminance drops below `30 lux`, replacing cool white light with deep nocturnal navy and warm parchment/amber tones that protect patient melatonin cycles.
4. **Honest Telemetry & Watermark Clarity:** Stale or missing sensor readings (including DHT `NaN` values preserved by the backend normalizer or timestamps older than the event-time watermark) are rendered in neutral muted slate (`stale`) — never masked as `Normal` emerald.
5. **Restraint in Motion & Chrome:** No decorative card entrance animations, no ALL-CAPS tracked eyebrows, and no generic gradients. Motion is reserved for calm circadian transitions (`350ms`), direct user actions (`150ms`), and an unacknowledged critical alarm indicator (honoring `prefers-reduced-motion`).

---

## 2. Backend & Clinical Domain Mapping

The UI consumes the FastAPI backend (`docs/openapi.json` — *Jacaré Alecrim*) via `EXPO_PUBLIC_API_URL` and evaluates clinical stream rules in Event Time (`tempoEvento` / `created_at`) after deduplicating by `seq_id` / `entry_id`:

| Domain Group | Backend Channel / Stream | Monitored Signals | Clinical / Operational Rule | Target Role |
|---|---|---|---|---|
| **Patient Vitals (`paciente-leito-A`)** | `LeituraSpO2` & Heart Rate stream | SpO2 (`%`), Heart Rate (`bpm`) | **Normal:** SpO2 `>= 95%`<br>**Warning:** SpO2 `90% – 94%`<br>**Critical:** 30s sliding-window avg `< 90%` → `painel_enfermagem` (`acionar_emergencia`) | Nurses, Physicians |
| **Room Climate (`quarto-204`)** | Channel `3499366` (*Sensores*) & `LeituraQualidadeAr` | CO2 (`ppm`), Temperature (`°C`, `field1`), Humidity (`%`, `field2`), Flammable Gas / Odor (`PPM`, `field3`) | **Normal:** CO2 `<= 1000 ppm`<br>**Warning:** CO2 `850 – 1000 ppm` (pre-threshold advisory)<br>**Critical:** 5m sliding-window avg `> 1000 ppm` → `ar_condicionado_quarto` (`aumentar_exaustao`) + hygiene alert | Hygiene Staff, Nurses |
| **Room Actuators (`quarto-204`)** | Channel `3540202` (*Atuadores*) | Air Conditioner (`field1`), Humidifier (`field2`), Ventilation (`field3`), Nursing Call Panel (`painel_enfermagem`) | Binary operational states: `0 = desligado`, `1 = ligado` (active state uses operational accent, not alarm red unless emergency call panel is active) | Hygiene Staff, Nurses |
| **Bedside Circadian Context** | Mobile `expo-sensors` (`LightSensor`, `Accelerometer`) + Web Simulator | Illuminance (`lux`), Device motion / shake | `< 30 lux` → Auto **Night Rest Mode** (`Contexto: Repouso`)<br>`> 250 lux` while in Night Rest → Sleep disturbance warning + `expo-haptics`<br>Shake / pick-up → Acknowledge non-critical climate/hygiene alerts | Bedside Nurses |

---

## 3. Dual Adaptive Color System

All foreground/background pairings meet **WCAG 2.1 AA (>= 4.5:1)**; primary vital readouts exceed **AAA (>= 12:1)** in both modes.

### 3.1 Daylight Clinical Mode (`mode: 'daylight'`)
Optimized for bright hospital fluorescent lighting (400–600 lux) on nursing station monitors and daytime handheld rounds. Uses cool-neutral surgical mist (`#F3F5F7`) as canvas so elevated white instrument bays stand out cleanly without blurry drop shadows.

| Token | Hex | Role |
|---|---|---|
| `canvas` | `#F3F5F7` | App background / nursing workstation desk surface |
| `surface` | `#FFFFFF` | Primary telemetry bay & grouped list background |
| `surfaceElevated` | `#FFFFFF` | Popovers, floating Web Sensor Simulator bar, emergency banners |
| `surfaceMuted` | `#E9EEF3` | Chart plot well, inactive actuator chip, code/ID pill |
| `border` | `#D8E0E8` | 1px instrument bay hairline |
| `borderStrong` | `#B8C5D2` | Focused input, table header rule, active control outline |
| `textPrimary` | `#0F1C26` | Vital numbers, headings, primary clinical copy (16.9:1 on `#FFFFFF`) |
| `textSecondary` | `#475B6B` | Units, labels, secondary metadata (6.9:1 on `#FFFFFF`) |
| `textMuted` | `#5C6F7E` | Watermark timestamps, axis ticks, inactive captions (5.1:1 on `#FFFFFF`) |
| `accent` | `#0B6E75` | Primary clinical interactive accent (surgical scrub teal; distinct from alarms) |
| `accentSoft` | `#E6F3F4` | Tinted background for active filter/tab or active operational actuator |
| `accentOnSolid` | `#FFFFFF` | Text/icons on solid `accent` surfaces |

### 3.2 Night Rest Mode (`mode: 'nightRest'`)
Engaged automatically when `LightSensor` detects **`< 30 lux`** (with hysteresis back to Daylight at `>= 45 lux` to prevent flicker near doorways, unless overridden manually). Reduces short-wavelength blue emission with deep nocturnal navy surfaces and warm parchment/amber accents so dark-adapted nurses can read vitals without waking `paciente-leito-A`.

| Token | Hex | Role |
|---|---|---|
| `canvas` | `#0B121B` | Low-glare nocturnal navy canvas (avoids OLED pure-black smearing) |
| `surface` | `#131E2B` | Primary telemetry bay & grouped operational surface |
| `surfaceElevated` | `#1A2838` | Overlays, floating simulator bar, sleep-disturbance notice |
| `surfaceMuted` | `#0F1824` | Chart plot well, recessed metadata well, inactive actuator pill |
| `border` | `#233345` | Subtle 1px instrument bay hairline |
| `borderStrong` | `#354B63` | Focused input and active structural dividers |
| `textPrimary` | `#EAE2D3` | Warm parchment-ivory text (12.8:1 on `#131E2B`, low blue glare) |
| `textSecondary` | `#A3B0BD` | Units, labels, secondary clinical descriptions (7.4:1 on `#131E2B`) |
| `textMuted` | `#7E8E9E` | Axis ticks, event timestamps, `seq_id` counters (4.8:1 on `#131E2B`) |
| `accent` | `#E0A458` | Warm bedside amber-ochre interactive/operational accent |
| `accentSoft` | `#282015` | Subtle amber wash for active actuators & selected controls |
| `accentOnSolid` | `#0B121B` | High-contrast ink on solid warm amber controls |

### 3.3 Semantic Alert & Telemetry Status Colors

Every status token defines 5 coordinated roles: `fg` (text/icon), `bg` (subtle tint), `border` (1px hairline / 3px status rail), `solid` (high-priority banner/badge fill), and `onSolid` (text over `solid`).

| Semantic Status | Clinical Meaning | Daylight (`fg` / `bg` / `border` / `solid`) | Night Rest (`fg` / `bg` / `border` / `solid`) |
|---|---|---|---|
| **`normal`** | SpO2 `>= 95%`, CO2 `<= 850 ppm`, fresh stream | `#0E7454` / `#E6F4EF` / `#9AD7C1` / `#0E7454` | `#45C49B` / `#102924` / `#1F5445` / `#16795A` |
| **`warning`** | SpO2 `90–94%`, CO2 `851–1000 ppm`, Night light spike `> 250 lux` | `#9A4A06` / `#FEF4E5` / `#EFC072` / `#A44D04` | `#F2B441` / `#2B200F` / `#6E4E18` / `#C97A10` |
| **`critical`** | SpO2 30s avg `< 90%` (`acionar_emergencia`), CO2 5m avg `> 1000 ppm` (`aumentar_exaustao`) | `#B41E22` / `#FDECEC` / `#F0A3A5` / `#C62828` | `#F87171` / `#2F1418` / `#85252B` / `#C82834` |
| **`stale`** | Telemetry older than watermark, missing/`NaN` reading, disconnected API | `#4E5A68` / `#ECEFF3` / `#C4CDD8` / `#5B6776` | `#94A3B8` / `#19222E` / `#374659` / `#475569` |
| **`actuatorActive`** | Room AC, Humidifier, or Exhaust running (`state === 1`) | `#0B6E75` / `#E6F3F4` / `#93CDD1` / `#0B6E75` | `#E0A458` / `#282015` / `#6B5028` / `#C88B3E` |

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

### 4.1 Font Families
Two clear functional voices — never mix decorative serifs into live clinical panels:
- **Clinical Sans (UI, headings, copy, numerals):** Platform-native precision sans (`SF Pro Text` / `system-ui` on iOS, `Roboto` on Android, `Inter, ui-sans-serif, system-ui, sans-serif` on Web).
- **Telemetry Monospace (IDs, timestamps, event codes):** `ui-monospace` / `SF Mono` on iOS, `monospace` on Android, `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` on Web. Used *only* for machine identifiers (`quarto-204`, `paciente-leito-A`, `seq_id`, `3499366`, `acionar_emergencia`, `HH:mm:ss`).

### 4.2 Mandatory `tabular-nums` Rule
Every numeric telemetry component MUST apply `tabularNumsStyle` (`fontVariant: ['tabular-nums']` in React Native; `font-variant-numeric: tabular-nums` in NativeWind/Web via `.tabular-nums`):
- Primary & secondary vital readouts (`98%`, `74 bpm`, `642 ppm`, `22.4 °C`, `51%`, `18 lx`)
- Sliding-window averages (`Média 30s: 96.4%`, `Média 5m: 710 ppm`)
- Event-time timestamps (`23:51:04`, `há 4s`) and deduplication counts (`seq_id #412`, `3 duplicados`)
- Chart Y-axis ticks, X-axis timestamps, and tooltip readouts

### 4.3 Type Scale & Writing Rules
- **Sentence case everywhere.** Never use tracked-out ALL-CAPS eyebrows (`PATIENT VITALS`). Write plain clinical Portuguese labels (`Saturação de oxigênio`, `Qualidade do ar`, `Atuadores do quarto`).
- **Dynamic Type:** Never set `allowFontScaling={false}` globally. Use `minHeight` and vertical padding so enlarged accessibility fonts reflow gracefully.
- **Line length:** Cap clinical descriptions and event details at `<= 72ch` on wide nursing monitors.

| Style Token | Size / Line Height | Weight | Tracking | Tabular Nums | Usage |
|---|---|---|---|---|---|
| `vitalHero` | `44 / 48` | `700` | `-1.0` | **Required** | Primary SpO2 (`%`) & CO2 (`ppm`) live figures |
| `vitalPrimary` | `32 / 36` | `700` | `-0.6` | **Required** | Heart Rate (`bpm`), Temperature (`°C`), Humidity (`%`) |
| `vitalSecondary` | `20 / 26` | `600` | `-0.2` | **Required** | Sliding-window averages, Odor/Gas index, Lux reading |
| `screenTitle` | `22 / 28` | `600` | `-0.3` | Optional | Station header title (`Quarto 204`) |
| `sectionTitle` | `17 / 24` | `600` | `-0.2` | Optional | Major bay titles (`Sinais vitais`, `Ambiente e salubridade`) |
| `cardTitle` | `15 / 20` | `600` | `0` | Optional | Metric labels (`SpO2`, `Frequência cardíaca`, `Ar-condicionado`) |
| `body` | `15 / 22` | `400` | `0` | Optional | Alert descriptions, clinical instructions, empty/error guidance |
| `bodySmall` | `13 / 18` | `400` | `0` | Optional | Secondary actuator status, sliding-window rule notes |
| `label` | `13 / 18` | `600` | `0` | Optional | Status pills, segmented control items, CTA buttons |
| `caption` | `12 / 16` | `500` | `0` | **Required** | Watermark age, units, secondary stats |
| `telemetryMeta` | `12 / 16` | `500` (Mono) | `0` | **Required** | `quarto-204`, `paciente-leito-A`, `seq_id`, timestamps |
| `chartAxis` | `11 / 14` | `500` | `0` | **Required** | Chart X/Y axis ticks and threshold callouts |
| `eventCode` | `12 / 16` | `600` (Mono) | `0` | **Required** | `acionar_emergencia`, `aumentar_exaustao`, channel IDs |

---

## 5. Spatial Rhythm, Surfaces & Elevation

### 5.1 Spacing (4-Point Grid)
Use `gap` over ad-hoc margins:
- `xxs: 2` — Hairline nudges and tight unit-to-value pairing
- `xs: 4` — Badge internal padding, label-to-value gap
- `sm: 8` — Related telemetry metadata row gaps
- `smd: 12` — Compact mobile bay padding & inner row spacing
- `md: 16` — Default screen edge padding (mobile) and bay internal padding
- `lg: 24` — Desktop workstation gutters and section rhythm
- `xl: 32` — Major workstation band separation
- `xxl: 48` — Empty-state vertical breathing room

**Touch targets:** All interactive controls (alert acknowledgment buttons, simulator presets, tab items, refresh controls) enforce a minimum `44px` height on iOS/Web and `48px` on Android.

### 5.2 Deliberate Corner Radius Hierarchy
Pair every non-pill radius with `borderCurve: 'continuous'`:
- `xs: 4` — Inline status rail endcaps, code/identifier tags
- `sm: 6` — Compact status pills, actuator state badges, segmented options
- `md: 10` — Telemetry instrument bays, chart containers, buttons
- `lg: 14` — Critical alert banners, floating Web Sensor Simulator toolbar, sheets
- `pill: 9999` — Live connection dots, circadian mode indicator capsules

### 5.3 Elevation & Borders
- **Flat Instrument Bays (`elevation: none`):** Separated by crisp `1px` `border` hairlines against `canvas`, keeping nursing monitors optically calm.
- **Status Rail:** When a vital bay enters `warning` or `critical`, render a `3px` left accent border (`status[level].solid`) plus subtle `status[level].bg` header tint — never strobe the entire screen.
- **Raised Surfaces (`shadows.raised` / `shadows.overlay`):** Used strictly for sticky critical emergency banners, floating Web Lux & Motion Simulator toolbar, and tooltips.

---

## 6. Responsive Layout Architecture (Desktop Station → Handheld Phone)

Layouts adapt using `useWindowDimensions()` + `getResponsiveLayout(width)` so the exact same screens scale seamlessly from multi-monitor hospital nursing stations (`expo start --web`) to bedside phones (`expo start`).

| Tier | Width (`px`) | Target Device | Grid & Chrome |
|---|---|---|---|
| **`compact`** | `< 640` | Handheld phone (nurse pocket / bedside) | 1-column vertical scroll, `16px` screen padding, `12px` gap, pull-to-refresh (`RefreshControl`), compact sticky room header, tabbed/stacked charts (`200px` height), bottom tab inset. |
| **`medium`** | `640 – 1023` | Bedside tablet / landscape phone | 2-column telemetry grid (Patient Vitals left, Room Climate right), `20px` padding, `16px` gap, full-width stacked charts (`220px` height), 2-column actuator strip. |
| **`expanded`** | `1024 – 1399` | Nursing station laptop (`expo start --web`) | 12-column grid (`maxWidth: 1280`), `24px` padding, `20px` gap, top persistent station rail + inline Sensor Simulator bar, 2-up telemetry bays (`6 + 6`), side-by-side 30s SpO2 & 5m CO2 charts (`240px` height), 2-up Actuators (`5 cols`) + Event Feed (`7 cols`). |
| **`wide`** | `>= 1400` | Wall monitor / dual-screen nursing station | 12-column grid (`maxWidth: 1440`), `32px` padding, `24px` gap, 3-column upper band (Patient Vitals `4` | Room Climate `4` | Actuators & Tickets `4`) and 2-column lower band (Dual Charts `7` | Chronological Clinical Event Feed `5`, `260px` chart height). |

### Structural Wireframes

#### Desktop Nursing Station (`expanded` / `wide` — `expo start --web`)
```text
+------------------------------------------------------------------------------------+
| Quarto 204 | paciente-leito-A    [Normal]  Watermark: 23:51:04 (2s)  [Dia | 320lx] |
+------------------------------------------------------------------------------------+
| [!] Emergency Banner (renders ONLY on SpO2 30s avg < 90% or CO2 5m avg > 1000 ppm) |
+-----------------------------------+------------------------------------------------+
| Sinais vitais (paciente-leito-A)  | Ambiente e salubridade (quarto-204)            |
| +---------------+---------------+ | +---------------+---------------+------------+ |
| | SpO2      98% | FC     72 bpm | | | CO2   640 ppm | Temp   22.4°C | Umid  51%  | |
| | Média 30s 97% | Normal        | | | Média 5m 665  | Gás     12ppm | Normal     | |
| +---------------+---------------+ | +---------------+---------------+------------+ |
+-----------------------------------+------------------------------------------------+
| Tendência SpO2 (Janela 30s)       | Tendência CO2 (Janela 5m)                      |
| 100% ───●───●──                   | 1200 --- --- --- Limite 1000 ppm               |
|  90% --- --- --- Limite 90%       |  700 ───●───●──                                |
+-----------------------------------+------------------------------------------------+
| Atuadores e chamados              | Registro clínico e integridade do fluxo        |
| • Ar-condicionado     [Ligado]    | 23:50:12  LeituraQualidadeAr  aumentar_exaustao|
| • Umidificador        [Desligado] | 23:48:00  LeituraSpO2         Normalizado 96%  |
| • Ventilação          [Ligado]    | Integridade: 0 duplicados (seq_id) · Ao vivo   |
| • Painel enfermagem   [Em espera] |                                                |
+-----------------------------------+------------------------------------------------+
| [Web Sensor Simulator] Lux: [ 12 lx Repouso ] [ 320 lx Dia ] [ 310 lx Pico ] [Shake]|
+------------------------------------------------------------------------------------+
```

#### Handheld Phone (`compact` — `expo start` on iOS/Android)
```text
+-----------------------------------+
| Quarto 204 · paciente-leito-A     |
| [Normal] · 23:51:04 · 14 lx Repouso|
+-----------------------------------+
| [!] Emergency / Sleep Alert (if)  |
+-----------------------------------+
| Sinais vitais                     |
| SpO2          98%   Média 30s 97% |
| Freq. cardíaca      72 bpm        |
+-----------------------------------+
| Ambiente do quarto                |
| CO2          640 ppm  Média 5m 665|
| Temp 22.4°C · Umid 51% · Gás 12ppm|
+-----------------------------------+
| Tendências  [ SpO2 30s | CO2 5m ] |
| [ Interactive Chart - 200px ]     |
+-----------------------------------+
| Atuadores                         |
| Ar-condicionado          [Ligado] |
| Umidificador          [Desligado] |
| Ventilação               [Ligado] |
| Painel enfermagem     [Em espera] |
+-----------------------------------+
| Eventos clínicos & seq_id         |
| ...                               |
+-----------------------------------+
```

---

## 7. Sensor-Driven Modes, Motion & Haptics

| Context Trigger | UI Adaptation | Motion / Haptic Feedback |
|---|---|---|
| `lux < 30` (hardware `LightSensor` or simulator) | Auto-switch to `nightRest` palette; status badge reads `Contexto: Repouso` | Calm `350ms` palette transition (`motion.circadian`) |
| `lux >= 45` (exiting sleep) | Return to `daylight` palette (hysteresis prevents flickering between 30–44 lux) | Calm `350ms` transition |
| `lux > 250` while Night Rest is active | Show `warning` sleep-disturbance banner (`Luminosidade elevada durante repouso`) | `Haptics.notificationAsync(Warning)` on native; visual pulse on web |
| `Accelerometer` shake / bedside pick-up | Acknowledge non-critical climate/hygiene notifications (never silences critical SpO2 `< 90%`) | `Haptics.impactAsync(Medium)` + `150ms` row confirmation |
| Critical SpO2 `< 90%` (30s avg) | Sticky top `critical` banner + `painel_enfermagem` active badge | `Haptics.notificationAsync(Error)` + controlled `1400ms` indicator pulse (disabled when Reduce Motion is enabled) |

---

## 8. Implementation Architecture (`src/theme/`)

All visual tokens live in `src/theme/` as the single source of truth, mirrored into `src/global.css` and `tailwind.config.js` for NativeWind v4 utility parity:

- `src/theme/colors.ts` — Daylight Clinical & Night Rest palettes, semantic status colors, chart series palette, and lux/threshold classification helpers.
- `src/theme/typography.ts` — Platform font families, `tabularNumsStyle`, and named clinical text styles.
- `src/theme/spacing.ts` — 4pt spacing scale, touch target minimums, and platform safe insets.
- `src/theme/radius.ts` — Continuous corner radius hierarchy.
- `src/theme/shadows.ts` — `boxShadow` elevation tokens per mode.
- `src/theme/motion.ts` — Clinical durations and reduced-motion utilities.
- `src/theme/layout.ts` — Breakpoints, viewport tier detection, and responsive workstation/mobile grid metrics.
- `src/theme/context.tsx` — `ClinicalThemeProvider` and `useClinicalTheme()` hook managing circadian mode, sensor illuminance state, and manual override.
- `src/theme/index.ts` — Unified barrel export (`import { ... } from '@/theme'`).
