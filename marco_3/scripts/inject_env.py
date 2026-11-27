"""PlatformIO pre-script: injeta segredos MQTT como macros de compilação.

Lê `.env` na pasta do projeto (ESP32_Sensores/ ou ESP32_Atuadores/); variáveis
de ambiente do processo (ex.: CI) prevalecem. Os valores nunca vão para o git.
"""

import os
from pathlib import Path

Import("env")  # noqa: F821  (fornecido pelo PlatformIO/SCons)

REQUIRED = ("MQTT_CLIENT_ID", "MQTT_USERNAME", "MQTT_PASSWORD")


def read_dotenv(path: Path) -> dict:
    values = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, _, value = line.partition("=")
                values[key.strip()] = value.strip().strip('"').strip("'")
    return values


values = {**read_dotenv(Path(env["PROJECT_DIR"]) / ".env"), **os.environ}  # noqa: F821
missing = [k for k in REQUIRED if not values.get(k)]
if missing:
    print("AVISO: segredos ausentes (%s); copie .env.example para .env." % ", ".join(missing))
for key in REQUIRED:
    if values.get(key):
        env.Append(CPPDEFINES=[(key, env.StringifyMacro(values[key]))])  # noqa: F821
