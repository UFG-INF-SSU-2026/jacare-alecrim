"""Offline end-to-end REST integration tests across router, client, and normalizer."""

import asyncio
from collections.abc import Callable
from http import HTTPStatus

import httpx
import pytest
from conftest import make_auth_headers, make_test_settings
from fastapi.testclient import TestClient

from config import Settings
from constants import ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID
from main import create_app
from models.contracts import Reading

pytestmark: pytest.MarkDecorator = pytest.mark.integration

type RequestHandler = Callable[[httpx.Request], httpx.Response]

SENSOR_READ_KEY: str = "sensor-secret-key-3499366"
ACTUATOR_READ_KEY: str = "actuator-secret-key-3540202"

SENSOR_CHANNEL_METADATA: dict[str, object] = {
    "id": SENSOR_CHANNEL_ID,
    "name": "Sensores Wokwi",
    "latitude": "0.0",
    "longitude": "0.0",
    "field1": "Temperatura (DHT22)",
    "field2": "Umidade (DHT22)",
    "field3": "Concentração Gás (MQ2)",
    "field4": "Estado Ar-condicionado",
    "field5": "Estado Umidificador",
    "field6": "Estado Ventilação",
    "created_at": "2026-09-18T14:45:45Z",
    "updated_at": "2026-09-18T18:31:47Z",
    "last_entry_id": 822,
}

ACTUATOR_CHANNEL_METADATA: dict[str, object] = {
    "id": ACTUATOR_CHANNEL_ID,
    "name": "Atuadores Wokwi",
    "latitude": "0.0",
    "longitude": "0.0",
    "field1": "Estado Ar-condicionado",
    "field2": "Estado Umidificador",
    "field3": "Estado Ventilação",
    "field4": "Limite de temperatura AC",
    "field5": "ID do comando TalkBack",
    "field6": "Status da configuração",
    "created_at": "2026-10-16T22:43:59Z",
    "updated_at": "2026-10-16T22:58:08Z",
    "last_entry_id": 493,
}


def _make_client(
    handler: RequestHandler, settings: Settings | None = None
) -> TestClient:
    resolved = settings if settings is not None else make_test_settings()
    app = create_app(
        resolved,
        httpx.MockTransport(handler),
    )
    client = TestClient(app)
    client.headers.update(make_auth_headers("viewer", resolved))
    return client


def test_sensor_feed_normalizes_real_payload_and_drops_extra_fields() -> None:
    captured: list[httpx.Request] = []
    payload: dict[str, object] = {
        "channel": SENSOR_CHANNEL_METADATA,
        "feeds": [
            {
                "created_at": "2026-11-18T02:45:21Z",
                "entry_id": 818,
                "field1": "29.50",
                "field2": "28.00",
                "field3": "365.00",
                "field4": None,
                "field5": None,
                "field6": None,
            },
            {
                "created_at": "2026-11-18T02:45:35Z",
                "entry_id": 819,
                "field1": "nan",
                "field2": "28.00",
                "field3": "1555.57",
                "field4": None,
                "field5": None,
                "field6": None,
            },
            {
                "created_at": "2026-11-18T02:45:49Z",
                "entry_id": 820,
                "field1": "29.50",
                "field2": None,
                "field3": "1555.57",
                "field4": None,
                "field5": None,
                "field6": None,
            },
            {
                "created_at": "2026-11-18T02:46:17Z",
                "entry_id": 822,
                "field1": "29.50",
                "field2": "10.00",
                "field3": "1555.57",
                "field4": None,
                "field5": None,
                "field6": None,
            },
        ],
    }

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(HTTPStatus.OK, json=payload)

    settings = make_test_settings(read_keys={SENSOR_CHANNEL_ID: SENSOR_READ_KEY})
    with _make_client(handler, settings) as client:
        response = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings", params={"limit": 4}
        )

    assert response.status_code == HTTPStatus.OK
    assert len(captured) == 1
    assert captured[0].url.path == f"/channels/{SENSOR_CHANNEL_ID}/feeds.json"
    assert captured[0].url.params["results"] == "4"
    assert captured[0].url.params["api_key"] == SENSOR_READ_KEY

    expected: list[Reading] = [
        {
            "channel_id": SENSOR_CHANNEL_ID,
            "fields": {"field1": 29.5, "field2": 28.0, "field3": 365.0},
            "entry_id": 818,
            "created_at": "2026-11-18T02:45:21Z",
        },
        {
            "channel_id": SENSOR_CHANNEL_ID,
            "fields": {"field1": "nan", "field2": 28.0, "field3": 1555.57},
            "entry_id": 819,
            "created_at": "2026-11-18T02:45:35Z",
        },
        {
            "channel_id": SENSOR_CHANNEL_ID,
            "fields": {"field1": 29.5, "field2": None, "field3": 1555.57},
            "entry_id": 820,
            "created_at": "2026-11-18T02:45:49Z",
        },
        {
            "channel_id": SENSOR_CHANNEL_ID,
            "fields": {"field1": 29.5, "field2": 10.0, "field3": 1555.57},
            "entry_id": 822,
            "created_at": "2026-11-18T02:46:17Z",
        },
    ]
    body = response.json()
    assert body == expected
    assert [item["entry_id"] for item in body] == [818, 819, 820, 822]
    assert all(
        set(item["fields"].keys()) == {"field1", "field2", "field3"} for item in body
    )
    assert type(body[0]["fields"]["field1"]) is float
    assert type(body[1]["fields"]["field1"]) is str
    assert body[2]["fields"]["field2"] is None
    assert type(body[3]["fields"]["field3"]) is float


def test_actuator_readings_and_latest_normalize_integer_states() -> None:
    captured: list[httpx.Request] = []
    latest_entry: dict[str, object] = {
        "created_at": "2026-11-18T02:55:12Z",
        "entry_id": 493,
        "field1": "1",
        "field2": "1",
        "field3": "0",
        "field4": "25.50",
        "field5": "18",
        "field6": "1",
    }
    history_payload: dict[str, object] = {
        "channel": ACTUATOR_CHANNEL_METADATA,
        "feeds": [
            {
                "created_at": "2026-11-18T02:55:05Z",
                "entry_id": 492,
                "field1": "0",
                "field2": "1",
                "field3": "0",
            },
            latest_entry,
        ],
    }

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        if request.url.path == f"/channels/{ACTUATOR_CHANNEL_ID}/feeds.json":
            return httpx.Response(HTTPStatus.OK, json=history_payload)
        if request.url.path == f"/channels/{ACTUATOR_CHANNEL_ID}/feeds/last.json":
            return httpx.Response(HTTPStatus.OK, json=latest_entry)
        return httpx.Response(HTTPStatus.NOT_FOUND)

    settings = make_test_settings(read_keys={ACTUATOR_CHANNEL_ID: ACTUATOR_READ_KEY})
    with _make_client(handler, settings) as client:
        readings_response = client.get(
            f"/api/v1/channels/{ACTUATOR_CHANNEL_ID}/readings", params={"limit": 2}
        )
        latest_response = client.get(f"/api/v1/channels/{ACTUATOR_CHANNEL_ID}/latest")

    assert readings_response.status_code == HTTPStatus.OK
    assert latest_response.status_code == HTTPStatus.OK
    assert [req.url.path for req in captured] == [
        f"/channels/{ACTUATOR_CHANNEL_ID}/feeds.json",
        f"/channels/{ACTUATOR_CHANNEL_ID}/feeds/last.json",
    ]
    assert all(req.url.params["api_key"] == ACTUATOR_READ_KEY for req in captured)

    expected_history: list[Reading] = [
        {
            "channel_id": ACTUATOR_CHANNEL_ID,
            "fields": {"field1": 0, "field2": 1, "field3": 0},
            "entry_id": 492,
            "created_at": "2026-11-18T02:55:05Z",
        },
        {
            "channel_id": ACTUATOR_CHANNEL_ID,
            "fields": {
                "field1": 1,
                "field2": 1,
                "field3": 0,
                "field4": 25.5,
                "field5": 18,
                "field6": 1,
            },
            "entry_id": 493,
            "created_at": "2026-11-18T02:55:12Z",
        },
    ]
    readings_body = readings_response.json()
    latest_body = latest_response.json()
    assert readings_body == expected_history
    assert latest_body == expected_history[-1]


def test_field_projection_keeps_requested_field_or_empty_when_missing() -> None:
    captured: list[httpx.Request] = []
    payload: dict[str, object] = {
        "channel": SENSOR_CHANNEL_METADATA,
        "feeds": [
            {
                "created_at": "2026-11-18T02:46:17Z",
                "entry_id": 822,
                "field1": "29.50",
                "field2": "10.00",
                "field3": "1555.57",
                "field4": None,
                "field5": None,
                "field6": None,
            },
            {
                "created_at": "2026-11-18T02:46:31Z",
                "entry_id": 823,
                "field1": "29.50",
            },
        ],
    }

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(HTTPStatus.OK, json=payload)

    with _make_client(handler) as client:
        response = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings", params={"field": 2}
        )

    assert response.status_code == HTTPStatus.OK
    assert len(captured) == 1
    assert "field" not in captured[0].url.params

    expected: list[Reading] = [
        {
            "channel_id": SENSOR_CHANNEL_ID,
            "fields": {"field2": 10.0},
            "entry_id": 822,
            "created_at": "2026-11-18T02:46:17Z",
        },
        {
            "channel_id": SENSOR_CHANNEL_ID,
            "fields": {},
            "entry_id": 823,
            "created_at": "2026-11-18T02:46:31Z",
        },
    ]
    assert response.json() == expected


def test_time_window_equal_bounds_across_timezones_sends_identical_utc() -> None:
    captured: list[httpx.Request] = []
    payload: dict[str, object] = {
        "channel": SENSOR_CHANNEL_METADATA,
        "feeds": [
            {
                "created_at": "2026-11-18T02:46:17Z",
                "entry_id": 822,
                "field1": "29.50",
                "field2": "10.00",
                "field3": "1555.57",
                "field4": None,
                "field5": None,
                "field6": None,
            }
        ],
    }

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(HTTPStatus.OK, json=payload)

    with _make_client(handler) as client:
        response = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings",
            params={
                "start": "2026-11-17T23:46:17-03:00",
                "end": "2026-11-18T04:46:17+02:00",
            },
        )

    assert response.status_code == HTTPStatus.OK
    assert len(captured) == 1
    assert captured[0].url.params["start"] == "2026-11-18 02:46:17"
    assert captured[0].url.params["end"] == "2026-11-18 02:46:17"
    assert response.json() == [
        {
            "channel_id": SENSOR_CHANNEL_ID,
            "fields": {"field1": 29.5, "field2": 10.0, "field3": 1555.57},
            "entry_id": 822,
            "created_at": "2026-11-18T02:46:17Z",
        }
    ]


@pytest.mark.parametrize(
    ("bound_name", "omitted_bound", "iso_value", "expected_utc"),
    [
        ("start", "end", "2026-11-17T23:46:17-03:00", "2026-11-18 02:46:17"),
        ("end", "start", "2026-11-18T04:46:17+02:00", "2026-11-18 02:46:17"),
    ],
)
def test_time_window_single_bound_forwards_only_provided_utc_bound(
    bound_name: str,
    omitted_bound: str,
    iso_value: str,
    expected_utc: str,
) -> None:
    captured: list[httpx.Request] = []
    payload: dict[str, object] = {"channel": SENSOR_CHANNEL_METADATA, "feeds": []}

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(HTTPStatus.OK, json=payload)

    with _make_client(handler) as client:
        response = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings",
            params={bound_name: iso_value},
        )

    assert response.status_code == HTTPStatus.OK
    assert response.json() == []
    assert len(captured) == 1
    assert captured[0].url.params[bound_name] == expected_utc
    assert omitted_bound not in captured[0].url.params


@pytest.mark.parametrize("endpoint", ["readings", "latest"])
@pytest.mark.parametrize(
    "read_keys",
    [
        {},
        {SENSOR_CHANNEL_ID: SENSOR_READ_KEY},
    ],
)
def test_private_channel_http_400_maps_to_bad_gateway_without_leaking_key(
    endpoint: str, read_keys: dict[int, str]
) -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(HTTPStatus.BAD_REQUEST, text="-1")

    settings = make_test_settings(read_keys=read_keys)
    with _make_client(handler, settings) as client:
        response = client.get(f"/api/v1/channels/{SENSOR_CHANNEL_ID}/{endpoint}")

    assert response.status_code == HTTPStatus.BAD_GATEWAY
    assert response.json() == {
        "detail": "Resposta inválida ou acesso negado pelo ThingSpeak"
    }
    assert SENSOR_READ_KEY not in response.text
    assert len(captured) == 1
    if read_keys:
        assert captured[0].url.params["api_key"] == SENSOR_READ_KEY
    else:
        assert "api_key" not in captured[0].url.params


def test_concurrent_requests_preserve_channel_isolation_and_api_keys() -> None:
    seen_keys: dict[str, str | None] = {}
    sensor_entry: dict[str, object] = {
        "created_at": "2026-11-18T02:46:17Z",
        "entry_id": 822,
        "field1": "29.50",
        "field2": "10.00",
        "field3": "1555.57",
        "field4": None,
        "field5": None,
        "field6": None,
    }
    actuator_entry: dict[str, object] = {
        "created_at": "2026-11-18T02:55:12Z",
        "entry_id": 493,
        "field1": "1",
        "field2": "1",
        "field3": "0",
    }
    delays: dict[str, float] = {
        f"/channels/{SENSOR_CHANNEL_ID}/feeds.json": 0.02,
        f"/channels/{ACTUATOR_CHANNEL_ID}/feeds.json": 0.005,
        f"/channels/{SENSOR_CHANNEL_ID}/feeds/last.json": 0.015,
        f"/channels/{ACTUATOR_CHANNEL_ID}/feeds/last.json": 0.01,
    }
    payloads: dict[str, dict[str, object]] = {
        f"/channels/{SENSOR_CHANNEL_ID}/feeds.json": {
            "channel": SENSOR_CHANNEL_METADATA,
            "feeds": [sensor_entry],
        },
        f"/channels/{ACTUATOR_CHANNEL_ID}/feeds.json": {
            "channel": ACTUATOR_CHANNEL_METADATA,
            "feeds": [actuator_entry],
        },
        f"/channels/{SENSOR_CHANNEL_ID}/feeds/last.json": sensor_entry,
        f"/channels/{ACTUATOR_CHANNEL_ID}/feeds/last.json": actuator_entry,
    }

    async def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        seen_keys[path] = request.url.params.get("api_key")
        await asyncio.sleep(delays[path])
        return httpx.Response(HTTPStatus.OK, json=payloads[path])

    settings = make_test_settings(
        read_keys={
            SENSOR_CHANNEL_ID: SENSOR_READ_KEY,
            ACTUATOR_CHANNEL_ID: ACTUATOR_READ_KEY,
        }
    )
    headers = make_auth_headers("viewer", settings)
    app = create_app(settings, httpx.MockTransport(handler))

    async def run_concurrent_requests() -> tuple[
        httpx.Response, httpx.Response, httpx.Response, httpx.Response
    ]:
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://test",
                headers=headers,
            ) as client,
        ):
            responses = await asyncio.gather(
                client.get(f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings"),
                client.get(f"/api/v1/channels/{ACTUATOR_CHANNEL_ID}/readings"),
                client.get(f"/api/v1/channels/{SENSOR_CHANNEL_ID}/latest"),
                client.get(f"/api/v1/channels/{ACTUATOR_CHANNEL_ID}/latest"),
            )
        return responses[0], responses[1], responses[2], responses[3]

    sensor_readings, actuator_readings, sensor_latest, actuator_latest = asyncio.run(
        run_concurrent_requests()
    )

    assert sensor_readings.status_code == HTTPStatus.OK
    assert actuator_readings.status_code == HTTPStatus.OK
    assert sensor_latest.status_code == HTTPStatus.OK
    assert actuator_latest.status_code == HTTPStatus.OK

    assert seen_keys == {
        f"/channels/{SENSOR_CHANNEL_ID}/feeds.json": SENSOR_READ_KEY,
        f"/channels/{ACTUATOR_CHANNEL_ID}/feeds.json": ACTUATOR_READ_KEY,
        f"/channels/{SENSOR_CHANNEL_ID}/feeds/last.json": SENSOR_READ_KEY,
        f"/channels/{ACTUATOR_CHANNEL_ID}/feeds/last.json": ACTUATOR_READ_KEY,
    }

    expected_sensor: Reading = {
        "channel_id": SENSOR_CHANNEL_ID,
        "fields": {"field1": 29.5, "field2": 10.0, "field3": 1555.57},
        "entry_id": 822,
        "created_at": "2026-11-18T02:46:17Z",
    }
    expected_actuator: Reading = {
        "channel_id": ACTUATOR_CHANNEL_ID,
        "fields": {"field1": 1, "field2": 1, "field3": 0},
        "entry_id": 493,
        "created_at": "2026-11-18T02:55:12Z",
    }
    assert sensor_readings.json() == [expected_sensor]
    assert sensor_latest.json() == expected_sensor
    assert actuator_readings.json() == [expected_actuator]
    assert actuator_latest.json() == expected_actuator
