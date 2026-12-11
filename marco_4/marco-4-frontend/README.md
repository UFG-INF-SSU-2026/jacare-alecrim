# Enfermaria Inteligente — Frontend Universal (`quarto-204` / `paciente-leito-A`)

Aplicação universal em **React Native + Expo (Android, iOS e Web)** para monitoramento clínico e ambiental em tempo real do **Quarto Privativo 204 — Leito A** (`quarto-204` / `paciente-leito-A`), integrada ao backend **FastAPI HTTPS/WSS** (`../backend`), aos simuladores **Wokwi ESP32** (`../wokwi`), ao broker **MQTT TLS** (`mqtt3.thingspeak.com:8883`) e às APIs **ThingSpeak / TalkBack** orquestrados via Docker Compose (`../compose.yaml`).

---

## Visão Geral da Arquitetura e Stack Atualizada

O sistema atende **equipes de enfermagem, médicos e equipe de higiene hospitalar**, reunindo telemetria real dos ESP32, autenticação JWT com RBAC, controle bidirecional do ar-condicionado via TalkBack e adaptação circadiana à beira do leito:

### Infraestrutura e Serviços (`marco_4/`)

| Componente | Tecnologia / Imagem | Porta / Protocolo | Responsabilidade |
| --- | --- | --- | --- |
| **`cert-init`** | `python:3.12-slim-bookworm` + `openssl` (`compose.yaml`) | Volume `./certs:/certs` | Gera automaticamente `marco_4/certs/cert.pem` e `key.pem` (RSA 2048, X.509 v3, 365 dias) com `subjectAltName` para múltiplos hosts/IPs (`DNS:localhost,DNS:backend,IP:127.0.0.1,IP:192.168.1.4,IP:192.168.1.2`) e aplica `chmod 644` para o container não-root (`UID 65534`). |
| **`backend`** | FastAPI `>=0.115`, Uvicorn `>=0.30`, `httpx`, `paho-mqtt>=2`, `websockets`, `python-dotenv` (Python 3.12 + `uv`) | **`8443:8443`** (`HTTPS` + `WSS`) | API REST e WebSocket autenticados com JWT HS256 + RBAC (`viewer` / `operator`), CORS explícito, leitura do ThingSpeak, enfileiramento de comandos TalkBack, assinatura MQTT TLS e reconciliação de confirmação (`AcThresholdTracker`). |
| **`sensores`** (`ESP32_Sensores`) | Firmware C++ (PlatformIO) + `wokwi-cli` (`linux/amd64`) | `mqtt3.thingspeak.com:8883` (MQTTS) | Lê **DHT22** (temperatura e umidade) e **MQ-2** (gás inflamável), calcula média móvel de **5 amostras válidas**, publica no **Canal `3499366`** (`field1..field3`) e sincroniza `limiteAC` via `field4` do **Canal `3540202`**. |
| **`atuadores`** (`ESP32_Atuadores`) | Firmware C++ (PlatformIO) + `wokwi-cli` (`linux/amd64`) | MQTTS `8883` + HTTPS `api.thingspeak.com` | Assina o **Canal `3499366`**, aciona os relés físicos (AC, Umidificador, Ventilação), consulta a fila **ThingSpeak TalkBack** a cada **5 s**, valida o novo limite do AC em **`16.0–32.0 °C`** e publica estado + confirmação (`field1..field6`) no **Canal `3540202`** (intervalo mínimo **15 s**). |
| **`marco-4-frontend`** | Expo SDK 58, React 19.3, React Native 0.88, RN Web 0.21, Expo Router, TypeScript 6, NativeWind v4, TanStack Query v5, `openapi-fetch`, `react-native-gifted-charts`, `expo-sensors`, `expo-haptics` | Web dev `http://localhost:8081` + proxy `/api-proxy` | Painel clínico universal (Web, Android, iOS) com login JWT, troca de perfil RBAC, stream WSS em tempo real, proveniência explícita dos dados, controle remoto do limite do AC e contexto circadiano via sensores. |

### Pilares Funcionais do Frontend

- **Autenticação JWT HS256, RBAC e Transporte Seguro (HTTPS/WSS):**
  - Login via `POST /api/v1/auth/login` com papéis **`viewer`** (somente leitura) e **`operator`** (leitura + envio de comandos do ar-condicionado).
  - Injeção automática de `Authorization: Bearer <token>` em rotas protegidas (`/api/v1/channels*`, `/api/v1/actuators/ac-threshold`) e limpeza automática de sessão em respostas `401 Unauthorized`.
  - `GET /health` permanece público; hooks protegidos ficam bloqueados (`enabled: isHealthOk && isAuthenticated`) até o login.
  - Streaming em tempo real via **`wss://<host>:8443/api/v1/ws/readings?token=<access_token>`** com atualização imediata do cache TanStack Query, encerramento em código **`1008`** (`WS_1008_POLICY_VIOLATION`) e resincronização REST ao reconectar.
- **Proveniência Explícita dos Dados (Sem Fallbacks Fictícios):**
  - **Sinais clínicos simulados no app** (`SpO₂`, `Frequência Cardíaca`, `CO₂` e gráficos de tendência): exibem badge explícito **`Simulado`**.
  - **Sensores reais do `ESP32_Sensores` (Canal `3499366` — `Temperatura`, `Umidade`, `Gás inflamável`)** e **relés físicos do `ESP32_Atuadores` (Canal `3540202` — `field1..field3`)**: exibem proveniência real **`Ao vivo`**, **`Última leitura · HH:mm:ss`** (cache em memória preservando `created_at` quando a API falha) ou **`Indisponível`** (`--`, nunca inventando valores nem `nowIso`).
  - **Separação visual estrita:** os 3 relés físicos do ESP32 refletem exclusivamente `field1..field3` do Canal `3540202`, enquanto regras locais do app (`acionar_emergencia` e `aumentar_exaustao`) aparecem na seção distinta **"Ações/Alertas calculados no App (não confirmados pelo ESP32)"**.
- **Controle Remoto Ponta a Ponta do Limite do Ar-Condicionado (App → TalkBack → ESP32):**
  - Envio autenticado (`operator`) em `POST /api/v1/actuators/ac-threshold` (`202 Accepted`) enfileirando comando na fila ThingSpeak TalkBack.
  - Reconciliação automática com `field4..field6` do Canal `3540202` exibindo os estados **`idle`**, **`sent`** (*"Configuração enviada · aguardando confirmação do ESP32"*, mantendo visível o último limite aplicado), **`applied`** (*"Configuração aplicada pelo dispositivo"*) e **`rejected`** (*"Configuração rejeitada pelo dispositivo"*).
- **Contexto Circadiano e Movimento (`expo-sensors` + `expo-haptics`):**
  - **`LightSensor`**: alterna automaticamente para o **Modo Repouso Noturno** (`< 30 lux`, histerese de retorno em `≥ 45 lux`) e alerta distúrbios luminosos (`> 250 lux` em repouso).
  - **`Accelerometer`**: detecta retirada da cabeceira (`Δ ≥ 0,35g`) e gesto *shake-to-acknowledge* (`≥ 2,2g`) para reconhecer alertas não críticos.
  - **Simulador Interativo**: exibido automaticamente na Web e em dispositivos sem sensor físico de luminosidade.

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
| **Docker Engine (BuildKit) & Docker Compose** | Compose `v2.24+` (ou `v5`) | Subir `cert-init`, `backend` (`:8443`), `sensores` e `atuadores` |
| **Python + `uv`** *(opcional, para backend local/testes)* | Python `3.12+` / `uv` recente | Rodar testes do backend (`pytest`, `ruff`) e backend isolado da suíte de integração |
| **Node.js** | `22+` | Runtime do Expo, Metro Bundler e Jest (com `fetch` e `WebSocket` nativos) |
| **pnpm** | `9+` | Instalação de dependências e execução dos scripts do frontend |
| **`mkcert` ou `cloudflared`** *(opcional)* | Recente | Certificados locais confiáveis (`mkcert -install`) ou túnel HTTPS com CA pública para **Expo Go** no celular |
| **Cliente de Execução** | — | **Expo Go** (Android/iOS), **Android Emulator** / **iOS Simulator** ou navegador moderno |

Estrutura do diretório `marco_4/`:

```text
marco_4/
├── backend/              # Backend FastAPI HTTPS/WSS (Python 3.12 + uv)
├── certs/                # Certificados TLS (cert.pem e key.pem gerados por cert-init ou generate_certs.sh)
├── docs/                 # Documentação de arquitetura do backend (backend.md)
├── scripts/              # generate_certs.sh (mkcert / OpenSSL)
├── wokwi/                # Firmwares ESP32_Sensores e ESP32_Atuadores (PlatformIO + Wokwi CLI)
├── compose.yaml          # Orquestração Docker Compose (cert-init, backend :8443, sensores, atuadores)
├── .env.example          # Variáveis do Compose / Wokwi / MQTT dos dispositivos
└── marco-4-frontend/     # Este app universal Expo (Android, iOS e Web)
```

---

## Variáveis de Ambiente Obrigatórias

### 1. Raiz `marco_4/.env` (Docker Compose + Wokwi ESP32)

Copie `marco_4/.env.example` para `marco_4/.env` e preencha:

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `WOKWI_CLI_TOKEN` | Para simular placas no Compose | Token do painel Wokwi CI (com suporte a 2 sessões simultâneas) |
| `SENSORES_MQTT_CLIENT_ID` / `_USERNAME` / `_PASSWORD` | Para `sensores` | MQTT Device com Publish no Canal `3499366` e Subscribe no `3540202` |
| `ATUADORES_MQTT_CLIENT_ID` / `_USERNAME` / `_PASSWORD` | Para `atuadores` | MQTT Device distinto com Publish no Canal `3540202` e Subscribe no `3499366` |
| `ATUADORES_TALKBACK_ID` / `ATUADORES_TALKBACK_API_KEY` | Para controle remoto do AC | Credenciais TalkBack usadas pelo `ESP32_Atuadores` para consumir comandos |

### 2. Backend (`marco_4/backend/.env`)

Copie `marco_4/backend/.env.example` para `marco_4/backend/.env` e preencha:

| Variável | Descrição |
| --- | --- |
| `AUTH_SECRET` | **Obrigatório:** segredo HMAC-SHA256 para assinar/validar JWTs (sem ele, `/api/v1/auth/login` retorna `503` e rotas protegidas retornam `401`) |
| `AUTH_VIEWER_USERNAME` / `AUTH_VIEWER_PASSWORD` | **Obrigatório:** credenciais do perfil **`viewer`** (padrão de usuário: `viewer`) |
| `AUTH_OPERATOR_USERNAME` / `AUTH_OPERATOR_PASSWORD` | **Obrigatório:** credenciais do perfil **`operator`** (padrão de usuário: `operator`) |
| `AUTH_TOKEN_TTL_SECONDS` | *(Opcional)* Validade do JWT em segundos (padrão `3600`) |
| `CORS_ALLOWED_ORIGINS` | *(Opcional)* Origens CORS separadas por vírgula (padrão inclui `http(s)://localhost:8081` e `http(s)://127.0.0.1:8081`) |
| `THINGSPEAK_READ_KEY_3499366` / `THINGSPEAK_READ_KEY_3540202` | Read API Keys dos canais privados `3499366` (*Sensores*) e `3540202` (*Atuadores*) |
| `THINGSPEAK_TALKBACK_ID` / `THINGSPEAK_TALKBACK_API_KEY` | Credenciais TalkBack usadas em `POST /api/v1/actuators/ac-threshold` |
| `THINGSPEAK_MQTT_CLIENT_ID` / `_USERNAME` / `_PASSWORD` | *(Opcional)* 3º MQTT Device (exclusivo do backend, Subscribe nos dois canais) para streaming em tempo real no `WSS /api/v1/ws/readings` |
| `THINGSPEAK_BASE_URL` | *(Opcional)* Base URL da API ThingSpeak (padrão `https://api.thingspeak.com`) |

### 3. Frontend (`marco_4/marco-4-frontend/.env`)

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
| `EXPO_PUBLIC_API_URL` | `https://localhost:8443` | URL base HTTPS do backend. Para rede local, use `https://<IP_LAN>:8443` (constando no SAN do certificado); para **Expo Go** no celular, use a URL HTTPS do túnel (`cloudflared`) |
| `BACKEND_DIR` | `../backend` | Caminho relativo até o backend FastAPI usado por `scripts/start-backend.js` e `pnpm test:integration` |
| `BACKEND_TLS_CA_FILE` | `../certs/cert.pem` | *(Opcional)* Certificado CA local confiado pelo proxy Web do Metro e pela suíte de integração Node |
| `TEST_VIEWER_USERNAME` / `TEST_VIEWER_PASSWORD` | `viewer` / `viewer-integration-pass` | *(Opcional)* Credenciais `viewer` para testes de integração |
| `TEST_OPERATOR_USERNAME` / `TEST_OPERATOR_PASSWORD` | `operator` / `operator-integration-pass` | *(Opcional)* Credenciais `operator` para testes de integração |

---

## Passo a Passo: Subindo o Ambiente com Docker Compose e TLS

### 1. Subir certificados, backend e simuladores Wokwi

A partir da raiz **`marco_4/`**:

```bash
docker compose up --build
```

*(Para subir apenas o backend com TLS sem iniciar os simuladores Wokwi, execute `docker compose up -d --build cert-init backend`.)*

O que acontece automaticamente na inicialização:
1. **`cert-init`** verifica se `marco_4/certs/cert.pem` e `marco_4/certs/key.pem` já existem e não estão vazios. Se ausentes, executa `openssl req -x509` gerando o par de chaves com `subjectAltName=DNS:localhost,DNS:backend,IP:127.0.0.1,IP:192.168.1.4,IP:192.168.1.2` e aplica `chmod 644`.
2. **`backend`** inicia após a conclusão de `cert-init`, monta `./certs:/certs:ro`, expõe **`8443:8443`** no host (acessível em `https://127.0.0.1:8443`, `https://localhost:8443` e `https://<IP_LAN>:8443`) e passa pelo *healthcheck* HTTPS em `/health`.
3. **`sensores`** e **`atuadores`** aguardam `backend` ficar `healthy`, compilam seus firmwares com PlatformIO e iniciam as simulações Wokwi conectadas via MQTT TLS (`8883`) e TalkBack.

> **Importante ao alterar IPs no `compose.yaml`:** como `cert-init` não sobrescreve certificados já existentes (`if [ ! -s /certs/cert.pem ]`), sempre que adicionar/alterar um IP no `subjectAltName`, remova os arquivos antigos, recrie os containers e reinicie o Metro:
> ```powershell
> # A partir de marco_4/
> Remove-Item certs/cert.pem, certs/key.pem
> docker compose up -d --force-recreate cert-init backend
> ```

### 2. Geração manual opcional de certificados (`scripts/generate_certs.sh` / `mkcert`)

Se preferir certificados assinados por uma CA local confiável pelo sistema operacional/navegador:

```bash
# 1. Instalar a CA raiz local do mkcert (uma única vez na máquina)
mkcert -install

# 2. Gerar marco_4/certs/cert.pem e key.pem (a partir de marco_4/)
bash scripts/generate_certs.sh
```

*(Se `mkcert` não estiver instalado, `scripts/generate_certs.sh` gera automaticamente o certificado autoassinado via `openssl`. Para incluir o IP da sua máquina com `mkcert`, execute `mkcert -cert-file certs/cert.pem -key-file certs/key.pem localhost backend 127.0.0.1 <SEU_IP_LAN>`.)*

### 3. Como acessar localmente (Web) e via rede / celular (Mobile)

#### Acesso Local na Web (`http://localhost:8081`)
1. Em `marco-4-frontend/.env`, defina `EXPO_PUBLIC_API_URL=https://localhost:8443` (ou `https://<IP_LAN>:8443` se o IP estiver no SAN de `certs/cert.pem`).
2. Execute `pnpm install && pnpm web` dentro de `marco-4-frontend/`.
3. **Proxy HTTPS no Metro (`metro.config.js`):** todas as requisições REST cross-origin da Web em dev passam automaticamente por `/api-proxy`, cujo `https.Agent` combina **`[...tls.rootCertificates, fs.readFileSync('../certs/cert.pem')]`**. Assim, o Metro confia simultaneamente no certificado local (`../certs/cert.pem`) **e** em CAs públicas (como túneis `*.trycloudflare.com`).
4. **WebSocket direto (`WSS`) no navegador:** o navegador abre `wss://<host>:8443/api/v1/ws/readings?token=<jwt>` diretamente. Se estiver usando o certificado autoassinado do `cert-init` (sem `mkcert -install`), abra `https://localhost:8443/health` (ou `https://<IP_LAN>:8443/health`) uma vez no navegador e clique em **Avançado → Prosseguir** para aceitar o certificado nessa sessão do navegador.

#### Acesso via Rede / Dispositivo Mobile (Android e iOS)
- **Opção 1 — Mais simples para Expo Go em celular físico (Túnel HTTPS com CA pública):**  
  No Android 7+, o aplicativo **Expo Go ignora certificados de CA instalados pelo usuário**, gerando `SSLHandshakeException: Trust anchor for certification path not found` contra certificados autoassinados ou `mkcert`. Para usar Expo Go imediatamente com HTTPS e WSS válidos:
  1. Em um terminal dedicado, abra um túnel Cloudflare na frente do backend local:
     ```powershell
     cloudflared tunnel --url https://127.0.0.1:8443 --no-tls-verify
     ```
  2. Copie a URL `https://<subdominio>.trycloudflare.com` exibida para `EXPO_PUBLIC_API_URL` em `marco-4-frontend/.env`.
  3. Reinicie o Expo limpando o cache (`pnpm exec expo start --clear`) e escaneie o QR Code no Expo Go. Tanto o celular quanto a Web (`pnpm web`) funcionarão simultaneamente graças ao `tls.rootCertificates` em `metro.config.js`.
- **Opção 2 — LAN local offline (`https://<IP_LAN>:8443`) com `mkcert`:**
  - Garanta que `<IP_LAN>` está no SAN de `marco_4/certs/cert.pem` e que a porta `8443` está liberada no firewall.
  - **iOS:** transfira `rootCA.pem` (de `mkcert -CAROOT`), instale o perfil e habilite a confiança total em *Ajustes → Geral → Sobre → Ajustes de Confiança de Certificado*.
  - **Android:** instale `rootCA.pem` como Certificado CA nas configurações do sistema **e** utilize um **Expo Development Build** (`expo-dev-client` com `network_security_config.xml` declarando `<certificates src="user"/>`), ou instale a CA na *system store* de um Android Emulator com `-writable-system`.

---

## Comandos de Execução, Geração de API e Testes

### Frontend (`marco_4/marco-4-frontend/`)

```bash
# Instalar dependências
pnpm install

# Iniciar Expo (menu interativo / QR Code para Expo Go)
pnpm start
# (Use `pnpm exec expo start --clear` após alterar o .env)

# Iniciar App Web (http://localhost:8081 com proxy /api-proxy -> HTTPS)
pnpm web

# Iniciar diretamente em emulador Android ou simulador iOS
pnpm android
pnpm ios

# Regerar tipos TypeScript a partir do schema OpenAPI 3.1 (docs/openapi.json -> src/api/schema.d.ts)
pnpm generate:api

# Portões de qualidade estática
pnpm lint
pnpm typecheck

# Suíte unitária (jest-expo: 14 suítes, 171 testes — domínio, hooks, auth, WSS, componentes e tema)
pnpm test

# Suíte de integração front-to-back em HTTPS/WSS (2 suítes, 13 testes reais sem mocks HTTP)
pnpm test:integration

# Rodar apenas o Jest de integração contra um backend HTTPS já configurado e em execução
pnpm test:integration:jest
```

> **Como funciona `pnpm test:integration`:**  
> Executa `scripts/run-integration.js`, que injeta `NODE_EXTRA_CA_CERTS=<caminho absoluto de ../certs/cert.pem>` (sem jamais desabilitar verificação TLS), sobe o servidor **FastAPI real** de `../backend` em HTTPS/WSS (`PYTHONDONTWRITEBYTECODE=1`, `UV_PROJECT_ENVIRONMENT` em pasta temporária, `uv run --frozen`) em porta isolada (ex.: `8444` se `8443` já estiver em uso pelo Docker sem `AUTH_SECRET`) com um stub local ThingSpeak/TalkBack para não alterar canais reais, valida `/health` (`200`), acesso sem token (`401`), login inválido (`401`), `viewer` (`200` + `403`), `operator` (`202` + `422`) e `WSS` (rejeição sem token/inválido e conexão autenticada), encerrando o servidor ao final.

### Backend (`marco_4/backend/`)

```bash
# A partir de marco_4/backend/
uv run ruff check
uv run ruff format --check
uv run pytest
uv run pytest --cov
```

*(Para executar os testes de integração ao vivo contra o ThingSpeak real, configure `backend/.env` e rode `uv run pytest -m live`.)*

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

## Roteiro de Demonstração ao Vivo (4 Pontos da Revisão)

Com o backend HTTPS rodando na porta `8443` (`docker compose up --build`) e o app Web aberto em `http://localhost:8081` (`pnpm web`):

### Ponto 1 — Autenticação JWT (HS256), RBAC (`viewer` vs. `operator`), `401`/`403` e HTTPS/WSS (`1008`)

1. **Saúde pública sem autenticação:** abra `http://localhost:8081`. Mostre no `BackendStatusBanner` que `GET /health` respondeu `200 OK` (**`API conectada`**) sobre HTTPS, enquanto os canais protegidos permanecem bloqueados até o login.
2. **Rejeição `401 Unauthorized`:** no painel **Autenticação clínica (JWT)** (`AuthSessionPanel`), selecione `viewer`, digite uma senha inválida e clique em **Entrar**. Mostre o alerta vermelho exibindo **`Usuário ou senha inválidos`**.
3. **Login `viewer` e WSS autenticado:** digite a senha válida de `viewer` e clique em **Entrar**. Confirme o badge **`viewer · Somente leitura`**, a hidratação dos canais `3499366` e `3540202` e a conexão ativa em `WSS /api/v1/ws/readings?token=<jwt>`.
4. **Rejeição `403 Forbidden` (RBAC):** ainda como `viewer`, role até **Controle do limite do ar-condicionado** e clique em **Aplicar limite do ar-condicionado**. Mostre o alerta com badge **`403 Forbidden`** e mensagem **`Permissão insuficiente: requer papel operator`**.
5. **Rejeição WebSocket sem token (`1008`):** aponte a verificação automatizada em `pnpm test:integration` comprovando que `wss://127.0.0.1:8443/api/v1/ws/readings` sem token ou com token inválido é rejeitado no handshake.

### Ponto 2 — Distinção de Dados Simulados, Ao Vivo, Em Cache, Indisponíveis e Atuação Real do ESP32

1. **Badges `Simulado`:** mostre que **SpO₂**, **Frequência cardíaca**, **CO₂ / Qualidade do ar** e os dois gráficos de tendência (`Tendência SpO2` e `Tendência CO2`) exibem explicitamente o badge **`Simulado`**.
2. **Proveniência real dos canais ESP32:** no bloco **Clima & Gás (Canal `3499366`)** e em **Atuadores ESP32 (Canal `3540202`)**, destaque **`Ao vivo`** e o `created_at` real.
3. **Resiliência sem dados falsos (`cached` / `unavailable`):** em caso de falha após uma leitura prévia, o app exibe **`Última leitura · HH:mm:ss`** mantendo o timestamp real em memória; sem leitura prévia (ou se o DHT publicar `"nan"`/`null`), exibe **`Indisponível`** (`--`), sem inventar valores.
4. **Separação física vs. lógica:** clique em **Simular anomalia** no topo. Mostre que os relés físicos do Canal `3540202` **não mudam artificialmente**; as recomendações locais (`acionar_emergencia` e `aumentar_exaustao`) aparecem exclusivamente na seção inferior **"Ações/Alertas calculados no App (não confirmados pelo ESP32)"**.

### Ponto 3 — Unificação de Limiares e Código Canônico

1. **Fonte única de verdade (`src/domain/thresholds.ts`):** apresente a tabela de limiares alinhada com `ESP32_Sensores`, `ESP32_Atuadores` e `backend/src/constants.py`.
2. **Hooks e avaliadores canônicos:** todos os hooks residem em `src/api/hooks/` (`src/api/queries.ts` atua apenas como fachada de re-exportação) e todos os avaliadores de domínio e testes importam os mesmos módulos canônicos.

### Ponto 4 — Ação Ponta a Ponta App → TalkBack → ESP32 com Validação e Confirmação

1. **Troca de perfil para `operator`:** clique em **Trocar usuário / perfil**, selecione `operator`, informe a senha e clique em **Entrar** (**`operator · Leitura e controle`**).
2. **Envio válido (`sent` → `applied`):** ajuste o novo limite para **`24.5 °C`** e clique em **Aplicar limite do ar-condicionado**.
   - Estado imediato **`Aguardando ESP32`**: *"Configuração enviada (24.5 °C · aguardando confirmação do ESP32)"*, mantendo visível o limite confirmado anterior (`28.0 °C`).
   - Quando `ESP32_Atuadores` consome o comando TalkBack e publica `field4=24.5`, `field5=<cmd_id>`, `field6=1` no Canal `3540202`, o app reconcilia automaticamente via WSS/polling e exibe **`Aplicado`**: *"Configuração aplicada pelo dispositivo (24.5 °C às HH:mm:ss)"*.
3. **Validação e rejeição no hardware (`rejected`):** envie **`35.0 °C`** (fora da faixa `16.0–32.0 °C`, mas aceito pelo protocolo `-40..80 °C`). Quando o ESP32 publicar `field6=0`, o card exibe **`Rejeitado`**: *"Configuração rejeitada pelo dispositivo (limite 35.0 °C fora da faixa 16.0–32.0 °C; mantido 24.5 °C)"*.
4. **Validação de protocolo na API (`422`):** envie **`95 °C`** para demonstrar a rejeição imediata **`422 Validação`** diretamente pelo FastAPI.

---

## Testando Sensores Circadianos (`LightSensor` e `Accelerometer`)

- **Smartphone físico:** cubra o sensor frontal (`< 30 lux`) para entrar no **Modo Repouso Noturno**, ilumine acima de `45 lux` para retornar ao modo Diurno, ou aplique um pico `> 250 lux` em repouso para disparar alerta visual + `expo-haptics`. Agite o aparelho (`≥ 2,2g`) para *shake-to-acknowledge* em avisos não críticos.
- **Web / Emuladores:** utilize os botões interativos do **Simulador Lux / Agitar** no `WardContextBanner` (`15 lx · Repouso`, `38 lx · Histerese`, `320 lx · Diurno`, `300 lx · Pico >250`, slider `0–500 lx`, `Agitar (Shake)`, `Ergueu` e `Limpar`).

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
├── metro.config.js                                     # NativeWind v4 + proxy HTTPS /api-proxy (tls.rootCertificates + ../certs/cert.pem)
├── RESUMO.md                                           # Resumo técnico ponta a ponta da arquitetura
└── .env.example
```

---

## Solução de Problemas Comuns

- **`Backend proxy error: Hostname/IP does not match certificate's altnames`:** o IP em `EXPO_PUBLIC_API_URL` não está no SAN do `marco_4/certs/cert.pem` atual. Apague `marco_4/certs/cert.pem` e `key.pem`, confira o IP no `subjectAltName` em `marco_4/compose.yaml`, rode `docker compose up -d --force-recreate cert-init backend` e reinicie `pnpm web`.
- **`SSLHandshakeException: Trust anchor for certification path not found` no Android (Expo Go):** o Expo Go não confia em certificados autoassinados nem em CAs de usuário no Android 7+. Use um túnel HTTPS (`cloudflared tunnel --url https://127.0.0.1:8443 --no-tls-verify`) em `EXPO_PUBLIC_API_URL` ou um Expo Development Build com `network_security_config.xml`.
- **Login retorna `503 Service Unavailable`:** `AUTH_SECRET`, `AUTH_VIEWER_PASSWORD` e `AUTH_OPERATOR_PASSWORD` não estão preenchidos em `marco_4/backend/.env`.
- **`POST /api/v1/actuators/ac-threshold` retorna `503` ou `504`:** verifique se `THINGSPEAK_TALKBACK_ID` e `THINGSPEAK_TALKBACK_API_KEY` estão configurados em `marco_4/backend/.env` e consulte `docker compose logs --tail=30 backend` para confirmar conectividade com `api.thingspeak.com`.
- **Alterações no `.env` não refletiram no Expo:** reinicie o Metro limpando o cache (`pnpm exec expo start --clear`).
