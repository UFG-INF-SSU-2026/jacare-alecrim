# Resumo Técnico — Arquitetura Ponta a Ponta da Enfermaria Inteligente (`marco_4` / `marco-4-frontend`)

Este documento sintetiza a arquitetura completa do projeto **Enfermaria Inteligente (`Quarto Privativo 204 — Leito A`)**, reunindo todas as entregas anteriores (Slices 1 a 4: domínio clínico, janelas deslizantes em tempo de evento, gráficos universais, contexto circadiano com sensores móveis e Design System) e todas as evoluções técnicas incorporadas na etapa final de revisão: **TLS/HTTPS/WSS na porta `8443`, autenticação JWT HS256 com RBAC (`viewer`/`operator`), geração automática de certificados via `cert-init`, proveniência explícita de dados sem fallbacks fictícios, fonte única de limiares alinhada ao Wokwi e controle bidirecional App → ThingSpeak TalkBack → ESP32 com validação e confirmação em hardware.**

---

## 1. Visão Geral e Fluxo Ponta a Ponta

O sistema monitora continuamente o ambiente físico e indicadores clínicos do quarto **`quarto-204`** e do paciente **`paciente-leito-A`**, atendendo **equipes de enfermagem, médicos e equipe de higiene hospitalar** em **Web, Android e iOS** a partir de uma única base de código Expo/React Native (`marco_4/marco-4-frontend`).

```mermaid
flowchart LR
    subgraph WOKWI["Simuladores Wokwi (marco_4/wokwi)"]
        S["ESP32_Sensores\nDHT22 + MQ-2\n(Janela móvel 5 amostras)"]
        A["ESP32_Atuadores\nRelés AC / Umi / Vent\nValida limite AC 16–32 °C"]
    end

    subgraph CLOUD["ThingSpeak Cloud"]
        MQTT["Broker MQTT TLS\nmqtt3.thingspeak.com:8883"]
        TS["Canais REST\n3499366 (Sensores)\n3540202 (Atuadores + field4..6)"]
        TB["TalkBack API (HTTPS)\nFila de comandos AC"]
    end

    subgraph DOCKER["Docker Compose (marco_4/compose.yaml)"]
        CERT["cert-init\npython:3.12-slim + openssl\n→ certs/cert.pem & key.pem"]
        API["Backend FastAPI (UID 65534)\nHTTPS/WSS :8443\nJWT HS256 + RBAC + CORS\nAcThresholdTracker"]
    end

    subgraph FRONT["Frontend Universal (marco_4/marco-4-frontend)"]
        PROXY["Web __DEV__: Metro /api-proxy\n(tls.rootCertificates + certs/cert.pem)"]
        CLIENT["src/api/\nopenapi-fetch (Bearer + 401)\nwsClient (WSS + 1008 + resync)"]
        HOOKS["src/api/hooks/\nTanStack Query v5 + Cache em memória"]
        DOM["src/domain/\nthresholds.ts + Avaliadores\nProveniência + Janelas 30s/5m"]
        UI["Telas Expo Router\nindex.tsx / explore.tsx"]
        SENS["expo-sensors + expo-haptics\nLightSensor + Accelerometer\nou Simulador Web"]
    end

    S -->|"MQTTS 8883 (field1..3)"| MQTT
    MQTT -->|"Subscribe 3540202 (field4)"| S
    MQTT -->|"Subscribe 3499366"| A
    A -->|"MQTTS 8883 (field1..6)"| MQTT
    A -->|"Poll HTTPS a cada 5s"| TB
    MQTT <--> TS

    CERT -.->|"Monta /certs:ro"| API
    API <-->|"HTTPS REST"| TS
    API -->|"Enfileira comando (operator)"| TB
    MQTT -->|"Subscribe 3499366 & 3540202"| API

    API <-->|"REST (Web __DEV__)"| PROXY
    PROXY <--> CLIENT
    API <-->|"Mobile/LAN/Túnel: HTTPS + WSS direto\nWeb: WSS direto"| CLIENT
    CLIENT --> HOOKS --> DOM --> UI
    SENS --> UI
```

### Papéis de Cada Camada no Fluxo End-to-End

1. **Dispositivos Wokwi (`marco_4/wokwi/`):**
   - **`ESP32_Sensores`** lê temperatura (`-40..80 °C`), umidade (`0..100%`) no DHT22 e gás inflamável (`0.1..100000 PPM`) no MQ-2, descarta `NaN` e leituras inválidas, calcula a **média móvel de 5 amostras válidas** e publica no **Canal `3499366`** via MQTTS (`8883`), além de sincronizar `limiteAC` a partir de `field4` do **Canal `3540202`**.
   - **`ESP32_Atuadores`** assina o **Canal `3499366`**, decide autonomamente os 3 relés físicos (`AC` se `t > limiteTempAC` [padrão `28.0 °C`], `Umidificador` se `h < 40.0%`, `Ventilação` se `ppm > 2000.0 PPM`), consulta a fila **ThingSpeak TalkBack** a cada **5 s** por HTTPS, valida comandos `SET_AC_THRESHOLD` na faixa física **`16.0–32.0 °C`** e publica estados + confirmação (`field1..field6`) no **Canal `3540202`** (intervalo mínimo de **15 s**).
2. **Infraestrutura Docker & TLS (`marco_4/compose.yaml` e `marco_4/scripts/generate_certs.sh`):**
   - **`cert-init`** (`python:3.12-slim-bookworm` + `openssl`) gera automaticamente `marco_4/certs/cert.pem` e `key.pem` com `subjectAltName` cobrindo `DNS:localhost,DNS:backend,IP:127.0.0.1,IP:192.168.1.4,IP:192.168.1.2` e permissões `644` compatíveis com o container não-root (`UID 65534`). O script `scripts/generate_certs.sh` oferece alternativa com `mkcert` (CA local confiável) ou fallback OpenSSL.
   - **`backend`** expõe a porta **`8443:8443`** em HTTPS/WSS, aguarda `cert-init` e fornece *healthcheck* HTTPS consumido pelos serviços `sensores` e `atuadores`.
3. **Backend FastAPI (`marco_4/backend/`):**
   - Autentica usuários via **JWT HS256 (HMAC)** e impõe **RBAC** (`viewer` para leitura, `operator` para escrita em `/api/v1/actuators/ac-threshold`).
   - Não substitui nem simula regras de controle do firmware: lê histórico do ThingSpeak, retransmite eventos MQTT pelo **`WSS /api/v1/ws/readings`**, enfileira comandos no TalkBack e reconcilia `field4..field6` do Canal `3540202` no `AcThresholdTracker` (`idle` → `sent` → `applied` / `rejected`).
4. **Frontend Universal (`marco_4/marco-4-frontend/`):**
   - Consome o contrato **OpenAPI 3.1** tipado, autentica sessões `viewer`/`operator`, mantém cache em memória da última leitura real válida, distingue visualmente dados **simulados** vs. **hardware ESP32**, envia comandos de limite do AC com acompanhamento do ciclo de confirmação e adapta o tema ao contexto circadiano via sensores.

---

## 2. Stack Tecnológica Atualizada

| Camada | Tecnologias / Bibliotecas | Papel na Arquitetura |
| --- | --- | --- |
| **Orquestração & TLS** | **Docker Compose** (`cert-init`, `backend`, `sensores`, `atuadores`), **OpenSSL** / **`mkcert`**, **Cloudflare Tunnel** *(opcional para Expo Go)* | Provisionamento automático de certificados X.509 (`cert.pem`/`key.pem`), TLS direto no Uvicorn (`:8443`) e acesso seguro via Web, LAN ou túnel público. |
| **Simulação & IoT** | **Wokwi CLI** + **PlatformIO** (`ESP32_Sensores`, `ESP32_Atuadores`), **MQTT TLS (`8883`)**, **ThingSpeak Channels & TalkBack** | Simulação de sensores (DHT22, MQ-2) e relés físicos com comunicação bidirecional autenticada em nuvem. |
| **Backend (`../backend`)** | **Python 3.12**, **`uv`**, **FastAPI `>=0.115`**, **Uvicorn `>=0.30`**, **`httpx`**, **`paho-mqtt>=2`**, **`websockets`**, **`python-dotenv`** | API HTTPS/WSS com JWT HS256, RBAC, CORS explícito (`CORS_ALLOWED_ORIGINS`), proxy REST/TalkBack ao ThingSpeak e broadcast MQTT → WSS. Qualidade garantida por `ruff` e `pytest --cov` (cobertura mínima `95%`). |
| **Frontend Universal** | **Expo SDK 58**, **React 19.3**, **React Native 0.88**, **React Native Web 0.21**, **Expo Router**, **TypeScript 6** | Base única para Android, iOS e Web com `reactCompiler`, `typedRoutes`, `NativeTabs` no mobile e barra de estação clínica na Web. |
| **Design System & UI** | **NativeWind v4**, **Tailwind CSS 3**, Tokens Circadianos (`src/theme/`), **`react-native-gifted-charts`**, **`react-native-svg`** | Paletas **Daylight Clinical** e **Night Rest**, algarismos tabulares (`tabular-nums`), gráficos multiplataforma com média móvel e linhas tracejadas de limiar. |
| **Integração & Estado** | **TanStack Query v5**, **`openapi-fetch`**, **`openapi-typescript`**, **`wsClient.ts`** (WebSocket nativo) | Contratos gerados de `docs/openapi.json` → `src/api/schema.d.ts`, middleware Bearer + auto-logout `401`, gating por `/health` + autenticação e atualização instantânea via WSS. |
| **Sensores & Contexto** | **`expo-sensors`** (`LightSensor`, `Accelerometer`) + **`expo-haptics`** | Modo Repouso Noturno automático com histerese (`< 30 lx` / `≥ 45 lx`), alerta de distúrbio luminoso (`> 250 lx`), detecção de retirada e *shake-to-acknowledge* (`≥ 2,2g`), com simulador interativo na Web. |
| **Testes & Verificação** | **Jest 30**, **`jest-expo`**, **`@testing-library/react-native`**, **`scripts/run-integration.js`**, **`scripts/start-backend.js`** | 14 suítes unitárias (**171 testes**), 2 suítes de integração HTTPS/WSS reais (**13 testes** confiando em `../certs/cert.pem` via `NODE_EXTRA_CA_CERTS`) e auditoria visual Desktop (`1440×900`) + Mobile (`390×844`). |

---

## 3. Entregas Técnicas por Bloco Funcional

### 3.1 Autenticação JWT (HS256), RBAC, HTTPS/WSS e Proxy TLS (`Comentário 1`)

- **Gestão de Sessão (`src/api/authSession.ts`, `src/api/authContext.tsx`, `src/api/auth.ts`):** armazena `accessToken`, `role` (`viewer` | `operator`), `username`, `expiresIn` e motivo de expiração (`authPromptReason`) com ponte síncrona (`useSyncExternalStore`) acessível pelo middleware HTTP sem dependências circulares.
- **Painel de Login e Troca de Perfil (`AuthSessionPanel.tsx`):** permite login em `POST /api/v1/auth/login`, seleção rápida de usuário (`viewer` / `operator` sem senhas hardcoded), exibição clara de erros **`401 Unauthorized`** (`"Usuário ou senha inválidos"`) e **`503`**, além de troca rápida de perfil e logout com limpeza imediata do cache protegido.
- **Middleware `openapi-fetch` (`src/api/client.ts`):** injeta `Authorization: Bearer <token>` em toda rota protegida (omitindo em `/health` e `/api/v1/auth/login`), extrai mensagens do FastAPI (`extractApiErrorMessage`) e limpa a sessão automaticamente quando uma rota protegida retorna `401`.
- **Gating de Consultas (`src/api/hooks/`):** `GET /health` permanece público; `useChannels`, `useLatestReadings`, `useLatestChannelReading`, `useAcThresholdStatus` e `useReadingsWebSocket` só executam com `enabled: isHealthOk && isAuthenticated`.
- **WebSocket Real (`src/api/wsClient.ts` + `useReadingsWebSocket.ts`):** deriva `wss://.../api/v1/ws/readings?token=<token>`, atualiza imediatamente o cache dos canais `3499366` e `3540202`, invalida `AC_THRESHOLD_QUERY_KEY` quando chega atualização do Canal `3540202`, interrompe reconexões e solicita login em caso de fechamento **`1008`**, e realiza backoff exponencial com resincronização REST ao reconectar.
- **Proxy Web TLS (`metro.config.js`):** o middleware `/api-proxy` usa `https.Agent({ ca: [...tls.rootCertificates, fs.readFileSync(caPath, 'utf8')] })`, confiando simultaneamente em `../certs/cert.pem` (dev local/LAN) e nas CAs públicas do Node (túneis HTTPS como `cloudflared`).

### 3.2 Proveniência Explícita e Separação ESP32 vs. App (`Comentário 2`)

- **Modelo de Proveniência (`TelemetryOrigin` em `src/domain/types.ts` e `clinicalTelemetry.ts`):** todo dado carrega explicitamente `'live' | 'cached' | 'unavailable' | 'simulated'`.
- **Eliminação Total de Fallbacks Fictícios:** removidos todos os números inventados (`22.4`, `51.0`, `12.0`) e o preenchimento artificial de `created_at` com `nowIso`. Valores `null` ou `"nan"` (ex.: falha transitória do DHT22) resultam em `origin: 'unavailable'` (`--` / `Indisponível`).
- **Cache em Memória da Última Leitura Real (`useWardTelemetry.ts`):** quando o backend falha após leituras válidas na sessão, o app preserva os valores reais como `'cached'` exibindo **`Última leitura · HH:mm:ss`** com o `created_at` verdadeiro do servidor; no logout, o cache é descartado e os cards retornam a `Indisponível`.
- **Badges `Simulado` e Blocos Separados (`ProvenanceBadge.tsx`):**
  - `VitalCard` (**SpO₂** e **Frequência Cardíaca**), `SpO2TrendChart`, `CO2TrendChart` e o bloco de **CO₂** em `EnvironmentCard` exibem permanentemente o badge **`Simulado`** (pois não existem esses sensores nos ESP32 Wokwi).
  - O bloco **Clima & Gás (`Canal 3499366`)** exibe apenas dados reais do hardware (`Ao vivo`, `Última leitura · HH:mm:ss` ou `Indisponível`).
- **Separação Estrita de Atuação (`ActuatorStatusPanel.tsx`):** removida a mistura `acRaw === 1 || isCo2Critical` e `ventRaw === 1 || isCo2Critical`. Os 3 atuadores físicos (`Ar-condicionado`, `Umidificador`, `Ventilação`) refletem **exclusivamente** `field1..field3` do Canal `3540202`; as recomendações locais (`aumentar_exaustao` por CO₂ > 1000 ppm e `acionar_emergencia` por SpO₂ < 90%) são renderizadas em seção separada intitulada **"Ações/Alertas calculados no App (não confirmados pelo ESP32)"**.

### 3.3 Unificação de Regras, Limiares e Módulos Canônicos (`Comentário 3 / Ponto 3`)

- **Fonte Única de Verdade (`src/domain/thresholds.ts`):** centraliza `ESP32_CHANNELS`, `ESP32_SENSOR_LIMITS` (DHT22 `-40..80 °C`, `0..100%`; MQ-2 `0.1..100000 PPM`; `WINDOW_SIZE = 5`), `ESP32_ACTUATOR_THRESHOLDS` (`AC > 28.0 °C` padrão / `16.0–32.0 °C` configurável, `Umidificador < 40.0%`, `Ventilação > 2000.0 PPM`), `AC_THRESHOLD_PROTOCOL_LIMITS` (`-40..80 °C`), `ESP32_TIMINGS` (`15s` / `5s` / `16s`), `CLINICAL_VITAL_THRESHOLDS` e `CLINICAL_ENVIRONMENT_THRESHOLDS`, com justificativas documentadas (`THRESHOLD_DIVERGENCE_NOTES`) para cada divergência intencional entre conforto clínico e relé físico.
- **Eliminação de Duplicação:** `clinicalTelemetry.ts`, `vitalsEvaluator.ts`, `environmentEvaluator.ts`, `slidingWindow.ts`, `streamQuality.ts`, `trendSeries.ts` e os gráficos consomem todos os mesmos limiares e avaliadores. Todos os hooks de API vivem de forma única em `src/api/hooks/` (`queryKeys.ts`, `useHealthStatus.ts`, `useChannels.ts`, `useLatestReadings.ts`, `useAcThreshold.ts`, `useReadingsWebSocket.ts`, `useWardTelemetry.ts`), com `src/api/queries.ts` reduzido a fachada de re-exportação e todas as telas e testes importando exatamente os mesmos módulos.

### 3.4 Controle Ponta a Ponta do Limite do Ar-Condicionado (`Comentário 3 / Ponto 4`)

- **Hooks de Consulta e Mutação (`src/api/hooks/useAcThreshold.ts`):**
  - `useAcThresholdStatus` (`GET /api/v1/actuators/ac-threshold`): ativa polling curto (`3 s`) **apenas** enquanto `status === 'sent'` e é invalidado instantaneamente quando o WSS recebe uma leitura do Canal `3540202`.
  - `useUpdateAcThreshold` (`POST /api/v1/actuators/ac-threshold`): trata `202 Accepted` atualizando imediatamente o cache para `sent`, e propaga `ApiError` com status e `detail` reais para `403`, `422`, `401`, `502`/`503`/`504`.
- **Interface de Controle e Confirmação (`AcThresholdControlCard.tsx`):**
  - Exibe `applied_threshold_c` confirmado (`field4`), faixa recomendada (`16.0 °C – 32.0 °C`), botões `−` / `+` (`0.5 °C`) e campo numérico com suporte a valores fora de `16–32 °C` (com aviso não bloqueante) para demonstrar rejeição pelo ESP32 (`35.0 °C` → `field6 = 0`) e validação de protocolo (`95 °C` → `422`).
  - Distingue visualmente os 4 estados:
    - **`idle`:** sem comando pendente; mostra o limite confirmado atual (ou `-- (Indisponível)` antes da primeira leitura do Canal `3540202`).
    - **`sent`:** *"Configuração enviada (`<requested_threshold_c> °C` · aguardando confirmação do ESP32)"*, mantendo o último valor confirmado (`applied_threshold_c`) visível.
    - **`applied`:** *"Configuração aplicada pelo dispositivo (`<applied_threshold_c> °C` às `<confirmed_at>`)"*.
    - **`rejected`:** *"Configuração rejeitada pelo dispositivo (limite `<requested_threshold_c> °C` fora da faixa `<device_min_c>–<device_max_c> °C`; mantido `<applied_threshold_c> °C`)"*.
  - **Demonstração de RBAC para `viewer`:** mantém o botão de envio clicável com aviso informativo, permitindo comprovar ao vivo a rejeição **`403 Forbidden`** (*"Permissão insuficiente: requer papel operator"*) devolvida pelo backend.

### 3.5 Funcionalidades Clínicas e Ubíquas Preservadas (Slices 1–3)

- **Janelas Deslizantes em Tempo de Evento (`slidingWindow.ts` e `streamQuality.ts`):** deduplicação por `seq_id`/`entry_id`, contabilização de pacotes fora de ordem, algoritmo de dois ponteiros (`[t_i - windowMs, t_i]`) sobre médias não arredondadas (`30s` para SpO₂ `< 90%`, `5 min` para CO₂ `> 1000 ppm`) e *watermark* de atualidade (`60s` / `120s`).
- **Gráficos Universais e Registro Cronológico (`SpO2TrendChart`, `CO2TrendChart`, `ClinicalEventLog`):** série bruta + média móvel, linha de referência tracejada nos limiares críticos, largura responsiva via `onLayout` e feedback háptico no mobile.
- **Contexto Circadiano e Gestos (`useWardContextSensor.ts`, `WardContextBanner.tsx`, `WardThemeProvider.tsx`):** `LightSensor` com histerese (`< 30 lx` Night Rest, `30–44 lx` histerese, `≥ 45 lx` Daylight Clinical, `> 250 lx` alerta de distúrbio do sono), `Accelerometer` (`pickedUp` `≥ 0.35g`, *shake-to-acknowledge* `≥ 2.2g` com *cooldown* de `1000 ms` sem silenciar alarmes críticos) e simulador completo na Web.
- **Modo de Demonstração Clínica:** botão **`Simular anomalia`** no cabeçalho alterna os fluxos simulados (`baseline` ↔ `anomaly`) sem adulterar os dados reais do ESP32.

---

## 4. Mapa de Endpoints, Canais e Contratos OpenAPI 3.1

O schema OpenAPI completo exportado de `https://127.0.0.1:8443/openapi.json` vive em `docs/openapi.json` e gera `src/api/schema.d.ts` via `pnpm generate:api`. Todos os tipos em `src/api/types.ts` (`Channel`, `FieldMetadata`, `Reading`, `Role`, `LoginPayload`, `TokenResponse`, `AcConfigStatus`, `AcThresholdPayload`, `AcThresholdStatus`, `HTTPValidationError`) são derivados diretamente desse schema, sem workarounds manuais.

| Endpoint | Autenticação / Papel | Hook / Cliente no Frontend | Função |
| --- | --- | --- | --- |
| `GET /health` | Público | `useHealthStatus` | Liveness HTTPS da API (`200 {"status":"ok"}`); pré-requisito para habilitar queries protegidas. |
| `POST /api/v1/auth/login` | Público | `loginWithCredentials` (`AuthProvider`) | Troca `username`/`password` por JWT HS256 (`TokenResponse`); retorna `401` ou `503`. |
| `GET /api/v1/channels` | Bearer (`viewer` \| `operator`) | `useChannels` | Metadados dos canais `3499366` (`field1..field3`) e `3540202` (`field1..field6`). |
| `GET /api/v1/channels/{id}/readings` | Bearer (`viewer` \| `operator`) | `useLatestReadings` | Histórico paginado (`limit`, `field`, `start`, `end`) a cada 15 s + cache em memória. |
| `GET /api/v1/channels/{id}/latest` | Bearer (`viewer` \| `operator`) | `useLatestChannelReading` | Última leitura persistida do canal. |
| `GET /api/v1/actuators/ac-threshold` | Bearer (`viewer` \| `operator`) | `useAcThresholdStatus` | Reconcilia último `field4..field6` do Canal `3540202` e retorna `AcThresholdStatus`. |
| `POST /api/v1/actuators/ac-threshold` | Bearer (**`operator`**) | `useUpdateAcThreshold` | Enfileira comando no TalkBack (`202 Accepted` → `status: "sent"`; `403` para `viewer`; `422` fora de `-40..80 °C`). |
| `WSS /api/v1/ws/readings?token=<jwt>` | Token query/header (`viewer` \| `operator`) | `useReadingsWebSocket` / `wsClient.ts` | Push em tempo real dos canais `3499366` e `3540202`; rejeita token ausente/inválido (`1008`). |

---

## 5. Verificação Automatizada e Auditoria Multiplataforma

1. **Qualidade Estática e Unitária (`marco-4-frontend/`):**
   - `pnpm lint` (ESLint Expo — `0` erros/avisos) e `pnpm typecheck` (`tsc --noEmit` — `0` erros).
   - `pnpm test` (`jest-expo`): **14 suítes, 171 testes** cobrindo `thresholds.ts`, avaliadores clínicos/ambientais, janelas deslizantes, proveniência sem fallbacks fictícios, separação ESP32 vs. App, middleware Bearer/`401`, cliente WSS/`1008`, `AuthSessionPanel`, `AcThresholdControlCard` (`202`, `applied`, `rejected`, `403`, `422`), gráficos, sensores e `WardDashboardScreen`.
2. **Integração Real Front-to-Back em HTTPS/WSS (`pnpm test:integration`):**
   - `scripts/run-integration.js` + `scripts/start-backend.js` configuram `NODE_EXTRA_CA_CERTS` apontando para `../certs/cert.pem`, sobem o **FastAPI real** de `../backend` sobre TLS com stub local ThingSpeak/TalkBack isolado e executam **2 suítes (13 testes)** com `fetch` e `WebSocket` nativos do Node restaurados em `jest.integration.environment.js` / `jest.integration.setup.js`.
   - Valida: `/health` público (`200`), `/channels` sem token (`401`), login inválido (`401`), `viewer` leitura (`200`) vs. escrita (`403`), `operator` envio de limite AC (`202 sent`) e protocolo inválido (`422`), `WSS` rejeitado sem token/token inválido e conectado com JWT válido, além da hidratação completa de `useWardTelemetry` e `WardDashboardScreen`.
3. **Qualidade do Backend (`marco_4/backend/`):** `uv run ruff check`, `uv run ruff format --check` e `uv run pytest --cov` (cobertura mínima `95%`).
4. **Auditoria em Navegador Real (`pnpm web`):** validada em **Desktop (`1440×900`)** e **Mobile (`390×844`)** confirmando login `401`, `viewer` `403`, `operator` `202 sent`, badges `Simulado`, zero erros de console/CORS/TLS e zero overflow horizontal (incluindo correção de `minWidth: 0` / `flexShrink: 0` nos campos de entrada e botões `−`/`+` para telas estreitas).
