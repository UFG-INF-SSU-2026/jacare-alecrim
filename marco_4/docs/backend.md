# Documentação do backend

Visão técnica do backend FastAPI. Instalação e execução: [README](../README.md).

## Arquitetura

```text
ESP32 sensores ──MQTT──► ThingSpeak ◄──MQTT/TalkBack── ESP32 atuadores
                           │      │
              REST (lê/envia)     │ MQTT subscribe (tempo real)
                           ▼      ▼
                    Backend FastAPI (HTTPS/WSS + Bearer RBAC)
                           ├──REST──► Front-end (dashboard)
                           └──WSS───►
```

O ThingSpeak é a fonte persistente de medições e a fila TalkBack transporta comandos de configuração até o `ESP32_Atuadores`. O backend não substitui regras de controle do firmware: apenas autentica usuários, expõe leituras, encaminha ajustes de limite via TalkBack e reconcilia a confirmação devolvida pelo dispositivo em `field4..field6` do canal `3540202`.

| Módulo | Responsabilidade |
|---|---|
| `src/main.py` | Cria a app, configura CORS, lifespan (`AcThresholdTracker` + MQTT) e registra routers |
| `src/config.py` | Mapa de canais/campos e `Settings` (ThingSpeak, TalkBack, Auth/RBAC e CORS) |
| `src/utils/auth.py` | Emissão e verificação de tokens JWT HS256 (HMAC) e dependências `require_user`/`require_operator` |
| `src/models/ac_config.py` | `AcThresholdTracker`: controla transição `idle` → `sent` → `applied`/`rejected` |
| `src/models/live.py` | Cliente MQTT (TLS 8883, QoS 0), reconciliação de confirmação e broadcast WSS |
| `src/utils/reading_normalizer.py` | Valida e normaliza leituras HTTP e MQTT por tipo de campo (`float`, `integer`, `states`) |
| `src/utils/thingspeak_readings_client.py` | Consulta REST ao ThingSpeak |
| `src/utils/thingspeak_talkback_client.py` | Enfileiramento de comandos na TalkBack API do ThingSpeak |
| `src/routers/` | `health`, `auth`, `channels`, `actuators` e `readings` (`WSS /api/v1/ws/readings`) |

## Canais

| Canal | field1 | field2 | field3 | field4 | field5 | field6 |
|---|---|---|---|---|---|---|
| 3499366 (sensores) | temperatura °C | umidade % | gás inflamável PPM | — | — | — |
| 3540202 (atuadores) | ar-condicionado | umidificador | ventilação | limite AC °C | ID comando TalkBack | status (`0` rejeitado, `1` aplicado) |

Atuadores (`field1..field3`): `0` desligado, `1` ligado. Os sensores publicam a **média móvel das últimas 5 leituras válidas** (janela deslizante no firmware).

## Variáveis de ambiente (`backend/.env`)

| Variável | Uso |
|---|---|
| `THINGSPEAK_READ_KEY_3499366`, `THINGSPEAK_READ_KEY_3540202` | Read API Key (canais privados) |
| `THINGSPEAK_BASE_URL` | Base URL da API do ThingSpeak (padrão `https://api.thingspeak.com`) |
| `THINGSPEAK_MQTT_CLIENT_ID`, `_USERNAME`, `_PASSWORD` | MQTT Device exclusivo do backend, com Subscribe nos dois canais |
| `THINGSPEAK_TALKBACK_ID`, `THINGSPEAK_TALKBACK_API_KEY` | Fila TalkBack para envio de comandos ao `ESP32_Atuadores` |
| `AUTH_SECRET`, `AUTH_VIEWER_USERNAME`/`_PASSWORD`, `AUTH_OPERATOR_USERNAME`/`_PASSWORD`, `AUTH_TOKEN_TTL_SECONDS` | Autenticação Bearer HMAC e RBAC (`viewer` só lê; `operator` lê e altera configurações) |
| `CORS_ALLOWED_ORIGINS` | Lista separada por vírgula de origens permitidas no navegador |

Preencha as três credenciais MQTT juntas ou nenhuma (sem elas, só REST). Preencha `AUTH_SECRET`, `AUTH_VIEWER_PASSWORD` e `AUTH_OPERATOR_PASSWORD` juntos (sem eles, rotas protegidas operam fail-closed retornando `401` e login retorna `503`). Nunca commite o `.env`.

## Endpoints e Erros

- `GET /health` (público): liveness da API (`{"status":"ok"}`).
- `POST /api/v1/auth/login` (público): autentica usuário e retorna `TokenResponse` (`401` se inválido, `503` se auth não configurada).
- `GET /api/v1/channels`, `GET /api/v1/channels/{channel_id}/readings`, `GET /api/v1/channels/{channel_id}/latest` (Bearer `viewer` ou `operator`).
- `POST /api/v1/actuators/ac-threshold` (Bearer `operator`, `202 Accepted`): envia limite via TalkBack e retorna `AcThresholdStatus` com `"status": "sent"`.
- `GET /api/v1/actuators/ac-threshold` (Bearer `viewer` ou `operator`, `200 OK`): reconcilia última leitura de `3540202` e retorna `AcThresholdStatus` (`idle`, `sent`, `applied` ou `rejected`).
- `WSS /api/v1/ws/readings?token=<token>` (ou header `Authorization: Bearer <token>`): streaming em tempo real; handshake inválido é encerrado com código `1008`.
- Erros HTTP: `401` token ausente/inválido/expirado · `403` papel sem permissão · `404` canal desconhecido ou sem leitura · `422` parâmetros inválidos · `502` resposta externa inválida ou acesso negado · `503` serviço externo/TalkBack/auth indisponível · `504` timeout.

## Qualidade e CI

`.github/workflows/backend-ci.yml` roda a cada push/PR: `ruff check`, `ruff format --check` e `pytest --cov` (falha abaixo de 95%).
