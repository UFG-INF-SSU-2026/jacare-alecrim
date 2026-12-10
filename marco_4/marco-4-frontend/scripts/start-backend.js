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

const INTEGRATION_MODE =
  process.env.INTEGRATION_MODE === '1' ||
  process.env.INTEGRATION_MODE === 'true';
const USE_THINGSPEAK_STUB =
  INTEGRATION_MODE ||
  process.env.USE_THINGSPEAK_STUB === '1' ||
  process.env.USE_THINGSPEAK_STUB === 'true';
const REUSE_UNCONFIGURED_BACKEND =
  process.env.REUSE_UNCONFIGURED_BACKEND === '1' ||
  process.env.REUSE_UNCONFIGURED_BACKEND === 'true';

const PROTOCOL = (
  process.env.BACKEND_PROTOCOL || (HAS_TLS_CERTS ? 'https' : 'http')
).toLowerCase();
const HOST = process.env.BACKEND_HOST || '127.0.0.1';
const DEFAULT_PORT = PROTOCOL === 'https' ? 8443 : 8000;
const EXPLICIT_PORT = process.env.BACKEND_PORT
  ? Number(process.env.BACKEND_PORT)
  : null;

const DEFAULT_AUTH_SECRET = 'integration-test-auth-secret-32bytes!';
const DEFAULT_VIEWER_USERNAME = 'viewer';
const DEFAULT_VIEWER_PASSWORD = 'viewer-integration-pass';
const DEFAULT_OPERATOR_USERNAME = 'operator';
const DEFAULT_OPERATOR_PASSWORD = 'operator-integration-pass';
const DEFAULT_TALKBACK_ID = '99901';
const DEFAULT_TALKBACK_API_KEY = 'test-tb-key';
const DEFAULT_CORS_ORIGINS =
  'http://localhost:8081,https://localhost:8081,http://127.0.0.1:8081,https://127.0.0.1:8081';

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

function getTlsRequestOptions() {
  if (PROTOCOL !== 'https') {
    return {};
  }
  const ca =
    SSL_CERTFILE && fs.existsSync(SSL_CERTFILE)
      ? fs.readFileSync(SSL_CERTFILE)
      : undefined;
  return { ca, rejectUnauthorized: Boolean(ca) };
}

function isBackendHealthy(port) {
  return new Promise((resolve) => {
    const isHttps = PROTOCOL === 'https';
    const transport = isHttps ? https : http;
    const url = `${PROTOCOL}://${HOST}:${port}/health`;

    const req = transport.get(
      url,
      {
        timeout: 1500,
        ...getTlsRequestOptions(),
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

function isBackendAuthConfigured(port) {
  return new Promise((resolve) => {
    const isHttps = PROTOCOL === 'https';
    const transport = isHttps ? https : http;
    const payload = JSON.stringify({
      username: '__health_probe__',
      password: '__health_probe__',
    });

    const req = transport.request(
      {
        hostname: HOST,
        port,
        path: '/api/v1/auth/login',
        method: 'POST',
        timeout: 1500,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
        ...getTlsRequestOptions(),
      },
      (res) => {
        res.resume();
        resolve(typeof res.statusCode === 'number' && res.statusCode !== 503);
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => {
      resolve(false);
    });
    req.write(payload);
    req.end();
  });
}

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

async function findFreePort(host, startPort) {
  for (let port = startPort; port < startPort + 50; port += 1) {
    if (await isPortAvailable(host, port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting at ${startPort}`);
}

function isoSecondsAgo(secondsAgo) {
  return new Date(Date.now() - secondsAgo * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');
}

function buildSensorFeeds() {
  return [
    {
      entry_id: 1001,
      created_at: isoSecondsAgo(60),
      field1: '22.8',
      field2: '50.4',
      field3: '132.0',
    },
    {
      entry_id: 1002,
      created_at: isoSecondsAgo(45),
      field1: '23.0',
      field2: '51.2',
      field3: '140.5',
    },
    {
      entry_id: 1003,
      created_at: isoSecondsAgo(30),
      field1: '23.2',
      field2: '51.8',
      field3: '148.0',
    },
    {
      entry_id: 1004,
      created_at: isoSecondsAgo(15),
      field1: '23.3',
      field2: '52.0',
      field3: '151.2',
    },
    {
      entry_id: 1005,
      created_at: isoSecondsAgo(4),
      field1: '23.4',
      field2: '52.1',
      field3: '145.0',
    },
  ];
}

function buildActuatorFeeds() {
  return [
    {
      entry_id: 2001,
      created_at: isoSecondsAgo(45),
      field1: '0',
      field2: '0',
      field3: '0',
      field4: '28.0',
      field5: null,
      field6: null,
    },
    {
      entry_id: 2002,
      created_at: isoSecondsAgo(25),
      field1: '0',
      field2: '0',
      field3: '0',
      field4: '28.0',
      field5: null,
      field6: null,
    },
    {
      entry_id: 2003,
      created_at: isoSecondsAgo(5),
      field1: '0',
      field2: '0',
      field3: '0',
      field4: '28.0',
      field5: null,
      field6: null,
    },
  ];
}

function startThingSpeakStub({ talkbackId, talkbackApiKey }) {
  let nextCommandId = 401;

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (req.method === 'GET' && pathname === '/channels/3499366/feeds.json') {
      const allFeeds = buildSensorFeeds();
      const resultsParam = Number(reqUrl.searchParams.get('results') || 0);
      const feeds =
        Number.isInteger(resultsParam) && resultsParam > 0
          ? allFeeds.slice(-resultsParam)
          : allFeeds;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          channel: { id: 3499366, name: 'Sensores' },
          feeds,
        })
      );
      return;
    }

    if (
      req.method === 'GET' &&
      pathname === '/channels/3499366/feeds/last.json'
    ) {
      const allFeeds = buildSensorFeeds();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(allFeeds[allFeeds.length - 1]));
      return;
    }

    if (req.method === 'GET' && pathname === '/channels/3540202/feeds.json') {
      const allFeeds = buildActuatorFeeds();
      const resultsParam = Number(reqUrl.searchParams.get('results') || 0);
      const feeds =
        Number.isInteger(resultsParam) && resultsParam > 0
          ? allFeeds.slice(-resultsParam)
          : allFeeds;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          channel: { id: 3540202, name: 'Atuadores' },
          feeds,
        })
      );
      return;
    }

    if (
      req.method === 'GET' &&
      pathname === '/channels/3540202/feeds/last.json'
    ) {
      const allFeeds = buildActuatorFeeds();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(allFeeds[allFeeds.length - 1]));
      return;
    }

    if (
      req.method === 'POST' &&
      pathname === `/talkbacks/${talkbackId}/commands.json`
    ) {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const params = new URLSearchParams(body);
        if (params.get('api_key') !== talkbackApiKey) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid TalkBack API key' }));
          return;
        }
        const id = nextCommandId;
        nextCommandId += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id,
            command_string: params.get('command_string') || '',
            created_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
          })
        );
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to resolve stub server address'));
        return;
      }
      resolve({
        server,
        url: `http://127.0.0.1:${address.port}`,
      });
    });
  });
}

function terminateChildTree(child, signal) {
  if (!child || child.exitCode !== null || child.killed) {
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
    child.kill(signal || 'SIGTERM');
  } catch {
    // Ignore errors on already-terminated child.
  }
}

async function main() {
  if (!fs.existsSync(BACKEND_DIR)) {
    console.error(`[start-backend] Backend directory not found: ${BACKEND_DIR}`);
    process.exit(1);
  }

  let targetPort = EXPLICIT_PORT ?? DEFAULT_PORT;

  if (!INTEGRATION_MODE) {
    const healthy = await isBackendHealthy(targetPort);
    if (healthy) {
      const authConfigured =
        REUSE_UNCONFIGURED_BACKEND || (await isBackendAuthConfigured(targetPort));
      if (authConfigured) {
        console.log(
          `[start-backend] Reusing running FastAPI server at ${PROTOCOL}://${HOST}:${targetPort}/health`
        );
        const keepAlive = setInterval(() => {}, 60_000);
        const shutdown = () => {
          clearInterval(keepAlive);
          process.exit(0);
        };
        process.on('SIGINT', shutdown);
        process.on('SIGTERM', shutdown);
        return;
      }
      console.warn(
        `[start-backend] Existing backend at ${PROTOCOL}://${HOST}:${targetPort} returned 503 on /api/v1/auth/login (auth unconfigured).`
      );
      if (EXPLICIT_PORT !== null) {
        console.error(
          `[start-backend] Port ${targetPort} is occupied by an unconfigured backend. Set BACKEND_PORT to another port or REUSE_UNCONFIGURED_BACKEND=1.`
        );
        process.exit(1);
      }
      targetPort = await findFreePort(HOST, targetPort + 1);
    }
  } else if (EXPLICIT_PORT === null) {
    const portFree = await isPortAvailable(HOST, targetPort);
    if (!portFree) {
      targetPort = await findFreePort(HOST, targetPort + 1);
    }
  }

  const isWin = process.platform === 'win32';
  const uvName = isWin ? 'uv.exe' : 'uv';
  const home = os.homedir();

  const uvExecutable = findExecutable([
    'uv',
    path.join(home, '.local', 'bin', uvName),
    path.join(home, '.cargo', 'bin', uvName),
    isWin
      ? path.join(process.env.LOCALAPPDATA || '', 'Programs', 'uv', uvName)
      : '',
  ]);

  const tlsArgs =
    PROTOCOL === 'https' && HAS_TLS_CERTS
      ? ['--ssl-certfile', SSL_CERTFILE, '--ssl-keyfile', SSL_KEYFILE]
      : [];

  let stubHandle = null;
  const talkbackId = process.env.THINGSPEAK_TALKBACK_ID || DEFAULT_TALKBACK_ID;
  const talkbackApiKey =
    process.env.THINGSPEAK_TALKBACK_API_KEY || DEFAULT_TALKBACK_API_KEY;

  if (USE_THINGSPEAK_STUB) {
    stubHandle = await startThingSpeakStub({ talkbackId, talkbackApiKey });
    console.log(
      `[start-backend] Embedded ThingSpeak/TalkBack stub listening at ${stubHandle.url}`
    );
  }

  const uvProjectEnv =
    process.env.UV_PROJECT_ENVIRONMENT ||
    path.join(os.tmpdir(), 'jacare-alecrim-backend-venv');

  const childEnv = {
    ...process.env,
    PYTHONDONTWRITEBYTECODE: '1',
    UV_PROJECT_ENVIRONMENT: uvProjectEnv,
  };

  if (stubHandle) {
    childEnv.THINGSPEAK_BASE_URL = stubHandle.url;
    childEnv.THINGSPEAK_READ_KEY_3499366 = 'test-read-key-sensors';
    childEnv.THINGSPEAK_READ_KEY_3540202 = 'test-read-key-actuators';
    childEnv.THINGSPEAK_TALKBACK_ID = String(talkbackId);
    childEnv.THINGSPEAK_TALKBACK_API_KEY = talkbackApiKey;
    childEnv.THINGSPEAK_MQTT_CLIENT_ID = '';
    childEnv.THINGSPEAK_MQTT_USERNAME = '';
    childEnv.THINGSPEAK_MQTT_PASSWORD = '';
  }

  if (INTEGRATION_MODE) {
    childEnv.AUTH_SECRET = process.env.AUTH_SECRET || DEFAULT_AUTH_SECRET;
    childEnv.AUTH_VIEWER_USERNAME =
      process.env.AUTH_VIEWER_USERNAME ||
      process.env.TEST_VIEWER_USERNAME ||
      DEFAULT_VIEWER_USERNAME;
    childEnv.AUTH_VIEWER_PASSWORD =
      process.env.AUTH_VIEWER_PASSWORD ||
      process.env.TEST_VIEWER_PASSWORD ||
      DEFAULT_VIEWER_PASSWORD;
    childEnv.AUTH_OPERATOR_USERNAME =
      process.env.AUTH_OPERATOR_USERNAME ||
      process.env.TEST_OPERATOR_USERNAME ||
      DEFAULT_OPERATOR_USERNAME;
    childEnv.AUTH_OPERATOR_PASSWORD =
      process.env.AUTH_OPERATOR_PASSWORD ||
      process.env.TEST_OPERATOR_PASSWORD ||
      DEFAULT_OPERATOR_PASSWORD;
    childEnv.CORS_ALLOWED_ORIGINS =
      process.env.CORS_ALLOWED_ORIGINS || DEFAULT_CORS_ORIGINS;
  }

  let command;
  let args;
  let cwd = FRONTEND_DIR;

  if (uvExecutable) {
    command = uvExecutable;
    args = [
      'run',
      '--frozen',
      '--directory',
      BACKEND_DIR,
      'uvicorn',
      'main:app',
      '--app-dir',
      'src',
      '--host',
      HOST,
      '--port',
      String(targetPort),
      '--workers',
      '1',
      ...tlsArgs,
    ];
  } else {
    const venvUvicorn = isWin
      ? path.join(uvProjectEnv, 'Scripts', 'uvicorn.exe')
      : path.join(uvProjectEnv, 'bin', 'uvicorn');

    if (!fs.existsSync(venvUvicorn)) {
      if (stubHandle) {
        stubHandle.server.close();
      }
      console.error(
        `[start-backend] Could not find "uv" on PATH or "${venvUvicorn}". Install uv or start Docker Compose (docker compose up -d).`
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
      String(targetPort),
      '--workers',
      '1',
      ...tlsArgs,
    ];
    cwd = BACKEND_DIR;
  }

  console.log(
    `[start-backend] Launching FastAPI backend at ${PROTOCOL}://${HOST}:${targetPort} via: ${command} ${args.join(' ')}`
  );

  const child = spawn(command, args, {
    cwd,
    env: childEnv,
    stdio: 'inherit',
    shell: false,
  });

  let shuttingDown = false;
  const cleanupAndExit = (signal, exitCode) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    terminateChildTree(child, signal);
    if (stubHandle) {
      try {
        stubHandle.server.close();
      } catch {
        // Ignore close errors.
      }
    }
    if (typeof exitCode === 'number') {
      process.exit(exitCode);
    }
  };

  process.on('SIGINT', () => cleanupAndExit('SIGINT', 0));
  process.on('SIGTERM', () => cleanupAndExit('SIGTERM', 0));

  child.on('error', (err) => {
    console.error('[start-backend] Failed to spawn backend process:', err);
    cleanupAndExit('SIGTERM', 1);
  });

  child.on('exit', (code, signal) => {
    if (stubHandle) {
      try {
        stubHandle.server.close();
      } catch {
        // Ignore close errors.
      }
    }
    if (shuttingDown) {
      return;
    }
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
