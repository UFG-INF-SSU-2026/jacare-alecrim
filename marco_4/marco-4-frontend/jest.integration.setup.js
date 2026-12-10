const nodeFetchApi = globalThis.__NODE_FETCH_API__;

if (nodeFetchApi) {
  for (const [key, value] of Object.entries(nodeFetchApi)) {
    if (value !== undefined) {
      Object.defineProperty(globalThis, key, {
        value,
        configurable: true,
        writable: true,
        enumerable: true,
      });
    }
  }
}

if (!process.env.EXPO_PUBLIC_API_URL) {
  process.env.EXPO_PUBLIC_API_URL = 'https://127.0.0.1:8443';
}
