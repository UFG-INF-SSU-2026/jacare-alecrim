# Guia de integração para o front-end

O front-end (React Native/web) consome apenas esta API. Base local:
`http://127.0.0.1:8000` e `ws://127.0.0.1:8000`.

## Dados históricos (REST)

`GET /api/v1/channels` → catálogo de canais, nomes, unidades e estados.

`GET /api/v1/channels/{channel_id}/readings`

| Parâmetro | Descrição |
|---|---|
| `limit` | 1–8000 (padrão 100) |
| `field` | 1–3; projeta só esse campo |
| `start`, `end` | ISO 8601 com fuso (enviadas em UTC) |

`GET /api/v1/channels/{channel_id}/latest` → última leitura persistida.

Formato de uma leitura:

```json
{"channel_id": 3499366, "entry_id": 42, "created_at": "2026-11-26T20:00:00Z",
 "fields": {"field1": 26.4, "field2": 55.1, "field3": 310.2}}
```

`entry_id` e `created_at` só existem quando recebidos. Campos ausentes
continuam ausentes; `null` é preservado; o DHT pode enviar a string `"nan"`
(trate como "sem medição").

## Tempo real (WebSocket)

Conecte em `ws://127.0.0.1:8000/api/v1/ws/readings`. Não há mensagem de
inscrição: o servidor envia eventos dos dois canais, no mesmo formato acima.
Diferencie por `channel_id`. Sem replay: ao reconectar, recarregue o histórico
via REST e depois siga pelo WebSocket. Os sensores atualizam a cada ~15 s.

## Pendências conhecidas

- **CORS não configurado**: browser/web em outra origem será bloqueado até o
  backend liberar a origem do front (a combinar com o responsável pelo backend).
- Sem autenticação: manter a API em localhost.
- Swagger interativo: `http://127.0.0.1:8000/docs`.
