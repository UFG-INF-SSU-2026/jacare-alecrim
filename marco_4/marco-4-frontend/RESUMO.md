# Resumo Técnico — Frontend Universal da Enfermaria Inteligente (`marco-4-frontend`)

Este documento apresenta uma visão completa da arquitetura, das tecnologias escolhidas, das estratégias de implementação de cada especificação (Slices 1 a 4) e do funcionamento detalhado da conexão e integração ponta a ponta entre o frontend universal (**Expo / React Native**) e o backend local (**FastAPI / ThingSpeak**).

---

## 1. Visão Geral do Sistema

O **Enfermaria Inteligente** é uma aplicação universal (Android, iOS e Web a partir de uma única base de código) desenvolvida para monitoramento clínico e ambiental em tempo real do **Quarto Privativo 204 — Leito A**:

- **Entidades monitoradas:** quarto hospitalar `quarto-204` e paciente internado `paciente-leito-A`.
- **Perfis de uso:** equipe de enfermagem, médicos e equipe de higiene hospitalar.
- **Fronteira arquitetural:** o frontend vive isolado em `marco-4-frontend` e consome, em modo **somente leitura**, o backend FastAPI no diretório irmão `../marco-4-comp-ubiqua-main` (sem modificar nenhum arquivo do backend).

---

## 2. Stack Tecnológica e Estratégias de Engenharia

| Camada | Tecnologia / Biblioteca | Papel e Justificativa Técnica |
| --- | --- | --- |
| **Framework Universal** | **Expo SDK 58** + **React 19.3** + **React Native 0.88** + **React Native Web 0.21** | Base única multiplataforma com paridade visual e funcional entre Android, iOS (`expo start`) e navegador (`expo start --web`), com `reactCompiler` e `typedRoutes` habilitados em `app.json`. |
| **Navegação** | **Expo Router** (`expo-router/native-tabs` e `expo-router/ui`) | Roteamento baseado em arquivos em `src/app/` com adaptação por plataforma: abas nativas (`NativeTabs`) no mobile (`app-tabs.tsx`) e barra superior de estação clínica na Web (`app-tabs.web.tsx`). |
| **Linguagem & Tipagem** | **TypeScript 6** (`tsc --noEmit`) | Tipagem estrita de ponta a ponta — do contrato OpenAPI aos avaliadores clínicos e componentes UI. |
| **Estilização & Design System** | **NativeWind v4** (`nativewind@^4.2.7`) + **Tailwind CSS 3** + Tokens Semânticos (`src/theme/`) | Utilitários responsivos combinados a tokens explícitos de cor, tipografia tabular (`tabular-nums`), raios contínuos e sombras adaptativas para os modos **Daylight Clinical** e **Night Rest**. |
| **Estado Servidor & HTTP** | **TanStack Query v5** + **`openapi-fetch`** + **`openapi-typescript`** | Cache, polling periódico, cancelamento via `AbortSignal` e cliente HTTP 100% tipado gerado a partir do schema OpenAPI 3.1 (`docs/openapi.json` → `src/api/schema.d.ts`). |
| **Gráficos Universais** | **`react-native-gifted-charts`** + **`react-native-svg`** | Renderização vetorial idêntica em iOS, Android e Web, com dimensionamento responsivo via `onLayout`, múltiplas séries (bruta + média móvel) e linhas de limiar tracejadas. |
| **Sensores & Háptica** | **`expo-sensors`** (`LightSensor`, `Accelerometer`) + **`expo-haptics`** | Adaptação automática à luminosidade do quarto (contexto circadiano), detecção de manuseio/agitação à beira do leito e feedback tátil em eventos relevantes. |
| **Testes & Qualidade** | **Jest 30** + **`jest-expo`** + **`@testing-library/react-native`** + **`start-server-and-test`** | Suíte unitária isolada (`pnpm test`) e suíte de integração real contra o servidor FastAPI ao vivo sem mocks (`pnpm test:integration`). |

### Estratégias Transversais Adotadas

1. **Paridade Web + Mobile sem APIs inseguras:** nenhum módulo acessa `window.document` ou `localStorage` sem guarda de plataforma (`Platform.OS === 'web'`). Recursos exclusivamente nativos (`RefreshControl`, `Haptics`, `LightSensor`) degradam de forma controlada na Web, onde entram controles equivalentes (ex.: barra simuladora de sensores e proxy de desenvolvimento).
2. **Separação estrita entre Domínio Puro e UI:** toda lógica clínica (janelas deslizantes, deduplicação, classificação de faixas, cálculo de atuadores e *watermark*) reside em funções puras em `src/domain/`, facilitando testes determinísticos e reutilização entre telas.
3. **Honestidade de Telemetria:** leituras ausentes, defasadas ou valores `"nan"` preservados pelo backend (típicos de falhas transitórias em sensores DHT) são modelados explicitamente como estado `stale` — nunca mascarados como `normal` nem preenchidos com zeros sintéticos.

---

## 3. Arquitetura do Frontend e Fluxo de Dados

```mermaid
flowchart LR
    HW["Sensores / Atuadores ESP32"] --> TS["ThingSpeak (Canais 3499366 / 3540202)"]
    TS --> API["FastAPI Backend (../marco-4-comp-ubiqua-main)"]

    API -->|"Mobile/LAN: HTTP direto"| CLIENT["src/api/client.ts (openapi-fetch)"]
    API -->|"Web __DEV__: Metro /api-proxy"| CLIENT

    CLIENT --> NORM["src/api/types.ts (Normalizadores)"]
    NORM --> HOOKS["src/api/hooks/* (TanStack Query)"]
    HOOKS --> ORCH["src/api/queries.ts (useWardTelemetry)"]

    ORCH --> DOM["src/domain/* (Janelas 30s/5m, Deduplicação, Watermark, Atuadores)"]
    DOM --> UI["Telas: src/app/index.tsx e src/app/explore.tsx"]

    SENS["expo-sensors (LightSensor + Accelerometer) ou Simulador Web"] --> CS["src/hooks/useWardContextSensor.ts"]
    CS --> THEME["src/theme/WardThemeProvider.tsx (Daylight / Night Rest)"]
    THEME --> UI
    CS --> UI
```

### Organização por Camadas

- **`src/app/` (Rotas Expo Router):**
  - `_layout.tsx`: raiz da aplicação, instanciando `QueryClientProvider`, `WardThemeProvider`, ponte de tema do Expo Router (`NavigationThemeBridge`) e `AppTabs`.
  - `index.tsx` (*Painel Clínico*): visão principal do `quarto-204` / `paciente-leito-A` com status global, banner de conectividade, contexto circadiano, sinais vitais, clima/qualidade do ar, atuadores, gráficos de tendência e log de eventos.
  - `explore.tsx` (*Tendências*): visualização dedicada às séries temporais de SpO₂ (30s) e CO₂ (5 min) e ao registro cronológico de eventos clínicos.
- **`src/api/` (Integração e Normalização):** cliente HTTP, tipos gerados do OpenAPI, normalizadores defensivos, hooks de query e agregador `useWardTelemetry`.
- **`src/domain/` (Regras Clínicas e Qualidade de Fluxo):** avaliadores de sinais vitais (`vitalsEvaluator.ts`), ambiente e atuadores (`environmentEvaluator.ts`), janelas deslizantes em tempo de evento (`slidingWindow.ts`), deduplicação e *watermark* (`streamQuality.ts`), séries de gráficos (`trendSeries.ts`) e snapshot consolidado (`clinicalTelemetry.ts`).
- **`src/hooks/` (Hardware & Contexto):** `useWardContextSensor.ts`, responsável pela assinatura dos sensores nativos, cálculo de força-g, debounce/cooldown de gestos e camada de simulação.
- **`src/theme/` (Identidade Visual & Layout):** paletas `Daylight Clinical` e `Night Rest`, `WardThemeProvider`, tipografia tabular e `useResponsiveLayout` (breakpoints `compact`, `medium`, `expanded`, `wide`).
- **`src/components/` (Interface Modular):**
  - `clinical/`: `VitalCard`, `EnvironmentCard`, `ActuatorStatusPanel`, `BackendStatusBanner`, `WardContextBanner`, `StatusBadge`.
  - `charts/`: `SpO2TrendChart`, `CO2TrendChart`, `TelemetryChartFrame`, `ClinicalEventLog`.

---

## 4. Como Cada Especificação Foi Abordada

### 4.1 Design System Clínico (`docs/DESIGN_SYSTEM.md` e `src/theme/`)

- **Estética "Precision Clinical Instrument":** inspirada em monitores multiparamétricos de cabeceira, evitando excessos decorativos. Superfícies permanecem neutras e cores de alta saturação representam exclusivamente estados semânticos alinhados à hierarquia clínica (`normal`, `warning`, `critical`, `stale`, `actuatorActive`).
- **Zero tremor numérico (`tabular-nums`):** todos os valores de SpO₂, bpm, CO₂, temperatura, umidade, lux, força-g, `seq_id` e horários usam algarismos tabulares de largura fixa.
- **Paleta dupla com contraste WCAG AA/AAA:**
  - **Daylight Clinical (`mode: 'daylight'`):** canvas `#F3F5F7`, superfícies `#FFFFFF`, acento clínico teal `#0B6E75` para ambientes hospitalares iluminados.
  - **Night Rest (`mode: 'nightRest'`):** superfícies azul-noturno profundo (`#0B121B` / `#131E2B`) com tons quentes de baixo brilho para proteger o ciclo circadiano de `paciente-leito-A`.
- **Responsividade multiplataforma:** grade multi-coluna em telas médias/amplas (Web/tablets) e coluna única rolável com *pull-to-refresh* (`RefreshControl`) no mobile.

### 4.2 Slice 1 — Sinais Vitais, Ambiente do Quarto e Atuadores

- **Sinais Vitais (`paciente-leito-A` — `src/domain/vitalsEvaluator.ts`):**
  - **SpO₂ (%):** `≥ 95%` Normal, `90% – 94.99%` Atenção, `< 90%` Crítico. Média móvel de 30s `< 90%` dispara comando `acionar_emergencia` no `painel_enfermagem`.
  - **Frequência Cardíaca (bpm):** `60 – 100 bpm` Normal, `50 – 59` ou `101 – 120 bpm` Atenção, `< 50` ou `> 120 bpm` Crítico.
- **Clima e Qualidade do Ar (`quarto-204` — `src/domain/environmentEvaluator.ts`):**
  - **CO₂ (ppm):** `≤ 800 ppm` Normal, `801 – 1000 ppm` Atenção, `> 1000 ppm` Crítico. Média móvel de 5 minutos `> 1000 ppm` dispara `aumentar_exaustao` em `ar_condicionado_quarto` e alerta de higiene/salubridade.
  - **Temperatura (`field1`, °C):** Normal `20 – 24 °C`, Atenção `18 – 27 °C`, ativação de climatização acima de `24 °C`.
  - **Umidade (`field2`, %):** Normal `40 – 60%`, ativação do umidificador abaixo de `40%`.
  - **Gás Inflamável / Odor (`field3`, PPM):** Normal `≤ 200 PPM`, Atenção `201 – 400 PPM`, Crítico `> 400 PPM`.
- **Atuadores Unificados (`ActuatorStatusPanel`):** combina a telemetria binária real vinda do canal `3540202` (`0 = desligado`, `1 = ligado`) com as regras clínicas locais, diferenciando a origem do acionamento (`rule`, `telemetry`, `rule+telemetry`, `standby` ou `stale`) para Ar-condicionado/Exaustão, Umidificador, Ventilação e Painel de Enfermagem.
- **Modo de Demonstração Clínica:** o botão **`Simular anomalia`** no cabeçalho permite alternar entre o fluxo `baseline` e um cenário `anomaly` para demonstrar, de forma reproduzível, o disparo das regras críticas de SpO₂ e CO₂ e o acionamento dos atuadores.

### 4.3 Slice 2 — Janelas Deslizantes em Tempo de Evento, Gráficos e Qualidade de Fluxo

- **Processamento em Tempo de Evento (`src/domain/slidingWindow.ts` e `streamQuality.ts`):**
  - **Deduplicação (`deduplicateBySeqId`):** descarta pacotes repetidos usando `seq_id` (com fallback para `entry_id`), preservando a ordem da primeira chegada e contabilizando quantos duplicados foram filtrados.
  - **Ordenação Temporal e Chegadas Fora de Ordem:** extrai `tempoEvento` / `created_at` / `timestamp`, contabiliza pacotes *out-of-order* (`countOutOfOrderArrivals`) e ordena estritamente por *Event Time* antes de calcular as médias.
  - **Algoritmo de Dois Ponteiros (`[t_i - windowMs, t_i]`):** calcula a média móvel para cada ponto somando diretamente o intervalo `[left, right]` (evitando deriva de ponto flutuante por subtrações acumuladas). A classificação é feita sobre a média **não arredondada** para que bordas clínicas como `89.99%` (SpO₂) e `1000.01 ppm` (CO₂) sejam sempre tratadas como críticas.
  - **Watermark de Atualidade (`checkWatermarkFreshness` / `evaluateWatermarkStaleness`):** compara o timestamp mais recente do fluxo com o relógio atual contra a tolerância configurada; se ultrapassada, exibe banner de telemetria defasada (*stale*).
- **Gráficos Universais (`SpO2TrendChart` e `CO2TrendChart`):**
  - Construídos sobre `LineChart` (`react-native-gifted-charts` + `react-native-svg`) dentro do componente `TelemetryChartFrame`.
  - Plota simultaneamente a **série bruta** e a **média móvel** (30s para SpO₂ em `80–100%`; 5 min para CO₂), com **linha de referência tracejada vermelha** nos limiares críticos (`90%` e `1000 ppm`), largura adaptada dinamicamente via `onLayout` e feedback tátil (`Haptics.selectionAsync`) ao inspecionar pontos no mobile.
- **Registro de Eventos Clínicos (`ClinicalEventLog`):** exibe o histórico cronológico dos alertas `LeituraSpO2` e `LeituraQualidadeAr` juntamente com indicadores de qualidade do fluxo (total avaliado, pacotes `seq_id` duplicados descartados, campos `NaN` preservados e status do *watermark*).

### 4.4 Slice 3 — Contexto Circadiano e Movimento (`expo-sensors` + `expo-haptics`)

- **Luminosidade Ambiente (`LightSensor` + `WardThemeProvider`):**
  - Lê iluminância em `lux` continuamente (intervalo padrão `500 ms`) no mobile.
  - **Regra com histerese (`classifyLightContext` / `resolveThemeModeFromLux`):**
    - `< 30 lux` → ativa automaticamente **Night Rest Mode** (`PATIENT_REST_SLEEP` — `"Contexto: Repouso"`).
    - `30 – 44 lux` → zona de histerese que mantém o modo atual, evitando piscadas próximas a portas ou corredores.
    - `≥ 45 lux` → retorna ao **Daylight Clinical Mode** (`ACTIVE_CARE` — `"Monitoramento Ativo"`).
  - **Detecção de Distúrbio do Sono:** se a luminosidade saltar acima de `250 lux` enquanto o modo repouso estiver ativo, exibe banner de alerta de distúrbio luminoso e dispara `Haptics.notificationAsync`.
- **Movimento e Gestos (`Accelerometer`):**
  - Assina o acelerômetro a `150 ms` e calcula a magnitude em força-g ($\sqrt{x^2 + y^2 + z^2}$).
  - **Retirada da cabeceira (`pickedUp`):** desvio `|g - 1.0| ≥ 0.35g`.
  - **Agitar para reconhecer (*shake-to-acknowledge*, `shaken`):** magnitude `≥ 2.2g` com *cooldown* de `1000 ms`, disparando callback de reconhecimento para avisos não críticos sem jamais silenciar alarmes críticos de SpO₂ ou CO₂.
- **Simulador Interativo Universal (`WardContextBanner`):** quando executado na Web (`Platform.OS === 'web'`) ou em aparelhos sem `LightSensor` físico (ex.: iOS ou emuladores), exibe automaticamente a barra interativa com presets (`15 lx · Repouso`, `38 lx · Histerese`, `320 lx · Diurno`, `300 lx · Pico >250`), slider contínuo `0–500 lx` (Web) e botões `Agitar (Shake)`, `Ergueu` e `Limpar`.

### 4.5 Slice 4 — Qualidade, Testes e Documentação

- **Testes Unitários do Frontend (`jest-expo`, `pnpm test`):** 11 suítes e 130 testes cobrindo avaliadores clínicos, janelas deslizantes, deduplicação, cliente HTTP, hooks de API, tema circadiano, `useWardContextSensor`, componentes clínicos, gráficos e renderização completa do `WardDashboardScreen`.
- **Testes de Integração Front-to-Back (`pnpm test:integration`):** executam chamadas HTTP reais sem mocks contra o servidor FastAPI real.
- **Documentação Completa:** [README.md](file:///c:/Users/victo/Documents/Codes/comp-ubiqua/marco-4-frontend/README.md) em português com instruções passo a passo para Backend, Web, Mobile (LAN IP + sensores) e as três suítes de testes.

---

## 5. Como a Conexão e a Integração Front-to-Back Funcionam

### 5.1 Contrato Tipado via OpenAPI 3.1

O contrato HTTP do backend é exportado para `docs/openapi.json` e convertido em definições TypeScript estritas via `pnpm generate:api` (`openapi-typescript docs/openapi.json -o src/api/schema.d.ts`). O módulo `src/api/client.ts` instancia o cliente `openapi-fetch` parametrizado com `paths` desse schema, garantindo que caminhos, parâmetros de rota/query e tipos de resposta sejam validados em tempo de compilação.

### 5.2 Mapeamento de Endpoints e Canais

| Endpoint do Backend | Hook / Fetcher no Frontend | Função no App |
| --- | --- | --- |
| `GET /health` | `fetchHealthStatus` / `useHealthStatus` | Verifica disponibilidade do FastAPI (`{"status": "ok"}`) a cada 30s (base para habilitar demais consultas). |
| `GET /api/v1/channels` | `fetchChannels` / `useChannels` | Carrega metadados dos canais `3499366` (*Sensores*) e `3540202` (*Atuadores*), com `staleTime` de 5 minutos. |
| `GET /api/v1/channels/{channel_id}/readings` | `fetchChannelReadings` / `useLatestReadings` | Busca histórico paginado (`limit`, `start`, `end`, `field`) a cada 15s para alimentar métricas, séries temporais e estados de atuadores. |
| `GET /api/v1/channels/{channel_id}/latest` | `fetchLatestChannelReading` / `useLatestChannelReading` | Consulta a última leitura persistida de um canal específico. |
| `WS /api/v1/ws/readings` | *(Endpoint em tempo real do backend)* | Disponível no FastAPI para streaming MQTT/WebSocket quando as credenciais MQTT estão configuradas no backend. |

**Mapeamento dos canais ThingSpeak (read-only no backend):**
- **Canal `3499366` (*Sensores*):** `field1` = Temperatura (`°C`), `field2` = Umidade (`%`), `field3` = Gás inflamável / Odor (`PPM`).
- **Canal `3540202` (*Atuadores*):** `field1` = Ar-condicionado (`0`/`1`), `field2` = Umidificador (`0`/`1`), `field3` = Ventilação (`0`/`1`).

### 5.3 Resolução de URL (`EXPO_PUBLIC_API_URL`) e Proxy CORS no Metro

- **Configuração dinâmica (`getApiBaseUrl`):** lê sempre `process.env.EXPO_PUBLIC_API_URL` (com fallback para `http://localhost:8000`) e remove barras finais — nenhum endpoint usa `localhost` hardcoded, permitindo que celulares na rede Wi-Fi acessem `http://<IP_DA_LAN>:8000`.
- **Contorno limpo de CORS na Web (`metro.config.js` + `getRequestBaseUrl`):** como o backend FastAPI é *read-only* e não inclui middleware CORS para origens externas, em desenvolvimento Web (`Platform.OS === 'web' && __DEV__`), quando a origem da API difere de `window.location.origin`:
  1. `getRequestBaseUrl()` redireciona automaticamente as chamadas para `${window.location.origin}/api-proxy`.
  2. O middleware `createBackendProxyMiddleware` injetado em `metro.config.js` intercepta `/api-proxy/*`, encaminha a requisição via `node:http`/`node:https` para `EXPO_PUBLIC_API_URL` e devolve a resposta com cabeçalho `Access-Control-Allow-Origin` adequado.
  3. Em dispositivos nativos (Android/iOS) e nos testes de integração Jest, as requisições vão **diretamente** para `EXPO_PUBLIC_API_URL`.

### 5.4 Normalização Defensiva, Estados de Conexão e Tratamento de Erros

- **Normalizadores (`src/api/types.ts`):** `normalizeHealthResponse`, `normalizeChannelsResponse`, `normalizeReading` e `normalizeReadingsResponse` validam a estrutura recebida em runtime antes de entregá-la ao domínio. `parseFiniteFieldNumber` e `isNanFieldValue` tratam strings numéricas e preservam a semântica de `"nan"` vinda do sensor DHT.
- **Erros Tipados (`ApiError`):** qualquer resposta HTTP não-2xx (como `404` para canal desconhecido, `422` para `limit`/`field`/datas ISO inválidas, ou `502`/`503`/`504` em falhas do ThingSpeak) é encapsulada em `ApiError` com `status` e `details`.
- **Orquestração e Resiliência (`src/api/queries.ts` — `useWardTelemetry`):**
  - Executa `useHealthStatus` primeiro e condiciona `useChannels` e `useLatestReadings` a `enabled: isHealthOk`.
  - Classifica a conectividade em quatro estados claros exibidos no `BackendStatusBanner`:
    - `checking`: aguardando resposta inicial de `/health`.
    - `online`: `/health`, `/channels` e `/readings` operando normalmente com dados reais (`source: 'live-api'`).
    - `degraded`: FastAPI acessível, mas leituras históricas indisponíveis (ex.: sem Read API Keys do ThingSpeak no `.env` do backend) — mantém o painel funcional com linha de base clínica e aviso explícito.
    - `offline`: backend inacessível em `EXPO_PUBLIC_API_URL` — exibe orientação de reconexão e telemetria base sem quebrar a interface.

### 5.5 Como Funcionam os Testes de Integração Reais (`pnpm test:integration`)

Para testar a comunicação real sem nenhum mock HTTP dentro do ecossistema `jest-expo`, foram combinadas quatro peças:

1. **Inicializador Cross-Platform (`scripts/start-backend.js`):** verifica se `http://127.0.0.1:8000/health` já está saudável (reutilizando o servidor existente sem derrubá-lo); caso contrário, localiza `uv` ou `.venv/Scripts/uvicorn.exe` (`.venv/bin/uvicorn` no POSIX) em `BACKEND_DIR` e sobe `uvicorn main:app --app-dir src --host 127.0.0.1 --port 8000 --workers 1`.
2. **Orquestração de Ciclo de Vida (`start-server-and-test`):** o script `pnpm test:integration` inicia `start:backend`, aguarda `http-get://127.0.0.1:8000/health` retornar `200`, dispara `pnpm test:integration:jest` (`--runInBand`) e encerra o processo automaticamente ao término.
3. **Restauração da Fetch API Nativa (`jest.integration.environment.js` + `jest.integration.setup.js`):** o preset `jest-expo` substitui `fetch` globalmente por um mock; o ambiente customizado `IntegrationTestEnvironment` captura `fetch`, `Request`, `Response`, `Headers`, `AbortController` e `AbortSignal` reais do Node.js e os restaura antes dos testes, garantindo tráfego TCP/HTTP genuíno.
4. **Cobertura de Contrato e Fluxo (`__tests__/integration/`):**
   - `backendContract.integration.test.ts`: valida `GET /health`, `GET /api/v1/channels`, `GET /api/v1/channels/{id}/readings` (incluindo projeção por `field`), `GET /api/v1/channels/{id}/latest`, contratos de erro reais (`404` e `422` via `ApiError`), hooks TanStack Query e integração dos payloads reais com `evaluateEnvironment`, `evaluateRoomActuators` e `buildWardDashboardSnapshot`.
   - `liveApi.integration.test.tsx`: valida a hidratação completa de `useWardTelemetry` e a renderização ponta a ponta do `WardDashboardScreen` exibindo `"API conectada"` e `"Leitura ao vivo"`.

---

## 6. Síntese Final

O frontend `marco-4-frontend` consolida em uma única arquitetura universal:
- **Confiabilidade clínica:** janelas deslizantes em tempo de evento (30s SpO₂ e 5 min CO₂), deduplicação por `seq_id`, *watermark* de atualidade e tratamento explícito de valores `NaN`.
- **Integração limpa e verificada:** cliente gerado por OpenAPI 3.1, proxy transparente de desenvolvimento na Web para manter o backend intacto, suporte completo a LAN IP no mobile e testes de integração automatizados sem mocks contra o FastAPI real.
- **Experiência ubíqua e contextual:** adaptação automática entre Modo Clínico Diurno e Modo Repouso Noturno via `LightSensor`, gestos de acelerômetro com feedback háptico e simulador completo para demonstração em qualquer dispositivo.
