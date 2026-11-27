# Documentação do backend

Visão técnica do backend FastAPI. Instalação e execução: [README](../README.md).

## Arquitetura

```text
ESP32 sensores ──MQTT──► ThingSpeak ◄──MQTT── ESP32 atuadores
                           │   │
              REST (histórico) │ MQTT subscribe (tempo real)
                           ▼   ▼
                    Backend FastAPI ──WebSocket──► Front-end (dashboard)
                           └──REST───────────────►
```

O ThingSpeak é a única fonte persistente. O backend não grava dados e não
controla os ESP32: apenas lê (histórico via REST) e retransmite (tempo real).

| Módulo | Responsabilidade |
|---|---|
| `src/main.py` | Cria a app, lifespan (inicia/encerra MQTT) e registra routers |
| `src/config.py` | Mapa de canais/campos e `Settings` (chaves e credenciais) |
| `src/models/live.py` | Cliente MQTT (TLS 8883, QoS 0) e distribuição aos WebSockets |
| `src/utils/reading_normalizer.py` | Valida e normaliza leituras HTTP e MQTT |
| `src/utils/thingspeak_readings_client.py` | Consulta REST ao ThingSpeak |
| `src/routers/` | `health`, `channels` (REST) e `readings` (WebSocket) |

## Canais

| Canal | field1 | field2 | field3 |
|---|---|---|---|
| 3499366 (sensores) | temperatura °C | umidade % | gás inflamável PPM |
| 3540202 (atuadores) | ar-condicionado | umidificador | ventilação |

Atuadores: `0` desligado, `1` ligado. Os sensores publicam a **média móvel das
últimas 5 leituras válidas** (janela deslizante no firmware).

## Variáveis de ambiente (`.env`)

| Variável | Uso |
|---|---|
| `THINGSPEAK_READ_KEY_3499366`, `THINGSPEAK_READ_KEY_3540202` | Read API Key (canais privados) |
| `THINGSPEAK_MQTT_CLIENT_ID`, `_USERNAME`, `_PASSWORD` | MQTT Device exclusivo do backend, com Subscribe nos dois canais |

Preencha as três credenciais MQTT juntas ou nenhuma (sem elas, só REST).
Nunca commite o `.env`. Os firmwares usam Devices próprios (ver
[README do marco_3](../MARCO-03/marco_3/README.md)).

## Erros HTTP

404 canal desconhecido ou sem leitura · 422 parâmetros inválidos · 502 resposta
externa inválida ou acesso negado · 503 rede indisponível · 504 timeout.

## Qualidade e CI

`.github/workflows/backend-ci.yml` (na raiz do repositório) roda, a cada push/PR: `ruff check`, `ruff format
--check` e `pytest --cov` (falha abaixo de 95%). O firmware tem CI próprio
(`.github/workflows/firmware-ci.yml`), que compila os dois projetos com
PlatformIO usando segredos fictícios.
