# Project Rules: Smart Hospital Ward Room Frontend (Enfermaria Inteligente)

## Workspace & Architecture Boundaries
- **Working Directory:** `marco-4-frontend`. Only create or modify files inside `marco-4-frontend`.
- **Read-Only Backend:** You may READ `../marco-4-comp-ubiqua-main` to inspect FastAPI routers (`src/routers/{health,channels,readings}.py`), Pydantic models (`src/models/{contracts,live}.py`), and domain docs, but NEVER modify files inside `../marco-4-comp-ubiqua-main`.
- **Single Universal Stack:** Expo SDK 58, Expo Router, TypeScript, NativeWind v4 (`nativewind@^4.2.7`), TanStack Query, `react-native-gifted-charts`, `react-native-svg`, `expo-sensors`, and `expo-haptics`.
- **Web + Mobile Parity:** Every screen and chart must run on both Android/iOS (`npx expo start`) and Web (`npx expo start --web`). Never call `window.document` or `localStorage` without `Platform.OS === 'web'` guards.
- **API URL Configuration:** Always read `process.env.EXPO_PUBLIC_API_URL` (defaulting to `http://localhost:8000`)—never hardcode `localhost` inside fetch calls so physical phones on LAN can reach the backend.

## Clinical Domain Rules & Thresholds
- **Monitored Entities:** Private Ward Room `quarto-204`, Patient `paciente-leito-A`.
- **Vital Signs (`LeituraSpO2` & Heart Rate):**
  - Critical SpO2 rule: **30-second sliding-window average < 90%** triggers an urgent **Nursing Emergency Alert** (`painel_enfermagem`).
  - Warning SpO2: `90% – 94%`; Normal: `>= 95%`.
- **Room Climate & Air Quality (`LeituraQualidadeAr`, Temperature, Humidity, Odors):**
  - Critical CO2 rule: **5-minute sliding-window average > 1000 ppm** triggers **AC Exhaust / Humidifier Activation** (`ar_condicionado_quarto`) and a ward hygiene alert.
  - Display operational states of room actuators (Air Conditioner, Humidifier, Nursing Call Panel) and open hygiene/nursing alerts.
- **Stream Quality:** Deduplicate readings by `seq_id` and flag stale telemetry if the latest event timestamp exceeds the event-time watermark tolerance.

## Device Sensor Integration (`expo-sensors`)
- Implement **Bedside Circadian Light & Motion Context** using `LightSensor` (illuminance in `lux`) and `Accelerometer`:
  - When ambient illuminance drops below `30 lux`, automatically switch the UI to low-glare **Night Rest Mode** (`Contexto: Repouso`) to protect patient sleep; if light spikes above `250 lux` during sleep mode, trigger a visual + `expo-haptics` disturbance warning.
  - Use `Accelerometer` to detect bedside device pick-up or nurse shake-to-acknowledge non-critical notifications.
  - On Web (`Platform.OS === 'web'`) or devices lacking a lux sensor, provide a clean interactive Sensor Simulator bar so all states remain testable.

## Mandatory Quality & Deliverable Gates
1. **Frontend Unit Tests (`jest-expo`):** Cover clinical sliding-window evaluators, deduplication, alert cards, and sensor hooks.
2. **Front-to-Back Integration Tests:** Test `src/api/` hooks directly against the live FastAPI server from `../marco-4-comp-ubiqua-main` (`/health`, `/channels`, `/readings`).
3. **Documentation:** Maintain a comprehensive `marco-4-frontend/README.md` with exact commands to run the Backend, Web App, Mobile App, Unit Tests, and Integration Tests.
4. Always run `pnpm typecheck && pnpm test` and fix any failures before finishing a task.