"""Live integration tests against ThingSpeak REST and MQTT endpoints."""

import asyncio
import json
import os
import time
from datetime import datetime, timedelta
from http import HTTPStatus

import httpx
import pytest
import websockets
from server_runner import run_server

from config import CHANNELS, Settings
from constants import (
    ACTUATOR_CHANNEL_ID,
    ACTUATOR_OFF,
    ACTUATOR_ON,
    SENSOR_CHANNEL_ID,
)
from main import create_app
from models.contracts import Reading
from models.live import Live
from utils.auth import create_access_token
from utils.reading_normalizer import ReadingNormalizer

pytestmark: list[pytest.MarkDecorator] = [pytest.mark.integration, pytest.mark.live]

THINGSPEAK_API_BASE_URL: str = "https://api.thingspeak.com"
LIVE_HTTP_TIMEOUT_SECONDS: float = 15.0
LIVE_MQTT_CONNECT_TIMEOUT_SECONDS: float = 10.0
LIVE_SOCKET_REGISTER_TIMEOUT_SECONDS: float = 2.0
LIVE_POLL_INTERVAL_SECONDS: float = 0.05
LIVE_WS_DEFAULT_WAIT_SECONDS: str = "8"
LIVE_REST_PROPAGATION_RETRY_DELAY_SECONDS: float = 1.0

UNKNOWN_CHANNEL_ID: int = 1
HISTORY_SAMPLE_LIMIT: int = 5
MQTT_CROSSCHECK_LIMIT: int = 10
FILTER_FIELD_NUMBER: int = 2
FILTER_FIELD_KEY: str = f"field{FILTER_FIELD_NUMBER}"
LIVE_CHANNELS: tuple[int, int] = (SENSOR_CHANNEL_ID, ACTUATOR_CHANNEL_ID)


def _require_rest_settings() -> Settings:
    settings = Settings.load()
    missing_channels = [
        channel_id for channel_id in CHANNELS if not settings.read_keys.get(channel_id)
    ]
    if missing_channels:
        pytest.skip(
            f"ThingSpeak Read API Key ausente para os canais: {missing_channels}"
        )
    return settings


def _require_mqtt_settings() -> Settings:
    settings = Settings.load()
    if not settings.client_id:
        pytest.skip("Credenciais MQTT do ThingSpeak ausentes")
    return settings


def _as_object_dict(payload: object) -> dict[str, object]:
    assert isinstance(payload, dict)
    result: dict[str, object] = {}
    for key, value in payload.items():
        assert isinstance(key, str)
        result[key] = value
    return result


def _as_reading_list(payload: object) -> list[dict[str, object]]:
    assert isinstance(payload, list)
    return [_as_object_dict(item) for item in payload]


def _extract_entry_id(reading: dict[str, object]) -> int:
    entry_id = reading.get("entry_id")
    assert type(entry_id) is int and entry_id >= 1
    return entry_id


def _assert_valid_reading(
    reading: dict[str, object], expected_channel_id: int | None = None
) -> int:
    channel_id = reading.get("channel_id")
    assert type(channel_id) is int
    assert channel_id in CHANNELS
    if expected_channel_id is not None:
        assert channel_id == expected_channel_id

    fields = _as_object_dict(reading.get("fields"))
    allowed_fields = CHANNELS[channel_id]["fields"]
    assert set(fields).issubset(allowed_fields)

    for value in fields.values():
        if channel_id == SENSOR_CHANNEL_ID:
            assert value is None or isinstance(value, (float, str))
        else:
            assert value is None or (
                type(value) is int and value in (ACTUATOR_OFF, ACTUATOR_ON)
            )

    if "entry_id" in reading:
        _extract_entry_id(reading)

    if "created_at" in reading:
        created_at = reading["created_at"]
        assert isinstance(created_at, str) and bool(created_at)

    return channel_id


def _wait_for_mqtt_connected(live: Live, timeout_seconds: float) -> None:
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        if live.client is not None and live.client.is_connected():
            return
        time.sleep(LIVE_POLL_INTERVAL_SECONDS)
    assert live.client is not None and live.client.is_connected(), (
        "Cliente MQTT não conectou ao ThingSpeak dentro do tempo limite"
    )


async def _wait_for_socket_count(
    live: Live, expected_count: int, timeout_seconds: float
) -> None:
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        if len(live.sockets) == expected_count:
            return
        await asyncio.sleep(LIVE_POLL_INTERVAL_SECONDS)
    assert len(live.sockets) == expected_count


def _find_matching_reading(
    event: dict[str, object], readings: list[dict[str, object]]
) -> dict[str, object] | None:
    if "entry_id" in event:
        target_id = _extract_entry_id(event)
        for reading in readings:
            if reading.get("entry_id") == target_id:
                return reading
        return None
    for reading in readings:
        if reading.get("channel_id") == event.get("channel_id") and reading.get(
            "fields"
        ) == event.get("fields"):
            return reading
    return None


def _live_auth_settings() -> tuple[Settings, dict[str, str], str]:
    settings = Settings.load()
    if not settings.auth_secret:
        settings.auth_secret = "live-test-ephemeral-secret"
        settings.viewer_password = "live-viewer-password"
        settings.operator_password = "live-operator-password"
    token = create_access_token(settings.viewer_username, "viewer", settings)
    return settings, {"Authorization": f"Bearer {token}"}, token


def test_live_health_catalog_and_unknown_channel() -> None:
    settings, headers, _ = _live_auth_settings()
    with (
        run_server(create_app(settings=settings)) as server,
        httpx.Client(
            base_url=server.base_url,
            headers=headers,
            timeout=LIVE_HTTP_TIMEOUT_SECONDS,
        ) as client,
    ):
        health_response = client.get("/health")
        assert health_response.status_code == HTTPStatus.OK
        assert health_response.json() == {"status": "ok"}

        channels_response = client.get("/api/v1/channels")
        assert channels_response.status_code == HTTPStatus.OK
        channels_payload: object = channels_response.json()
        assert isinstance(channels_payload, list)

        returned_ids: set[int] = set()
        for item in channels_payload:
            channel_dict = _as_object_dict(item)
            channel_id = channel_dict.get("channel_id")
            assert type(channel_id) is int
            returned_ids.add(channel_id)
        assert returned_ids == {SENSOR_CHANNEL_ID, ACTUATOR_CHANNEL_ID}

        unknown_readings = client.get(f"/api/v1/channels/{UNKNOWN_CHANNEL_ID}/readings")
        assert unknown_readings.status_code == HTTPStatus.NOT_FOUND

        unknown_latest = client.get(f"/api/v1/channels/{UNKNOWN_CHANNEL_ID}/latest")
        assert unknown_latest.status_code == HTTPStatus.NOT_FOUND


def test_live_rest_matches_thingspeak_feeds() -> None:
    settings = _require_rest_settings()
    if not settings.auth_secret:
        settings.auth_secret = "live-test-ephemeral-secret"
        settings.viewer_password = "live-viewer-password"
        settings.operator_password = "live-operator-password"
    token = create_access_token(settings.viewer_username, "viewer", settings)
    headers = {"Authorization": f"Bearer {token}"}

    with (
        run_server(create_app(settings=settings)) as server,
        httpx.Client(timeout=LIVE_HTTP_TIMEOUT_SECONDS) as client,
    ):
        for channel_id in LIVE_CHANNELS:
            api_readings_response = client.get(
                f"{server.base_url}/api/v1/channels/{channel_id}/readings",
                headers=headers,
                params={"limit": HISTORY_SAMPLE_LIMIT},
            )
            assert api_readings_response.status_code == HTTPStatus.OK
            api_readings = _as_reading_list(api_readings_response.json())
            for reading in api_readings:
                _assert_valid_reading(reading, expected_channel_id=channel_id)

            direct_response = client.get(
                f"{THINGSPEAK_API_BASE_URL}/channels/{channel_id}/feeds.json",
                params={
                    "results": HISTORY_SAMPLE_LIMIT,
                    "api_key": settings.read_keys[channel_id],
                },
            )
            assert direct_response.status_code == HTTPStatus.OK, (
                f"ThingSpeak retornou status {direct_response.status_code} "
                f"para o canal {channel_id}"
            )
            direct_payload = _as_object_dict(direct_response.json())
            raw_feeds = direct_payload.get("feeds")
            assert isinstance(raw_feeds, list)

            normalizer = ReadingNormalizer(channel_id)
            expected_readings: list[Reading] = [
                normalizer.normalize(item) for item in raw_feeds
            ]

            api_by_id: dict[int, dict[str, object]] = {
                _extract_entry_id(item): item for item in api_readings
            }
            expected_by_id: dict[int, Reading] = {}
            for expected in expected_readings:
                entry_id = expected.get("entry_id")
                assert type(entry_id) is int and entry_id >= 1
                expected_by_id[entry_id] = expected

            if expected_readings or api_readings:
                overlapping_ids = api_by_id.keys() & expected_by_id.keys()
                assert len(overlapping_ids) >= 1, (
                    f"Nenhuma leitura em comum entre API local e ThingSpeak "
                    f"para o canal {channel_id}"
                )
                for entry_id in overlapping_ids:
                    assert api_by_id[entry_id] == expected_by_id[entry_id]

            latest_response = client.get(
                f"{server.base_url}/api/v1/channels/{channel_id}/latest",
                headers=headers,
            )
            if not expected_readings and not api_readings:
                assert latest_response.status_code == HTTPStatus.NOT_FOUND
                continue

            assert latest_response.status_code == HTTPStatus.OK
            latest_reading = _as_object_dict(latest_response.json())
            _assert_valid_reading(latest_reading, expected_channel_id=channel_id)
            latest_entry_id = _extract_entry_id(latest_reading)

            if latest_entry_id in api_by_id:
                assert latest_reading == api_by_id[latest_entry_id]
            if latest_entry_id in expected_by_id:
                assert latest_reading == expected_by_id[latest_entry_id]
            if api_by_id:
                assert latest_entry_id >= max(api_by_id)


def test_live_readings_field_and_time_window_filter() -> None:
    settings = _require_rest_settings()
    if not settings.auth_secret:
        settings.auth_secret = "live-test-ephemeral-secret"
        settings.viewer_password = "live-viewer-password"
        settings.operator_password = "live-operator-password"
    token = create_access_token(settings.viewer_username, "viewer", settings)
    headers = {"Authorization": f"Bearer {token}"}

    with (
        run_server(create_app(settings=settings)) as server,
        httpx.Client(
            base_url=server.base_url,
            headers=headers,
            timeout=LIVE_HTTP_TIMEOUT_SECONDS,
        ) as client,
    ):
        for channel_id in LIVE_CHANNELS:
            latest_response = client.get(f"/api/v1/channels/{channel_id}/latest")
            if latest_response.status_code == HTTPStatus.NOT_FOUND:
                pytest.skip(f"Canal {channel_id} sem medições para testar filtro")
            assert latest_response.status_code == HTTPStatus.OK

            latest_reading = _as_object_dict(latest_response.json())
            _assert_valid_reading(latest_reading, expected_channel_id=channel_id)
            latest_entry_id = _extract_entry_id(latest_reading)
            latest_fields = _as_object_dict(latest_reading.get("fields"))

            created_at_raw = latest_reading.get("created_at")
            assert isinstance(created_at_raw, str)
            created_at = datetime.fromisoformat(created_at_raw)
            assert created_at.tzinfo is not None

            start_iso = (created_at - timedelta(seconds=1)).isoformat()
            end_iso = (created_at + timedelta(seconds=1)).isoformat()

            filtered_response = client.get(
                f"/api/v1/channels/{channel_id}/readings",
                params={
                    "limit": HISTORY_SAMPLE_LIMIT,
                    "field": FILTER_FIELD_NUMBER,
                    "start": start_iso,
                    "end": end_iso,
                },
            )
            assert filtered_response.status_code == HTTPStatus.OK
            filtered_readings = _as_reading_list(filtered_response.json())

            matching_readings: list[dict[str, object]] = []
            for reading in filtered_readings:
                _assert_valid_reading(reading, expected_channel_id=channel_id)
                reading_fields = _as_object_dict(reading.get("fields"))
                assert set(reading_fields).issubset({FILTER_FIELD_KEY})
                if reading.get("entry_id") == latest_entry_id:
                    matching_readings.append(reading)

            assert len(matching_readings) == 1
            matched = matching_readings[0]
            matched_fields = _as_object_dict(matched.get("fields"))
            if FILTER_FIELD_KEY in latest_fields:
                assert matched_fields == {
                    FILTER_FIELD_KEY: latest_fields[FILTER_FIELD_KEY]
                }
            else:
                assert matched_fields == {}


def test_live_mqtt_connection_and_websocket_stream() -> None:
    settings = _require_mqtt_settings()
    if not settings.auth_secret:
        settings.auth_secret = "live-test-ephemeral-secret"
        settings.viewer_password = "live-viewer-password"
        settings.operator_password = "live-operator-password"
    token = create_access_token(settings.viewer_username, "viewer", settings)
    headers = {"Authorization": f"Bearer {token}"}
    ws_wait_seconds = float(
        os.getenv("LIVE_WS_WAIT_SECONDS", LIVE_WS_DEFAULT_WAIT_SECONDS)
    )

    with run_server(create_app(settings=settings)) as server:
        live = server.app.state.live
        assert isinstance(live, Live)
        _wait_for_mqtt_connected(live, LIVE_MQTT_CONNECT_TIMEOUT_SECONDS)

        async def _verify_websocket_stream() -> None:
            async with websockets.connect(
                f"{server.ws_url}?token={token}"
            ) as websocket:
                await _wait_for_socket_count(
                    live, 1, LIVE_SOCKET_REGISTER_TIMEOUT_SECONDS
                )
                try:
                    raw_message = await asyncio.wait_for(
                        websocket.recv(), timeout=ws_wait_seconds
                    )
                except TimeoutError:
                    return

                event = _as_object_dict(json.loads(raw_message))
                channel_id = _assert_valid_reading(event)

                async with httpx.AsyncClient(
                    base_url=server.base_url,
                    headers=headers,
                    timeout=LIVE_HTTP_TIMEOUT_SECONDS,
                ) as http_client:
                    matched: dict[str, object] | None = None
                    for attempt in range(2):
                        readings_response = await http_client.get(
                            f"/api/v1/channels/{channel_id}/readings",
                            params={"limit": MQTT_CROSSCHECK_LIMIT},
                        )
                        assert readings_response.status_code == HTTPStatus.OK
                        readings = _as_reading_list(readings_response.json())
                        matched = _find_matching_reading(event, readings)
                        if matched is not None or attempt == 1:
                            break
                        await asyncio.sleep(LIVE_REST_PROPAGATION_RETRY_DELAY_SECONDS)

                    assert matched is not None, (
                        f"Evento WebSocket do canal {channel_id} não encontrado "
                        f"nas últimas {MQTT_CROSSCHECK_LIMIT} leituras REST"
                    )
                    assert matched["channel_id"] == event["channel_id"]
                    assert matched["fields"] == event["fields"]
                    if "created_at" in event and "created_at" in matched:
                        assert matched["created_at"] == event["created_at"]

        asyncio.run(_verify_websocket_stream())
