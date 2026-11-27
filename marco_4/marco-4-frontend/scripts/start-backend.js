#!/usr/bin/env node
'use strict';

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FRONTEND_DIR = path.resolve(__dirname, '..');
const BACKEND_DIR = path.resolve(
  FRONTEND_DIR,
  process.env.BACKEND_DIR || '../marco-4-comp-ubiqua-main'
);
const HOST = process.env.BACKEND_HOST || '127.0.0.1';
const PORT = process.env.BACKEND_PORT || '8000';
const HEALTH_URL = `http://${HOST}:${PORT}/health`;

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

async function isBackendHealthy() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const response = await fetch(HEALTH_URL, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return false;
    const body = await response.json();
    return body && body.status === 'ok';
  } catch {
    return false;
  }
}

async function main() {
  if (!fs.existsSync(BACKEND_DIR)) {
    console.error(`[start-backend] Backend directory not found: ${BACKEND_DIR}`);
    process.exit(1);
  }

  // If the developer already has the local FastAPI backend running on this host/port,
  // keep this launcher alive cleanly so start-server-and-test can run the suite
  // without colliding on EADDRINUSE or killing the developer's running server.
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
    ];
  } else {
    const venvUvicorn = isWin
      ? path.join(BACKEND_DIR, '.venv', 'Scripts', 'uvicorn.exe')
      : path.join(BACKEND_DIR, '.venv', 'bin', 'uvicorn');

    if (!fs.existsSync(venvUvicorn)) {
      console.error(
        `[start-backend] Could not find "uv" on PATH or "${venvUvicorn}". Install uv or create the backend .venv first.`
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
