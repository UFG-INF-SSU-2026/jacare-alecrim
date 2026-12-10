# Enfermaria Inteligente — Frontend Universal (`quarto-204` / `paciente-leito-A`)

Aplicação universal em **React Native + Expo (Android, iOS e Web)** para monitoramento clínico e ambiental em tempo real do **Quarto Privativo 204 — Leito A** (`quarto-204` / `paciente-leito-A`), integrada ao backend FastAPI autenticado via **HTTPS/WSS** (`../backend`) e aos firmwares Wokwi (`../wokwi`).

---

## Visão Geral da Arquitetura

O sistema atende **equipes de enfermagem, médicos e equipe de higiene hospitalar**, combinando telemetria real dos ESP32, autenticação JWT com RBAC, atuação bidirecional via TalkBack e adaptação circadiana à beira do leito:

- **Autenticação JWT HS256, RBAC e Transporte Seguro (HTTPS/WSS):**
  - Login via `POST /api/v1/auth/login` com papéis **`viewer`** (somente leitura) e **`operator`** (leitura + controle remoto do ar-condicionado).
  - Injeção automática de `Authorization: Bearer <token>` em todas as rotas protegidas (`/api/v1/channels*`, `/api/v1/actuators/ac-threshold`) e limpeza automática de sessão em respostas `401 Unauthorized`.
  - Streaming em tempo real via **`wss://localhost:8443/api/v1/ws/readings?token=<access_token>`** com sincronização imediata no cache TanStack Query e resincronização REST ao reconectar.
- **Proveniência Explícita dos Dados (Sem Fallbacks Fictícios):**
  - **Sinais clínicos simulados no app** (`SpO₂`, `Frequência Cardíaca`, `CO₂` e gráficos de tendência): exibem badge explícito **`Simulado`**.
  - **Sensores reais do `ESP32_Sensores` (Canal `3499366` — `Temperatura`, `Umidade`, `Gás inflamável`)** e **relés físicos do `ESP32_Atuadores` (Canal `3540202` — `field1..field3`)**: exibem proveniência real **`Ao vivo`**, **`Última leitura · HH:mm:ss`** (cache em memória preservando `created_at` quando a API falha) ou **`Indisponível`** (`--`, nunca inventando valores).
  - **Separação visual estrita:** os 3 relés físicos do ESP32 (`Ar-condicionado`, `Umidificador`, `Ventilação`) refletem exclusivamente `field1..field3` do Canal `3540202`, enquanto regras locais do app (`acionar_emergencia` e `aumentar_exaustao`) aparecem na seção distinta **"Ações/Alertas calculados no App (não confirmados pelo ESP32)"**.
- **Controle Remoto Ponta a Ponta do Limite do Ar-Condicionado (App → TalkBack → ESP32):**
  - Envio autenticado (`operator`) em `POST /api/v1/actuators/ac-threshold` (`202 Accepted`) enfileirando comando no ThingSpeak TalkBack.
  - Acompanhamento explícito do ciclo de vida reconciliado com `field4..field6` do Canal `3540202`: **`idle`**, **`sent`** (*"Configuração enviada · aguardando confirmação do ESP32"*, mantendo visível o último limite aplicado), **`applied`** (*"Configuração aplicada pelo dispositivo"*) e **`rejected`** (*"Configuração rejeitada pelo dispositivo"*).
- **Contexto Circadiano e Movimento (`expo-sensors` + `expo-haptics`):**
  - **`LightSensor`**: alterna automaticamente para o **Modo Repouso Noturno** (`< 30 lux`, histerese de retorno em `≥ 45 lux`) e alerta distúrbios luminosos (`> 250 lux` em repouso).
  - **`Accelerometer`**: detecta retirada da cabeceira (`Δ ≥ 0,35g`) e gesto *shake-to-acknowledge* (`≥ 2,2g`) para reconhecer alertas não críticos.
  - **Simulador Interativo**: exibido automaticamente na Web e em dispositivos sem sensor físico de luminosidade.
- **Stack Técnica:** Expo SDK 58, Expo Router, TypeScript, NativeWind v4, TanStack Query, `openapi-fetch`, `react-native-gifted-charts`, `react-native-svg`, `expo-sensors` e `expo-haptics`.

---

## Equipe

| Integrante | Papel / Contribuição |
| --- | --- |
| `Victor` | Arquitetura Frontend Universal, Integração HTTPS/WSS & Testes |
| `Lucas - Nicole` | Backend FastAPI, Integração ThingSpeak, TalkBack & MQTT (`../backend`) |
| `Victor - Nicole - Líbna - Lucas` | Domínio Clínico, Visualizações & Sensores Mobile (`expo-sensors`) |
| `Líbna - Nicole` | Design System Clínico, QA & Documentação |

---

## Pré-requisitos

| Ferramenta | Versão Mínima | Uso |
| --- | --- | --- |
| **Docker & Docker Compose** *(ou Python 3.12+ + `uv`)* | Recente | Subir o backend FastAPI em HTTPS (`cert-init` + `backend`) |
| **mkcert** *(opcional, recomendado para dev local)* | Recente | Gerar e confiar localmente em certificados TLS (`mkcert -install`) |
| **Node.js** | `22+` | Runtime do Expo, Metro Bundler e Jest (com `fetch` e `WebSocket` nativos) |
| **pnpm** | `9+` | Instalação de pacotes e execução dos scripts do frontend |
| **Cliente de Execução** | — | **Expo Go** (Android/iOS físico), **Android Emulator** / **iOS Simulator** ou navegador moderno |

Estrutura esperada do monorepo `marco_4/`:

```text
marco_4/
├── backend/              # Backend FastAPI HTTPS/WSS (somente leitura pelo time frontend)
├── certs/                # Certificados TLS (cert.pem e key.pem gerados por cert-init ou generate_certs.sh)
├── scripts/              # generate_certs.sh (mkcert / OpenSSL)
├── wokwi/                # Firmwares ESP32_Sensores e ESP32_Atuadores
├── compose.yaml          # Orquestração Docker Compose (cert-init + backend :8443)
└── marco-4-frontend/     # Este app universal Expo (Android, iOS e Web)
```

---

## Configuração TLS Local (HTTPS/WSS, `mkcert` e Proxy Web Metro)

O backend FastAPI escuta em **`https://127.0.0.1:8443`** / **`https://localhost:8443`** (REST) e **`wss://127.0.0.1:8443/api/v1/ws/readings?token=<token>`** (WebSocket).

### Opção A — Docker Compose (automático via `cert-init`)

Na raiz `marco_4/`:

```bash
docker compose up -d
```

O serviço `cert-init` gera automaticamente `marco_4/certs/cert.pem` e `marco_4/certs/key.pem` (com SANs `localhost`, `backend` e `127.0.0.1`) e inicia o backend em `https://127.0.0.1:8443`.

### Opção B — Certificados confiáveis com `mkcert` (recomendado para navegador e dispositivos)

A partir da raiz `marco_4/` (ou usando `../scripts/generate_certs.sh` a partir de `marco-4-frontend/`):

```bash
# 1. Instalar a CA raiz local do mkcert no sistema operacional / navegadores
mkcert -install

# 2. Gerar ../certs/cert.pem e ../certs/key.pem assinados pela CA local do mkcert
bash ../scripts/generate_certs.sh
```

> Com `mkcert -install`, tanto o navegador quanto conexões diretas `wss://localhost:8443/api/v1/ws/readings?token=...` confiam no certificado sem alertas de segurança.

### Proxy de Desenvolvimento Web no Metro (`metro.config.js`)

Em modo desenvolvimento Web (`pnpm web`), `src/api/client.ts` redireciona automaticamente requisições REST cross-origin pelo middleware same-origin **`/api-proxy`** em `metro.config.js`:

- O middleware carrega o certificado de `BACKEND_TLS_CA_FILE` (padrão `../certs/cert.pem`) em um `https.Agent({ ca })` dedicado, validando o certificado local sem desabilitar verificação TLS.
- Conexões WebSocket (`wss://.../api/v1/ws/readings?token=<token>`) conectam diretamente à URL base HTTPS configurada em `EXPO_PUBLIC_API_URL`.

---

## Variáveis de Ambiente

### 1. Backend (`../backend/.env`)

| Variável | Descrição |
| --- | --- |
| `AUTH_SECRET` | Segredo HMAC-SHA256 para assinatura/validação dos tokens JWT (obrigatório para `/api/v1/auth/login`) |
| `AUTH_VIEWER_USERNAME` / `AUTH_VIEWER_PASSWORD` | Credenciais do perfil **`viewer`** (somente leitura) |
| `AUTH_OPERATOR_USERNAME` / `AUTH_OPERATOR_PASSWORD` | Credenciais do perfil **`operator`** (leitura + envio do limite AC) |
| `AUTH_TOKEN_TTL_SECONDS` | *(Opcional)* Validade do JWT em segundos (padrão `3600`) |
| `CORS_ALLOWED_ORIGINS` | *(Opcional)* Origens CORS liberadas (padrão inclui `http(s)://localhost:8081` e `http(s)://127.0.0.1:8081`) |
| `THINGSPEAK_READ_KEY_3499366` | Read API Key do Canal `3499366` (*Sensores*) |
| `THINGSPEAK_READ_KEY_3540202` | Read API Key do Canal `3540202` (*Atuadores*) |
| `THINGSPEAK_TALKBACK_ID` / `THINGSPEAK_TALKBACK_API_KEY` | Credenciais da fila ThingSpeak TalkBack para `POST /api/v1/actuators/ac-threshold` |
| `THINGSPEAK_MQTT_CLIENT_ID` / `USERNAME` / `PASSWORD` | *(Opcional)* Credenciais MQTT ThingSpeak para push em tempo real no `WSS /api/v1/ws/readings` |

### 2. Frontend (`marco-4-frontend/.env`)

Crie o arquivo `.env` a partir de `.env.example`:

```powershell
# PowerShell (Windows)
Copy-Item .env.example .env
```

```bash
# Bash (Linux / macOS)
cp .env.example .env
```

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | `https://localhost:8443` | URL base HTTPS da API FastAPI. Em celular físico, use o IP da LAN (`https://<IP_LAN>:8443`) com certificado contendo esse IP |
| `BACKEND_DIR` | `../backend` | Caminho relativo até o backend FastAPI usado por `scripts/start-backend.js` e `pnpm test:integration` |
| `BACKEND_TLS_CA_FILE` | `../certs/cert.pem` | *(Opcional)* Certificado CA confiável usado pelo proxy Web do Metro e pelos testes de integração Node |
| `TEST_VIEWER_USERNAME` / `TEST_VIEWER_PASSWORD` | `viewer` / `viewer-integration-pass` | *(Opcional)* Credenciais `viewer` usadas na suíte de integração |
| `TEST_OPERATOR_USERNAME` / `TEST_OPERATOR_PASSWORD` | `operator` / `operator-integration-pass` | *(Opcional)* Credenciais `operator` usadas na suíte de integração |

---

## Comandos de Execução, Geração de API e Testes

Execute os comandos abaixo dentro de `marco-4-frontend/`:

```bash
# Instalar dependências
pnpm install

# Iniciar Expo (menu interativo / QR Code Expo Go)
pnpm start

# Iniciar App Web (React Native Web em http://localhost:8081 com proxy /api-proxy -> HTTPS)
pnpm web

# Iniciar diretamente em emulador Android ou simulador iOS
pnpm android
pnpm ios

# Regerar tipos TypeScript a partir do schema OpenAPI 3.1 (docs/openapi.json -> src/api/schema.d.ts)
pnpm generate:api

# Portões de qualidade estática
pnpm lint
pnpm typecheck

# Suíte unitária (jest-expo: domínio, hooks, componentes clínicos, gráficos e tema)
pnpm test

# Suíte de integração front-to-back em HTTPS/WSS (sobe FastAPI real em TLS + stub ThingSpeak/TalkBack isolado)
pnpm test:integration
```

> **Detalhes sobre `pnpm test:integration`:**
> - Executa `scripts/run-integration.js`, que confia explicitamente em `../certs/cert.pem` via `NODE_EXTRA_CA_CERTS` (nunca desabilita verificação TLS), inicializa o FastAPI real de `../backend` em HTTPS/WSS com `PYTHONDONTWRITEBYTECODE=1`, `UV_PROJECT_ENVIRONMENT` em diretório temporário do sistema e `--frozen`, sobe um stub local ThingSpeak/TalkBack para não mutar canais reais, valida `/health`, `401`, `viewer` (`200` + `403`), `operator` (`202` + `422`), `WSS` (rejeição sem token/token inválido e handshake válido) e encerra o servidor ao término.
> - Para rodar apenas o Jest contra um backend HTTPS já configurado manualmente: `pnpm test:integration:jest`.

---

## Tabela Unificada de Limiares: Frontend Clínico vs. Firmware Wokwi

Todos os limiares físicos, de protocolo e clínicos estão centralizados em uma única fonte de verdade em [`src/domain/thresholds.ts`](src/domain/thresholds.ts), alinhada com `../wokwi/ESP32_Sensores/src/main.cpp`, `../wokwi/ESP32_Atuadores/src/main.cpp` e `../backend/src/constants.py`.

| Parâmetro / Sinal | Origem / Canal | Limite Firmware Wokwi / Backend | Faixa Clínica no App (`src/domain/thresholds.ts`) | Justificativa da Diferença / Alinhamento |
| --- | --- | --- | --- | --- |
| **Temperatura (`field1`) — Validade física** | `ESP32_Sensores` (Canal `3499366`) | `-40.0 °C` a `80.0 °C` (DHT22) | `ESP32_SENSOR_LIMITS.temperatureC`: `-40.0` a `80.0 °C` (janela circular de `5` amostras) | **Alinhado 1:1** com o datasheet do DHT22 e filtro de sanidade do firmware. |
| **Temperatura (`field1`) — Acionamento AC vs. Conforto Clínico** | `ESP32_Atuadores` (Canal `3540202`, `field1`) | Liga relé AC se `t > limiteTempAC` (padrão **`28.0 °C`**, configurável **`16.0–32.0 °C`**) | `CLINICAL_ENVIRONMENT_THRESHOLDS.temperature`: Normal `20–24 °C`, Atenção `18–27 °C`, Crítico `< 18 °C` ou `> 27 °C` | **Divergência intencional:** a enfermaria sinaliza desconforto térmico hospitalar antes do acionamento automático padrão do relé (`28.0 °C`), sem jamais sobrescrever o estado físico confirmado pelo ESP32. |
| **Limite AC — Protocolo API vs. Faixa do Dispositivo** | `POST /api/v1/actuators/ac-threshold` → TalkBack → `ESP32_Atuadores` | Protocolo API: **`-40.0` a `80.0 °C`** (`422` fora). Hardware ESP32: **`16.0` a `32.0 °C`** (`field6 = 0` fora) | `AC_THRESHOLD_PROTOCOL_LIMITS` (`-40..80 °C`) vs. `ESP32_ACTUATOR_THRESHOLDS` (`16..32 °C`) | **Divergência intencional:** a faixa mais ampla na API permite enviar comandos como `35.0 °C` até o ESP32 para demonstrar validação e rejeição executadas no dispositivo (`field6 = 0`). |
| **Umidade Relativa (`field2`)** | `ESP32_Sensores` (`3499366`) / `ESP32_Atuadores` (`3540202`, `field2`) | Validade `0.0–100.0%`; liga Umidificador se **`h < 40.0%`** | `CLINICAL_ENVIRONMENT_THRESHOLDS.humidity`: Normal **`40–60%`**, Atenção `30–39.99%` ou `60.01–70%`, Crítico `< 30%` ou `> 70%` | **Alinhamento no limite inferior (`40%`)** com o relé do umidificador; o app adiciona avisos clínicos para excesso de umidade (`> 60%` / `> 70%`) e secura severa (`< 30%`). |
| **Gás Inflamável MQ-2 (`field3`)** | `ESP32_Sensores` (`3499366`) / `ESP32_Atuadores` (`3540202`, `field3`) | Validade `0.1–100000.0 PPM`; liga Ventilação se **`ppm > 2000.0 PPM`** | `CLINICAL_ENVIRONMENT_THRESHOLDS.gasPpm`: Normal `≤ 400 PPM`, Atenção `400.01–2000.0 PPM`, Crítico **`> 2000.0 PPM`** | **Crítico alinhado 1:1 (`> 2000 PPM`)** com o relé físico de ventilação; a faixa `400.01–2000 PPM` atua como alerta precoce para a equipe de higiene. |
| **SpO₂ (%) e Frequência Cardíaca (bpm)** | **Simulado no App** (`LeituraSpO2`) | Não emitido pelos ESP32 Wokwi | `CLINICAL_VITAL_THRESHOLDS`: SpO₂ Normal `≥ 95%`, Atenção `90–94.99%`, Crítico `< 90%` (média móvel `30s` → `acionar_emergencia`); FC Normal `60–100 bpm`, Atenção `50–59` / `101–120`, Crítico `< 50` / `> 120` | **Exclusivo do App (marcado `Simulado`):** regras clínicas de monitoramento do paciente exibidas em seção separada das atuações físicas do ESP32. |
| **CO₂ (ppm)** | **Simulado no App** (`LeituraQualidadeAr`) | Não emitido pelos ESP32 Wokwi | `CLINICAL_ENVIRONMENT_THRESHOLDS.co2`: Normal `≤ 800 ppm`, Atenção `801–1000 ppm`, Crítico `> 1000 ppm` (média móvel `5 min` → `aumentar_exaustao`) | **Exclusivo do App (marcado `Simulado`):** não altera nem mascara o estado real dos relés de AC/Ventilação do Canal `3540202`. |

---

## Roteiro de Demonstração ao Vivo (4 Pontos da Revisão do Professor)

Use este roteiro sequencial durante a apresentação (com o backend HTTPS rodando em `https://localhost:8443` e o app Web aberto em `http://localhost:8081` via `pnpm web`):

### Ponto 1 — Autenticação JWT (HS256), RBAC (`viewer` vs. `operator`), `401`/`403` e HTTPS/WSS (`1008`)

1. **Saúde pública sem autenticação:** abra `http://localhost:8081`. Mostre no `BackendStatusBanner` que `GET /health` respondeu `200 OK` (**`API conectada`**) sobre HTTPS, enquanto os canais protegidos permanecem bloqueados até o login.
2. **Rejeição `401 Unauthorized`:** no painel **Autenticação clínica (JWT)** (`AuthSessionPanel`), selecione `viewer`, digite uma senha inválida e clique em **Entrar**. Mostre o alerta vermelho exibindo a mensagem exata do backend: **`Usuário ou senha inválidos`**.
3. **Login `viewer` e WSS autenticado:** digite a senha válida de `viewer` e clique em **Entrar**. Confirme o badge **`viewer · Somente leitura`**, a hidratação dos canais `3499366` e `3540202` e a conexão ativa em `WSS /api/v1/ws/readings?token=<jwt>`.
4. **Rejeição `403 Forbidden` (RBAC):** ainda como `viewer`, role até **Controle do limite do ar-condicionado** e clique em **Aplicar limite do ar-condicionado**. Mostre o alerta com badge **`403 Forbidden`** e mensagem exata **`Permissão insuficiente: requer papel operator`**.
5. **Rejeição WebSocket sem token (`1008` / handshake 403):** aponte a verificação automatizada em `pnpm test:integration` (ou console/Network) mostrando que `wss://127.0.0.1:8443/api/v1/ws/readings` sem `?token=` ou com token inválido é imediatamente rejeitado antes do aceite.

### Ponto 2 — Distinção de Dados Simulados, Ao Vivo, Em Cache, Indisponíveis e Atuação Real do ESP32

1. **Badges `Simulado`:** mostre que os cartões **SpO₂**, **Frequência cardíaca**, **CO₂ / Qualidade do ar** e os dois gráficos de tendência (`Tendência SpO2` e `Tendência CO2`) exibem explicitamente o badge **`Simulado`**.
2. **Proveniência real dos canais ESP32:** no bloco **Clima & Gás (Canal `3499366`)** e em **Atuadores ESP32 (Canal `3540202`)**, destaque o badge verde **`Ao vivo`** e o horário real da leitura (`created_at`).
3. **Resiliência sem dados falsos (`cached` / `unavailable`):** explique (ou pause brevemente o backend) que em caso de falha após uma leitura prévia, o app exibe **`Última leitura · HH:mm:ss`** mantendo o timestamp real em memória; sem leitura prévia (ou se o DHT publicar `"nan"`/`null`), exibe **`Indisponível`** (`--`), sem inventar valores.
4. **Separação física vs. lógica:** clique em **Simular anomalia** no topo. Mostre que os relés físicos do Canal `3540202` (`Ar-condicionado`, `Umidificador`, `Ventilação`) **não mudam artificialmente**; as recomendações locais (`acionar_emergencia` e `aumentar_exaustao`) aparecem exclusivamente na seção inferior distinta **"Ações/Alertas calculados no App (não confirmados pelo ESP32)"**.

### Ponto 3 — Unificação de Limiares e Código Canônico

1. **Fonte única de verdade (`src/domain/thresholds.ts`):** apresente a tabela acima mostrando o alinhamento exato com `ESP32_Sensores`, `ESP32_Atuadores` e `backend/src/constants.py`, bem como as divergências clínicas intencionais.
2. **Hooks e avaliadores canônicos:** destaque que não há duplicação de lógica — todos os hooks vivem em `src/api/hooks/` (com `src/api/queries.ts` apenas como fachada de re-exportação) e todos os avaliadores de domínio consomem `src/domain/thresholds.ts`.

### Ponto 4 — Ação Ponta a Ponta App → TalkBack → ESP32 com Validação e Confirmação

1. **Troca de perfil para `operator`:** clique em **Trocar usuário / perfil** no `AuthSessionPanel`, selecione `operator`, informe a senha e clique em **Entrar**. Confirme o badge **`operator · Leitura e controle`**.
2. **Envio válido (`sent` → `applied`):** no `AcThresholdControlCard`, ajuste o novo limite para **`24.5 °C`** e clique em **Aplicar limite do ar-condicionado**.
   - Mostre o estado imediato **`Aguardando ESP32`**: **"Configuração enviada (24.5 °C · aguardando confirmação do ESP32)"**, enquanto o valor **`Limite atual confirmado no ESP32`** preserva o valor anterior (`28.0 °C`).
   - Quando o `ESP32_Atuadores` executar o comando TalkBack e publicar `field4=24.5`, `field5=<cmd_id>`, `field6=1` no Canal `3540202`, o app reconcilia automaticamente via WSS/polling e exibe **`Aplicado`**: **"Configuração aplicada pelo dispositivo (24.5 °C às HH:mm:ss)"**.
3. **Validação e rejeição no hardware (`rejected`):** digite **`35.0 °C`** (fora da faixa recomendada `16.0–32.0 °C`, mas dentro do protocolo `-40..80 °C`), observe o aviso não bloqueante e envie. Quando o ESP32 publicar `field6=0`, o card exibe **`Rejeitado`**: **"Configuração rejeitada pelo dispositivo (limite 35.0 °C fora da faixa 16.0–32.0 °C; mantido 24.5 °C)"**.
4. **Validação de protocolo na API (`422`):** digite **`95 °C`** e envie para demonstrar a rejeição imediata **`422 Validação`** diretamente pelo FastAPI antes de enfileirar no TalkBack.

---

## Testando Sensores Circadianos (`LightSensor` e `Accelerometer`)

- **Smartphone físico:** cubra o sensor frontal (`< 30 lux`) para entrar no **Modo Repouso Noturno** (`Contexto: Repouso (Baixa Luminosidade)`), ilumine acima de `45 lux` para retornar ao modo Diurno, ou aplique um pico `> 250 lux` em repouso para disparar aviso visual + `expo-haptics`. Agite o aparelho (`≥ 2,2g`) para acionar *shake-to-acknowledge* em alertas não críticos.
- **Web / Emuladores:** utilize os botões interativos do **Simulador Lux / Agitar** no `WardContextBanner` (`15 lx · Repouso`, `38 lx · Histerese`, `320 lx · Diurno`, `300 lx · Pico >250`, controle deslizante `0–500 lx`, `Agitar (Shake)`, `Ergueu` e `Limpar`).

---

## Estrutura do Projeto

```text
marco-4-frontend/
├── src/
│   ├── api/
│   │   ├── auth.ts / authContext.tsx / authSession.ts  # Sessão JWT HS256 e ponte síncrona de token
│   │   ├── client.ts                                   # openapi-fetch + Bearer middleware + proxy Web /api-proxy
│   │   ├── wsClient.ts                                 # Cliente WSS /api/v1/ws/readings com backoff e tratamento 1008
│   │   ├── schema.d.ts / types.ts                      # Contratos gerados do OpenAPI 3.1 + parsers seguros
│   │   └── hooks/                                      # Hooks canônicos (health, channels, readings, ac-threshold, ws, wardTelemetry)
│   ├── app/                                            # Rotas Expo Router (_layout.tsx, index.tsx, explore.tsx)
│   ├── components/
│   │   ├── clinical/                                   # AuthSessionPanel, ProvenanceBadge, VitalCard, EnvironmentCard, ActuatorStatusPanel, AcThresholdControlCard, WardContextBanner, BackendStatusBanner
│   │   └── charts/                                     # SpO2TrendChart, CO2TrendChart, ClinicalEventLog
│   ├── domain/                                         # thresholds.ts (fonte única), clinicalTelemetry.ts, vitalsEvaluator.ts, environmentEvaluator.ts, slidingWindow.ts, streamQuality.ts
│   ├── hooks/                                          # useWardContextSensor (LightSensor + Accelerometer + simulador)
│   └── theme/                                          # Tokens clínicos Daylight & Night Rest (WardThemeProvider)
├── __tests__/
│   ├── unit/                                           # Testes unitários Jest + React Native Testing Library
│   └── integration/                                    # backendContract.integration.test.ts e liveApi.integration.test.tsx (HTTPS/WSS real)
├── scripts/
│   ├── start-backend.js                                # Launcher HTTPS/WSS do FastAPI + stub ThingSpeak/TalkBack isolado
│   └── run-integration.js                              # Orquestrador NODE_EXTRA_CA_CERTS para pnpm test:integration
├── docs/
│   ├── PRD.md                                          # Especificação de produto por slices + revisão
│   ├── DESIGN_SYSTEM.md                                # Paleta circadiana, padrões clínicos e regras de layout
│   └── openapi.json                                    # Contrato OpenAPI 3.1 exportado do backend FastAPI
├── jest.config.js
├── jest.integration.config.js
├── metro.config.js                                     # NativeWind v4 + proxy HTTPS /api-proxy confiando em ../certs/cert.pem
└── .env.example
```

---

## Solução de Problemas Comuns

- **Erro TLS / certificado não confiável na Web ou celular:** rode `mkcert -install` e `bash ../scripts/generate_certs.sh` (ou use `docker compose up -d` para gerar `../certs/cert.pem`). Na Web em desenvolvimento, chamadas REST passam automaticamente pelo proxy `/api-proxy` do Metro confiando em `../certs/cert.pem`.
- **Login retorna `503 Service Unavailable`:** o backend em execução não tem `AUTH_SECRET`, `AUTH_VIEWER_PASSWORD` e `AUTH_OPERATOR_PASSWORD` configurados no `../backend/.env`. A suíte `pnpm test:integration` detecta isso automaticamente e sobe uma instância isolada configurada em outra porta (ex.: `8444`).
- **Alterações no `.env` não refletiram no Expo:** reinicie o Metro limpando o cache (`pnpm exec expo start -c`).
