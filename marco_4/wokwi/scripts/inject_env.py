"""PlatformIO pre-script: gera header com segredos MQTT em tempo de build.

Lê `.env` na pasta do projeto (ESP32_Sensores/ ou ESP32_Atuadores/); variáveis
de ambiente não-vazias do processo (ex.: Docker/CI) prevalecem. Gera um header
em $BUILD_DIR/generated para evitar recompilar bibliotecas ao trocar credenciais.
"""

import json
import os
from pathlib import Path

Import("env")  # noqa: F821  (fornecido pelo PlatformIO/SCons)

REQUIRED = ("MQTT_CLIENT_ID", "MQTT_USERNAME", "MQTT_PASSWORD")
OPTIONAL = ("TALKBACK_ID", "TALKBACK_API_KEY")


def read_dotenv(path: Path) -> dict:
    values = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, _, value = line.partition("=")
                values[key.strip()] = value.strip().strip('"').strip("'")
    return values


env_overrides = {k: v for k, v in os.environ.items() if v}
values = {**read_dotenv(Path(env["PROJECT_DIR"]) / ".env"), **env_overrides}  # noqa: F821

missing = [k for k in REQUIRED if not values.get(k)]
if missing:
    raise ValueError(
        "Defina %s no .env ou no ambiente para compilar o firmware" % ", ".join(missing)
    )

directory = Path(env.subst("$BUILD_DIR")) / "generated"  # noqa: F821
directory.mkdir(parents=True, exist_ok=True)
lines = [f"#define {key} {json.dumps(values[key])}" for key in REQUIRED]
lines.extend(
    f"#define {key} {json.dumps(values.get(key) or '')}" for key in OPTIONAL
)
header = directory / "mqtt_secrets.h"
content = "\n".join(lines) + "\n"
if not header.exists() or header.read_text(encoding="utf-8") != content:
    header.write_text(content, encoding="utf-8")
env.Append(CPPPATH=[str(directory)])  # noqa: F821
