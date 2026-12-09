from http import HTTPStatus
from urllib.parse import parse_qs

import httpx
import pytest
from conftest import (
    TEST_TALKBACK_API_KEY,
    TEST_TALKBACK_ID,
    ClientFactory,
    make_test_settings,
)

from constants import ACTUATOR_CHANNEL_ID


def test_post_ac_threshold_requires_auth_and_operator_role(
    client_for: ClientFactory,
    viewer_headers: dict[str, str],
) -> None:
    with client_for() as client:
        unauth = client.post(
            "/api/v1/actuators/ac-threshold", json={"threshold_c": 24.5}
        )
        assert unauth.status_code == HTTPStatus.UNAUTHORIZED

        forbidden = client.post(
            "/api/v1/actuators/ac-threshold",
            headers=viewer_headers,
            json={"threshold_c": 24.5},
        )
        assert forbidden.status_code == HTTPStatus.FORBIDDEN


def test_get_ac_threshold_requires_auth(client_for: ClientFactory) -> None:
    with client_for() as client:
        assert (
            client.get("/api/v1/actuators/ac-threshold").status_code
            == HTTPStatus.UNAUTHORIZED
        )


def test_send_and_confirm_ac_threshold_cycle(
    client_for: ClientFactory,
    viewer_headers: dict[str, str],
    operator_headers: dict[str, str],
) -> None:
    latest_payload: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == f"/talkbacks/{TEST_TALKBACK_ID}/commands.json":
            form = parse_qs(request.content.decode("utf-8"))
            assert form["api_key"] == [TEST_TALKBACK_API_KEY]
            assert form["command_string"] == [
                '{"type":"SET_AC_THRESHOLD","threshold_c":24.5}'
            ]
            return httpx.Response(
                HTTPStatus.OK,
                json={"id": 401, "created_at": "2026-12-09T00:00:00Z"},
            )
        if request.url.path == f"/channels/{ACTUATOR_CHANNEL_ID}/feeds/last.json":
            return httpx.Response(HTTPStatus.OK, json=latest_payload)
        return httpx.Response(HTTPStatus.NOT_FOUND)

    with client_for(handler) as client:
        # Initially empty channel returns idle snapshot.
        idle = client.get("/api/v1/actuators/ac-threshold", headers=viewer_headers)
        assert idle.status_code == HTTPStatus.OK
        assert idle.json()["status"] == "idle"

        # Operator sends threshold -> 202 Accepted ("sent").
        sent = client.post(
            "/api/v1/actuators/ac-threshold",
            headers=operator_headers,
            json={"threshold_c": 24.5},
        )
        assert sent.status_code == HTTPStatus.ACCEPTED
        sent_body = sent.json()
        assert sent_body["status"] == "sent"
        assert sent_body["command_id"] == 401
        assert sent_body["requested_threshold_c"] == 24.5
        assert sent_body["applied_threshold_c"] is None

        # Before ESP32 publishes ACK, status remains "sent".
        latest_payload.update(
            {
                "field1": "0",
                "field2": "0",
                "field3": "0",
                "field4": "28.00",
                "entry_id": 50,
                "created_at": "2026-12-09T00:00:02Z",
            }
        )
        pending = client.get("/api/v1/actuators/ac-threshold", headers=viewer_headers)
        assert pending.status_code == HTTPStatus.OK
        assert pending.json()["status"] == "sent"
        assert pending.json()["applied_threshold_c"] == 28.0

        # After ESP32 applies and publishes ACK -> status becomes "applied".
        latest_payload.update(
            {
                "field1": "1",
                "field4": "24.50",
                "field5": "401",
                "field6": "1",
                "entry_id": 51,
                "created_at": "2026-12-09T00:00:15Z",
            }
        )
        applied = client.get("/api/v1/actuators/ac-threshold", headers=viewer_headers)
        assert applied.status_code == HTTPStatus.OK
        assert applied.json()["status"] == "applied"
        assert applied.json()["applied_threshold_c"] == 24.5
        assert applied.json()["device_entry_id"] == 51
        assert applied.json()["confirmed_at"] == "2026-12-09T00:00:15Z"


@pytest.mark.parametrize(
    "payload",
    [
        {"threshold_c": -41.0},
        {"threshold_c": 81.0},
        {},
        {"threshold_c": "invalid"},
    ],
)
def test_post_ac_threshold_rejects_invalid_payload(
    client_for: ClientFactory,
    operator_headers: dict[str, str],
    payload: dict[str, object],
) -> None:
    with client_for() as client:
        response = client.post(
            "/api/v1/actuators/ac-threshold",
            headers=operator_headers,
            json=payload,
        )
        assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY


def test_post_ac_threshold_when_talkback_not_configured(
    client_for: ClientFactory,
    operator_headers: dict[str, str],
) -> None:
    settings = make_test_settings(talkback_id=None, talkback_api_key="")
    with client_for(settings=settings) as client:
        response = client.post(
            "/api/v1/actuators/ac-threshold",
            headers=operator_headers,
            json={"threshold_c": 24.0},
        )
        assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE


@pytest.mark.parametrize(
    "error,expected_status",
    [
        (httpx.ReadTimeout, HTTPStatus.GATEWAY_TIMEOUT),
        (httpx.ConnectError, HTTPStatus.SERVICE_UNAVAILABLE),
    ],
)
def test_talkback_network_errors(
    client_for: ClientFactory,
    operator_headers: dict[str, str],
    error: type[httpx.RequestError],
    expected_status: HTTPStatus,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise error("talkback secret must not leak", request=request)

    with client_for(handler) as client:
        response = client.post(
            "/api/v1/actuators/ac-threshold",
            headers=operator_headers,
            json={"threshold_c": 24.0},
        )
        assert response.status_code == expected_status
        assert TEST_TALKBACK_API_KEY not in response.text


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(HTTPStatus.FORBIDDEN),
        httpx.Response(HTTPStatus.OK, text="not-json"),
        httpx.Response(HTTPStatus.OK, json=[]),
        httpx.Response(HTTPStatus.OK, json={"id": 0}),
    ],
)
def test_talkback_bad_upstream_responses(
    client_for: ClientFactory,
    operator_headers: dict[str, str],
    response: httpx.Response,
) -> None:
    with client_for(lambda r: response) as client:
        res = client.post(
            "/api/v1/actuators/ac-threshold",
            headers=operator_headers,
            json={"threshold_c": 24.0},
        )
        assert res.status_code == HTTPStatus.BAD_GATEWAY


def test_talkback_fallback_created_at_and_get_propagates_upstream_error(
    client_for: ClientFactory,
    viewer_headers: dict[str, str],
    operator_headers: dict[str, str],
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == f"/talkbacks/{TEST_TALKBACK_ID}/commands.json":
            return httpx.Response(HTTPStatus.OK, json={"id": 500})
        return httpx.Response(HTTPStatus.INTERNAL_SERVER_ERROR)

    with client_for(handler) as client:
        post_res = client.post(
            "/api/v1/actuators/ac-threshold",
            headers=operator_headers,
            json={"threshold_c": 22.0},
        )
        assert post_res.status_code == HTTPStatus.ACCEPTED
        assert post_res.json()["sent_at"]

        get_res = client.get("/api/v1/actuators/ac-threshold", headers=viewer_headers)
        assert get_res.status_code == HTTPStatus.BAD_GATEWAY
