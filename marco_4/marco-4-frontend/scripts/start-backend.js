#!/usr/bin/env node
'use strict';

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');

const FRONTEND_DIR = path.resolve(__dirname, '..');
const BACKEND_DIR = path.resolve(
  FRONTEND_DIR,
  process.env.BACKEND_DIR || '../backend'
);
const DEFAULT_CERT_FILE = path.resolve(FRONTEND_DIR, '../certs/cert.pem');
const DEFAULT_KEY_FILE = path.resolve(FRONTEND_DIR, '../certs/key.pem');

const SSL_CERTFILE =
  process.env.SSL_CERTFILE ||
  (fs.existsSync(DEFAULT_CERT_FILE) ? DEFAULT_CERT_FILE : '');
const SSL_KEYFILE =
  process.env.SSL_KEYFILE ||
  (fs.existsSync(DEFAULT_KEY_FILE) ? DEFAULT_KEY_FILE : '');
const HAS_TLS_CERTS = Boolean(
  SSL_CERTFILE &&
    SSL_KEYFILE &&
    fs.existsSync(SSL_CERTFILE) &&
    fs.existsSync(SSL_KEYFILE)
);

const PROTOCOL = (
  process.env.BACKEND_PROTOCOL || (HAS_TLS_CERTS ? 'https' : 'http')
).toLowerCase();
const HOST = process.env.BACKEND_HOST || '127.0.0.1';
const PORT = process.env.BACKEND_PORT || (PROTOCOL === 'https' ? '8443' : '8000');
const HEALTH_URL = `${PROTOCOL}://${HOST}:${PORT}/health`;

function findExecutable(candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (path.isAbsolute(candidate)) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
      continue;
    }
    const probe = spawnSync(candidate, ['--version'], {
      stdio: 'ignore',
      shell: false,
    });
    if (!probe.error && probe.status === 0) {
      return candidate;
    }
  }
  return null;
}

function isBackendHealthy() {
  return new Promise((resolve) => {
    const isHttps = PROTOCOL === 'https';
    const transport = isHttps ? https : http;
    const ca =
      isHttps && SSL_CERTFILE && fs.existsSync(SSL_CERTFILE)
        ? fs.readFileSync(SSL_CERTFILE)
        : undefined;

    const req = transport.get(
      HEALTH_URL,
      {
        timeout: 1500,
        ...(isHttps ? { ca, rejectUnauthorized: Boolean(ca) } : {}),
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          resolve(false);
          return;
        }
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            const body = JSON.parse(raw);
            resolve(Boolean(body && body.status === 'ok'));
          } catch {
            resolve(false);
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => {
      resolve(false);
    });
  });
}

async function main() {
  if (!fs.existsSync(BACKEND_DIR)) {
    console.error(`[start-backend] Backend directory not found: ${BACKEND_DIR}`);
    process.exit(1);
  }

  // If the developer or Docker Compose already has the local FastAPI backend running
  // on this host/port, keep this launcher alive cleanly so start-server-and-test can
  // run the suite without colliding on EADDRINUSE or killing the running server.
  if (await isBackendHealthy()) {
    console.log(`[start-backend] Reusing running FastAPI server at ${HEALTH_URL}`);
    const keepAlive = setInterval(() => {}, 60_000);
    const shutdown = () => {
      clearInterval(keepAlive);
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  const isWin = process.platform === 'win32';
  const uvName = isWin ? 'uv.exe' : 'uv';
  const home = os.homedir();

  const uvExecutable = findExecutable([
    'uv',
    path.join(home, '.local', 'bin', uvName),
    path.join(home, '.cargo', 'bin', uvName),
    isWin ? path.join(process.env.LOCALAPPDATA || '', 'Programs', 'uv', uvName) : '',
  ]);

  const tlsArgs =
    PROTOCOL === 'https' && HAS_TLS_CERTS
      ? ['--ssl-certfile', SSL_CERTFILE, '--ssl-keyfile', SSL_KEYFILE]
      : [];

  let command;
  let args;
  let cwd = FRONTEND_DIR;

  if (uvExecutable) {
    command = uvExecutable;
    args = [
      'run',
      '--directory',
      BACKEND_DIR,
      'uvicorn',
      'main:app',
      '--app-dir',
      'src',
      '--host',
      HOST,
      '--port',
      PORT,
      '--workers',
      '1',
      ...tlsArgs,
    ];
  } else {
    const venvUvicorn = isWin
      ? path.join(BACKEND_DIR, '.venv', 'Scripts', 'uvicorn.exe')
      : path.join(BACKEND_DIR, '.venv', 'bin', 'uvicorn');

    if (!fs.existsSync(venvUvicorn)) {
      console.error(
        `[start-backend] Could not find "uv" on PATH or "${venvUvicorn}". Install uv, start Docker Compose (docker compose up -d), or create the backend .venv first.`
      );
      process.exit(1);
    }

    command = venvUvicorn;
    args = [
      'main:app',
      '--app-dir',
      'src',
      '--host',
      HOST,
      '--port',
      PORT,
      '--workers',
      '1',
      ...tlsArgs,
    ];
    cwd = BACKEND_DIR;
  }

  console.log(`[start-backend] Launching FastAPI backend via: ${command} ${args.join(' ')}`);

  const child = spawn(command, args, {
    cwd,
    stdio: 'inherit',
    shell: false,
  });

  const forwardSignal = (signal) => {
    if (!child.killed) {
      child.kill(signal);
    }
  };

  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('error', (err) => {
    console.error(`[start-backend] Failed to spawn backend process:`, err);
    process.exit(1);
  });

  child.on('exit', (code, signal) => {
    if (signal) {
      process.exit(0);
    }
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[start-backend] Unexpected error:', err);
  process.exit(1);
});
