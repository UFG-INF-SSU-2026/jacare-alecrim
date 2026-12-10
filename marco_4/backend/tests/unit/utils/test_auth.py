import base64
import json

import pytest
from conftest import make_test_settings

from config import Settings
from utils.auth import (
    authenticate_credentials,
    create_access_token,
    verify_access_token,
)


def _b64(obj: object) -> str:
    raw = json.dumps(obj, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def test_authenticate_credentials_roles_and_rejections() -> None:
    settings = make_test_settings()
    assert authenticate_credentials("viewer", "viewer-test-pass", settings) == "viewer"
    assert (
        authenticate_credentials("operator", "operator-test-pass", settings)
        == "operator"
    )
    assert authenticate_credentials("unknown", "viewer-test-pass", settings) is None
    assert authenticate_credentials("viewer", "wrong", settings) is None
    assert authenticate_credentials("viewer", "viewer-test-pass", Settings()) is None


def test_create_and_verify_access_token() -> None:
    settings = make_test_settings(token_ttl_seconds=60)
    token = create_access_token("operator", "operator", settings, now=1000)
    user = verify_access_token(token, settings, now=1059)
    assert user == {"username": "operator", "role": "operator", "exp": 1060}

    with pytest.raises(ValueError, match="expirado"):
        verify_access_token(token, settings, now=1060)


def test_create_token_requires_auth_secret() -> None:
    with pytest.raises(ValueError, match="Autenticação não configurada"):
        create_access_token("viewer", "viewer", Settings())


def test_verify_token_rejects_tampered_and_invalid_tokens() -> None:
    settings = make_test_settings()
    token = create_access_token("viewer", "viewer", settings, now=1000)
    header, payload, sig = token.split(".")

    with pytest.raises(ValueError, match="Autenticação não configurada"):
        verify_access_token(token, Settings(), now=1001)

    for bad in (
        "not-a-jwt",
        f"{header}.{payload}.bad-sig!",
        f"{header}.{payload}.AAAA",
        f"!!!.{payload}.{sig}",
    ):
        with pytest.raises(ValueError):
            verify_access_token(bad, settings, now=1001)


@pytest.mark.parametrize(
    "header_obj,payload_obj,expected_exc",
    [
        (
            {"alg": "none", "typ": "JWT"},
            {"sub": "viewer", "role": "viewer", "exp": 2000},
            ValueError,
        ),
        (
            {"alg": "HS256", "typ": "JWT"},
            ["not-a-dict"],
            TypeError,
        ),
        (
            {"alg": "HS256", "typ": "JWT"},
            {"sub": "", "role": "viewer", "exp": 2000},
            ValueError,
        ),
        (
            {"alg": "HS256", "typ": "JWT"},
            {"sub": "viewer", "role": "admin", "exp": 2000},
            ValueError,
        ),
        (
            {"alg": "HS256", "typ": "JWT"},
            {"sub": "viewer", "role": "viewer", "exp": "2000"},
            ValueError,
        ),
    ],
)
def test_verify_token_rejects_invalid_claims(
    header_obj: dict[str, object],
    payload_obj: object,
    expected_exc: type[Exception],
) -> None:
    import hashlib
    import hmac

    settings = make_test_settings()
    h = _b64(header_obj)
    p = _b64(payload_obj)
    sig = (
        base64.urlsafe_b64encode(
            hmac.new(
                settings.auth_secret.encode("utf-8"),
                f"{h}.{p}".encode("ascii"),
                hashlib.sha256,
            ).digest()
        )
        .rstrip(b"=")
        .decode("ascii")
    )
    with pytest.raises(expected_exc):
        verify_access_token(f"{h}.{p}.{sig}", settings, now=1000)
