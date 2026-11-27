import { Platform } from 'react-native';

import {
  API_BASE_URL,
  WEB_DEV_API_PROXY_PATH,
  apiClient,
  getRequestBaseUrl,
} from './client';

describe('apiClient configuration', () => {
  const originalEnv = process.env.EXPO_PUBLIC_API_URL;
  const originalOS = Platform.OS;
  const originalWindow = globalThis.window;

  afterEach(() => {
    process.env.EXPO_PUBLIC_API_URL = originalEnv;
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it('defaults API_BASE_URL to EXPO_PUBLIC_API_URL or http://localhost:8000', () => {
    expect(API_BASE_URL).toMatch(/^https?:\/\//);
    expect(typeof apiClient.GET).toBe('function');
  });

  it('routes cross-origin browser requests through /api-proxy on Web in __DEV__', () => {
    process.env.EXPO_PUBLIC_API_URL = 'http://localhost:8000';
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    Object.defineProperty(globalThis, 'window', {
      value: { location: { origin: 'http://localhost:8081' } },
      configurable: true,
      writable: true,
    });

    expect(getRequestBaseUrl()).toBe(`http://localhost:8081${WEB_DEV_API_PROXY_PATH}`);
  });

  it('uses EXPO_PUBLIC_API_URL directly on native platforms', () => {
    process.env.EXPO_PUBLIC_API_URL = 'http://192.168.1.42:8000';
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });

    expect(getRequestBaseUrl()).toBe('http://192.168.1.42:8000');
  });
});
