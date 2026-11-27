FROM python:3.12-slim-bookworm
ADD --checksum=sha256:3c9d6da007d008a3822ab468318037285440055132c59fd659d7306e40f14258 --chmod=755 https://github.com/wokwi/wokwi-cli/releases/download/v0.29.1/wokwi-cli-linuxstatic-x64 /usr/local/bin/wokwi-cli
RUN pip install --no-cache-dir platformio==6.2.0
WORKDIR /sim/ESP32_Atuadores
COPY scripts/inject_env.py ../scripts/
COPY ESP32_Atuadores/platformio.ini ESP32_Atuadores/wokwi.toml ESP32_Atuadores/diagram.json ./
COPY ESP32_Atuadores/src src
# Pré-compila as bibliotecas sem incluir credenciais reais na imagem.
RUN MQTT_CLIENT_ID=build MQTT_USERNAME=build MQTT_PASSWORD=build pio run -j 2
CMD ["sh", "-ec", ": \"${WOKWI_CLI_TOKEN:?Defina WOKWI_CLI_TOKEN}\"; pio run -j 2; exec wokwi-cli . --timeout 0"]
