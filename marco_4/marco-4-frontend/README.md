# Enfermaria Inteligente — Frontend Universal (`quarto-204` / `paciente-leito-A`)

Aplicação universal em **React Native + Expo (Android, iOS e Web)** para monitoramento clínico e ambiental em tempo real do **Quarto Privativo 204 — Leito A** (`quarto-204` / `paciente-leito-A`), integrada ao backend FastAPI local (`../marco-4-comp-ubiqua-main`).

---

## Visão Geral do Projeto

O sistema atende **equipes de enfermagem, médicos e equipe de higiene hospitalar**, combinando telemetria ao vivo, avaliação clínica por janela deslizante e adaptação circadiana à beira do leito:

- **Sinais Vitais (`paciente-leito-A`)**:
  - **SpO₂ (%)** e **Frequência Cardíaca (bpm)** em tempo real.
  - Faixas clínicas de SpO₂: **Normal** `≥ 95%`, **Atenção** `90% – 94%`, **Crítico** `< 90%`.
  - **Regra crítica (janela deslizante de 30 segundos)**: média móvel de SpO₂ `< 90%` aciona alerta emergencial no **Painel de Enfermagem** (`painel_enfermagem`).
- **Clima e Qualidade do Ar (`quarto-204`)**:
  - Monitoramento de **CO₂ (ppm)**, **Temperatura (°C)**, **Umidade Relativa (%)** e **Índice de Gás Inflamável / Odores (PPM)** consumidos do canal ThingSpeak de sensores (`3499366`).
  - **Regra crítica (janela deslizante de 5 minutos)**: média móvel de CO₂ `> 1000 ppm` aciona exaustão/climatização (`ar_condicionado_quarto`) e alerta de higiene da enfermaria.
- **Atuadores e Qualidade de Fluxo**:
  - Painel operacional ao vivo dos atuadores do quarto (`3540202`): **Ar-condicionado**, **Umidificador**, **Ventilação / Exaustão** e **Painel de Chamada de Enfermagem**.
  - Deduplicação de pacotes por `seq_id` / `entry_id`, preservação explícita de leituras `NaN` de sensores DHT e banner de *watermark* quando a telemetria fica defasada (*stale*).
- **Contexto Circadiano e Movimento (`expo-sensors` + `expo-haptics`)**:
  - **`LightSensor`**: alterna automaticamente para o **Modo Repouso Noturno** (`Contexto: Repouso (Baixa Luminosidade)`) quando a luminosidade ambiente cai abaixo de `30 lux` (com histerese de retorno ao Modo Clínico Diurno em `≥ 45 lux`). Picos de luz `> 250 lux` durante o repouso disparam alerta visual de distúrbio do sono e feedback háptico.
  - **`Accelerometer`**: detecta quando o aparelho à beira do leito é erguido (`Δ ≥ 0,35g`) e reconhece o gesto de **agitar (*shake-to-acknowledge*, `≥ 2,2g`)** para confirmar alertas não críticos.
  - **Simulador Interativo**: exibido automaticamente na Web e em dispositivos sem sensor físico de luminosidade.
- **Stack Técnica**: Expo SDK 58, Expo Router, TypeScript, NativeWind v4, TanStack Query, `openapi-fetch`, `react-native-gifted-charts`, `react-native-svg`, `expo-sensors` e `expo-haptics`.

---

## Equipe

> Preencha ou ajuste os integrantes conforme a composição final do grupo na disciplina de Computação Ubíqua.

| Integrante | Papel / Contribuição |
| --- | --- |
| `Victor` | Arquitetura Frontend Universal, Integração API & Testes |
| `Lucas - Nicole` | Backend FastAPI, Integração ThingSpeak & MQTT (`marco-4-comp-ubiqua-main`) |
| `Victor - Nicole - Líbna - Lucas` | Domínio Clínico, Visualizações & Sensores Mobile (`expo-sensors`) |
| `Líbna - Nicole` | Design System Clínico, QA & Documentação |

---

## Pré-requisitos

Certifique-se de ter as ferramentas abaixo instaladas:

| Ferramenta | Versão Mínima | Uso |
| --- | --- | --- |
| **Python** | `3.12+` | Execução do backend FastAPI (`../marco-4-comp-ubiqua-main`) |
| **uv** | Mais recente | Gerenciamento de dependências e execução do backend (`uv sync`, `uv run`) |
| **Node.js** | `22+` | Runtime do Expo, Metro Bundler e Jest |
| **pnpm** | `9+` | Instalação de pacotes e execução dos scripts do frontend |
| **Cliente de Execução** | — | **Expo Go** (Android/iOS físico), **Android Emulator** / **iOS Simulator** ou navegador moderno (Chrome, Edge, Firefox) |

> **Estrutura esperada das pastas irmãs:**
> ```text
> comp-ubiqua/
> ├── marco-4-comp-ubiqua-main/   # Backend FastAPI (somente leitura)
> └── marco-4-frontend/           # Este repositório (App Universal Expo)
> ```

---

## Variáveis de Ambiente

### 1. Backend (`../marco-4-comp-ubiqua-main/.env`)

O backend possui um arquivo `.env.example` na raiz. Copie-o para `.env` caso ainda não exista:

| Variável | Descrição |
| --- | --- |
| `THINGSPEAK_READ_KEY_3499366` | Read API Key do canal ThingSpeak de **Sensores** (`Temperatura`, `Umidade`, `Gás inflamável`) |
| `THINGSPEAK_READ_KEY_3540202` | Read API Key do canal ThingSpeak de **Atuadores** (`Ar-condicionado`, `Umidificador`, `Ventilação`) |
| `THINGSPEAK_MQTT_CLIENT_ID` | *(Opcional)* Client ID do Device MQTT ThingSpeak para streaming em `/api/v1/ws/readings` |
| `THINGSPEAK_MQTT_USERNAME` | *(Opcional)* Username do Device MQTT |
| `THINGSPEAK_MQTT_PASSWORD` | *(Opcional)* Password do Device MQTT |

> Se as credenciais MQTT ficarem todas vazias, o backend sobe normalmente para as rotas REST (`/health`, `/api/v1/channels`, `/readings` e `/latest`) com aviso de MQTT desabilitado. Se as Read API Keys estiverem ausentes, `/health` e `/api/v1/channels` respondem normalmente, mas o frontend exibirá estado **degradado** para leituras históricas.

### 2. Frontend (`marco-4-frontend/.env`)

Crie o arquivo `.env` a partir do modelo fornecido:

```powershell
# PowerShell (Windows)
Copy-Item .env.example .env
```

```bash
# Bash (Linux / macOS)
cp .env.example .env
```

Conteúdo do `.env`:

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | `http://localhost:8000` | URL base da API FastAPI consumida pelo app. **Use o IP da LAN** (ex.: `http://192.168.1.100:8000`) ao testar em celular físico |
| `BACKEND_DIR` | `../marco-4-comp-ubiqua-main` | Caminho relativo até o backend FastAPI usado pelos testes de integração e sincronização OpenAPI |
| `BACKEND_HOST` | `127.0.0.1` | *(Opcional)* Host usado pelo script `pnpm start:backend` |
| `BACKEND_PORT` | `8000` | *(Opcional)* Porta usada pelo script `pnpm start:backend` |

---

## Passo a Passo de Execução

### 1. Iniciar o Backend FastAPI (`../marco-4-comp-ubiqua-main`)

Em um primeiro terminal, configure o ambiente virtual Python e inicie o servidor Uvicorn (worker único):

**Windows (PowerShell):**

```powershell
cd ..\marco-4-comp-ubiqua-main
python -m venv .venv
. .\.venv\Scripts\Activate.ps1
# Caso o uv ainda não esteja instalado:
python -m pip install uv
uv sync

# Para testar na Web ou Emulador (localhost):
uv run uvicorn main:app --app-dir src --host 127.0.0.1 --port 8000 --workers 1
```

**Linux / macOS (Bash):**

```bash
cd ../marco-4-comp-ubiqua-main
python3 -m venv .venv
source .venv/bin/activate
# Caso o uv ainda não esteja instalado:
python3 -m pip install uv
uv sync

# Para testar na Web ou Emulador (localhost):
uv run uvicorn main:app --app-dir src --host 127.0.0.1 --port 8000 --workers 1
```

> **Para testar em celular físico (Expo Go na mesma rede Wi-Fi):** inicie o Uvicorn escutando em todas as interfaces de rede (`0.0.0.0`):
> ```powershell
> uv run uvicorn main:app --app-dir src --host 0.0.0.0 --port 8000 --workers 1
> ```
> No Windows, caso o celular não consiga alcançar a porta `8000`, permita o tráfego de entrada TCP na porta `8000` no **Firewall do Windows Defender** (perfil de rede Privada).

**Verificação rápida do backend:**
- Saúde da API: acesse `http://127.0.0.1:8000/health` → deve retornar `{"status":"ok"}`.
- Documentação Swagger: acesse `http://127.0.0.1:8000/docs`.

---

### 2. Instalar Dependências e Configurar o Frontend (`marco-4-frontend`)

Em um segundo terminal, dentro de `marco-4-frontend`:

```bash
pnpm install
```

Verifique se o arquivo `.env` está preenchido com `EXPO_PUBLIC_API_URL=http://localhost:8000` (ou o IP da LAN para celular físico).

---

### 3. Executar o App Web (React Native Web)

```bash
pnpm web
```

O servidor Metro abrirá o aplicativo no navegador (por padrão em `http://localhost:8081`).

- **Proxy automático contra CORS (`metro.config.js`):** em modo de desenvolvimento Web (`__DEV__`), o cliente de API (`src/api/client.ts`) redireciona automaticamente chamadas cross-origin pelo middleware same-origin `/api-proxy` do Metro para `EXPO_PUBLIC_API_URL`, permitindo comunicação direta com o backend FastAPI sem alterar nenhum arquivo do repositório read-only.
- **Layout Web:** exibe grade clínica multi-coluna responsiva com cartões de sinais vitais, ambiente, atuadores, gráficos de tendência SpO₂ (30s) e CO₂ (5 min) e log cronológico de eventos.

---

### 4. Executar o App Mobile (Android / iOS + Configuração de IP na LAN)

#### Passo A — Descobrir o IP local (LAN) da sua máquina

- **Windows (PowerShell/CMD):** execute `ipconfig` e localize o **Endereço IPv4** do adaptador Wi-Fi (ex.: `192.168.1.100`).
- **macOS:** execute `ipconfig getifaddr en0`.
- **Linux:** execute `hostname -I`.

#### Passo B — Apontar o frontend para o IP da LAN

Edite `marco-4-frontend/.env` substituindo `localhost` pelo IPv4 encontrado:

```dotenv
EXPO_PUBLIC_API_URL=http://192.168.1.100:8000
BACKEND_DIR=../marco-4-comp-ubiqua-main
```

> Certifique-se de que o backend FastAPI foi iniciado com `--host 0.0.0.0 --port 8000` e que o computador e o smartphone estão conectados à **mesma rede Wi-Fi**.
>
> *Dica para Android Emulator:* se estiver usando o emulador Android oficial no mesmo computador, você também pode apontar `EXPO_PUBLIC_API_URL=http://10.0.2.2:8000`.

#### Passo C — Iniciar o Expo e abrir no dispositivo

```bash
# Menu interativo com QR Code (Expo Go no Android e iOS)
pnpm start

# Atalhos diretos para emulador/simulador local
pnpm android
pnpm ios
```

Escaneie o QR Code exibido no terminal utilizando o aplicativo **Expo Go** (Android) ou a câmera nativa (iOS). Sempre que alterar o `.env`, reinicie o Metro limpando o cache (`npx expo start -c`).

---

### 5. Testando os Recursos de Luminosidade Ambiente (`LightSensor`) e Acelerômetro (`Accelerometer`)

O painel exibe no topo o banner **Contexto Circadiano da Enfermaria** (`WardContextBanner`), mostrando a leitura atual em `lx`, a fonte do sensor (`LightSensor`, `Simulador Web` ou `Simulador`) e o estado de movimento do dispositivo.

#### Em Smartphone Físico (Sensores Reais)

1. **Transição automática para Modo Repouso Noturno (`< 30 lux`):**
   - Em dispositivos Android com `LightSensor`, cubra a parte superior frontal do aparelho com a mão ou reduza a luz do ambiente até a leitura cair abaixo de `30 lx`.
   - O tema alterna automaticamente para a paleta de baixo brilho (**Night Rest Mode**), exibindo **`Contexto: Repouso (Baixa Luminosidade)`**.
   - Ao retornar a luminosidade para `≥ 45 lx` (histerese anti-oscilação), o app volta ao **Modo Clínico Diurno**.
2. **Alerta de Distúrbio Luminoso durante Repouso (`> 250 lux`):**
   - Com o app em **Modo Repouso Noturno**, aponte uma lanterna ou exponha o sensor a luz forte (`> 250 lx`).
   - Será exibido o banner de aviso de distúrbio luminoso do paciente acompanhado de feedback tátil via `expo-haptics` (`Haptics.notificationAsync`).
3. **Detecção de Retirada da Cabeceira e Gesto *Shake-to-Acknowledge* (`Accelerometer`):**
   - **Levantar o aparelho (`Δ ≥ 0,35g`):** o indicador de movimento muda para **`Dispositivo erguido`**.
   - **Agitar o aparelho (`≥ 2,2g`):** aciona o gesto *shake-to-acknowledge* (com cooldown de `1s` e feedback háptico), reconhecendo alertas não críticos de clima/higiene e incrementando o contador de gestos. Alertas críticos de SpO₂ (`< 90%`) ou CO₂ (`> 1000 ppm`) exigem atenção clínica e não são silenciados acidentalmente.

#### Na Web ou em Dispositivos sem `LightSensor` (iOS / Emuladores)

A barra **Simulador Lux / Agitar** aparece automaticamente dentro do banner de contexto com controles interativos equivalentes aos sensores físicos:

| Controle | Ação Simulada |
| --- | --- |
| **`15 lx · Repouso`** | Simula baixa luminosidade (`< 30 lx`) e ativa o Modo Repouso Noturno |
| **`38 lx · Histerese`** | Simula a zona de histerese (`30–44 lx`), mantendo o modo atual sem alternância brusca |
| **`320 lx · Diurno`** | Simula iluminação clínica padrão e retorna ao Modo Clínico Diurno |
| **`300 lx · Pico >250`** | Simula pico brusco de luz durante o repouso, disparando o aviso de distúrbio do sono |
| **Controle deslizante `0–500 lx`** *(Web)* | Ajuste contínuo de luminosidade em passos de `5 lx` |
| **`Agitar (Shake)`** | Simula o gesto de agitar (`≥ 2,2g`) para reconhecer alertas não críticos |
| **`Ergueu`** | Simula retirada do dispositivo da cabeceira (`Δ ≥ 0,35g`) |
| **`Limpar`** | Remove a simulação manual e devolve o controle ao modo automático |

---

## Executando as Três Suítes de Testes

### 1. Testes Unitários do Backend (`pytest`)

Valida os routers FastAPI (`/health`, `/api/v1/channels`, `/readings`, `/latest`, WebSocket), normalizador de leituras, cliente ThingSpeak e carregamento de configurações (com cobertura mínima de 95%):

```powershell
# PowerShell (Windows)
cd ..\marco-4-comp-ubiqua-main
. .\.venv\Scripts\Activate.ps1
uv run pytest -q
```

```bash
# Bash (Linux / macOS)
cd ../marco-4-comp-ubiqua-main
source .venv/bin/activate
uv run pytest -q
```

*(Opcional — verificação de estilo e tipagem do backend: `uv run ruff check src tests`)*

---

### 2. Testes Unitários do Frontend (`jest-expo`)

Executa a suíte isolada (`__tests__/unit/**` e `src/**/*.test.*`), cobrindo avaliadores clínicos de janela deslizante (`evaluateSpO2Window`, `evaluateCO2Window`), deduplicação por `seq_id`, hook de sensores (`useWardContextSensor`), tema circadiano, gráficos de tendência, componentes clínicos (`VitalCard`, `ActuatorStatusPanel`, `WardContextBanner`) e tela principal do dashboard:

```bash
# A partir de marco-4-frontend/
pnpm test
```

---

### 3. Testes de Integração Front-to-Back (FastAPI ao vivo, sem mocks)

Sobe automaticamente o servidor FastAPI real a partir de `../marco-4-comp-ubiqua-main` via `start-server-and-test` + `scripts/start-backend.js`, aguarda `GET http://127.0.0.1:8000/health` responder `200 OK`, executa requisições HTTP reais sem mocks contra `/health`, `/api/v1/channels`, `/api/v1/channels/{channel_id}/readings` e `/latest` (incluindo contratos de erro `404`/`422`, hooks TanStack Query e renderização do `WardDashboardScreen`), e encerra o processo automaticamente ao final:

```bash
# A partir de marco-4-frontend/
pnpm test:integration
```

> **Observações:**
> - Se você já estiver com o backend rodando localmente em `http://127.0.0.1:8000`, `scripts/start-backend.js` detecta a instância ativa e a reutiliza sem conflito de porta nem encerrar seu servidor.
> - Para rodar apenas a etapa Jest contra um servidor já em execução: `pnpm test:integration:jest`.

---

### Portões Adicionais de Qualidade (Typecheck, Lint e Contrato OpenAPI)

```bash
# Verificação estática TypeScript (obrigatória antes de commits/entregas)
pnpm typecheck

# Verificação de lint (Expo ESLint)
pnpm lint

# Regerar tipos TypeScript a partir do schema OpenAPI (docs/openapi.json)
pnpm generate:api
```

---

## Estrutura do Projeto

```text
marco-4-frontend/
├── src/
│   ├── api/                 # Cliente openapi-fetch, tipos normalizados e hooks TanStack Query
│   ├── app/                 # Rotas Expo Router (_layout.tsx, index.tsx, explore.tsx)
│   ├── components/
│   │   ├── clinical/        # VitalCard, EnvironmentCard, ActuatorStatusPanel, WardContextBanner
│   │   └── charts/          # SpO2TrendChart, CO2TrendChart, ClinicalEventLog
│   ├── domain/              # Avaliadores SpO2/CO2, janelas deslizantes, deduplicação seq_id e watermark
│   ├── hooks/               # useWardContextSensor (LightSensor + Accelerometer + simulador)
│   └── theme/               # Tokens clínicos Daylight & Night Rest (WardThemeProvider)
├── __tests__/
│   ├── unit/                # Testes unitários Jest + React Native Testing Library
│   └── integration/         # backendContract.integration.test.ts e liveApi.integration.test.tsx
├── scripts/
│   └── start-backend.js     # Inicializador cross-platform do FastAPI para testes de integração
├── docs/
│   ├── PRD.md               # Especificação de produto por slices
│   ├── DESIGN_SYSTEM.md     # Paleta circadiana, tipografia tabular e regras de layout
│   └── openapi.json         # Contrato OpenAPI 3.1 exportado do backend FastAPI
├── jest.config.js
├── jest.integration.config.js
├── metro.config.js          # Configuração NativeWind v4 + proxy /api-proxy para Web dev
└── .env.example
```

---

## Solução de Problemas Comuns

- **PowerShell bloqueia ativação do `.venv`:** execute `Set-ExecutionPolicy -Scope Process Bypass` no terminal atual antes de rodar `. .\.venv\Scripts\Activate.ps1`.
- **Celular físico não conecta à API:** confirme que o backend foi iniciado com `--host 0.0.0.0`, que `EXPO_PUBLIC_API_URL` no `.env` usa o IPv4 da LAN (nunca `localhost`), que ambos os dispositivos estão no mesmo Wi-Fi e que a porta `8000` está liberada no firewall.
- **Banner "modo degradado" ao conectar na API:** `/health` e `/api/v1/channels` estão funcionando, mas `../marco-4-comp-ubiqua-main/.env` não possui as Read API Keys do ThingSpeak configuradas (ou não há acesso à internet para consultar `api.thingspeak.com`).
- **Alterações no `.env` não refletiram no Expo Go:** encerre o Metro e reinicie com limpeza de cache (`pnpm exec expo start -c`).
