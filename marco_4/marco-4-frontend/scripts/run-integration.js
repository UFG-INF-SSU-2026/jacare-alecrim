#!/usr/bin/env node
'use strict';

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const FRONTEND_DIR = path.resolve(__dirname, '..');
const DEFAULT_CERT_FILE = path.resolve(FRONTEND_DIR, '../certs/cert.pem');
const DEFAULT_KEY_FILE = path.resolve(FRONTEND_DIR, '../certs/key.pem');
const START_BACKEND_SCRIPT = path.resolve(__dirname, 'start-backend.js');
const JEST_BIN = path.resolve(FRONTEND_DIR, 'node_modules/jest/bin/jest.js');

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
const DEFAULT_PORT = PROTOCOL === 'https' ? 8443 : 8000;

function isPortAvailable(host, port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

async function resolveIntegrationPort() {
  if (process.env.BACKEND_PORT) {
    return Number(process.env.BACKEND_PORT);
  }
  if (await isPortAvailable(HOST, DEFAULT_PORT)) {
    return DEFAULT_PORT;
  }
  for (let port = DEFAULT_PORT + 1; port < DEFAULT_PORT + 50; port += 1) {
    if (await isPortAvailable(HOST, port)) {
      return port;
    }
  }
  throw new Error(`No free port available starting from ${DEFAULT_PORT}`);
}

function probeHealth(url) {
  return new Promise((resolve) => {
    const isHttps = url.startsWith('https://');
    const transport = isHttps ? https : http;
    const ca =
      isHttps && SSL_CERTFILE && fs.existsSync(SSL_CERTFILE)
        ? fs.readFileSync(SSL_CERTFILE)
        : undefined;

    const req = transport.get(
      url,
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
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            resolve(Boolean(parsed && parsed.status === 'ok'));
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

async function waitForHealth(url, backendChild, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (backendChild.exitCode !== null) {
      throw new Error(
        `Backend launcher exited early with code ${backendChild.exitCode}`
      );
    }
    if (await probeHealth(url)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  throw new Error(`Timed out waiting for ${url} after ${timeoutMs}ms`);
}

function killTree(child) {
  if (!child || child.exitCode !== null) {
    return;
  }
  if (process.platform === 'win32' && child.pid) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      shell: false,
    });
    return;
  }
  try {
    child.kill('SIGTERM');
  } catch {
    // Ignore errors on already-terminated child.
  }
}

async function main() {
  const port = await resolveIntegrationPort();
  const baseUrl = `${PROTOCOL}://${HOST}:${port}`;
  const healthUrl = `${baseUrl}/health`;

  const viewerUsername = process.env.TEST_VIEWER_USERNAME || 'viewer';
  const viewerPassword =
    process.env.TEST_VIEWER_PASSWORD || 'viewer-integration-pass';
  const operatorUsername = process.env.TEST_OPERATOR_USERNAME || 'operator';
  const operatorPassword =
    process.env.TEST_OPERATOR_PASSWORD || 'operator-integration-pass';

  const sharedEnv = {
    ...process.env,
    PYTHONDONTWRITEBYTECODE: '1',
    UV_PROJECT_ENVIRONMENT:
      process.env.UV_PROJECT_ENVIRONMENT ||
      path.join(os.tmpdir(), 'jacare-alecrim-backend-venv'),
    INTEGRATION_MODE: '1',
    BACKEND_PROTOCOL: PROTOCOL,
    BACKEND_HOST: HOST,
    BACKEND_PORT: String(port),
    EXPO_PUBLIC_API_URL: baseUrl,
    TEST_VIEWER_USERNAME: viewerUsername,
    TEST_VIEWER_PASSWORD: viewerPassword,
    TEST_OPERATOR_USERNAME: operatorUsername,
    TEST_OPERATOR_PASSWORD: operatorPassword,
    AUTH_VIEWER_USERNAME: viewerUsername,
    AUTH_VIEWER_PASSWORD: viewerPassword,
    AUTH_OPERATOR_USERNAME: operatorUsername,
    AUTH_OPERATOR_PASSWORD: operatorPassword,
    ...(SSL_CERTFILE && fs.existsSync(SSL_CERTFILE)
      ? { NODE_EXTRA_CA_CERTS: SSL_CERTFILE }
      : {}),
  };

  console.log(`[run-integration] Starting isolated FastAPI backend at ${baseUrl}`);

  const backendChild = spawn(process.execPath, [START_BACKEND_SCRIPT], {
    cwd: FRONTEND_DIR,
    env: sharedEnv,
    stdio: 'inherit',
    shell: false,
  });

  const cleanup = () => {
    killTree(backendChild);
  };
  process.on('SIGINT', () => {
    cleanup();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(143);
  });

  try {
    await waitForHealth(healthUrl, backendChild, 30_000);
    console.log(`[run-integration] Backend ready at ${healthUrl}. Running Jest integration suite...`);

    const extraJestArgs = process.argv.slice(2);
    const jestExitCode = await new Promise((resolve, reject) => {
      const jestChild = spawn(
        process.execPath,
        [JEST_BIN, '--config', 'jest.integration.config.js', '--runInBand', ...extraJestArgs],
        {
          cwd: FRONTEND_DIR,
          env: sharedEnv,
          stdio: 'inherit',
          shell: false,
        }
      );
      jestChild.on('error', reject);
      jestChild.on('exit', (code) => resolve(code ?? 1));
    });

    process.exitCode = jestExitCode;
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error('[run-integration] Integration run failed:', err);
  process.exit(1);
});
