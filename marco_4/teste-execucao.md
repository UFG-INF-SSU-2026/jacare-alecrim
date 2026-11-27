# Testes de execução — Jacaré Alecrim

API local em `127.0.0.1:8000` e feeds autenticados do ThingSpeak.

As rodadas ao vivo começaram em 17/11/2026, no horário de Brasília. Os horários das capturas e os `created_at` abaixo estão em UTC (18/11/2026).

Os cenários REST foram repetidos para capturar corpos completos. O relatório preserva também os payloads disponíveis das rodadas anteriores. As chaves ThingSpeak estão ocultas.

**Recaptura.** `2026-11-18T02:55:17.395588+00:00` a `2026-11-18T02:56:17.786523+00:00`.

## `GET http://127.0.0.1:8000/health`

### Saúde

1. **Descrição.** Consultar o estado da aplicação.
2. **Payload enviado.** `GET http://127.0.0.1:8000/health`. Corpo vazio.
3. **Resultado esperado.** HTTP 200, com `status` igual a `ok`.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   {
     "status": "ok"
   }
   ```

5. **Conclusão.** Passou. Status e corpo conferem.

## `GET http://127.0.0.1:8000/api/v1/channels`

### Catálogo

1. **Descrição.** Listar canais e campos.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels`. Corpo vazio.
3. **Resultado esperado.** HTTP 200, com sensores `3499366` e atuadores `3540202`, cada um com três campos.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   [
     {"channel_id": 3499366, "name": "Sensores", "fields": {"field1": {"name": "Temperatura", "unit": "°C", "type": "float"}, "field2": {"name": "Umidade", "unit": "%", "type": "float"}, "field3": {"name": "Gás inflamável", "unit": "PPM", "type": "float"}}},
     {"channel_id": 3540202, "name": "Atuadores", "fields": {"field1": {"name": "Ar-condicionado", "type": "integer", "states": {"0": "desligado", "1": "ligado"}}, "field2": {"name": "Umidificador", "type": "integer", "states": {"0": "desligado", "1": "ligado"}}, "field3": {"name": "Ventilação", "type": "integer", "states": {"0": "desligado", "1": "ligado"}}}}
   ]
   ```

5. **Conclusão.** Passou. IDs, campos, unidades e estados conferem.

## `GET http://127.0.0.1:8000/docs`

### Swagger

1. **Descrição.** Buscar a página de documentação.
2. **Payload enviado.** `GET http://127.0.0.1:8000/docs`. Corpo vazio.
3. **Resultado esperado.** HTTP 200 e HTML que inicializa o Swagger UI.
4. **Resultado recebido.**

   HTTP `200`.

   ```html

       <!DOCTYPE html>
       <html>
       <head>
       <meta name="viewport" content="width=device-width, initial-scale=1.0">
       <link type="text/css" rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css">
       <link rel="shortcut icon" href="https://fastapi.tiangolo.com/img/favicon.png">
       <title>Jacaré Alecrim - Swagger UI</title>
       </head>
       <body>
       <div id="swagger-ui">
       </div>
       <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
       <!-- `SwaggerUIBundle` is now available on the page -->
       <script>
       const ui = SwaggerUIBundle({
           url: '/openapi.json',
       "dom_id": "#swagger-ui",
   "layout": "BaseLayout",
   "deepLinking": true,
   "showExtensions": true,
   "showCommonExtensions": true,
   "tryItOutEnabled": true,
   oauth2RedirectUrl: window.location.origin + '/docs/oauth2-redirect',
       presets: [
           SwaggerUIBundle.presets.apis,
           SwaggerUIBundle.SwaggerUIStandalonePreset
           ],
       })
       </script>
       </body>
       </html>
   ```

5. **Conclusão.** Passou. O HTML contém `SwaggerUIBundle` e aponta para `/openapi.json`.

## `GET http://127.0.0.1:8000/openapi.json`

### Contrato OpenAPI

1. **Descrição.** Consultar o contrato HTTP.
2. **Payload enviado.** `GET http://127.0.0.1:8000/openapi.json`. Corpo vazio.
3. **Resultado esperado.** HTTP 200 e os quatro endpoints REST da aplicação no objeto `paths`.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   {
     "openapi": "3.1.0",
     "info": {
       "title": "Jacaré Alecrim",
       "description": "API de leitura dos sensores e atuadores. Teste /health e /api/v1/channels sem credenciais. Para consultar canais privados, configure as Read API Keys no .env. WebSocket disponível em /api/v1/ws/readings; teste com um cliente WebSocket.",
       "version": "0.1.0"
     },
     "paths": {
       "/health": {
         "get": {
           "summary": "Health",
           "operationId": "health_health_get",
           "responses": {
             "200": {
               "description": "Successful Response",
               "content": {
                 "application/json": {
                   "schema": {}
                 }
               }
             }
           }
         }
       },
       "/api/v1/channels": {
         "get": {
           "summary": "Channels",
           "operationId": "channels_api_v1_channels_get",
           "responses": {
             "200": {
               "description": "Successful Response",
               "content": {
                 "application/json": {
                   "schema": {}
                 }
               }
             }
           }
         }
       },
       "/api/v1/channels/{channel_id}/readings": {
         "get": {
           "summary": "Readings",
           "operationId": "readings_api_v1_channels__channel_id__readings_get",
           "parameters": [
             {
               "name": "channel_id",
               "in": "path",
               "required": true,
               "schema": {
                 "type": "integer",
                 "title": "Channel Id"
               }
             },
             {
               "name": "limit",
               "in": "query",
               "required": false,
               "schema": {
                 "type": "integer",
                 "maximum": 8000,
                 "minimum": 1,
                 "default": 100,
                 "title": "Limit"
               }
             },
             {
               "name": "start",
               "in": "query",
               "required": false,
               "schema": {
                 "anyOf": [
                   {
                     "type": "string",
                     "format": "date-time"
                   },
                   {
                     "type": "null"
                   }
                 ],
                 "title": "Start"
               }
             },
             {
               "name": "end",
               "in": "query",
               "required": false,
               "schema": {
                 "anyOf": [
                   {
                     "type": "string",
                     "format": "date-time"
                   },
                   {
                     "type": "null"
                   }
                 ],
                 "title": "End"
               }
             },
             {
               "name": "field",
               "in": "query",
               "required": false,
               "schema": {
                 "anyOf": [
                   {
                     "type": "integer",
                     "maximum": 3,
                     "minimum": 1
                   },
                   {
                     "type": "null"
                   }
                 ],
                 "title": "Field"
               }
             }
           ],
           "responses": {
             "200": {
               "description": "Successful Response",
               "content": {
                 "application/json": {
                   "schema": {}
                 }
               }
             },
             "422": {
               "description": "Validation Error",
               "content": {
                 "application/json": {
                   "schema": {
                     "$ref": "#/components/schemas/HTTPValidationError"
                   }
                 }
               }
             }
           }
         }
       },
       "/api/v1/channels/{channel_id}/latest": {
         "get": {
           "summary": "Latest",
           "operationId": "latest_api_v1_channels__channel_id__latest_get",
           "parameters": [
             {
               "name": "channel_id",
               "in": "path",
               "required": true,
               "schema": {
                 "type": "integer",
                 "title": "Channel Id"
               }
             }
           ],
           "responses": {
             "200": {
               "description": "Successful Response",
               "content": {
                 "application/json": {
                   "schema": {}
                 }
               }
             },
             "422": {
               "description": "Validation Error",
               "content": {
                 "application/json": {
                   "schema": {
                     "$ref": "#/components/schemas/HTTPValidationError"
                   }
                 }
               }
             }
           }
         }
       }
     },
     "components": {
       "schemas": {
         "HTTPValidationError": {
           "properties": {
             "detail": {
               "items": {
                 "$ref": "#/components/schemas/ValidationError"
               },
               "type": "array",
               "title": "Detail"
             }
           },
           "type": "object",
           "title": "HTTPValidationError"
         },
         "ValidationError": {
           "properties": {
             "loc": {
               "items": {
                 "anyOf": [
                   {
                     "type": "string"
                   },
                   {
                     "type": "integer"
                   }
                 ]
               },
               "type": "array",
               "title": "Location"
             },
             "msg": {
               "type": "string",
               "title": "Message"
             },
             "type": {
               "type": "string",
               "title": "Error Type"
             },
             "input": {
               "title": "Input"
             },
             "ctx": {
               "type": "object",
               "title": "Context"
             }
           },
           "type": "object",
           "required": [
             "loc",
             "msg",
             "type"
           ],
           "title": "ValidationError"
         }
       }
     }
   }
   ```

5. **Conclusão.** Passou. Os quatro endpoints esperados estão no contrato.

## `GET http://127.0.0.1:8000/api/v1/channels/1/readings`

### Histórico de canal desconhecido

1. **Descrição.** Consultar o canal `1`.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/1/readings`. Corpo vazio.
3. **Resultado esperado.** HTTP 404, com indicação de canal não configurado.
4. **Resultado recebido.**

   HTTP `404`.

   ```json
   {
     "detail": "Canal não configurado"
   }
   ```

5. **Conclusão.** Passou. A API rejeitou o canal inexistente.

## `GET http://127.0.0.1:8000/api/v1/channels/1/latest`

### Última leitura de canal desconhecido

1. **Descrição.** Consultar o canal `1`.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/1/latest`. Corpo vazio.
3. **Resultado esperado.** HTTP 404, com indicação de canal não configurado.
4. **Resultado recebido.**

   HTTP `404`.

   ```json
   {
     "detail": "Canal não configurado"
   }
   ```

5. **Conclusão.** Passou. A API rejeitou o canal inexistente.

## `GET http://127.0.0.1:8000/api/v1/channels/3499366/readings`

### Limite abaixo do mínimo

1. **Descrição.** Enviar `limit=0`.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3499366/readings?limit=0`. Corpo vazio.
3. **Resultado esperado.** HTTP 422, com limite mínimo de 1.
4. **Resultado recebido.**

   HTTP `422`.

   ```json
   {
     "detail": [
       {
         "type": "greater_than_equal",
         "loc": [
           "query",
           "limit"
         ],
         "msg": "Input should be greater than or equal to 1",
         "input": "0",
         "ctx": {
           "ge": 1
         }
       }
     ]
   }
   ```

5. **Conclusão.** Passou. O parâmetro inválido foi rejeitado.

### Limite acima do máximo

1. **Descrição.** Enviar `limit=8001`.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3499366/readings?limit=8001`. Corpo vazio.
3. **Resultado esperado.** HTTP 422, com limite máximo de 8000.
4. **Resultado recebido.**

   HTTP `422`.

   ```json
   {
     "detail": [
       {
         "type": "less_than_equal",
         "loc": [
           "query",
           "limit"
         ],
         "msg": "Input should be less than or equal to 8000",
         "input": "8001",
         "ctx": {
           "le": 8000
         }
       }
     ]
   }
   ```

5. **Conclusão.** Passou. O parâmetro inválido foi rejeitado.

### Campo inválido

1. **Descrição.** Enviar `field=4`.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3499366/readings?field=4`. Corpo vazio.
3. **Resultado esperado.** HTTP 422, com campo máximo de 3.
4. **Resultado recebido.**

   HTTP `422`.

   ```json
   {
     "detail": [
       {
         "type": "less_than_equal",
         "loc": [
           "query",
           "field"
         ],
         "msg": "Input should be less than or equal to 3",
         "input": "4",
         "ctx": {
           "le": 3
         }
       }
     ]
   }
   ```

5. **Conclusão.** Passou. O parâmetro inválido foi rejeitado.

### Data sem fuso

1. **Descrição.** Enviar `start` sem fuso.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3499366/readings?start=2026-01-01T00:00:00`. Corpo vazio.
3. **Resultado esperado.** HTTP 422, com pedido de fuso horário.
4. **Resultado recebido.**

   HTTP `422`.

   ```json
   {
     "detail": "Informe datas ISO 8601 com fuso horário"
   }
   ```

5. **Conclusão.** Passou. O parâmetro inválido foi rejeitado.

### Período invertido

1. **Descrição.** Enviar início posterior ao fim.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3499366/readings?start=2026-01-02T00:00:00Z&end=2026-01-01T00:00:00Z`. Corpo vazio.
3. **Resultado esperado.** HTTP 422, com indicação de ordem inválida.
4. **Resultado recebido.**

   HTTP `422`.

   ```json
   {
     "detail": "start deve ser anterior ou igual a end"
   }
   ```

5. **Conclusão.** Passou. O parâmetro inválido foi rejeitado.

### Histórico com limite

1. **Descrição.** Buscar cinco leituras de sensores.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3499366/readings?limit=5`. Corpo vazio.
3. **Resultado esperado.** HTTP 200, cinco entradas em ordem crescente, com valores iguais ao feed do ThingSpeak.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   [
     {"channel_id": 3499366, "fields": {"field1": 29.5, "field2": 28.0, "field3": 365.0}, "entry_id": 818, "created_at": "2026-11-18T02:45:21Z"},
     {"channel_id": 3499366, "fields": {"field1": 29.5, "field2": 28.0, "field3": 1555.57}, "entry_id": 819, "created_at": "2026-11-18T02:45:35Z"},
     {"channel_id": 3499366, "fields": {"field1": 29.5, "field2": 28.0, "field3": 1555.57}, "entry_id": 820, "created_at": "2026-11-18T02:45:49Z"},
     {"channel_id": 3499366, "fields": {"field1": 29.5, "field2": 28.0, "field3": 1555.57}, "entry_id": 821, "created_at": "2026-11-18T02:46:03Z"},
     {"channel_id": 3499366, "fields": {"field1": 29.5, "field2": 10.0, "field3": 1555.57}, "entry_id": 822, "created_at": "2026-11-18T02:46:17Z"}
   ]
   ```

5. **Conclusão.** Passou. As cinco entradas coincidiram em ID, horário e campos.

### Filtro por campo e período

1. **Descrição.** Consultar o entorno da última leitura e projetar `field2`.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3499366/readings?limit=5&field=2&start=2026-11-18T02%3A46%3A16%2B00%3A00&end=2026-11-18T02%3A46%3A18%2B00%3A00`. Corpo vazio.
3. **Resultado esperado.** HTTP 200, com a entrada no intervalo e apenas `field2`.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   [
     {"channel_id": 3499366, "fields": {"field2": 10.0}, "entry_id": 822, "created_at": "2026-11-18T02:46:17Z"}
   ]
   ```

5. **Conclusão.** Passou. ID, horário e valor conferem com o histórico sem filtro.

### Filtro original da entrada 814

1. **Descrição.** Projetar a umidade ou o estado do umidificador.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3499366/readings?limit=5&field=2&start=2026-11-18T02%3A40%3A06%2B00%3A00&end=2026-11-18T02%3A40%3A08%2B00%3A00`. Corpo vazio.
3. **Resultado esperado.** HTTP 200, com a entrada do período e apenas `field2`.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   [
     {"channel_id": 3499366, "fields": {"field2": 8.0}, "entry_id": 814, "created_at": "2026-11-18T02:40:07Z"}
   ]
   ```

5. **Conclusão.** Passou. A entrada e o valor de `field2` coincidiram com o histórico sem filtro.

O filtro da segunda rodada original usou os mesmos parâmetros da recaptura e devolveu a mesma entrada `822`.

As duas rodadas originais de `limit=5` também passaram. IDs conferidos no ThingSpeak: 810–814 e 818–822.

### Conferência do evento WebSocket de sensores

1. **Descrição.** Buscar o histórico até um segundo após o evento `815`.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3499366/readings?limit=10&end=2026-11-18T02:43:53Z`. Corpo vazio.
3. **Resultado esperado.** HTTP 200 e presença da entrada `815` com o mesmo ID, horário e valores do WebSocket.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   [
     {"channel_id": 3499366, "fields": {"field1": 50.2, "field2": 14.0, "field3": 365.0}, "entry_id": 806, "created_at": "2026-10-17T00:17:33Z"},
     {"channel_id": 3499366, "fields": {"field1": 50.2, "field2": 14.0, "field3": 365.0}, "entry_id": 807, "created_at": "2026-10-17T00:17:47Z"},
     {"channel_id": 3499366, "fields": {"field1": 58.6, "field2": 8.0, "field3": 365.0}, "entry_id": 808, "created_at": "2026-11-18T02:36:09Z"},
     {"channel_id": 3499366, "fields": {"field1": 58.6, "field2": 8.0, "field3": 365.0}, "entry_id": 809, "created_at": "2026-11-18T02:36:24Z"},
     {"channel_id": 3499366, "fields": {"field1": 58.6, "field2": 8.0, "field3": 365.0}, "entry_id": 810, "created_at": "2026-11-18T02:36:38Z"},
     {"channel_id": 3499366, "fields": {"field1": 58.6, "field2": 8.0, "field3": 365.0}, "entry_id": 811, "created_at": "2026-11-18T02:36:52Z"},
     {"channel_id": 3499366, "fields": {"field1": 2.4, "field2": 8.0, "field3": 365.0}, "entry_id": 812, "created_at": "2026-11-18T02:39:39Z"},
     {"channel_id": 3499366, "fields": {"field1": 17.6, "field2": 8.0, "field3": 365.0}, "entry_id": 813, "created_at": "2026-11-18T02:39:53Z"},
     {"channel_id": 3499366, "fields": {"field1": 16.8, "field2": 8.0, "field3": 365.0}, "entry_id": 814, "created_at": "2026-11-18T02:40:07Z"},
     {"channel_id": 3499366, "fields": {"field1": 29.5, "field2": 8.0, "field3": 365.0}, "entry_id": 815, "created_at": "2026-11-18T02:43:52Z"}
   ]
   ```

5. **Conclusão.** Passou. A entrada `815` do histórico é idêntica ao frame da primeira escuta.

## `GET http://127.0.0.1:8000/api/v1/channels/3499366/latest`

### Última leitura

1. **Descrição.** Consultar a entrada mais recente de sensores no início e no fim de cada rodada.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3499366/latest`. Corpo vazio em todas as chamadas.
3. **Resultado esperado.** HTTP 200, com ID, horário e três campos da última entrada persistida no canal.
4. **Resultado recebido.**

   Rodada original 1, início. HTTP `200`.

   ```json
   {
     "channel_id": 3499366,
     "fields": {
       "field1": 16.8,
       "field2": 8.0,
       "field3": 365.0
     },
     "entry_id": 814,
     "created_at": "2026-11-18T02:40:07Z"
   }
   ```

   Rodada original 1, fim. HTTP `200`.

   ```json
   {
     "channel_id": 3499366,
     "fields": {
       "field1": 29.5,
       "field2": 8.0,
       "field3": 365.0
     },
     "entry_id": 815,
     "created_at": "2026-11-18T02:43:52Z"
   }
   ```

   Rodada original 2, início. HTTP `200`.

   ```json
   {
     "channel_id": 3499366,
     "fields": {
       "field1": 29.5,
       "field2": 10.0,
       "field3": 1555.57
     },
     "entry_id": 822,
     "created_at": "2026-11-18T02:46:17Z"
   }
   ```

   Rodada original 2, fim. HTTP `200`.

   ```json
   {
     "channel_id": 3499366,
     "fields": {
       "field1": 29.5,
       "field2": 10.0,
       "field3": 1555.57
     },
     "entry_id": 822,
     "created_at": "2026-11-18T02:46:17Z"
   }
   ```

   Recaptura, início. HTTP `200`.

   ```json
   {
     "channel_id": 3499366,
     "fields": {
       "field1": 29.5,
       "field2": 10.0,
       "field3": 1555.57
     },
     "entry_id": 822,
     "created_at": "2026-11-18T02:46:17Z"
   }
   ```

   Recaptura, fim. HTTP `200`.

   ```json
   {
     "channel_id": 3499366,
     "fields": {
       "field1": 29.5,
       "field2": 10.0,
       "field3": 1555.57
     },
     "entry_id": 822,
     "created_at": "2026-11-18T02:46:17Z"
   }
   ```

5. **Conclusão.** Passou. As amostras iniciais coincidiram com o ThingSpeak. A entrada `822` permaneceu durante a recaptura.

## `GET http://127.0.0.1:8000/api/v1/channels/3540202/readings`

### Histórico com limite

1. **Descrição.** Buscar cinco leituras de atuadores.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3540202/readings?limit=5`. Corpo vazio.
3. **Resultado esperado.** HTTP 200, cinco entradas em ordem crescente, com valores iguais ao feed do ThingSpeak.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 489, "created_at": "2026-11-18T02:54:44Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 490, "created_at": "2026-11-18T02:54:51Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 491, "created_at": "2026-11-18T02:54:58Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 492, "created_at": "2026-11-18T02:55:05Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"}
   ]
   ```

5. **Conclusão.** Passou. As cinco entradas coincidiram em ID, horário e campos.

### Filtro por campo e período

1. **Descrição.** Consultar o entorno da última leitura e projetar `field2`.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3540202/readings?limit=5&field=2&start=2026-11-18T02%3A55%3A11%2B00%3A00&end=2026-11-18T02%3A55%3A13%2B00%3A00`. Corpo vazio.
3. **Resultado esperado.** HTTP 200, com a entrada no intervalo e apenas `field2`.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field2": 1}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"}
   ]
   ```

5. **Conclusão.** Passou. ID, horário e valor conferem com o histórico sem filtro.

### Filtro original da entrada 406

1. **Descrição.** Projetar a umidade ou o estado do umidificador.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3540202/readings?limit=5&field=2&start=2026-11-18T02%3A42%3A40%2B00%3A00&end=2026-11-18T02%3A42%3A42%2B00%3A00`. Corpo vazio.
3. **Resultado esperado.** HTTP 200, com a entrada do período e apenas `field2`.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field2": 1}, "entry_id": 406, "created_at": "2026-11-18T02:42:41Z"}
   ]
   ```

5. **Conclusão.** Passou. A entrada e o valor de `field2` coincidiram com o histórico sem filtro.

### Filtro original da entrada 418

1. **Descrição.** Projetar a umidade ou o estado do umidificador.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3540202/readings?limit=5&field=2&start=2026-11-18T02%3A46%3A26%2B00%3A00&end=2026-11-18T02%3A46%3A28%2B00%3A00`. Corpo vazio.
3. **Resultado esperado.** HTTP 200, com a entrada do período e apenas `field2`.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field2": 1}, "entry_id": 418, "created_at": "2026-11-18T02:46:27Z"}
   ]
   ```

5. **Conclusão.** Passou. A entrada e o valor de `field2` coincidiram com o histórico sem filtro.

As duas rodadas originais de `limit=5` também passaram. IDs conferidos no ThingSpeak: 402–406 e 414–418.

### Conferência dos eventos WebSocket

1. **Descrição.** Consultar o histórico após cada evento de atuadores.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3540202/readings?limit=10` em 9 chamadas. Corpo vazio em todas.
3. **Resultado esperado.** HTTP 200 e presença da leitura WebSocket no histórico, com o mesmo ID, horário e campos.
4. **Resultado recebido.**

   Chamada 1. HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 485, "created_at": "2026-11-18T02:54:16Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 486, "created_at": "2026-11-18T02:54:23Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 487, "created_at": "2026-11-18T02:54:30Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 488, "created_at": "2026-11-18T02:54:37Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 489, "created_at": "2026-11-18T02:54:44Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 490, "created_at": "2026-11-18T02:54:51Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 491, "created_at": "2026-11-18T02:54:58Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 492, "created_at": "2026-11-18T02:55:05Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 494, "created_at": "2026-11-18T02:55:19Z"}
   ]
   ```

   Chamada 2. HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 486, "created_at": "2026-11-18T02:54:23Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 487, "created_at": "2026-11-18T02:54:30Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 488, "created_at": "2026-11-18T02:54:37Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 489, "created_at": "2026-11-18T02:54:44Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 490, "created_at": "2026-11-18T02:54:51Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 491, "created_at": "2026-11-18T02:54:58Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 492, "created_at": "2026-11-18T02:55:05Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 494, "created_at": "2026-11-18T02:55:19Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 495, "created_at": "2026-11-18T02:55:26Z"}
   ]
   ```

   Chamada 3. HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 487, "created_at": "2026-11-18T02:54:30Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 488, "created_at": "2026-11-18T02:54:37Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 489, "created_at": "2026-11-18T02:54:44Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 490, "created_at": "2026-11-18T02:54:51Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 491, "created_at": "2026-11-18T02:54:58Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 492, "created_at": "2026-11-18T02:55:05Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 494, "created_at": "2026-11-18T02:55:19Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 495, "created_at": "2026-11-18T02:55:26Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 496, "created_at": "2026-11-18T02:55:33Z"}
   ]
   ```

   Chamada 4. HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 488, "created_at": "2026-11-18T02:54:37Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 489, "created_at": "2026-11-18T02:54:44Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 490, "created_at": "2026-11-18T02:54:51Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 491, "created_at": "2026-11-18T02:54:58Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 492, "created_at": "2026-11-18T02:55:05Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 494, "created_at": "2026-11-18T02:55:19Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 495, "created_at": "2026-11-18T02:55:26Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 496, "created_at": "2026-11-18T02:55:33Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 497, "created_at": "2026-11-18T02:55:40Z"}
   ]
   ```

   Chamada 5. HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 489, "created_at": "2026-11-18T02:54:44Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 490, "created_at": "2026-11-18T02:54:51Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 491, "created_at": "2026-11-18T02:54:58Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 492, "created_at": "2026-11-18T02:55:05Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 494, "created_at": "2026-11-18T02:55:19Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 495, "created_at": "2026-11-18T02:55:26Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 496, "created_at": "2026-11-18T02:55:33Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 497, "created_at": "2026-11-18T02:55:40Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 498, "created_at": "2026-11-18T02:55:47Z"}
   ]
   ```

   Chamada 6. HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 490, "created_at": "2026-11-18T02:54:51Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 491, "created_at": "2026-11-18T02:54:58Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 492, "created_at": "2026-11-18T02:55:05Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 494, "created_at": "2026-11-18T02:55:19Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 495, "created_at": "2026-11-18T02:55:26Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 496, "created_at": "2026-11-18T02:55:33Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 497, "created_at": "2026-11-18T02:55:40Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 498, "created_at": "2026-11-18T02:55:47Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 499, "created_at": "2026-11-18T02:55:54Z"}
   ]
   ```

   Chamada 7. HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 491, "created_at": "2026-11-18T02:54:58Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 492, "created_at": "2026-11-18T02:55:05Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 494, "created_at": "2026-11-18T02:55:19Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 495, "created_at": "2026-11-18T02:55:26Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 496, "created_at": "2026-11-18T02:55:33Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 497, "created_at": "2026-11-18T02:55:40Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 498, "created_at": "2026-11-18T02:55:47Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 499, "created_at": "2026-11-18T02:55:54Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 500, "created_at": "2026-11-18T02:56:01Z"}
   ]
   ```

   Chamada 8. HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 492, "created_at": "2026-11-18T02:55:05Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 494, "created_at": "2026-11-18T02:55:19Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 495, "created_at": "2026-11-18T02:55:26Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 496, "created_at": "2026-11-18T02:55:33Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 497, "created_at": "2026-11-18T02:55:40Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 498, "created_at": "2026-11-18T02:55:47Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 499, "created_at": "2026-11-18T02:55:54Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 500, "created_at": "2026-11-18T02:56:01Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 501, "created_at": "2026-11-18T02:56:08Z"}
   ]
   ```

   Chamada 9. HTTP `200`.

   ```json
   [
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 493, "created_at": "2026-11-18T02:55:12Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 494, "created_at": "2026-11-18T02:55:19Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 495, "created_at": "2026-11-18T02:55:26Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 496, "created_at": "2026-11-18T02:55:33Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 497, "created_at": "2026-11-18T02:55:40Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 498, "created_at": "2026-11-18T02:55:47Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 499, "created_at": "2026-11-18T02:55:54Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 500, "created_at": "2026-11-18T02:56:01Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 501, "created_at": "2026-11-18T02:56:08Z"},
     {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 502, "created_at": "2026-11-18T02:56:15Z"}
   ]
   ```

5. **Conclusão.** Passou. 9 eventos de atuadores coincidiram com o histórico na recaptura.

## `GET http://127.0.0.1:8000/api/v1/channels/3540202/latest`

### Última leitura

1. **Descrição.** Consultar a entrada mais recente de atuadores no início e no fim de cada rodada.
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/channels/3540202/latest`. Corpo vazio em todas as chamadas.
3. **Resultado esperado.** HTTP 200, com ID, horário e três campos da última entrada persistida no canal.
4. **Resultado recebido.**

   Rodada original 1, início. HTTP `200`.

   ```json
   {
     "channel_id": 3540202,
     "fields": {
       "field1": 0,
       "field2": 1,
       "field3": 0
     },
     "entry_id": 406,
     "created_at": "2026-11-18T02:42:41Z"
   }
   ```

   Rodada original 1, fim. HTTP `200`.

   ```json
   {
     "channel_id": 3540202,
     "fields": {
       "field1": 0,
       "field2": 1,
       "field3": 0
     },
     "entry_id": 416,
     "created_at": "2026-11-18T02:43:52Z"
   }
   ```

   Rodada original 2, início. HTTP `200`.

   ```json
   {
     "channel_id": 3540202,
     "fields": {
       "field1": 1,
       "field2": 1,
       "field3": 0
     },
     "entry_id": 418,
     "created_at": "2026-11-18T02:46:27Z"
   }
   ```

   Rodada original 2, fim. HTTP `200`.

   ```json
   {
     "channel_id": 3540202,
     "fields": {
       "field1": 1,
       "field2": 1,
       "field3": 0
     },
     "entry_id": 429,
     "created_at": "2026-11-18T02:47:44Z"
   }
   ```

   Recaptura, início. HTTP `200`.

   ```json
   {
     "channel_id": 3540202,
     "fields": {
       "field1": 1,
       "field2": 1,
       "field3": 0
     },
     "entry_id": 493,
     "created_at": "2026-11-18T02:55:12Z"
   }
   ```

   Recaptura, fim. HTTP `200`.

   ```json
   {
     "channel_id": 3540202,
     "fields": {
       "field1": 1,
       "field2": 1,
       "field3": 0
     },
     "entry_id": 502,
     "created_at": "2026-11-18T02:56:15Z"
   }
   ```

5. **Conclusão.** Passou. As amostras iniciais coincidiram com o ThingSpeak. O ID avançou durante a recaptura.

## `WS ws://127.0.0.1:8000/api/v1/ws/readings`

### Primeira escuta

1. **Descrição.** Escutar por até 75 s (02:42:42–02:43:57, UTC).
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/ws/readings` com `Upgrade: websocket`, `Connection: Upgrade` e `Sec-WebSocket-Version: 13`. Corpo vazio e nenhum frame de aplicação enviado.
3. **Resultado esperado.** HTTP 101 e um JSON por nova publicação, com os mesmos campos do histórico REST.
4. **Resultado recebido.**

   HTTP `101 Switching Protocols`. Uma mensagem WebSocket por linha.

   ```jsonl
   {"channel_id": 3540202, "fields": {"field1": 0, "field2": 1, "field3": 0}, "entry_id": 407, "created_at": "2026-11-18T02:42:48Z"}
   {"channel_id": 3540202, "fields": {"field1": 0, "field2": 1, "field3": 0}, "entry_id": 408, "created_at": "2026-11-18T02:42:55Z"}
   {"channel_id": 3540202, "fields": {"field1": 0, "field2": 1, "field3": 0}, "entry_id": 409, "created_at": "2026-11-18T02:43:02Z"}
   {"channel_id": 3540202, "fields": {"field1": 0, "field2": 1, "field3": 0}, "entry_id": 410, "created_at": "2026-11-18T02:43:09Z"}
   {"channel_id": 3540202, "fields": {"field1": 0, "field2": 1, "field3": 0}, "entry_id": 411, "created_at": "2026-11-18T02:43:16Z"}
   {"channel_id": 3540202, "fields": {"field1": 0, "field2": 1, "field3": 0}, "entry_id": 412, "created_at": "2026-11-18T02:43:23Z"}
   {"channel_id": 3540202, "fields": {"field1": 0, "field2": 1, "field3": 0}, "entry_id": 413, "created_at": "2026-11-18T02:43:30Z"}
   {"channel_id": 3540202, "fields": {"field1": 0, "field2": 1, "field3": 0}, "entry_id": 414, "created_at": "2026-11-18T02:43:37Z"}
   {"channel_id": 3540202, "fields": {"field1": 0, "field2": 1, "field3": 0}, "entry_id": 415, "created_at": "2026-11-18T02:43:44Z"}
   {"channel_id": 3540202, "fields": {"field1": 0, "field2": 1, "field3": 0}, "entry_id": 416, "created_at": "2026-11-18T02:43:52Z"}
   {"channel_id": 3499366, "fields": {"field1": 29.5, "field2": 8.0, "field3": 365.0}, "entry_id": 815, "created_at": "2026-11-18T02:43:52Z"}
   ```

5. **Conclusão.** Passou nos dois canais. Os 10 eventos de atuadores e o evento de sensores coincidiram com o REST.

### Segunda escuta

1. **Descrição.** Escutar por até 75 s (02:46:29–02:47:44, UTC).
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/ws/readings` com `Upgrade: websocket`, `Connection: Upgrade` e `Sec-WebSocket-Version: 13`. Corpo vazio e nenhum frame de aplicação enviado.
3. **Resultado esperado.** HTTP 101 e um JSON por nova publicação, com os mesmos campos do histórico REST.
4. **Resultado recebido.**

   HTTP `101 Switching Protocols`. Uma mensagem WebSocket por linha.

   ```jsonl
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 419, "created_at": "2026-11-18T02:46:34Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 420, "created_at": "2026-11-18T02:46:41Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 421, "created_at": "2026-11-18T02:46:48Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 422, "created_at": "2026-11-18T02:46:55Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 423, "created_at": "2026-11-18T02:47:02Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 424, "created_at": "2026-11-18T02:47:09Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 425, "created_at": "2026-11-18T02:47:16Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 426, "created_at": "2026-11-18T02:47:23Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 427, "created_at": "2026-11-18T02:47:30Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 428, "created_at": "2026-11-18T02:47:37Z"}
   ```

5. **Conclusão.** Passou para atuadores, com 10 eventos confirmados no REST. O canal de sensores permaneceu na entrada `822`.

### Escuta da recaptura

1. **Descrição.** Escutar por até 60 s (02:55:17–02:56:17, UTC).
2. **Payload enviado.** `GET http://127.0.0.1:8000/api/v1/ws/readings` com `Upgrade: websocket`, `Connection: Upgrade` e `Sec-WebSocket-Version: 13`. Corpo vazio e nenhum frame de aplicação enviado.
3. **Resultado esperado.** HTTP 101 e um JSON por nova publicação, com os mesmos campos do histórico REST.
4. **Resultado recebido.**

   HTTP `101 Switching Protocols`. Uma mensagem WebSocket por linha.

   ```jsonl
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 494, "created_at": "2026-11-18T02:55:19Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 495, "created_at": "2026-11-18T02:55:26Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 496, "created_at": "2026-11-18T02:55:33Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 497, "created_at": "2026-11-18T02:55:40Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 498, "created_at": "2026-11-18T02:55:47Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 499, "created_at": "2026-11-18T02:55:54Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 500, "created_at": "2026-11-18T02:56:01Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 501, "created_at": "2026-11-18T02:56:08Z"}
   {"channel_id": 3540202, "fields": {"field1": 1, "field2": 1, "field3": 0}, "entry_id": 502, "created_at": "2026-11-18T02:56:15Z"}
   ```

5. **Conclusão.** Handshake aceito. Sensores: 0 eventos e 0 confirmações no REST. Atuadores: 9 eventos e 9 confirmações no REST.

A captura serial do Wokwi disponível para a rodada original continha apenas a inicialização dos sensores. A comparação dos valores usou os feeds do ThingSpeak.

## `GET https://api.thingspeak.com/channels/3499366/feeds.json`

### Feed de referência de sensores

1. **Descrição.** Consultar as últimas 15 entradas diretamente no ThingSpeak.
2. **Payload enviado.** `GET https://api.thingspeak.com/channels/3499366/feeds.json?results=15&api_key=%5BREDACTED%5D`. Corpo vazio.
3. **Resultado esperado.** HTTP 200 com o canal correto e os valores brutos das entradas usadas na comparação.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   {
     "channel": {
       "id": 3499366,
       "name": "Sensores Wokwi",
       "latitude": "0.0",
       "longitude": "0.0",
       "field1": "Temperatura (DHT22)",
       "field2": "Umidade (DHT22)",
       "field3": "Concentração Gás (MQ2)",
       "field4": "Estado Ar-condicionado",
       "field5": "Estado Umidificador",
       "field6": "Estado Ventilação",
       "created_at": "2026-09-18T14:45:45Z",
       "updated_at": "2026-09-18T18:31:47Z",
       "last_entry_id": 822
     },
     "feeds": [
       {
         "created_at": "2026-11-18T02:36:09Z",
         "entry_id": 808,
         "field1": "58.60",
         "field2": "8.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:36:24Z",
         "entry_id": 809,
         "field1": "58.60",
         "field2": "8.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:36:38Z",
         "entry_id": 810,
         "field1": "58.60",
         "field2": "8.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:36:52Z",
         "entry_id": 811,
         "field1": "58.60",
         "field2": "8.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:39:39Z",
         "entry_id": 812,
         "field1": "2.40",
         "field2": "8.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:39:53Z",
         "entry_id": 813,
         "field1": "17.60",
         "field2": "8.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:40:07Z",
         "entry_id": 814,
         "field1": "16.80",
         "field2": "8.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:43:52Z",
         "entry_id": 815,
         "field1": "29.50",
         "field2": "8.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:44:05Z",
         "entry_id": 816,
         "field1": "29.50",
         "field2": "8.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:44:19Z",
         "entry_id": 817,
         "field1": "29.50",
         "field2": "8.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:45:21Z",
         "entry_id": 818,
         "field1": "29.50",
         "field2": "28.00",
         "field3": "365.00",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:45:35Z",
         "entry_id": 819,
         "field1": "29.50",
         "field2": "28.00",
         "field3": "1555.57",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:45:49Z",
         "entry_id": 820,
         "field1": "29.50",
         "field2": "28.00",
         "field3": "1555.57",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:46:03Z",
         "entry_id": 821,
         "field1": "29.50",
         "field2": "28.00",
         "field3": "1555.57",
         "field4": null,
         "field5": null,
         "field6": null
       },
       {
         "created_at": "2026-11-18T02:46:17Z",
         "entry_id": 822,
         "field1": "29.50",
         "field2": "10.00",
         "field3": "1555.57",
         "field4": null,
         "field5": null,
         "field6": null
       }
     ]
   }
   ```

5. **Conclusão.** Passou. A última leitura e as cinco entradas do histórico da API coincidiram com o feed.

## `GET https://api.thingspeak.com/channels/3540202/feeds.json`

### Feed de referência de atuadores

1. **Descrição.** Consultar as últimas 15 entradas diretamente no ThingSpeak.
2. **Payload enviado.** `GET https://api.thingspeak.com/channels/3540202/feeds.json?results=15&api_key=%5BREDACTED%5D`. Corpo vazio.
3. **Resultado esperado.** HTTP 200 com o canal correto e os valores brutos das entradas usadas na comparação.
4. **Resultado recebido.**

   HTTP `200`.

   ```json
   {
     "channel": {
       "id": 3540202,
       "name": "Atuadores Wokwi",
       "latitude": "0.0",
       "longitude": "0.0",
       "field1": "Estado Ar-condicionado",
       "field2": "Estado Umidificador",
       "field3": "Estado Ventilação",
       "created_at": "2026-10-16T22:43:59Z",
       "updated_at": "2026-10-16T22:58:08Z",
       "last_entry_id": 493
     },
     "feeds": [
       {
         "created_at": "2026-11-18T02:53:34Z",
         "entry_id": 479,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:53:41Z",
         "entry_id": 480,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:53:48Z",
         "entry_id": 481,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:53:55Z",
         "entry_id": 482,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:54:02Z",
         "entry_id": 483,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:54:09Z",
         "entry_id": 484,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:54:16Z",
         "entry_id": 485,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:54:23Z",
         "entry_id": 486,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:54:30Z",
         "entry_id": 487,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:54:37Z",
         "entry_id": 488,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:54:44Z",
         "entry_id": 489,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:54:51Z",
         "entry_id": 490,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:54:58Z",
         "entry_id": 491,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:55:05Z",
         "entry_id": 492,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       },
       {
         "created_at": "2026-11-18T02:55:12Z",
         "entry_id": 493,
         "field1": "1",
         "field2": "1",
         "field3": "0"
       }
     ]
   }
   ```

5. **Conclusão.** Passou. A última leitura e as cinco entradas do histórico da API coincidiram com o feed.

## Verificações locais complementares

- `uv run ruff check src tests` passou.
- `uv run pytest --cov --cov-report=term-missing` passou fora do sandbox com 96 testes e 100% de cobertura de linhas e branches. O sandbox bloqueou o socket local usado pelo `TestClient`.
