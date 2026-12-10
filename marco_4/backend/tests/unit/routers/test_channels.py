from http import HTTPStatus

import httpx
import pytest
from conftest import ClientFactory, make_auth_headers, make_test_settings
from fastapi.testclient import TestClient

from constants import (
    ACTUATOR_CHANNEL_ID,
    DEFAULT_HISTORY_LIMIT,
    MAX_FIELD_NUMBER,
    MAX_HISTORY_LIMIT,
    MIN_FIELD_NUMBER,
    MIN_HISTORY_LIMIT,
    SENSOR_CHANNEL_ID,
)
from models.contracts import Reading


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/channels",
        f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings",
        f"/api/v1/channels/{SENSOR_CHANNEL_ID}/latest",
    ],
)
def test_channels_require_authentication(path: str, client_for: ClientFactory) -> None:
    with client_for() as unauth_client:
        response = unauth_client.get(path)
        assert response.status_code == HTTPStatus.UNAUTHORIZED


def test_catalog_does_not_access_network(client: TestClient) -> None:
    response = client.get("/api/v1/channels")
    assert response.status_code == HTTPStatus.OK
    channels = response.json()
    assert [item["channel_id"] for item in channels] == [
        SENSOR_CHANNEL_ID,
        ACTUATOR_CHANNEL_ID,
    ]
    assert channels[0]["fields"]["field1"]["unit"] == "°C"
    assert channels[1]["fields"]["field1"]["type"] == "integer"
    assert channels[1]["fields"]["field1"]["states"] == {
        "0": "desligado",
        "1": "ligado",
    }
    assert channels[1]["fields"]["field4"]["unit"] == "°C"
    assert channels[1]["fields"]["field6"]["states"] == {
        "0": "rejeitado",
        "1": "aplicado",
    }


def test_history_filters_and_private_key(
    client_for: ClientFactory,
    sensor_payload: dict[str, object],
    viewer_headers: dict[str, str],
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == f"/channels/{SENSOR_CHANNEL_ID}/feeds.json"
        assert request.url.params["results"] == "2"
        assert request.url.params["api_key"] == "test-only-key"
        assert request.url.params["start"] == "2026-01-01 03:00:00"
        assert request.url.params["end"] == "2026-01-02 00:00:00"
        return httpx.Response(
            HTTPStatus.OK,
            json={"channel": {"id": SENSOR_CHANNEL_ID}, "feeds": [sensor_payload]},
        )

    settings = make_test_settings(read_keys={SENSOR_CHANNEL_ID: "test-only-key"})
    with client_for(handler, settings) as client:
        response = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings",
            headers=viewer_headers,
            params={
                "limit": 2,
                "field": 1,
                "start": "2026-01-01T00:00:00-03:00",
                "end": "2026-01-02T00:00:00Z",
            },
        )
        assert response.status_code == HTTPStatus.OK
        assert response.json() == [
            {
                "channel_id": SENSOR_CHANNEL_ID,
                "fields": {"field1": 28.5},
                "entry_id": 7,
                "created_at": "2026-01-01T10:00:00Z",
            }
        ]


def test_latest(
    client_for: ClientFactory,
    sensor_payload: dict[str, object],
    expected_sensor: Reading,
    viewer_headers: dict[str, str],
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/feeds/last.json")
        return httpx.Response(HTTPStatus.OK, json=sensor_payload)

    with client_for(handler) as client:
        response = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/latest",
            headers=viewer_headers,
        )
        assert response.status_code == HTTPStatus.OK
        assert response.json() == expected_sensor


@pytest.mark.parametrize("body", ["null", "{}"], ids=["null", "empty-object"])
def test_latest_without_readings(
    client_for: ClientFactory, body: str, viewer_headers: dict[str, str]
) -> None:
    with client_for(lambda r: httpx.Response(HTTPStatus.OK, text=body)) as client:
        assert (
            client.get(
                f"/api/v1/channels/{SENSOR_CHANNEL_ID}/latest",
                headers=viewer_headers,
            ).status_code
            == HTTPStatus.NOT_FOUND
        )


@pytest.mark.parametrize(
    "path,expected_status",
    [
        ("/api/v1/channels/1/readings", HTTPStatus.NOT_FOUND),
        ("/api/v1/channels/1/latest", HTTPStatus.NOT_FOUND),
        (
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings?limit={MIN_HISTORY_LIMIT - 1}",
            HTTPStatus.UNPROCESSABLE_ENTITY,
        ),
        (
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings?limit={MAX_HISTORY_LIMIT + 1}",
            HTTPStatus.UNPROCESSABLE_ENTITY,
        ),
        (
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings?field={MAX_FIELD_NUMBER + 1}",
            HTTPStatus.UNPROCESSABLE_ENTITY,
        ),
        (
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings?field=4",
            HTTPStatus.UNPROCESSABLE_ENTITY,
        ),
        (
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings?field={MIN_FIELD_NUMBER - 1}",
            HTTPStatus.UNPROCESSABLE_ENTITY,
        ),
        (
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings?limit=abc",
            HTTPStatus.UNPROCESSABLE_ENTITY,
        ),
        ("/api/v1/channels/abc/latest", HTTPStatus.UNPROCESSABLE_ENTITY),
        (
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings?end=2026-01-01",
            HTTPStatus.UNPROCESSABLE_ENTITY,
        ),
        (
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings?start=invalid",
            HTTPStatus.UNPROCESSABLE_ENTITY,
        ),
        (
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings?start=2026-01-01",
            HTTPStatus.UNPROCESSABLE_ENTITY,
        ),
        (
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings?start=2026-02-01T00:00:00Z&end=2026-01-01T00:00:00Z",
            HTTPStatus.UNPROCESSABLE_ENTITY,
        ),
    ],
)
def test_invalid_input(
    path: str,
    expected_status: HTTPStatus,
    client_for: ClientFactory,
    viewer_headers: dict[str, str],
) -> None:
    with client_for() as client:
        assert client.get(path, headers=viewer_headers).status_code == expected_status


@pytest.mark.parametrize(
    "error,expected_status",
    [
        (httpx.ReadTimeout, HTTPStatus.GATEWAY_TIMEOUT),
        (httpx.ConnectError, HTTPStatus.SERVICE_UNAVAILABLE),
    ],
)
@pytest.mark.parametrize("endpoint", ["latest", "readings"])
def test_network_errors(
    error: type[httpx.RequestError],
    expected_status: HTTPStatus,
    endpoint: str,
    client_for: ClientFactory,
    viewer_headers: dict[str, str],
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise error("sensitive upstream URL must not escape", request=request)

    with client_for(handler) as client:
        response = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/{endpoint}",
            headers=viewer_headers,
        )
        assert response.status_code == expected_status
        assert "sensitive" not in response.text


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(HTTPStatus.FORBIDDEN),
        httpx.Response(HTTPStatus.INTERNAL_SERVER_ERROR),
        httpx.Response(HTTPStatus.OK, text="not json"),
        httpx.Response(HTTPStatus.OK, json=-1),
        httpx.Response(HTTPStatus.OK, json={"feeds": []}),
        httpx.Response(HTTPStatus.OK, json={"channel": {"id": 1}, "feeds": []}),
        httpx.Response(
            HTTPStatus.OK,
            json={
                "channel": {"id": SENSOR_CHANNEL_ID},
                "feeds": [{"field1": "28.50"}, {"field1": "broken"}],
            },
        ),
    ],
)
def test_bad_upstream(
    response: httpx.Response,
    client_for: ClientFactory,
    viewer_headers: dict[str, str],
) -> None:
    with client_for(lambda r: response) as client:
        assert (
            client.get(
                f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings",
                headers=viewer_headers,
            ).status_code
            == HTTPStatus.BAD_GATEWAY
        )


@pytest.mark.parametrize("body", ["not json", "-1", '{"field1":true}'])
def test_latest_rejects_invalid_upstream(
    client_for: ClientFactory, body: str, viewer_headers: dict[str, str]
) -> None:
    with client_for(lambda r: httpx.Response(HTTPStatus.OK, text=body)) as client:
        assert (
            client.get(
                f"/api/v1/channels/{SENSOR_CHANNEL_ID}/latest",
                headers=viewer_headers,
            ).status_code
            == HTTPStatus.BAD_GATEWAY
        )


@pytest.mark.parametrize(
    "limit",
    [None, MIN_HISTORY_LIMIT, MAX_HISTORY_LIMIT],
    ids=["default", "minimum", "maximum"],
)
def test_history_limits_and_full_response(
    client_for: ClientFactory,
    sensor_payload: dict[str, object],
    expected_sensor: Reading,
    limit: int | None,
    viewer_headers: dict[str, str],
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        expected_limit = DEFAULT_HISTORY_LIMIT if limit is None else limit
        assert dict(request.url.params) == {"results": str(expected_limit)}
        return httpx.Response(
            HTTPStatus.OK,
            json={"channel": {"id": SENSOR_CHANNEL_ID}, "feeds": [sensor_payload]},
        )

    with client_for(handler) as client:
        response = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings",
            headers=viewer_headers,
            params={} if limit is None else {"limit": limit},
        )
        assert response.status_code == HTTPStatus.OK
        assert response.json() == [expected_sensor]


def test_empty_history(
    client_for: ClientFactory, viewer_headers: dict[str, str]
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            HTTPStatus.OK, json={"channel": {"id": SENSOR_CHANNEL_ID}, "feeds": []}
        )

    with client_for(handler) as client:
        response = client.get(
            f"/api/v1/channels/{SENSOR_CHANNEL_ID}/readings",
            headers=viewer_headers,
        )
        assert response.status_code == HTTPStatus.OK
        assert response.json() == []


@pytest.mark.parametrize("endpoint", ["latest", "readings"])
def test_actuator_contract_and_channel_specific_key(
    client_for: ClientFactory,
    endpoint: str,
    viewer_headers: dict[str, str],
) -> None:
    payload = {
        "field1": "0",
        "field2": "1",
        "field3": "0",
        "field4": "24.50",
        "field5": "12",
        "field6": "1",
    }
    expected = {
        "channel_id": ACTUATOR_CHANNEL_ID,
        "fields": {
            "field1": 0,
            "field2": 1,
            "field3": 0,
            "field4": 24.5,
            "field5": 12,
            "field6": 1,
        },
    }

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.params["api_key"] == "actuator-key"
        body = (
            payload
            if endpoint == "latest"
            else {"channel": {"id": ACTUATOR_CHANNEL_ID}, "feeds": [payload]}
        )
        return httpx.Response(HTTPStatus.OK, json=body)

    settings = make_test_settings(
        read_keys={SENSOR_CHANNEL_ID: "sensor-key", ACTUATOR_CHANNEL_ID: "actuator-key"}
    )
    headers = make_auth_headers("viewer", settings)
    assert headers == viewer_headers
    with client_for(handler, settings) as client:
        response = client.get(
            f"/api/v1/channels/{ACTUATOR_CHANNEL_ID}/{endpoint}",
            headers=headers,
        )
        assert response.status_code == HTTPStatus.OK
        assert response.json() == (expected if endpoint == "latest" else [expected])
        assert "key" not in response.text


def test_actuator_field_projection_allows_field4(
    client_for: ClientFactory, viewer_headers: dict[str, str]
) -> None:
    payload = {"field1": "1", "field4": "24.50"}

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            HTTPStatus.OK,
            json={"channel": {"id": ACTUATOR_CHANNEL_ID}, "feeds": [payload]},
        )

    with client_for(handler) as client:
        response = client.get(
            f"/api/v1/channels/{ACTUATOR_CHANNEL_ID}/readings",
            headers=viewer_headers,
            params={"field": 4},
        )
        assert response.status_code == HTTPStatus.OK
        assert response.json() == [
            {"channel_id": ACTUATOR_CHANNEL_ID, "fields": {"field4": 24.5}}
        ]
