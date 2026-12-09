from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import Settings
from models.ac_config import AcThresholdTracker
from models.live import Live
from routers import actuators, auth, channels, health, readings

HTTP_TIMEOUT_SECONDS: int = 10


def create_app(
    settings: Settings | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.settings = settings if settings is not None else Settings.load()
        app.state.ac_config = AcThresholdTracker()
        async with httpx.AsyncClient(
            timeout=HTTP_TIMEOUT_SECONDS, transport=transport
        ) as client:
            app.state.http = client
            app.state.live = Live(app.state.settings, app.state.ac_config)
            try:
                app.state.live.start()
                yield
            finally:
                await app.state.live.stop()

    cors_origins = (
        settings.cors_origins if settings is not None else Settings.load_cors_origins()
    )

    app: FastAPI = FastAPI(
        title="Jacaré Alecrim",
        description=(
            "API autenticada (Bearer + RBAC) dos sensores e atuadores com suporte a HTTPS/WSS. "
            "Autentique em POST /api/v1/auth/login (papéis viewer e operator). "
            "WebSocket disponível em /api/v1/ws/readings?token=<token>."
        ),
        swagger_ui_parameters={"tryItOutEnabled": True},
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cors_origins),
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )
    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(channels.router)
    app.include_router(actuators.router)
    app.include_router(readings.router)
    return app


app: FastAPI = create_app()
