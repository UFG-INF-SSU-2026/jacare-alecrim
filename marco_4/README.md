# Jacaré Alecrim com Docker Compose

Na raiz que contém os dois projetos, execute:

```bash
docker compose up --build
```

A API fica em http://127.0.0.1:8000/docs. Use `docker compose logs -f sensores atuadores` para acompanhar as saídas seriais e `docker compose down` para encerrar.

Para testar alterações em `wokwi/ESP32_Sensores/diagram.json`, inicie com `docker compose up --build --watch`. A cada salvamento, o Compose sincroniza o arquivo e reinicia apenas `sensores`. Após a reconexão MQTT, a serial mostra temperatura, umidade e gás medidos pelo firmware.

## Credenciais e requisitos

1. Use Docker Engine com BuildKit recente (Dockerfile com `ADD --checksum` e `--chmod`) e Compose v2.24+ ou v5. As imagens das placas usam Linux amd64. O build precisa baixar a toolchain do ESP32 e as bibliotecas nos registries.
2. Se ainda não existir, copie `.env.example` para `.env` na raiz. Preencha `WOKWI_CLI_TOKEN` com um token do painel Wokwi CI e verifique se a conta permite duas sessões simultâneas e tem tempo de simulação disponível. A licença da extensão do VS Code é separada. [Wokwi CI](https://wokwi.com/dashboard/ci) · [Uso do CLI](https://docs.wokwi.com/wokwi-ci/cli-usage)
3. No mesmo arquivo, preencha os grupos `SENSORES_MQTT_*` e `ATUADORES_MQTT_*` com dois MQTT Devices distintos. O primeiro precisa publicar no canal 3499366 e assinar o 3540202. O segundo precisa publicar no 3540202 e assinar o 3499366. Substitua as credenciais anteriormente versionadas ao provisionar os dispositivos.
4. Para o backend, use `backend/.env` (modelo em `backend/.env.example`). Configure as Read API Keys dos canais privados e um terceiro MQTT Device com permissão de assinatura nos dois canais para o WebSocket. Evite rodar instâncias paralelas com o mesmo Client ID.

Cada imagem de ESP32 compila o seu firmware com PlatformIO usando valores de build sem acesso ao broker. Na inicialização, o PlatformIO gera o header com as variáveis do serviço e recompila o firmware antes de chamar `wokwi-cli . --timeout 0`. O binário enviado ao simulador contém as credenciais desse dispositivo. Trate os artefatos de execução como segredos. A imagem distribuível dispensa credenciais de build.

## Comunicação e disponibilidade

Os três serviços compartilham a rede padrão do Compose. Nela a API responde em `http://backend:8000`. Só o backend publica uma porta no host, restrita ao loopback. As placas aguardam o health check HTTP da API antes de iniciar em paralelo. O backend pode servir histórico com as placas desligadas.

Cada CLI usa o serviço de simulação do Wokwi. Os ESP32 virtuais se conectam à rede Wi-Fi simulada e trocam mensagens pelo broker externo `mqtt3.thingspeak.com:8883`. O firmware atuador decide as saídas, publica os estados, e o sensor assina esse retorno. O backend consulta `api.thingspeak.com` por HTTPS para histórico e última leitura, e distribui eventos MQTT pelo WebSocket. Os nomes DNS do Compose endereçam os containers locais. O caminho da telemetria passa pelos serviços externos e exige internet.

O firmware tenta reconectar Wi-Fi e MQTT, e o cliente MQTT do backend reconecta em segundo plano. Se o CLI sair com erro, o Compose tenta reiniciar o container até três vezes. O Wokwi controla as cotas e a disponibilidade da simulação remota. Para ajustar sensores graficamente, use os mesmos projetos na extensão Wokwi do VS Code.

## Verificar a integração

```bash
docker compose ps -a
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:8000/api/v1/channels/3499366/latest
curl -fsS http://127.0.0.1:8000/api/v1/channels/3540202/latest
```

Com ambas as placas executando, observe nos logs a conexão MQTT, o recebimento de dados e os estados dos atuadores. Repita as duas consultas e verifique que `entry_id` avança e `created_at` corresponde à sessão. Com o MQTT do backend configurado, conecte um cliente WebSocket a `ws://127.0.0.1:8000/api/v1/ws/readings` e confira eventos novos dos dois canais. Uma resposta de saúde ou uma leitura antiga confirma apenas a etapa consultada.
