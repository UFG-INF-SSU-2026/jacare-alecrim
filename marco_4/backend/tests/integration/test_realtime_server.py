"""Real-server HTTP/HTTPS and WS/WSS integration tests."""

import asyncio
import json
import ssl
import subprocess
import threading
import time
from http import HTTPStatus
from pathlib import Path

import httpx
import paho.mqtt.client as mqtt
import pytest
import websockets
from conftest import TEST_TALKBACK_ID, make_test_settings
from server_runner import run_server
from websockets.asyncio.client import ClientConnection
from websockets.exceptions import InvalidStatus

from constants import ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID
from main import create_app
from models.contracts import Reading
from models.live import Live
from utils.auth import create_access_token

pytestmark: pytest.MarkDecorator = pytest.mark.integration

SOCKET_STATE_TIMEOUT_SECONDS: float = 2.0
WS_RECV_TIMEOUT_SECONDS: float = 2.0
MQTT_THREAD_TIMEOUT_SECONDS: float = 2.0
POLL_INTERVAL_SECONDS: float = 0.01


def publish_mqtt_from_thread(live: Live, topic: str, payload: bytes) -> None:
    message = mqtt.MQTTMessage(topic=topic.encode())
    message.payload = payload
    errors: list[BaseException] = []

    def deliver() -> None:
        try:
            live.on_message(None, None, message)
        except BaseException as exc:  # noqa: BLE001
            errors.append(exc)

    thread = threading.Thread(target=deliver, daemon=True)
    thread.start()
    thread.join(timeout=MQTT_THREAD_TIMEOUT_SECONDS)
    assert not thread.is_alive(), "MQTT delivery thread did not finish in time"
    if errors:
        raise errors[0]


async def wait_for_socket_count(
    live: Live, expected: int, timeout: float = SOCKET_STATE_TIMEOUT_SECONDS
) -> None:
    deadline = time.monotonic() + timeout
    while len(live.sockets) != expected:
        if time.monotonic() >= deadline:
            raise AssertionError(
                f"Expected {expected} active WebSocket connections, got {len(live.sockets)}"
            )
        await asyncio.sleep(POLL_INTERVAL_SECONDS)


async def receive_text(
    ws: ClientConnection, timeout: float = WS_RECV_TIMEOUT_SECONDS
) -> str:
    raw = await asyncio.wait_for(ws.recv(), timeout=timeout)
    assert isinstance(raw, str)
    return raw


async def receive_json(
    ws: ClientConnection, timeout: float = WS_RECV_TIMEOUT_SECONDS
) -> object:
    return json.loads(await receive_text(ws, timeout=timeout))


def _generate_self_signed_cert(cert_dir: Path) -> tuple[Path, Path]:
    cert_file = cert_dir / "cert.pem"
    key_file = cert_dir / "key.pem"
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-sha256",
            "-days",
            "1",
            "-keyout",
            str(key_file),
            "-out",
            str(cert_file),
            "-subj",
            "/CN=127.0.0.1",
            "-addext",
            "subjectAltName=DNS:localhost,IP:127.0.0.1",
        ],
        check=True,
        capture_output=True,
    )
    return cert_file, key_file


def test_multiple_ws_clients_and_concurrent_rest_requests() -> None:
    sensor_payload: dict[str, object] = {
        "field1": "26.75",
        "field2": "54.20",
        "field3": "1850.5",
        "entry_id": 101,
        "created_at": "2026-04-01T12:00:00Z",
    }
    expected_sensor: Reading = {
        "channel_id": SENSOR_CHANNEL_ID,
        "fields": {"field1": 26.75, "field2": 54.2, "field3": 1850.5},
        "entry_id": 101,
        "created_at": "2026-04-01T12:00:00Z",
    }
    actuator_payload: dict[str, object] = {
        "field1": "1",
        "field2": "0",
        "field3": "1",
        "entry_id": 202,
        "created_at": "2026-04-01T12:00:05Z",
    }
    expected_actuator: Reading = {
        "channel_id": ACTUATOR_CHANNEL_ID,
        "fields": {"field1": 1, "field2": 0, "field3": 1},
        "entry_id": 202,
        "created_at": "2026-04-01T12:00:05Z",
    }

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == f"/channels/{SENSOR_CHANNEL_ID}/feeds.json":
            return httpx.Response(
                HTTPStatus.OK,
                json={"channel": {"id": SENSOR_CHANNEL_ID}, "feeds": [sensor_payload]},
            )
        raise AssertionError(
            f"Unexpected HTTP request: {request.method} {request.url.path}"
        )

    settings = make_test_settings()
    token = create_access_token("viewer", "viewer", settings)
    app = create_app(settings, transport=httpx.MockTransport(handler))
    with run_server(app) as server:
        live: Live = server.app.state.live
        ws_url = f"{server.ws_url}?token={token}"

        async def run() -> None:
            async def recv_pair(ws: ClientConnection) -> list[object]:
                return [await receive_json(ws), await receive_json(ws)]

            def publish_events() -> None:
                publish_mqtt_from_thread(
                    live,
                    f"channels/{SENSOR_CHANNEL_ID}/subscribe",
                    json.dumps(sensor_payload).encode(),
                )
                publish_mqtt_from_thread(
                    live,
                    f"channels/{ACTUATOR_CHANNEL_ID}/subscribe",
                    json.dumps(actuator_payload).encode(),
                )

            async with (
                websockets.connect(ws_url) as ws_one,
                websockets.connect(ws_url) as ws_two,
                httpx.AsyncClient(
                    base_url=server.base_url,
                    headers={"Authorization": f"Bearer {token}"},
                ) as http_client,
            ):
                await wait_for_socket_count(live, 2)
                (
                    ws_one_events,
                    ws_two_events,
                    health_resp,
                    channels_resp,
                    readings_resp,
                    _,
                ) = await asyncio.gather(
                    recv_pair(ws_one),
                    recv_pair(ws_two),
                    http_client.get("/health"),
                    http_client.get("/api/v1/channels"),
                    http_client.get(f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings"),
                    asyncio.to_thread(publish_events),
                )

            assert ws_one_events == [expected_sensor, expected_actuator]
            assert ws_two_events == [expected_sensor, expected_actuator]
            assert health_resp.status_code == HTTPStatus.OK
            assert health_resp.json() == {"status": "ok"}
            assert channels_resp.status_code == HTTPStatus.OK
            channels_body = channels_resp.json()
            assert isinstance(channels_body, list)
            assert {item["channel_id"] for item in channels_body} == {
                SENSOR_CHANNEL_ID,
                ACTUATOR_CHANNEL_ID,
            }
            assert readings_resp.status_code == HTTPStatus.OK
            assert readings_resp.json() == [expected_sensor]
            await wait_for_socket_count(live, 0)

        asyncio.run(run())


def test_invalid_mqtt_messages_interleaved_between_valid_events() -> None:
    sensor_payload: dict[str, object] = {
        "field1": "23.40",
        "field2": "48.00",
        "field3": "1200.0",
        "entry_id": 10,
        "created_at": "2026-04-01T13:00:00Z",
    }
    expected_sensor: Reading = {
        "channel_id": SENSOR_CHANNEL_ID,
        "fields": {"field1": 23.4, "field2": 48.0, "field3": 1200.0},
        "entry_id": 10,
        "created_at": "2026-04-01T13:00:00Z",
    }
    actuator_payload: dict[str, object] = {
        "field1": "0",
        "field2": "1",
        "field3": "0",
        "entry_id": 11,
        "created_at": "2026-04-01T13:00:05Z",
    }
    expected_actuator: Reading = {
        "channel_id": ACTUATOR_CHANNEL_ID,
        "fields": {"field1": 0, "field2": 1, "field3": 0},
        "entry_id": 11,
        "created_at": "2026-04-01T13:00:05Z",
    }

    settings = make_test_settings()
    token = create_access_token("viewer", "viewer", settings)
    app = create_app(settings)
    with run_server(app) as server:
        live: Live = server.app.state.live
        ws_url = f"{server.ws_url}?token={token}"

        async def run() -> None:
            async with websockets.connect(ws_url) as ws:
                await wait_for_socket_count(live, 1)

                publish_mqtt_from_thread(
                    live,
                    f"channels/{SENSOR_CHANNEL_ID}/subscribe",
                    json.dumps(sensor_payload).encode(),
                )
                publish_mqtt_from_thread(
                    live, f"channels/{SENSOR_CHANNEL_ID}/subscribe", b"broken"
                )
                publish_mqtt_from_thread(
                    live, "channels/999/subscribe", b'{"field1":"25.0"}'
                )
                publish_mqtt_from_thread(
                    live, f"channels/{ACTUATOR_CHANNEL_ID}/subscribe", b'{"field1":"2"}'
                )
                publish_mqtt_from_thread(
                    live,
                    f"channels/{ACTUATOR_CHANNEL_ID}/subscribe",
                    json.dumps(actuator_payload).encode(),
                )

                first_event = await receive_json(ws)
                second_event = await receive_json(ws)
                assert first_event == expected_sensor
                assert second_event == expected_actuator
                assert len(live.sockets) == 1

            await wait_for_socket_count(live, 0)

        asyncio.run(run())


def test_unsolicited_client_text_and_abrupt_disconnect_cleanup() -> None:
    first_payload: dict[str, object] = {
        "field1": "25.00",
        "field2": "50.00",
        "field3": "1500.0",
        "entry_id": 30,
        "created_at": "2026-04-01T14:00:00Z",
    }
    expected_first: Reading = {
        "channel_id": SENSOR_CHANNEL_ID,
        "fields": {"field1": 25.0, "field2": 50.0, "field3": 1500.0},
        "entry_id": 30,
        "created_at": "2026-04-01T14:00:00Z",
    }
    second_payload: dict[str, object] = {
        "field1": "1",
        "field2": "1",
        "field3": "0",
        "entry_id": 31,
        "created_at": "2026-04-01T14:00:05Z",
    }
    expected_second: Reading = {
        "channel_id": ACTUATOR_CHANNEL_ID,
        "fields": {"field1": 1, "field2": 1, "field3": 0},
        "entry_id": 31,
        "created_at": "2026-04-01T14:00:05Z",
    }

    settings = make_test_settings()
    token = create_access_token("viewer", "viewer", settings)
    app = create_app(settings)
    with run_server(app) as server:
        live: Live = server.app.state.live
        ws_url = f"{server.ws_url}?token={token}"

        async def run() -> None:
            ws_keeper = await websockets.connect(ws_url)
            ws_dropping = await websockets.connect(ws_url)
            try:
                await wait_for_socket_count(live, 2)
                await ws_keeper.send("ping")

                publish_mqtt_from_thread(
                    live,
                    f"channels/{SENSOR_CHANNEL_ID}/subscribe",
                    json.dumps(first_payload).encode(),
                )
                first_keeper, first_dropping = await asyncio.gather(
                    receive_json(ws_keeper),
                    receive_json(ws_dropping),
                )
                assert first_keeper == expected_first
                assert first_dropping == expected_first

                ws_dropping.transport.abort()
                await wait_for_socket_count(live, 1)

                publish_mqtt_from_thread(
                    live,
                    f"channels/{ACTUATOR_CHANNEL_ID}/subscribe",
                    json.dumps(second_payload).encode(),
                )
                second_keeper = await receive_json(ws_keeper)
                assert second_keeper == expected_second
            finally:
                await ws_dropping.close()
                await ws_keeper.close()

            await wait_for_socket_count(live, 0)
            assert not live.sockets

        asyncio.run(run())


def test_rest_and_websocket_contract_parity() -> None:
    raw_sensor_payload: dict[str, object] = {
        "created_at": "2026-04-01T15:30:00Z",
        "entry_id": 42,
        "field1": "24.50",
        "field2": "61.25",
        "field3": "1350.00",
        "field4": None,
        "field5": "99.9",
        "field6": None,
    }
    expected_reading: Reading = {
        "channel_id": SENSOR_CHANNEL_ID,
        "fields": {"field1": 24.5, "field2": 61.25, "field3": 1350.0},
        "entry_id": 42,
        "created_at": "2026-04-01T15:30:00Z",
    }

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == f"/channels/{SENSOR_CHANNEL_ID}/feeds/last.json":
            return httpx.Response(HTTPStatus.OK, json=raw_sensor_payload)
        if request.url.path == f"/channels/{SENSOR_CHANNEL_ID}/feeds.json":
            return httpx.Response(
                HTTPStatus.OK,
                json={
                    "channel": {"id": SENSOR_CHANNEL_ID},
                    "feeds": [raw_sensor_payload],
                },
            )
        raise AssertionError(
            f"Unexpected HTTP request: {request.method} {request.url.path}"
        )

    settings = make_test_settings()
    token = create_access_token("viewer", "viewer", settings)
    app = create_app(settings, transport=httpx.MockTransport(handler))
    with run_server(app) as server:
        live: Live = server.app.state.live
        ws_url = f"{server.ws_url}?token={token}"

        async def run() -> None:
            async with (
                websockets.connect(ws_url) as ws,
                httpx.AsyncClient(
                    base_url=server.base_url,
                    headers={"Authorization": f"Bearer {token}"},
                ) as http_client,
            ):
                await wait_for_socket_count(live, 1)
                publish_mqtt_from_thread(
                    live,
                    f"channels/{SENSOR_CHANNEL_ID}/subscribe",
                    json.dumps(raw_sensor_payload).encode(),
                )
                ws_raw, latest_resp, readings_resp = await asyncio.gather(
                    receive_text(ws),
                    http_client.get(f"/api/v1/channels/{SENSOR_CHANNEL_ID}/latest"),
                    http_client.get(f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings"),
                )

            assert latest_resp.status_code == HTTPStatus.OK
            assert readings_resp.status_code == HTTPStatus.OK

            ws_event = json.loads(ws_raw)
            latest_event = latest_resp.json()
            readings_events = readings_resp.json()

            assert ws_event == expected_reading
            assert latest_event == ws_event
            assert readings_events == [ws_event]
            assert ws_raw.encode("utf-8") == latest_resp.content
            assert readings_resp.content == b"[" + ws_raw.encode("utf-8") + b"]"
            await wait_for_socket_count(live, 0)

        asyncio.run(run())


def test_https_and_wss_tls_auth_rbac_and_command_confirmation(
    tmp_path: Path,
) -> None:
    cert_file, key_file = _generate_self_signed_cert(tmp_path)
    latest_actuator: dict[str, object] = {
        "field1": "0",
        "field2": "0",
        "field3": "0",
        "field4": "28.00",
        "entry_id": 700,
        "created_at": "2026-12-09T00:00:00Z",
    }

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == f"/talkbacks/{TEST_TALKBACK_ID}/commands.json":
            return httpx.Response(
                HTTPStatus.OK,
                json={"id": 888, "created_at": "2026-12-09T00:00:01Z"},
            )
        if request.url.path == f"/channels/{ACTUATOR_CHANNEL_ID}/feeds/last.json":
            return httpx.Response(HTTPStatus.OK, json=latest_actuator)
        raise AssertionError(
            f"Unexpected HTTP request: {request.method} {request.url.path}"
        )

    settings = make_test_settings()
    app = create_app(settings, transport=httpx.MockTransport(handler))
    client_ssl = ssl.create_default_context(cafile=str(cert_file))

    with run_server(app, ssl_certfile=cert_file, ssl_keyfile=key_file) as server:
        assert server.base_url.startswith("https://")
        assert server.ws_url.startswith("wss://")
        live: Live = server.app.state.live

        async def run() -> None:
            async with httpx.AsyncClient(
                base_url=server.base_url, verify=client_ssl
            ) as http_client:
                # 1. Invalid user rejected (401)
                bad_login = await http_client.post(
                    "/api/v1/auth/login",
                    json={"username": "hacker", "password": "wrong"},
                )
                assert bad_login.status_code == HTTPStatus.UNAUTHORIZED

                # 2. Protected route without token rejected (401)
                assert (
                    await http_client.get("/api/v1/channels")
                ).status_code == HTTPStatus.UNAUTHORIZED

                # 3. Unauthenticated WSS rejected before accept
                with pytest.raises(InvalidStatus):
                    async with websockets.connect(server.ws_url, ssl=client_ssl):
                        pass

                # 4. Login as viewer -> read allowed, write forbidden (403)
                viewer_login = await http_client.post(
                    "/api/v1/auth/login",
                    json={"username": "viewer", "password": "viewer-test-pass"},
                )
                assert viewer_login.status_code == HTTPStatus.OK
                viewer_token = viewer_login.json()["access_token"]
                viewer_headers = {"Authorization": f"Bearer {viewer_token}"}

                assert (
                    await http_client.get("/api/v1/channels", headers=viewer_headers)
                ).status_code == HTTPStatus.OK
                assert (
                    await http_client.post(
                        "/api/v1/actuators/ac-threshold",
                        headers=viewer_headers,
                        json={"threshold_c": 24.5},
                    )
                ).status_code == HTTPStatus.FORBIDDEN

                # 5. Login as operator -> sends config (202 sent) -> ESP32 ACK via MQTT -> WSS & GET applied
                op_login = await http_client.post(
                    "/api/v1/auth/login",
                    json={"username": "operator", "password": "operator-test-pass"},
                )
                assert op_login.status_code == HTTPStatus.OK
                op_headers = {
                    "Authorization": f"Bearer {op_login.json()['access_token']}"
                }

                async with websockets.connect(
                    f"{server.ws_url}?token={viewer_token}", ssl=client_ssl
                ) as ws:
                    await wait_for_socket_count(live, 1)

                    sent_resp = await http_client.post(
                        "/api/v1/actuators/ac-threshold",
                        headers=op_headers,
                        json={"threshold_c": 24.5},
                    )
                    assert sent_resp.status_code == HTTPStatus.ACCEPTED
                    assert sent_resp.json()["status"] == "sent"
                    assert sent_resp.json()["command_id"] == 888

                    ack_payload = {
                        "field1": "1",
                        "field2": "0",
                        "field3": "0",
                        "field4": "24.50",
                        "field5": "888",
                        "field6": "1",
                        "entry_id": 701,
                        "created_at": "2026-12-09T00:00:12Z",
                    }
                    latest_actuator.update(ack_payload)
                    publish_mqtt_from_thread(
                        live,
                        f"channels/{ACTUATOR_CHANNEL_ID}/subscribe",
                        json.dumps(ack_payload).encode(),
                    )
                    ws_event = await receive_json(ws)
                    assert ws_event == {
                        "channel_id": ACTUATOR_CHANNEL_ID,
                        "fields": {
                            "field1": 1,
                            "field2": 0,
                            "field3": 0,
                            "field4": 24.5,
                            "field5": 888,
                            "field6": 1,
                        },
                        "entry_id": 701,
                        "created_at": "2026-12-09T00:00:12Z",
                    }

                    applied_resp = await http_client.get(
                        "/api/v1/actuators/ac-threshold", headers=viewer_headers
                    )
                    assert applied_resp.status_code == HTTPStatus.OK
                    assert applied_resp.json()["status"] == "applied"
                    assert applied_resp.json()["applied_threshold_c"] == 24.5
                    assert applied_resp.json()["device_entry_id"] == 701

                await wait_for_socket_count(live, 0)

        asyncio.run(run())
