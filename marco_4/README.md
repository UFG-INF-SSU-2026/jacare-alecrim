# Jacaré Alecrim com Docker Compose

Na raiz que contém os dois projetos (`marco_4/`), execute:

```bash
docker compose up --build
```

O serviço `cert-init` gera automaticamente os certificados TLS locais em `marco_4/certs/` caso ainda não existam e ajusta permissões para o container não-root (`UID 65534`), funcionando igualmente no Linux e no Windows (Docker Desktop com WSL2). Para usar certificado confiável via `mkcert`, execute opcionalmente `bash scripts/generate_certs.sh` antes de subir o Compose.

A API fica em `https://127.0.0.1:8443/docs`. Use `docker compose logs -f sensores atuadores` para acompanhar as saídas seriais e `docker compose down` para encerrar.

Para testar alterações em `wokwi/ESP32_Sensores/diagram.json`, inicie com `docker compose up --build --watch`. A cada salvamento, o Compose sincroniza o arquivo e reinicia apenas `sensores`. Após a reconexão MQTT, a serial mostra temperatura, umidade e gás medidos pelo firmware.

## Credenciais e requisitos

1. Use Docker Engine com BuildKit recente (Dockerfile com `ADD --checksum` e `--chmod`) e Compose v2.24+ ou v5. As imagens das placas usam Linux amd64. O build precisa baixar a toolchain do ESP32 e as bibliotecas nos registries.
2. Se ainda não existir, copie `.env.example` para `.env` na raiz (`marco_4/.env`). Preencha `WOKWI_CLI_TOKEN` com um token do painel Wokwi CI e verifique se a conta permite duas sessões simultâneas e tem tempo de simulação disponível. A licença da extensão do VS Code é separada. [Wokwi CI](https://wokwi.com/dashboard/ci) · [Uso do CLI](https://docs.wokwi.com/wokwi-ci/cli-usage)
3. No mesmo arquivo, preencha os grupos `SENSORES_MQTT_*` e `ATUADORES_MQTT_*` com dois MQTT Devices distintos. O primeiro precisa publicar no canal 3499366 e assinar o 3540202. O segundo precisa publicar no 3540202 e assinar o 3499366. Opcionalmente preencha `ATUADORES_TALKBACK_ID` e `ATUADORES_TALKBACK_API_KEY` para o `ESP32_Atuadores` receber comandos do app via ThingSpeak TalkBack.
4. Para o backend, use `backend/.env` (modelo em `backend/.env.example`). Configure as Read API Keys dos canais privados, um terceiro MQTT Device com permissão de assinatura nos dois canais para o WebSocket, as credenciais TalkBack (`THINGSPEAK_TALKBACK_ID`, `THINGSPEAK_TALKBACK_API_KEY`) e as variáveis de autenticação (`AUTH_SECRET`, `AUTH_VIEWER_PASSWORD`, `AUTH_OPERATOR_PASSWORD`). Evite rodar instâncias paralelas com o mesmo Client ID.

Cada imagem de ESP32 compila o seu firmware com PlatformIO usando valores de build sem acesso ao broker. Na inicialização, o PlatformIO gera o header com as variáveis do serviço e recompila o firmware antes de chamar `wokwi-cli . --timeout 0`. O binário enviado ao simulador contém as credenciais desse dispositivo. Trate os artefatos de execução como segredos. A imagem distribuível dispensa credenciais de build.

## Comunicação e disponibilidade

Os três serviços compartilham a rede padrão do Compose. Nela a API responde em `https://backend:8443` (com `certs/cert.pem` montado em `/certs`). Só o backend publica uma porta no host, restrita ao loopback (`127.0.0.1:8443`). As placas aguardam o health check HTTPS da API antes de iniciar em paralelo. O backend pode servir histórico com as placas desligadas.

Cada CLI usa o serviço de simulação do Wokwi. Os ESP32 virtuais se conectam à rede Wi-Fi simulada, trocam mensagens pelo broker externo `mqtt3.thingspeak.com:8883` e o `ESP32_Atuadores` consulta a fila TalkBack via HTTPS (`api.thingspeak.com`). O firmware atuador decide as saídas, valida o limite do ar-condicionado (`16.0 °C` a `32.0 °C`) e publica estados + confirmação em `field4..field6` do canal `3540202`. O backend consulta `api.thingspeak.com` por HTTPS e distribui eventos MQTT pelo `WSS /api/v1/ws/readings`.

## Verificar a integração (HTTPS/WSS, Auth e TalkBack)

```bash
docker compose ps -a
curl -fsS --cacert certs/cert.pem https://127.0.0.1:8443/health

# 1. Rejeição de usuário inválido (esperado: HTTP 401)
curl -i --cacert certs/cert.pem -X POST https://127.0.0.1:8443/api/v1/auth/login \
  -H 'Content-Type: application/json' -d '{"username":"invalido","password":"123"}'

# 2. Login como viewer e leitura protegida
TOKEN_VIEWER=$(curl -fsS --cacert certs/cert.pem -X POST https://127.0.0.1:8443/api/v1/auth/login \
  -H 'Content-Type: application/json' -d '{"username":"viewer","password":"<AUTH_VIEWER_PASSWORD>"}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["access_token"])')
curl -fsS --cacert certs/cert.pem -H "Authorization: Bearer $TOKEN_VIEWER" https://127.0.0.1:8443/api/v1/channels/3499366/latest

# 3. Rejeição de acesso sem permissão (viewer tentando escrita -> esperado: HTTP 403)
curl -i --cacert certs/cert.pem -X POST https://127.0.0.1:8443/api/v1/actuators/ac-threshold \
  -H "Authorization: Bearer $TOKEN_VIEWER" -H 'Content-Type: application/json' -d '{"threshold_c":24.5}'

# 4. Login como operator e envio/confirmação de limite do AC
TOKEN_OP=$(curl -fsS --cacert certs/cert.pem -X POST https://127.0.0.1:8443/api/v1/auth/login \
  -H 'Content-Type: application/json' -d '{"username":"operator","password":"<AUTH_OPERATOR_PASSWORD>"}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["access_token"])')
curl -i --cacert certs/cert.pem -X POST https://127.0.0.1:8443/api/v1/actuators/ac-threshold \
  -H "Authorization: Bearer $TOKEN_OP" -H 'Content-Type: application/json' -d '{"threshold_c":24.5}'
curl -fsS --cacert certs/cert.pem -H "Authorization: Bearer $TOKEN_OP" https://127.0.0.1:8443/api/v1/actuators/ac-threshold
```
