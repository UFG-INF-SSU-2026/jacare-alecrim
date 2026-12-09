"""Integration tests for FastAPI lifespan, real .env loading, and shutdown."""

import logging
from http import HTTPStatus
from pathlib import Path
from typing import NoReturn
from unittest.mock import Mock

import httpx
import pytest
from fastapi.testclient import TestClient
from paho.mqtt.enums import CallbackAPIVersion

from constants import (
    ACTUATOR_CHANNEL_ID,
    MQTT_KEEPALIVE_SECONDS,
    MQTT_TLS_PORT,
    SENSOR_CHANNEL_ID,
)
from main import create_app
from models.contracts import Reading

pytestmark: pytest.MarkDecorator = pytest.mark.integration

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


def reject_request(request: httpx.Request) -> NoReturn:
    pytest.fail(f"Unexpected HTTP request: {request.method} {request.url.path}")


@pytest.fixture(autouse=True)
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr("config.__file__", str(tmp_path / "src" / "config.py"))
    for key in ENV_KEYS:
        monkeypatch.delenv(key, raising=False)
    return tmp_path / ".env"


def test_lifespan_loads_real_dotenv_read_keys_without_mqtt(
    isolated_env: Path,
    sensor_payload: dict[str, object],
    expected_sensor: Reading,
    caplog: pytest.LogCaptureFixture,
) -> None:
    isolated_env.write_text(
        f"THINGSPEAK_READ_KEY_{SENSOR_CHANNEL_ID}=file-sensor-key\n"
        f"THINGSPEAK_READ_KEY_{ACTUATOR_CHANNEL_ID}=file-actuator-key\n"
        "THINGSPEAK_MQTT_CLIENT_ID=\n"
        "THINGSPEAK_MQTT_USERNAME=\n"
        "THINGSPEAK_MQTT_PASSWORD=\n"
        "AUTH_SECRET=dotenv-secret\n"
        "AUTH_VIEWER_PASSWORD=viewer-pass\n"
        "AUTH_OPERATOR_PASSWORD=operator-pass\n",
        encoding="utf-8",
    )
    captured_requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_requests.append(request)
        return httpx.Response(HTTPStatus.OK, json=sensor_payload)

    app = create_app(settings=None, transport=httpx.MockTransport(handler))
    with (
        caplog.at_level(logging.WARNING, logger="models.live"),
        TestClient(app) as client,
    ):
        assert "MQTT desabilitado: credenciais ausentes" in caplog.text
        assert app.state.live.client is None

        health = client.get("/health")
        assert health.status_code == HTTPStatus.OK
        assert health.json() == {"status": "ok"}

        login = client.post(
            "/api/v1/auth/login",
            json={"username": "viewer", "password": "viewer-pass"},
        )
        assert login.status_code == HTTPStatus.OK
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        channels = client.get("/api/v1/channels", headers=headers)
        assert channels.status_code == HTTPStatus.OK
        assert [item["channel_id"] for item in channels.json()] == [
            SENSOR_CHANNEL_ID,
            ACTUATOR_CHANNEL_ID,
        ]

        latest = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/latest", headers=headers
        )
        assert latest.status_code == HTTPStatus.OK
        assert latest.json() == expected_sensor
        assert len(captured_requests) == 1
        assert captured_requests[0].url.params["api_key"] == "file-sensor-key"

    assert app.state.http.is_closed
    assert app.state.live.stopping
    assert not app.state.live.tasks
    assert not app.state.live.sockets


def test_lifespan_process_env_overrides_real_dotenv(
    isolated_env: Path,
    monkeypatch: pytest.MonkeyPatch,
    sensor_payload: dict[str, object],
    expected_sensor: Reading,
) -> None:
    isolated_env.write_text(
        f"THINGSPEAK_READ_KEY_{SENSOR_CHANNEL_ID}=file-sensor-key\n"
        "AUTH_SECRET=dotenv-secret\n"
        "AUTH_VIEWER_PASSWORD=viewer-pass\n"
        "AUTH_OPERATOR_PASSWORD=operator-pass\n",
        encoding="utf-8",
    )
    monkeypatch.setenv(f"THINGSPEAK_READ_KEY_{SENSOR_CHANNEL_ID}", "process-sensor-key")
    captured_requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_requests.append(request)
        return httpx.Response(HTTPStatus.OK, json=sensor_payload)

    app = create_app(settings=None, transport=httpx.MockTransport(handler))
    with TestClient(app) as client:
        login = client.post(
            "/api/v1/auth/login",
            json={"username": "viewer", "password": "viewer-pass"},
        )
        assert login.status_code == HTTPStatus.OK
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        response = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/latest", headers=headers
        )
        assert response.status_code == HTTPStatus.OK
        assert response.json() == expected_sensor
        assert len(captured_requests) == 1
        assert captured_requests[0].url.params["api_key"] == "process-sensor-key"

    assert app.state.http.is_closed


def test_lifespan_starts_and_stops_mqtt_from_real_dotenv(
    isolated_env: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    isolated_env.write_text(
        "THINGSPEAK_MQTT_CLIENT_ID=env-client-id\n"
        "THINGSPEAK_MQTT_USERNAME=env-username\n"
        "THINGSPEAK_MQTT_PASSWORD=env-password\n",
        encoding="utf-8",
    )
    mqtt_client = Mock()
    mqtt_factory = Mock(return_value=mqtt_client)
    monkeypatch.setattr("models.live.mqtt.Client", mqtt_factory)

    app = create_app(settings=None, transport=httpx.MockTransport(reject_request))
    with TestClient(app) as client:
        mqtt_factory.assert_called_once_with(
            CallbackAPIVersion.VERSION2, client_id="env-client-id"
        )
        mqtt_client.username_pw_set.assert_called_once_with(
            "env-username", "env-password"
        )
        mqtt_client.tls_set.assert_called_once_with()
        mqtt_client.connect_async.assert_called_once_with(
            "mqtt3.thingspeak.com", MQTT_TLS_PORT, MQTT_KEEPALIVE_SECONDS
        )
        mqtt_client.loop_start.assert_called_once_with()
        assert app.state.live.client is mqtt_client

        response = client.get("/health")
        assert response.status_code == HTTPStatus.OK
        assert response.json() == {"status": "ok"}

    mqtt_client.disconnect.assert_called_once_with()
    mqtt_client.loop_stop.assert_called_once_with()
    assert app.state.http.is_closed
    assert app.state.live.stopping


@pytest.mark.parametrize(
    "override_password_empty",
    [False, True],
    ids=["missing-password-in-dotenv", "password-cleared-by-process-env"],
)
def test_lifespan_fails_on_partial_mqtt_credentials(
    isolated_env: Path,
    monkeypatch: pytest.MonkeyPatch,
    override_password_empty: bool,
) -> None:
    if override_password_empty:
        isolated_env.write_text(
            "THINGSPEAK_MQTT_CLIENT_ID=env-client-id\n"
            "THINGSPEAK_MQTT_USERNAME=env-username\n"
            "THINGSPEAK_MQTT_PASSWORD=env-password\n",
            encoding="utf-8",
        )
        monkeypatch.setenv("THINGSPEAK_MQTT_PASSWORD", "")
    else:
        isolated_env.write_text(
            "THINGSPEAK_MQTT_CLIENT_ID=env-client-id\n"
            "THINGSPEAK_MQTT_USERNAME=env-username\n"
            "THINGSPEAK_MQTT_PASSWORD=\n",
            encoding="utf-8",
        )

    app = create_app(settings=None, transport=httpx.MockTransport(reject_request))
    with (
        pytest.raises(ValueError, match="Preencha as três credenciais MQTT Device"),
        TestClient(app),
    ):
        pass


def test_lifespan_starts_cleanly_without_dotenv_or_env_vars(
    isolated_env: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    assert not isolated_env.exists()

    app = create_app(settings=None, transport=httpx.MockTransport(reject_request))
    with (
        caplog.at_level(logging.WARNING, logger="models.live"),
        TestClient(app) as client,
    ):
        assert app.state.settings.read_keys == {
            SENSOR_CHANNEL_ID: "",
            ACTUATOR_CHANNEL_ID: "",
        }
        assert app.state.live.client is None
        assert "MQTT desabilitado: credenciais ausentes" in caplog.text

        response = client.get("/health")
        assert response.status_code == HTTPStatus.OK
        assert response.json() == {"status": "ok"}

        assert client.get("/api/v1/channels").status_code == HTTPStatus.UNAUTHORIZED

    assert app.state.http.is_closed
    assert app.state.live.stopping
