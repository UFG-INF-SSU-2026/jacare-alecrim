"""Mapeamento dos dois firmwares; nenhuma regra de controle é executada aqui."""

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Self

from dotenv import dotenv_values

from constants import (
    ACTUATOR_CHANNEL_ID,
    ACTUATOR_OFF,
    ACTUATOR_ON,
    COMMAND_APPLIED,
    COMMAND_REJECTED,
    DEFAULT_TOKEN_TTL_SECONDS,
    SENSOR_CHANNEL_ID,
)
from models.contracts import ChannelMetadata

DEFAULT_THINGSPEAK_BASE_URL: str = "https://api.thingspeak.com"
DEFAULT_CORS_ORIGINS: tuple[str, ...] = (
    "http://localhost:8081",
    "https://localhost:8081",
    "http://127.0.0.1:8081",
    "https://127.0.0.1:8081",
)

CHANNELS: dict[int, ChannelMetadata] = {
    SENSOR_CHANNEL_ID: {
        "name": "Sensores",
        "fields": {
            "field1": {"name": "Temperatura", "unit": "°C", "type": "float"},
            "field2": {"name": "Umidade", "unit": "%", "type": "float"},
            "field3": {"name": "Gás inflamável", "unit": "PPM", "type": "float"},
        },
    },
    ACTUATOR_CHANNEL_ID: {
        "name": "Atuadores",
        "fields": {
            "field1": {
                "name": "Ar-condicionado",
                "type": "integer",
                "states": {ACTUATOR_OFF: "desligado", ACTUATOR_ON: "ligado"},
            },
            "field2": {
                "name": "Umidificador",
                "type": "integer",
                "states": {ACTUATOR_OFF: "desligado", ACTUATOR_ON: "ligado"},
            },
            "field3": {
                "name": "Ventilação",
                "type": "integer",
                "states": {ACTUATOR_OFF: "desligado", ACTUATOR_ON: "ligado"},
            },
            "field4": {
                "name": "Limite de temperatura AC",
                "unit": "°C",
                "type": "float",
            },
            "field5": {
                "name": "ID do comando TalkBack",
                "type": "integer",
            },
            "field6": {
                "name": "Status da configuração",
                "type": "integer",
                "states": {
                    COMMAND_REJECTED: "rejeitado",
                    COMMAND_APPLIED: "aplicado",
                },
            },
        },
    },
}


def _read_env_values() -> dict[str, str | None]:
    project_root = Path(__file__).resolve().parent.parent
    return {**dotenv_values(project_root / ".env"), **os.environ}


def _parse_cors_origins(raw: str | None) -> tuple[str, ...]:
    if raw is None:
        return DEFAULT_CORS_ORIGINS
    if not raw.strip():
        return ()
    return tuple(origin.strip() for origin in raw.split(",") if origin.strip())


def _parse_optional_int(raw: str | None, name: str) -> int | None:
    text = (raw or "").strip()
    if not text:
        return None
    try:
        return int(text)
    except ValueError:
        raise ValueError(f"{name} deve ser inteiro") from None


@dataclass
class Settings:
    read_keys: dict[int, str] = field(default_factory=dict, repr=False)
    client_id: str = field(default="", repr=False)
    username: str = field(default="", repr=False)
    password: str = field(default="", repr=False)
    thingspeak_base_url: str = DEFAULT_THINGSPEAK_BASE_URL
    talkback_id: int | None = None
    talkback_api_key: str = field(default="", repr=False)
    auth_secret: str = field(default="", repr=False)
    viewer_username: str = "viewer"
    viewer_password: str = field(default="", repr=False)
    operator_username: str = "operator"
    operator_password: str = field(default="", repr=False)
    token_ttl_seconds: int = DEFAULT_TOKEN_TTL_SECONDS
    cors_origins: tuple[str, ...] = DEFAULT_CORS_ORIGINS

    def __post_init__(self) -> None:
        if set(self.read_keys) - CHANNELS.keys():
            raise ValueError("Canal não identificado no firmware")
        credentials = (self.client_id, self.username, self.password)
        if any(credentials) and not all(credentials):
            raise ValueError("Preencha as três credenciais MQTT Device")
        auth_creds = (self.auth_secret, self.viewer_password, self.operator_password)
        if any(auth_creds) and not all(auth_creds):
            raise ValueError(
                "Preencha AUTH_SECRET, AUTH_VIEWER_PASSWORD e AUTH_OPERATOR_PASSWORD"
            )
        if self.viewer_username == self.operator_username:
            raise ValueError("Usuários viewer e operator devem ser distintos")
        if self.token_ttl_seconds <= 0:
            raise ValueError("AUTH_TOKEN_TTL_SECONDS deve ser positivo")
        if (self.talkback_id is not None) != bool(self.talkback_api_key):
            raise ValueError(
                "Preencha THINGSPEAK_TALKBACK_ID e THINGSPEAK_TALKBACK_API_KEY"
            )
        if self.talkback_id is not None and self.talkback_id <= 0:
            raise ValueError("THINGSPEAK_TALKBACK_ID deve ser positivo")
        self.thingspeak_base_url = self.thingspeak_base_url.strip().rstrip("/")
        if not self.thingspeak_base_url.startswith(("http://", "https://")):
            raise ValueError("THINGSPEAK_BASE_URL inválida")

    @classmethod
    def load_cors_origins(cls) -> tuple[str, ...]:
        return _parse_cors_origins(_read_env_values().get("CORS_ALLOWED_ORIGINS"))

    @classmethod
    def load(cls) -> Self:
        values = _read_env_values()
        ttl = _parse_optional_int(
            values.get("AUTH_TOKEN_TTL_SECONDS"), "AUTH_TOKEN_TTL_SECONDS"
        )
        return cls(
            read_keys={
                c: values.get(f"THINGSPEAK_READ_KEY_{c}") or "" for c in CHANNELS
            },
            client_id=values.get("THINGSPEAK_MQTT_CLIENT_ID") or "",
            username=values.get("THINGSPEAK_MQTT_USERNAME") or "",
            password=values.get("THINGSPEAK_MQTT_PASSWORD") or "",
            thingspeak_base_url=(
                values.get("THINGSPEAK_BASE_URL") or DEFAULT_THINGSPEAK_BASE_URL
            ),
            talkback_id=_parse_optional_int(
                values.get("THINGSPEAK_TALKBACK_ID"), "THINGSPEAK_TALKBACK_ID"
            ),
            talkback_api_key=values.get("THINGSPEAK_TALKBACK_API_KEY") or "",
            auth_secret=values.get("AUTH_SECRET") or "",
            viewer_username=(values.get("AUTH_VIEWER_USERNAME") or "").strip()
            or "viewer",
            viewer_password=values.get("AUTH_VIEWER_PASSWORD") or "",
            operator_username=(values.get("AUTH_OPERATOR_USERNAME") or "").strip()
            or "operator",
            operator_password=values.get("AUTH_OPERATOR_PASSWORD") or "",
            token_ttl_seconds=ttl if ttl is not None else DEFAULT_TOKEN_TTL_SECONDS,
            cors_origins=_parse_cors_origins(values.get("CORS_ALLOWED_ORIGINS")),
        )
