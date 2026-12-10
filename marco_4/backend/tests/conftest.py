"""Shared data and isolated application clients; no real credentials or network."""

from collections.abc import Callable, Iterator
from typing import NoReturn, Protocol

import httpx
import pytest
from fastapi.testclient import TestClient

from config import Settings
from constants import ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID
from main import create_app
from models.contracts import Reading, Role
from utils.auth import create_access_token

type RequestHandler = Callable[[httpx.Request], httpx.Response]

TEST_AUTH_SECRET: str = "unit-test-hmac-secret-key"
TEST_VIEWER_PASSWORD: str = "viewer-test-pass"
TEST_OPERATOR_PASSWORD: str = "operator-test-pass"
TEST_TALKBACK_ID: int = 55123
TEST_TALKBACK_API_KEY: str = "talkback-test-key"


def make_test_settings(
    *,
    read_keys: dict[int, str] | None = None,
    client_id: str = "",
    username: str = "",
    password: str = "",
    thingspeak_base_url: str = "https://api.thingspeak.com",
    talkback_id: int | None = TEST_TALKBACK_ID,
    talkback_api_key: str = TEST_TALKBACK_API_KEY,
    auth_secret: str = TEST_AUTH_SECRET,
    viewer_password: str = TEST_VIEWER_PASSWORD,
    operator_password: str = TEST_OPERATOR_PASSWORD,
    token_ttl_seconds: int = 3600,
) -> Settings:
    return Settings(
        read_keys=read_keys
        if read_keys is not None
        else {SENSOR_CHANNEL_ID: "", ACTUATOR_CHANNEL_ID: ""},
        client_id=client_id,
        username=username,
        password=password,
        thingspeak_base_url=thingspeak_base_url,
        talkback_id=talkback_id,
        talkback_api_key=talkback_api_key,
        auth_secret=auth_secret,
        viewer_password=viewer_password,
        operator_password=operator_password,
        token_ttl_seconds=token_ttl_seconds,
    )


def make_auth_headers(
    role: Role = "viewer", settings: Settings | None = None
) -> dict[str, str]:
    resolved = settings if settings is not None else make_test_settings()
    username = (
        resolved.operator_username if role == "operator" else resolved.viewer_username
    )
    token = create_access_token(username, role, resolved)
    return {"Authorization": f"Bearer {token}"}


class ClientFactory(Protocol):
    def __call__(
        self,
        handler: RequestHandler | None = None,
        settings: Settings | None = None,
    ) -> TestClient: ...


@pytest.fixture
def sensor_payload() -> dict[str, object]:
    return {
        "field1": "28.50",
        "field2": None,
        "field3": "2000.00",
        "entry_id": 7,
        "created_at": "2026-01-01T10:00:00Z",
    }


@pytest.fixture
def expected_sensor() -> Reading:
    return {
        "channel_id": SENSOR_CHANNEL_ID,
        "fields": {"field1": 28.5, "field2": None, "field3": 2000.0},
        "entry_id": 7,
        "created_at": "2026-01-01T10:00:00Z",
    }


@pytest.fixture
def viewer_headers() -> dict[str, str]:
    return make_auth_headers("viewer")


@pytest.fixture
def operator_headers() -> dict[str, str]:
    return make_auth_headers("operator")


@pytest.fixture
def client_for() -> ClientFactory:
    def reject_request(request: httpx.Request) -> NoReturn:
        pytest.fail(f"Unexpected HTTP request: {request.method} {request.url.path}")

    def make_client(
        handler: RequestHandler | None = None, settings: Settings | None = None
    ) -> TestClient:
        app = create_app(
            settings if settings is not None else make_test_settings(),
            httpx.MockTransport(handler or reject_request),
        )
        return TestClient(app)

    return make_client


@pytest.fixture
def client(
    client_for: ClientFactory, viewer_headers: dict[str, str]
) -> Iterator[TestClient]:
    with client_for() as client:
        client.headers.update(viewer_headers)
        yield client
