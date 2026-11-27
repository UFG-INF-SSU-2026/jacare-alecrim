---
name: domain-design-system
description: Design the smart hospital ward UI/UX identity, Daylight Clinical & Night Rest color palettes, typography, and responsive layouts from domain requisites into docs/DESIGN_SYSTEM.md and src/theme/.
---
# Hospital Ward Visual Design Workflow
1. **Analyze Clinical Domain:** Design for nurses, physicians, and hospital hygiene staff monitoring a smart private ward room (`quarto-204`, `paciente-leito-A`), where fast anomaly detection and low cognitive load are critical.
2. **Dual Adaptive Themes (Sensor-Driven):**
   - **Daylight Clinical Mode:** Crisp medical slate/white surfaces with high-contrast text and semantic status colors (`Normal` emerald, `Warning` amber, `Critical` crimson).
   - **Night Rest Mode:** Low-glare dark navy/amber surfaces engaged automatically when the bedside ambient light sensor detects low illuminance (`< 30 lux`) during patient sleep.
3. **Typography & Layout:** Enforce `tabular-nums` on all vital signs, timestamps, and chart axes so live updates never jitter. Ensure layouts adapt cleanly from multi-column desktop nursing stations (`expo start --web`) to single-column handheld phones.
4. **Output:** Document the complete specification in `docs/DESIGN_SYSTEM.md` and implement typed theme tokens in `src/theme/`.