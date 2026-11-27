---
name: universal-rn-chart
description: Build interactive telemetry charts in React Native that render identically on Android/iOS and React Native Web.
---
# Universal React Native Charting Standard
1. **Universal Rendering:** Use `react-native-gifted-charts` backed by `react-native-svg` so all line and bar charts render natively on Android/iOS AND in `expo start --web` without browser-only DOM libraries (`echarts`, `recharts`).
2. **Clinical Threshold Overlays:** Every time-series chart must display horizontal reference lines for critical clinical bounds (`SpO2 = 90%` lower critical bound; `CO2 = 1000 ppm` upper air-quality bound).
3. **Pure Logic Separation:** Put sliding-window averaging and threshold evaluation inside `src/domain/` with `jest-expo` unit tests before writing chart components.
4. **Native Touch + Web Hover:** Enable `pointerConfig` tooltips so mobile users can scrub points with `expo-haptics` feedback while web users can hover/click points seamlessly.