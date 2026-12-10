from http import HTTPStatus

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from models.contracts import TokenResponse
from utils.auth import authenticate_credentials, create_access_token

router: APIRouter = APIRouter(prefix="/api/v1/auth")


class LoginPayload(BaseModel):
    username: str
    password: str


@router.post("/login")
async def login(request: Request, payload: LoginPayload) -> TokenResponse:
    settings = request.app.state.settings
    if not settings.auth_secret:
        raise HTTPException(
            HTTPStatus.SERVICE_UNAVAILABLE,
            "Autenticação não configurada no servidor",
        )
    role = authenticate_credentials(payload.username, payload.password, settings)
    if role is None:
        raise HTTPException(
            HTTPStatus.UNAUTHORIZED,
            "Usuário ou senha inválidos",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = create_access_token(payload.username, role, settings)
    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_in": settings.token_ttl_seconds,
        "role": role,
        "username": payload.username,
    }
