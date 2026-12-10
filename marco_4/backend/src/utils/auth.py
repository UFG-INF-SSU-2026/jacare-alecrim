"""Autenticação HMAC-SHA256 (JWT HS256) e autorização por papéis (RBAC)."""

import base64
import hashlib
import hmac
import json
import time
from http import HTTPStatus
from typing import Annotated

from fastapi import Depends, HTTPException, Request, WebSocket
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from config import Settings
from models.contracts import AuthenticatedUser, Role

bearer_scheme: HTTPBearer = HTTPBearer(auto_error=False)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def authenticate_credentials(
    username: str, password: str, settings: Settings
) -> Role | None:
    if not settings.auth_secret:
        return None
    is_viewer = hmac.compare_digest(
        username.encode("utf-8"), settings.viewer_username.encode("utf-8")
    ) and hmac.compare_digest(
        password.encode("utf-8"), settings.viewer_password.encode("utf-8")
    )
    is_operator = hmac.compare_digest(
        username.encode("utf-8"), settings.operator_username.encode("utf-8")
    ) and hmac.compare_digest(
        password.encode("utf-8"), settings.operator_password.encode("utf-8")
    )
    if is_operator:
        return "operator"
    if is_viewer:
        return "viewer"
    return None


def create_access_token(
    username: str,
    role: Role,
    settings: Settings,
    *,
    now: int | None = None,
) -> str:
    if not settings.auth_secret:
        raise ValueError("Autenticação não configurada")
    issued_at = int(time.time()) if now is None else now
    header = _b64url_encode(
        json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode(
            "utf-8"
        )
    )
    payload = _b64url_encode(
        json.dumps(
            {
                "sub": username,
                "role": role,
                "iat": issued_at,
                "exp": issued_at + settings.token_ttl_seconds,
            },
            separators=(",", ":"),
        ).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    signature = hmac.new(
        settings.auth_secret.encode("utf-8"), signing_input, hashlib.sha256
    ).digest()
    return f"{header}.{payload}.{_b64url_encode(signature)}"


def verify_access_token(
    token: str,
    settings: Settings,
    *,
    now: int | None = None,
) -> AuthenticatedUser:
    if not settings.auth_secret:
        raise ValueError("Autenticação não configurada")
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Token malformado")
    header_b64, payload_b64, sig_b64 = parts
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    expected_sig = hmac.new(
        settings.auth_secret.encode("utf-8"), signing_input, hashlib.sha256
    ).digest()
    try:
        actual_sig = _b64url_decode(sig_b64)
        header_raw = json.loads(_b64url_decode(header_b64))
        payload_raw = json.loads(_b64url_decode(payload_b64))
    except (ValueError, UnicodeError):
        raise ValueError("Token inválido") from None

    if not hmac.compare_digest(actual_sig, expected_sig):
        raise ValueError("Assinatura inválida")
    if not isinstance(header_raw, dict) or header_raw.get("alg") != "HS256":
        raise ValueError("Algoritmo inválido")
    if not isinstance(payload_raw, dict):
        raise TypeError("Payload inválido")

    sub = payload_raw.get("sub")
    role = payload_raw.get("role")
    exp = payload_raw.get("exp")
    if not isinstance(sub, str) or not sub:
        raise ValueError("Sujeito inválido")
    if role not in ("viewer", "operator"):
        raise ValueError("Papel inválido")
    if type(exp) is not int:
        raise ValueError("Expiração inválida")
    current_time = int(time.time()) if now is None else now
    if exp <= current_time:
        raise ValueError("Token expirado")

    resolved_role: Role = "operator" if role == "operator" else "viewer"
    return {"username": sub, "role": resolved_role, "exp": exp}


def require_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> AuthenticatedUser:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            HTTPStatus.UNAUTHORIZED,
            "Token ausente, inválido ou expirado",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        return verify_access_token(credentials.credentials, request.app.state.settings)
    except (ValueError, TypeError):
        raise HTTPException(
            HTTPStatus.UNAUTHORIZED,
            "Token ausente, inválido ou expirado",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None


def require_operator(
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> AuthenticatedUser:
    if user["role"] != "operator":
        raise HTTPException(
            HTTPStatus.FORBIDDEN,
            "Permissão insuficiente: requer papel operator",
        )
    return user


def extract_websocket_token(socket: WebSocket) -> str | None:
    query_token = (socket.query_params.get("token") or "").strip()
    if query_token:
        return query_token
    auth_header = socket.headers.get("authorization") or ""
    scheme, _, token = auth_header.partition(" ")
    if scheme.lower() == "bearer" and token.strip():
        return token.strip()
    return None
