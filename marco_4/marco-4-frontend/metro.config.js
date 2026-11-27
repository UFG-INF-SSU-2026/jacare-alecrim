const http = require('node:http');
const https = require('node:https');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const API_PROXY_PREFIX = '/api-proxy';

function getProxyTargetBase() {
  const configured = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000').trim();
  return configured.replace(/\/+$/, '');
}

function createBackendProxyMiddleware(nextMiddleware) {
  return (req, res, next) => {
    const reqUrl = req.url || '';
    if (!reqUrl.startsWith(`${API_PROXY_PREFIX}/`) && reqUrl !== API_PROXY_PREFIX) {
      return nextMiddleware(req, res, next);
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': req.headers.origin || '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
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

    const transport = targetUrl.protocol === 'https:' ? https : http;
    const proxyReq = transport.request(
      targetUrl,
      {
        method: req.method,
        headers: {
          ...req.headers,
          host: targetUrl.host,
        },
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
