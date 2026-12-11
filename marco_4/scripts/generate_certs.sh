#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CERT_DIR="${1:-${SCRIPT_DIR}/../certs}"
mkdir -p "${CERT_DIR}"

CERT_FILE="${CERT_DIR}/cert.pem"
KEY_FILE="${CERT_DIR}/key.pem"

if command -v mkcert >/dev/null 2>&1; then
  mkcert -cert-file "${CERT_FILE}" -key-file "${KEY_FILE}" localhost backend 127.0.0.1 ::1
else
  MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 365 \
    -keyout "${KEY_FILE}" \
    -out "${CERT_FILE}" \
    -subj "/CN=localhost" \
    -addext "subjectAltName=DNS:localhost,DNS:backend,IP:127.0.0.1 192.168.1.4 192.168.1.2"
fi

# Permite leitura pelo usuário não-root (UID 65534) do container backend em bind mount Linux.
chmod 644 "${CERT_FILE}" "${KEY_FILE}"
echo "Certificados TLS gerados em ${CERT_DIR}"
