"""Real ASGI Uvicorn server runner for HTTP/HTTPS and WS/WSS integration tests."""

import asyncio
import socket
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

import uvicorn
from fastapi import FastAPI

SERVER_HOST: str = "127.0.0.1"
SERVER_STARTUP_TIMEOUT_SECONDS: float = 5.0
SERVER_SHUTDOWN_TIMEOUT_SECONDS: float = 5.0
POLL_INTERVAL_SECONDS: float = 0.02


def _disable_signal_handlers() -> None:
    return None


@dataclass(frozen=True)
class RunningServer:
    app: FastAPI
    host: str
    port: int
    tls: bool = False

    @property
    def base_url(self) -> str:
        scheme = "https" if self.tls else "http"
        return f"{scheme}://{self.host}:{self.port}"

    @property
    def ws_url(self) -> str:
        scheme = "wss" if self.tls else "ws"
        return f"{scheme}://{self.host}:{self.port}/api/v1/ws/readings"


@contextmanager
def run_server(
    app: FastAPI,
    *,
    ssl_certfile: Path | None = None,
    ssl_keyfile: Path | None = None,
) -> Iterator[RunningServer]:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((SERVER_HOST, 0))
    sock.listen(128)
    port = int(sock.getsockname()[1])
    tls = ssl_certfile is not None and ssl_keyfile is not None

    config = uvicorn.Config(
        app,
        host=SERVER_HOST,
        port=port,
        log_level="warning",
        lifespan="on",
        ssl_certfile=str(ssl_certfile) if ssl_certfile is not None else None,
        ssl_keyfile=str(ssl_keyfile) if ssl_keyfile is not None else None,
    )
    server = uvicorn.Server(config)
    server.install_signal_handlers = _disable_signal_handlers

    errors: list[BaseException] = []

    def serve() -> None:
        try:
            asyncio.run(server.serve(sockets=[sock]))
        except BaseException as exc:  # noqa: BLE001
            errors.append(exc)

    thread = threading.Thread(target=serve, daemon=True)
    thread.start()

    deadline = time.monotonic() + SERVER_STARTUP_TIMEOUT_SECONDS
    try:
        while not server.started:
            if errors:
                raise RuntimeError("Uvicorn server failed during startup") from errors[
                    0
                ]
            if not thread.is_alive():
                raise RuntimeError("Uvicorn server thread exited before startup")
            if time.monotonic() > deadline:
                raise TimeoutError("Timed out waiting for Uvicorn server startup")
            time.sleep(POLL_INTERVAL_SECONDS)

        yield RunningServer(app=app, host=SERVER_HOST, port=port, tls=tls)
    finally:
        server.should_exit = True
        thread.join(timeout=SERVER_SHUTDOWN_TIMEOUT_SECONDS)
        sock.close()
        if thread.is_alive():
            raise RuntimeError("Uvicorn server thread did not stop cleanly")
