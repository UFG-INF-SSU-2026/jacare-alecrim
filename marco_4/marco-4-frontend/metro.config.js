const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const tls = require('node:tls');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const API_PROXY_PREFIX = '/api-proxy';
const DEFAULT_PROXY_TARGET_BASE = 'https://localhost:8443';
const DEFAULT_TLS_CA_RELATIVE_PATH = '../certs/cert.pem';

function getProxyTargetBase() {
  const configured = (
    process.env.EXPO_PUBLIC_API_URL || DEFAULT_PROXY_TARGET_BASE
  ).trim();
  return configured.replace(/\/+$/, '');
}

function resolveBackendTlsCaPath() {
  const configured = (process.env.BACKEND_TLS_CA_FILE || '').trim();
  if (configured.length > 0) {
    return path.isAbsolute(configured)
      ? configured
      : path.resolve(__dirname, configured);
  }
  return path.resolve(__dirname, DEFAULT_TLS_CA_RELATIVE_PATH);
}

let cachedTlsCaPath = null;
let cachedHttpsAgent = undefined;

function getBackendHttpsAgent() {
  const caPath = resolveBackendTlsCaPath();
  if (cachedTlsCaPath === caPath && cachedHttpsAgent !== undefined) {
    return cachedHttpsAgent;
  }

  if (!fs.existsSync(caPath)) {
    cachedTlsCaPath = caPath;
    cachedHttpsAgent = undefined;
    return undefined;
  }

  cachedTlsCaPath = caPath;
  cachedHttpsAgent = new https.Agent({
    ca: [...tls.rootCertificates, fs.readFileSync(caPath, 'utf8')],
  });
  return cachedHttpsAgent;
}

function createBackendProxyMiddleware(nextMiddleware) {
  return (req, res, next) => {
    const reqUrl = req.url || '';
    if (
      !reqUrl.startsWith(`${API_PROXY_PREFIX}/`) &&
      reqUrl !== API_PROXY_PREFIX
    ) {
      return nextMiddleware(req, res, next);
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': req.headers.origin || '*',
        'Access-Control-Allow-Methods':
          'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      });
      res.end();
      return;
    }

    const upstreamPath = reqUrl.slice(API_PROXY_PREFIX.length) || '/';
    let targetUrl;
    try {
      targetUrl = new URL(upstreamPath, `${getProxyTargetBase()}/`);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Invalid upstream proxy URL' }));
      return;
    }

    const isHttps = targetUrl.protocol === 'https:';
    const transport = isHttps ? https : http;
    const httpsAgent = isHttps ? getBackendHttpsAgent() : undefined;
    const proxyReq = transport.request(
      targetUrl,
      {
        method: req.method,
        headers: {
          ...req.headers,
          host: targetUrl.host,
        },
        ...(httpsAgent ? { agent: httpsAgent } : {}),
      },
      (proxyRes) => {
        const headers = { ...proxyRes.headers };
        if (req.headers.origin) {
          headers['access-control-allow-origin'] = req.headers.origin;
        }
        res.writeHead(proxyRes.statusCode || 502, headers);
        proxyRes.pipe(res, { end: true });
      }
    );

    proxyReq.on('error', (error) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            detail: `Backend proxy error: ${error.message}`,
            upstream: targetUrl.origin,
          })
        );
      }
    });

    req.pipe(proxyReq, { end: true });
  };
}

const config = getDefaultConfig(__dirname);
const nativeWindConfig = withNativeWind(config, { input: './src/global.css' });
const prevEnhanceMiddleware = nativeWindConfig.server?.enhanceMiddleware;

nativeWindConfig.server = {
  ...nativeWindConfig.server,
  enhanceMiddleware: (metroMiddleware, metroServer) => {
    const baseMiddleware = prevEnhanceMiddleware
      ? prevEnhanceMiddleware(metroMiddleware, metroServer)
      : metroMiddleware;
    return createBackendProxyMiddleware(baseMiddleware);
  },
};

module.exports = nativeWindConfig;
