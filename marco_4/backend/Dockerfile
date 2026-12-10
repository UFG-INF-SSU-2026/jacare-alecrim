FROM python:3.12-slim-bookworm
COPY --from=ghcr.io/astral-sh/uv:0.13.8 /uv /usr/local/bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY src src
USER 65534:65534
CMD ["sh", "-ec", "if [ -n \"${SSL_CERTFILE:-}\" ] && [ -n \"${SSL_KEYFILE:-}\" ]; then exec /app/.venv/bin/uvicorn main:app --app-dir src --host 0.0.0.0 --port \"${PORT:-8443}\" --workers 1 --ssl-certfile \"$SSL_CERTFILE\" --ssl-keyfile \"$SSL_KEYFILE\"; else exec /app/.venv/bin/uvicorn main:app --app-dir src --host 0.0.0.0 --port \"${PORT:-8000}\" --workers 1; fi"]
