# Product Domain: Smart Private Hospital Ward Room (Quarto 204 — Leito A)
- **Target Users:** Nurses, physicians, and hospital hygiene staff monitoring patient vitals and room salubrity in real time[cite: 3].
- **Platform Requirement:** Single universal React Native codebase running on Android/iOS (`expo start`) and Web (`expo start --web`).

---

# Slice 1: Live Vital Signs, Room Climate & Actuator Status Dashboard
- **Backend Endpoints:** `GET /health`, `GET /channels`, `GET /readings` (via `EXPO_PUBLIC_API_URL`)[cite: 2].
- **Vital Signs (`paciente-leito-A`):**
  - Live **SpO2 (%)** card (`Normal >= 95%`, `Warning 90–94%`, `CRITICAL < 90%`)[cite: 3, 4].
  - Live **Heart Rate (bpm)** card[cite: 3].
- **Room Environment (`quarto-204`):**
  - Live **CO2 Level (ppm)** card (`CRITICAL > 1000 ppm`)[cite: 3, 4].
  - Live **Temperature (°C)**, **Relative Humidity (%)**, and **Odor / Gas Index** cards[cite: 3].
- **Actuators & Ward Operations Panel:**
  - Displays live computed status of **Air Conditioning / Exhaust**, **Humidifier**, and **Nursing Emergency Call Panel**, plus active clinical/hygiene alerts[cite: 3, 4].
- **Cross-Platform UX:** Responsive multi-column workstation grid on Web; single-column scrollable layout with pull-to-refresh (`RefreshControl`) on Mobile.

# Slice 2: Sliding-Window Trend Charts & Clinical Event Log
- **Visualizations (`react-native-gifted-charts`):**
  1. **SpO2 Time-Series Chart** showing raw points, the **30-second sliding-window average**, and a dashed crimson critical line at `90%`[cite: 4].
  2. **CO2 Time-Series Chart** showing raw points, the **5-minute sliding-window average**, and a dashed critical line at `1000 ppm`[cite: 4].
- **Event & Quality Stream:**
  - Chronological log of triggered `LeituraSpO2` and `LeituraQualidadeAr` alerts[cite: 4].
  - Displays duplicate `seq_id` packets filtered out and shows a stale-data watermark banner if readings stop arriving[cite: 4].

# Slice 3: Mobile Device Sensor — Bedside Circadian Light & Motion Context
- **Primary Sensor (`LightSensor` from `expo-sensors`):**
  - Reads ambient room light (`lux`) continuously on mobile devices.
  - When `lux < 30`, automatically activates **Night Rest Mode** (low-glare theme) and sets ward context to `"Contexto: Repouso (Baixa Luminosidade)"` to avoid disturbing patient sleep[cite: 3].
  - If ambient light spikes above `250 lux` while Rest Mode is active, displays a light-disturbance banner and triggers `Haptics.notificationAsync()`.
- **Universal Hardware Companion (`Accelerometer`) + Web Simulator:**
  - Uses `Accelerometer` to detect bedside phone pick-up or nurse shake-to-acknowledge non-critical hygiene/climate alerts.
  - On Web (`Platform.OS === 'web'`) or devices without a hardware lux sensor, renders an interactive Lux & Motion Simulator toolbar so all context transitions can be demonstrated in a browser.

# Slice 4: Frontend Unit Tests, Front-to-Back Integration Tests & `README.md`
- **Frontend Unit Tests (`jest-expo`):**
  - Clinical evaluators (`evaluateSpO2Window`, `evaluateCO2Window`, `deduplicateBySeqId`, `classifyLightContext`)[cite: 4].
  - UI components (`VitalCard`, `ActuatorStatusPanel`, `AlertBanner`) and sensor hooks (`useWardLightSensor`) using `@testing-library/react-native`.
- **Front-to-Back Integration Tests (`jest.integration.config.js`):**
  - Boots the real FastAPI backend from `../marco-4-comp-ubiqua-main`[cite: 2] and executes real HTTP requests through `src/api/` hooks against `/health`, `/channels`, and `/readings`[cite: 2], verifying end-to-end payload parsing and error states.
- **Complete `marco-4-frontend/README.md`:**
  - Clear setup and run instructions for the Backend, Web App, Mobile App (including LAN IP configuration for Expo Go), Unit Tests, and Integration Tests. All in brazillian portuguese.