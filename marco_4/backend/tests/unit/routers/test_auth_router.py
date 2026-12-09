from http import HTTPStatus

import pytest
from conftest import ClientFactory
from fastapi.testclient import TestClient

from config import Settings
from utils.auth import verify_access_token


@pytest.mark.parametrize(
    "username,password,expected_role",
    [
        ("viewer", "viewer-test-pass", "viewer"),
        ("operator", "operator-test-pass", "operator"),
    ],
)
def test_login_returns_bearer_token(
    client_for: ClientFactory,
    username: str,
    password: str,
    expected_role: str,
) -> None:
    with client_for() as client:
        response = client.post(
            "/api/v1/auth/login",
            json={"username": username, "password": password},
        )
        assert response.status_code == HTTPStatus.OK
        body = response.json()
        assert body["token_type"] == "bearer"
        assert body["role"] == expected_role
        assert body["username"] == username
        assert body["expires_in"] == 3600
        claims = verify_access_token(body["access_token"], client.app.state.settings)
        assert claims["role"] == expected_role
        assert claims["username"] == username


@pytest.mark.parametrize(
    "username,password",
    [
        ("invalid-user", "viewer-test-pass"),
        ("viewer", "wrong-password"),
        ("operator", "viewer-test-pass"),
    ],
)
def test_login_rejects_invalid_credentials(
    client: TestClient, username: str, password: str
) -> None:
    response = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == HTTPStatus.UNAUTHORIZED
    assert response.headers["www-authenticate"] == "Bearer"


def test_login_returns_503_when_auth_not_configured(client_for: ClientFactory) -> None:
    with client_for(settings=Settings()) as client:
        response = client.post(
            "/api/v1/auth/login",
            json={"username": "viewer", "password": "any"},
        )
        assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
        channels_resp = client.get("/api/v1/channels")
        assert channels_resp.status_code == HTTPStatus.UNAUTHORIZED


def test_protected_endpoint_rejects_invalid_scheme_and_tampered_token(
    client_for: ClientFactory,
) -> None:
    with client_for() as client:
        for headers in (
            {"Authorization": "Basic dXNlcjpwYXNz"},
            {"Authorization": "Bearer invalid.jwt.token"},
        ):
            response = client.get("/api/v1/channels", headers=headers)
            assert response.status_code == HTTPStatus.UNAUTHORIZED
