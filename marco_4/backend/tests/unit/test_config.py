from pathlib import Path
from typing import TypedDict

import pytest

from config import DEFAULT_CORS_ORIGINS, Settings
from constants import ACTUATOR_CHANNEL_ID, DEFAULT_TOKEN_TTL_SECONDS, SENSOR_CHANNEL_ID


class SettingsOverrides(TypedDict, total=False):
    read_keys: dict[int, str]
    client_id: str
    username: str
    password: str
    thingspeak_base_url: str
    talkback_id: int | None
    talkback_api_key: str
    auth_secret: str
    viewer_username: str
    viewer_password: str
    operator_username: str
    operator_password: str
    token_ttl_seconds: int


ENV_KEYS: tuple[str, ...] = (
    f"THINGSPEAK_READ_KEY_{SENSOR_CHANNEL_ID}",
    f"THINGSPEAK_READ_KEY_{ACTUATOR_CHANNEL_ID}",
    "THINGSPEAK_BASE_URL",
    "THINGSPEAK_MQTT_CLIENT_ID",
    "THINGSPEAK_MQTT_USERNAME",
    "THINGSPEAK_MQTT_PASSWORD",
    "THINGSPEAK_TALKBACK_ID",
    "THINGSPEAK_TALKBACK_API_KEY",
    "AUTH_SECRET",
    "AUTH_VIEWER_USERNAME",
    "AUTH_VIEWER_PASSWORD",
    "AUTH_OPERATOR_USERNAME",
    "AUTH_OPERATOR_PASSWORD",
    "AUTH_TOKEN_TTL_SECONDS",
    "CORS_ALLOWED_ORIGINS",
)


@pytest.fixture
def settings_env(monkeypatch: pytest.MonkeyPatch) -> dict[str, str | None]:
    values: dict[str, str | None] = {}
    monkeypatch.setattr("config.dotenv_values", lambda path: values)
    for key in ENV_KEYS:
        monkeypatch.delenv(key, raising=False)
    return values


@pytest.mark.parametrize(
    "values",
    [
        {"client_id": "test"},
        {"username": "test"},
        {"password": "test"},
        {"client_id": "test", "username": "test"},
        {"read_keys": {1: "test"}},
        {"auth_secret": "s"},
        {"auth_secret": "s", "viewer_password": "v"},
        {"viewer_username": "same", "operator_username": "same"},
        {"token_ttl_seconds": 0},
        {"talkback_id": 123},
        {"talkback_api_key": "tb-key"},
        {"talkback_id": 0, "talkback_api_key": "tb-key"},
        {"thingspeak_base_url": "ftp://invalid"},
    ],
    ids=[
        "client-only",
        "username-only",
        "password-only",
        "missing-password",
        "unknown-channel",
        "auth-secret-only",
        "missing-operator-password",
        "duplicate-usernames",
        "non-positive-ttl",
        "talkback-id-only",
        "talkback-key-only",
        "non-positive-talkback-id",
        "invalid-base-url",
    ],
)
def test_settings_reject_invalid_configuration(values: SettingsOverrides) -> None:
    with pytest.raises(ValueError):
        Settings(**values)


def test_settings_loads_root_env_from_another_working_directory(
    settings_env: dict[str, str | None], monkeypatch: pytest.MonkeyPatch
) -> None:
    expected = Path(__file__).resolve().parents[2] / ".env"

    def load_env(path: Path) -> dict[str, str]:
        assert path == expected
        return {f"THINGSPEAK_READ_KEY_{SENSOR_CHANNEL_ID}": "test-file-key"}

    monkeypatch.setattr("config.dotenv_values", load_env)
    monkeypatch.chdir(Path(__file__).resolve().parent)
    assert Settings.load().read_keys[SENSOR_CHANNEL_ID] == "test-file-key"


@pytest.mark.parametrize("value", [None, ""], ids=["without-value", "empty"])
def test_load_normalizes_empty_file_values(
    settings_env: dict[str, str | None], value: str | None
) -> None:
    settings_env.update(
        {
            f"THINGSPEAK_READ_KEY_{SENSOR_CHANNEL_ID}": value,
            f"THINGSPEAK_READ_KEY_{ACTUATOR_CHANNEL_ID}": value,
            "THINGSPEAK_MQTT_CLIENT_ID": value,
            "THINGSPEAK_MQTT_USERNAME": value,
            "THINGSPEAK_MQTT_PASSWORD": value,
            "THINGSPEAK_TALKBACK_ID": value,
            "THINGSPEAK_TALKBACK_API_KEY": value,
            "AUTH_SECRET": value,
            "AUTH_VIEWER_PASSWORD": value,
            "AUTH_OPERATOR_PASSWORD": value,
            "AUTH_TOKEN_TTL_SECONDS": value,
        }
    )
    assert Settings.load() == Settings(
        read_keys={SENSOR_CHANNEL_ID: "", ACTUATOR_CHANNEL_ID: ""}
    )


def test_load_defaults_when_no_values_are_configured(
    settings_env: dict[str, str | None],
) -> None:
    loaded = Settings.load()
    assert loaded == Settings(
        read_keys={SENSOR_CHANNEL_ID: "", ACTUATOR_CHANNEL_ID: ""}
    )
    assert loaded.token_ttl_seconds == DEFAULT_TOKEN_TTL_SECONDS
    assert loaded.cors_origins == DEFAULT_CORS_ORIGINS
    assert Settings.load_cors_origins() == DEFAULT_CORS_ORIGINS


@pytest.mark.parametrize("source", ["file", "process", "override"])
def test_load_all_credentials_and_process_precedence(
    settings_env: dict[str, str | None], monkeypatch: pytest.MonkeyPatch, source: str
) -> None:
    values = {
        f"THINGSPEAK_READ_KEY_{SENSOR_CHANNEL_ID}": "sensor-key",
        f"THINGSPEAK_READ_KEY_{ACTUATOR_CHANNEL_ID}": "actuator-key",
        "THINGSPEAK_BASE_URL": "http://127.0.0.1:9000/",
        "THINGSPEAK_MQTT_CLIENT_ID": "client-id",
        "THINGSPEAK_MQTT_USERNAME": "username",
        "THINGSPEAK_MQTT_PASSWORD": "password",
        "THINGSPEAK_TALKBACK_ID": "777",
        "THINGSPEAK_TALKBACK_API_KEY": "tb-secret",
        "AUTH_SECRET": "hmac-secret",
        "AUTH_VIEWER_USERNAME": "nurse",
        "AUTH_VIEWER_PASSWORD": "v-password",
        "AUTH_OPERATOR_USERNAME": "doctor",
        "AUTH_OPERATOR_PASSWORD": "o-password",
        "AUTH_TOKEN_TTL_SECONDS": "1200",
        "CORS_ALLOWED_ORIGINS": "https://app.local, http://localhost:8081",
    }
    if source == "file":
        settings_env.update(values)
    else:
        if source == "override":
            settings_env.update({key: "file-value" for key in values})
        for key, value in values.items():
            monkeypatch.setenv(key, value)

    assert Settings.load() == Settings(
        read_keys={
            SENSOR_CHANNEL_ID: "sensor-key",
            ACTUATOR_CHANNEL_ID: "actuator-key",
        },
        thingspeak_base_url="http://127.0.0.1:9000",
        client_id="client-id",
        username="username",
        password="password",
        talkback_id=777,
        talkback_api_key="tb-secret",
        auth_secret="hmac-secret",
        viewer_username="nurse",
        viewer_password="v-password",
        operator_username="doctor",
        operator_password="o-password",
        token_ttl_seconds=1200,
        cors_origins=("https://app.local", "http://localhost:8081"),
    )


def test_load_merges_file_and_process_values(
    settings_env: dict[str, str | None], monkeypatch: pytest.MonkeyPatch
) -> None:
    settings_env.update(
        {
            f"THINGSPEAK_READ_KEY_{SENSOR_CHANNEL_ID}": "sensor-key",
            "THINGSPEAK_MQTT_CLIENT_ID": "client-id",
            "THINGSPEAK_MQTT_USERNAME": "username",
            "CORS_ALLOWED_ORIGINS": "",
        }
    )
    monkeypatch.setenv(f"THINGSPEAK_READ_KEY_{ACTUATOR_CHANNEL_ID}", "actuator-key")
    monkeypatch.setenv("THINGSPEAK_MQTT_PASSWORD", "password")

    loaded = Settings.load()
    assert loaded == Settings(
        read_keys={
            SENSOR_CHANNEL_ID: "sensor-key",
            ACTUATOR_CHANNEL_ID: "actuator-key",
        },
        client_id="client-id",
        username="username",
        password="password",
        cors_origins=(),
    )
    assert Settings.load_cors_origins() == ()


def test_load_empty_process_values_override_file(
    settings_env: dict[str, str | None], monkeypatch: pytest.MonkeyPatch
) -> None:
    for key in (
        f"THINGSPEAK_READ_KEY_{SENSOR_CHANNEL_ID}",
        f"THINGSPEAK_READ_KEY_{ACTUATOR_CHANNEL_ID}",
        "THINGSPEAK_MQTT_CLIENT_ID",
        "THINGSPEAK_MQTT_USERNAME",
        "THINGSPEAK_MQTT_PASSWORD",
    ):
        settings_env[key] = "file-value"
        monkeypatch.setenv(key, "")

    assert Settings.load() == Settings(
        read_keys={SENSOR_CHANNEL_ID: "", ACTUATOR_CHANNEL_ID: ""}
    )


@pytest.mark.parametrize("source", ["file", "process"])
@pytest.mark.parametrize("missing", ["CLIENT_ID", "USERNAME", "PASSWORD"])
def test_load_rejects_partial_mqtt_credentials(
    settings_env: dict[str, str | None],
    monkeypatch: pytest.MonkeyPatch,
    source: str,
    missing: str,
) -> None:
    for name in ("CLIENT_ID", "USERNAME", "PASSWORD"):
        if name != missing:
            key = f"THINGSPEAK_MQTT_{name}"
            if source == "file":
                settings_env[key] = "test-value"
            else:
                monkeypatch.setenv(key, "test-value")

    with pytest.raises(ValueError, match="Preencha as três credenciais MQTT Device"):
        Settings.load()


def test_load_rejects_partial_credentials_after_empty_override(
    settings_env: dict[str, str | None], monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in ("CLIENT_ID", "USERNAME", "PASSWORD"):
        settings_env[f"THINGSPEAK_MQTT_{name}"] = "file-value"
    monkeypatch.setenv("THINGSPEAK_MQTT_PASSWORD", "")

    with pytest.raises(ValueError, match="Preencha as três credenciais MQTT Device"):
        Settings.load()


@pytest.mark.parametrize(
    "key,value",
    [
        ("THINGSPEAK_TALKBACK_ID", "abc"),
        ("AUTH_TOKEN_TTL_SECONDS", "abc"),
    ],
)
def test_load_rejects_non_integer_numeric_env(
    settings_env: dict[str, str | None], key: str, value: str
) -> None:
    settings_env[key] = value
    with pytest.raises(ValueError, match="deve ser inteiro"):
        Settings.load()
