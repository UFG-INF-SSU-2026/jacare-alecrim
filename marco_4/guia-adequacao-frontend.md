# Guia de Adequação do Frontend (`marco_4/marco-4-frontend`)

Documento de referência para o time de frontend alinhar o app Expo/React Native às alterações feitas no backend FastAPI (`marco_4/backend`) e nos firmwares Wokwi (`marco_4/wokwi`) referentes aos 4 comentários da revisão.

> **Base atualizada do backend:** `https://127.0.0.1:8443` (REST) e `wss://127.0.0.1:8443/api/v1/ws/readings` (WebSocket), com certificados gerados automaticamente em `marco_4/certs/` pelo serviço `cert-init` do `marco_4/compose.yaml` (ou via `bash marco_4/scripts/generate_certs.sh` quando usar `mkcert`).

---

## Comentário 1 — Autenticação, Autorização (RBAC) e HTTPS/WSS

- **Alternativa aplicada:** **Alternativa 1** (Tokens JWT HS256 via HMAC + RBAC `viewer`/`operator` + TLS direto no Uvicorn + CORS explícito).
- **Escopo da mudança:** **Backend + Frontend** (mudanças de API já implementadas no backend).

### Mudanças realizadas no backend

1. **Novos endpoints e contratos:**
   - `POST /api/v1/auth/login` (público):
     - Request JSON (`LoginPayload`): `{"username": "...", "password": "..."}`
     - Response `200 OK` (`TokenResponse`):
       ```json
       {
         "access_token": "<jwt-hs256>",
         "token_type": "bearer",
         "expires_in": 3600,
         "role": "viewer",
         "username": "viewer"
       }
       ```
     - Erros: `401 Unauthorized` (`Usuário ou senha inválidos`, com header `WWW-Authenticate: Bearer`) ou `503 Service Unavailable` se `AUTH_SECRET` não estiver configurado no backend.
2. **Proteção das rotas existentes e novas (RBAC):**
   - `GET /health`: permanece **público** (`200 {"status": "ok"}`).
   - `GET /api/v1/channels`, `GET /api/v1/channels/{channel_id}/readings`, `GET /api/v1/channels/{channel_id}/latest` e `GET /api/v1/actuators/ac-threshold`: exigem `Authorization: Bearer <token>` com papel `viewer` ou `operator`. Sem token ou com token inválido/expirado retornam **`401 Unauthorized`**.
   - `POST /api/v1/actuators/ac-threshold`: exige `Authorization: Bearer <token>` com papel **`operator`**. Se o token for de `viewer`, retorna **`403 Forbidden`** (`Permissão insuficiente: requer papel operator`).
   - `WSS /api/v1/ws/readings`: exige token válido antes do `accept`, enviado por query string (`wss://127.0.0.1:8443/api/v1/ws/readings?token=<access_token>`) ou header `Authorization: Bearer <access_token>`. Conexão sem token ou com token inválido/expirado é rejeitada no handshake / fechada com código **`1008` (`WS_1008_POLICY_VIOLATION`)**.
3. **HTTPS/WSS e CORS:**
   - `marco_4/compose.yaml` e `marco_4/backend/Dockerfile` agora sobem a API em **`https://127.0.0.1:8443`** quando `SSL_CERTFILE` e `SSL_KEYFILE` estão configurados (gerados automaticamente pelo serviço `cert-init` ou via `marco_4/scripts/generate_certs.sh`).
   - `CORSMiddleware` habilitado em `marco_4/backend/src/main.py` via `CORS_ALLOWED_ORIGINS` (padrão inclui `http://localhost:8081`, `https://localhost:8081`, `http://127.0.0.1:8081`, `https://127.0.0.1:8081`), liberando métodos `GET, POST, OPTIONS` e headers `Authorization, Content-Type`.
4. **Breaking changes para o frontend atual:**
   - Chamadas sem `Authorization: Bearer <token>` para `/api/v1/channels*` agora retornam `401` (em vez de `200`).
   - A porta padrão no `compose.yaml` mudou de `http://127.0.0.1:8000` para `https://127.0.0.1:8443`.

### Plano de ação para o frontend (`marco_4/marco-4-frontend`)

1. **Atualizar URL base e suporte a TLS local:**
   - Atualizar `.env.example` / `.env` com `EXPO_PUBLIC_API_URL=https://localhost:8443` (ou `https://<IP_LAN>:8443` em dispositivos físicos) e corrigir `BACKEND_DIR=../backend` em `scripts/start-backend.js`.
   - Em desenvolvimento local, instruir instalação da CA local do `mkcert` (`mkcert -install`) no host/dispositivo ou ajustar o agente TLS do proxy em `metro.config.js` (para Web dev) para confiar em `../certs/cert.pem`.
2. **Gerenciar sessão e anexar Bearer token (`src/api/client.ts`):**
   - Criar módulo/contexto de autenticação (`src/api/auth.ts`) armazenando `access_token`, `role` (`viewer` | `operator`), `username` e `expires_in`.
   - Registrar middleware no `openapi-fetch` (`client.use({ onRequest })`) para injetar `Authorization: Bearer <token>` em toda requisição protegida e tratar respostas `401` limpando a sessão e exibindo tela/modal de login.
3. **Fluxo de Login e Demonstração de RBAC (`401` e `403`):**
   - Criar tela ou modal de autenticação com formulário (`POST /api/v1/auth/login`) e seletor/troca de usuário (`viewer` vs `operator`).
   - Garantir exibição explícita da mensagem de erro do backend para login inválido (`401`) e acesso negado (`403` quando `viewer` tenta enviar configuração do ar-condicionado).
   - Condicionar `useChannels`, `useLatestReadings` e `useAcThresholdStatus` em `src/api/queries.ts` a `enabled: isHealthOk && isAuthenticated`.
4. **Conectar cliente WebSocket real (`WSS /api/v1/ws/readings`):**
   - Derivar a URL `wss://...` / `ws://...` a partir de `getApiBaseUrl()` e abrir conexão em `useWardTelemetry` (`src/api/queries.ts`) passando `?token=<access_token>`, atualizando o cache do TanStack Query ao receber eventos dos canais `3499366` e `3540202` e mantendo fallback/resincronização via REST ao reconectar.

---

## Comentário 2 — Distinção de Dados Simulados, Recebidos, Indisponíveis e Atuação Real

- **Alternativa aplicada:** **Alternativa 1** (Estado explícito de proveniência `simulated` | `live` | `cached` | `unavailable` + separação visual entre cartões ESP32 e cartões simulados + cache em memória da última leitura com `created_at`).
- **Escopo da mudança:** **100% exclusivo de Frontend.** O backend já preserva valores `null` e `"nan"` sem inventar leituras fictícias e não aplica regras de controle no lugar dos ESP32; nenhuma alteração foi forçada no backend para este item.

### Plano de ação para o frontend (`marco_4/marco-4-frontend`)

1. **Modelo de proveniência no domínio (`src/domain/clinicalTelemetry.ts`):**
   - Introduzir tipo explícito de origem para métricas e atuadores: `'live' | 'cached' | 'unavailable' | 'simulated'`.
   - **Remover os fallbacks numéricos fictícios** (`22.4`, `51.0`, `12.0` na ausência de `latestSensor`) e **remover o fallback para `nowIso`** em `sequencedSensorReadings`/`sequencedActuatorReadings` quando `r.created_at` não vier do servidor.
   - Separar claramente na modelagem de `WardDashboardSnapshot`:
     - **Sinais simulados no app:** `spo2`, `heartRateBpm`, `co2` (marcados com `origin: 'simulated'`).
     - **Sensores reais do ESP32 (`Canal 3499366`):** `temperatureC`, `humidityPct`, `gasPpm` — com `origin: 'live'` quando a última chamada REST/WSS trouxe dado atual, `'cached'` quando a API falhar mas existir última leitura válida em memória (preservando seu `created_at`), ou `'unavailable'` com valor `null` (`--`) quando nunca houve leitura válida ou `field` for `null`/`"nan"`.
2. **Separar estado real do ESP32 de ações calculadas no app (`src/domain/clinicalTelemetry.ts` e `src/domain/environmentEvaluator.ts`):**
   - Remover a mistura `const acOn = acRaw === 1 || isCo2Critical` e `const ventOn = ventRaw === 1 || isCo2Critical`.
   - Os 3 atuadores físicos do `Canal 3540202` (`Ar-condicionado`, `Umidificador`, `Ventilação`) devem refletir **exclusivamente** `field1`, `field2` e `field3` vindos do backend (`Ligado`, `Desligado`, ou `Indisponível` quando não houver leitura do `Canal 3540202`).
   - Mover recomendações locais (`aumentar_exaustao` por CO2 > 1000 ppm e `acionar_emergencia` no `painel_enfermagem` por SpO2 < 90%) para uma lista separada de **"Ações/Alertas calculados no App (não confirmados pelo ESP32)"**.
3. **Atualizar cartões, gráficos e orquestração (`src/api/queries.ts` + componentes clínicos):**
   - Em `useWardTelemetry` (`src/api/queries.ts`): em caso de erro de leitura (`sensorReadingsQuery.isError` / `actuatorReadingsQuery.isError`), preservar `sensorReadingsQuery.data` / `actuatorReadingsQuery.data` anteriores como `'cached'` com timestamp real, ou marcar como `'unavailable'` se ainda não houver dados.
   - Em `VitalCard.tsx` e nos gráficos `SpO2TrendChart.tsx` e `CO2TrendChart.tsx`: exibir badge explícito **`Simulado`** em SpO2, Frequência Cardíaca e CO2.
   - Em `EnvironmentCard.tsx`: separar visualmente o bloco de **CO2 (`Simulado`)** do bloco de **Clima & Gás (`Canal 3499366` — `Ao vivo`, `Última leitura · HH:mm:ss` ou `Indisponível`)**.
   - Em `ActuatorStatusPanel.tsx`: exibir na lista principal apenas o estado confirmado pelo ESP32 (`Canal 3540202`), e renderizar as ações derivadas pelo app em uma seção distinta com rótulo claro de cálculo local.

---

## Comentário 3 — Ação do App até o ESP32 com Validação, Aplicação e Confirmação

- **Alternativa aplicada:** **Alternativa 2** (Fila de comandos via ThingSpeak TalkBack API + validação/aplicação no `ESP32_Atuadores` + confirmação publicada em `field4..field6` do Canal `3540202`).
- **Escopo da mudança:** **Wokwi + Backend + Frontend** (Wokwi e Backend já implementados).

### Mudanças realizadas no Wokwi e no Backend

1. **Firmware Wokwi (`marco_4/wokwi/ESP32_Atuadores/src/main.cpp` e `ESP32_Sensores/src/main.cpp`):**
   - `ESP32_Atuadores` consulta `POST https://api.thingspeak.com/talkbacks/<TALKBACK_ID>/commands/execute.json` a cada 5s (quando `TALKBACK_ID` e `TALKBACK_API_KEY` estão definidos via `inject_env.py`).
   - Ao receber `{"type":"SET_AC_THRESHOLD","threshold_c":<float>}`, o ESP32 valida a faixa operacional **`16.0 °C` a `32.0 °C`**:
     - Se válido: atualiza `limiteTempAC`, recalcula `ligarAC` imediatamente e publica `field5=<command_id>&field6=1` + `field4=<limiteTempAC>` no canal `3540202`.
     - Se inválido: mantém `limiteTempAC` anterior intacto e publica `field5=<command_id>&field6=0` + `field4=<limiteTempAC atual>`.
   - `ESP32_Sensores` sincroniza `limiteAC` a partir de `field4` recebido do canal `3540202`.
2. **Novos campos no Canal `3540202` (`GET /api/v1/channels`, `/readings`, `/latest` e `WSS`):**
   - `field4`: `Limite de temperatura AC` (`°C`, `float`)
   - `field5`: `ID do comando TalkBack` (`integer`)
   - `field6`: `Status da configuração` (`integer`, estados `{"0": "rejeitado", "1": "aplicado"}`)
3. **Novos endpoints de comando e confirmação:**
   - **`POST /api/v1/actuators/ac-threshold`** (requer Bearer **`operator`**):
     - Request JSON: `{"threshold_c": 24.5}` (protocolo valida `-40.0 <= threshold_c <= 80.0`, sem `NaN`/`Inf`, para permitir que comandos acima de `32.0` ou abaixo de `16.0` possam chegar até o ESP32 e demonstrar rejeição pelo dispositivo quando desejado; retorna `422` se fora de `[-40, 80]`).
     - Response **`202 Accepted`** (`AcThresholdStatus`):
       ```json
       {
         "status": "sent",
         "command_id": 401,
         "requested_threshold_c": 24.5,
         "applied_threshold_c": 28.0,
         "device_min_c": 16.0,
         "device_max_c": 32.0,
         "sent_at": "2026-12-09T00:05:00Z",
         "confirmed_at": null,
         "device_entry_id": null
       }
       ```
   - **`GET /api/v1/actuators/ac-threshold`** (requer Bearer `viewer` ou `operator`):
     - Reconcilia automaticamente com a última leitura do canal `3540202` e retorna `AcThresholdStatus` com `status` igual a `"idle"`, `"sent"`, `"applied"` ou `"rejected"`.
   - Eventos recebidos via MQTT/WSS no canal `3540202` também reconciliam `AcThresholdTracker` no backend automaticamente.

### Plano de ação para o frontend (`marco_4/marco-4-frontend`)

1. **Hook e API client (`src/api/hooks/` e `src/api/types.ts`):**
   - Criar `useAcThresholdStatus` (`GET /api/v1/actuators/ac-threshold`, com polling curto enquanto `status === 'sent'` ou invalidação automática ao receber mensagem `channel_id === 3540202` no WebSocket) e `useUpdateAcThreshold` (`POST /api/v1/actuators/ac-threshold`).
2. **Controle na interface (`ActuatorStatusPanel.tsx` ou componente dedicado):**
   - Exibir o limite atual confirmado no dispositivo (`applied_threshold_c` + faixa recomendada `16.0 °C – 32.0 °C`) e controle numérico (`+/-` ou input) + botão **"Aplicar limite do ar-condicionado"**.
   - Se o usuário estiver logado como `viewer`, desabilitar ou permitir testar o envio exibindo a rejeição `403 Forbidden` do backend para demonstração de autorização.
3. **Distinção explícita de estado na tela:**
   - `status === 'sent'`: exibir badge/texto **"Configuração enviada (`<requested_threshold_c> °C` · aguardando confirmação do ESP32)"**, mantendo visível o último valor aplicado pelo dispositivo (`applied_threshold_c`).
   - `status === 'applied'`: exibir **"Configuração aplicada pelo dispositivo (`<applied_threshold_c> °C` às `<confirmed_at>`)"**.
   - `status === 'rejected'`: exibir **"Configuração rejeitada pelo dispositivo (limite `<requested_threshold_c> °C` fora da faixa `<device_min_c>–<device_max_c> °C`; mantido `<applied_threshold_c> °C`)"**.

---

## Comentário 4 — Remoção de Ruído e Arquivos Desnecessários no Backend

- **Alternativa aplicada:** **Alternativa 2** (Limpeza conservadora: remoção dos 5 `.md` desnecessários + limpeza de ruídos pontuais em `pyproject.toml`, `thingspeak_readings_client.py` e remoção de `response_model=None` nos routers).
- **Escopo da mudança:** **Exclusivo de Backend** (com benefício direto na tipagem OpenAPI para o frontend).

### Mudanças realizadas no backend

1. **Arquivos removidos:** `marco_4/backend/INSTRUCTIONS.md`, `marco_4/backend/PROMPT.md`, `marco_4/backend/AGENTS.md`, `marco_4/backend/teste-execucao.md` e `marco_4/backend/README.md` (documentação centralizada em `marco_4/README.md` e `marco_4/docs/backend.md`).
2. **Limpezas no código:** remoção de `[tool.pyright]` órfão em `pyproject.toml`, remoção de comentário `# noqa` em `thingspeak_readings_client.py` (substituído por `TypeError` compatível) e remoção de `response_model=None` em `health.py` e `channels.py`.
3. **Impacto positivo para o frontend:** agora `/openapi.json` exporta schemas completos (`Channel`, `FieldMetadata`, `Reading`, `TokenResponse`, `AcThresholdStatus`, `LoginPayload`, `AcThresholdPayload`) em `components.schemas`.

### Plano de ação para o frontend (`marco_4/marco-4-frontend`)

1. Com o backend rodando, baixar o novo schema para `marco_4/marco-4-frontend/docs/openapi.json` e executar:
   ```bash
   pnpm generate:api
   ```
2. Remover eventuais workarounds manuais de tipagem que antes supriam os schemas vazios (`schema: {}`) de `/health` e `/api/v1/channels*`, aproveitando os tipos gerados em `src/api/schema.d.ts`.
3. Validar com `pnpm lint`, `pnpm typecheck` e `pnpm test`.
