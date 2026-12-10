import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import React from 'react';

import {
  AuthProvider,
  resetAuthSessionStore,
  setAuthSession,
} from '@/api/auth';
import {
  AC_THRESHOLD_SENT_POLL_INTERVAL_MS,
  useAcThresholdStatus,
  useReadingsWebSocket,
  useUpdateAcThreshold,
} from '@/api/hooks';
import {
  ACTUATOR_CHANNEL_ID,
  type AcThresholdStatus,
  type Reading,
} from '@/api/types';
import type { WebSocketLike } from '@/api/wsClient';
import { formatEventClock } from '@/domain/clinicalTelemetry';
import { WardThemeProvider } from '@/theme';

import {
  AcThresholdControlCard,
  parseThresholdInput,
} from './AcThresholdControlCard';

class MockWebSocket implements WebSocketLike {
  static instances: MockWebSocket[] = [];

  readonly url: string;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  close(): void {
    // No-op for mock socket
  }

  emitOpen(): void {
    this.onopen?.({});
  }

  emitMessage(payload: unknown): void {
    const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
    this.onmessage?.({ data });
  }
}

function createJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 202 ? 'Accepted' : status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

function ConnectedAcThresholdHarness({
  enableWs = false,
  latestActuatorReading = null,
}: {
  enableWs?: boolean;
  latestActuatorReading?: Reading | null;
}) {
  const statusQuery = useAcThresholdStatus();
  const updateMutation = useUpdateAcThreshold();
  useReadingsWebSocket({
    enabled: enableWs,
    baseUrl: 'https://localhost:8443',
    WebSocketImpl: MockWebSocket,
  });

  return (
    <AcThresholdControlCard
      status={statusQuery.data}
      latestActuatorReading={latestActuatorReading}
      isLoading={statusQuery.isLoading}
      isSubmitting={updateMutation.isPending}
      submitError={updateMutation.error}
      onSubmitThreshold={(thresholdC) => updateMutation.mutate(thresholdC)}
      onResetError={() => updateMutation.reset()}
    />
  );
}

async function renderWithProviders(
  ui: React.ReactElement,
  options?: {
    queryClient?: QueryClient;
    initialMode?: 'daylight' | 'nightRest';
  }
) {
  const queryClient = options?.queryClient ?? createTestQueryClient();
  const result = await render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <WardThemeProvider initialMode={options?.initialMode ?? 'daylight'}>
          {ui}
        </WardThemeProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
  return {
    queryClient,
    ...result,
  };
}

describe('AcThresholdControlCard — AC Threshold Control, Confirmation Lifecycle & Viewer RBAC Demo', () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = process.env.EXPO_PUBLIC_API_URL;
  const originalWebSocket = globalThis.WebSocket;

  beforeEach(() => {
    MockWebSocket.instances = [];
    resetAuthSessionStore();
    process.env.EXPO_PUBLIC_API_URL = 'https://localhost:8443';
    Object.defineProperty(globalThis, 'WebSocket', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  afterEach(async () => {
    await cleanup();
    resetAuthSessionStore();
    globalThis.fetch = originalFetch;
    process.env.EXPO_PUBLIC_API_URL = originalEnv;
    Object.defineProperty(globalThis, 'WebSocket', {
      value: originalWebSocket,
      configurable: true,
      writable: true,
    });
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('parses decimal inputs with dot, comma, and negative values while rejecting invalid text', () => {
    expect(parseThresholdInput('24.5')).toBe(24.5);
    expect(parseThresholdInput('24,5')).toBe(24.5);
    expect(parseThresholdInput('-10.5')).toBe(-10.5);
    expect(parseThresholdInput('-5,25')).toBe(-5.25);
    expect(parseThresholdInput('  35  ')).toBe(35);
    expect(parseThresholdInput('')).toBeNull();
    expect(parseThresholdInput('-')).toBeNull();
    expect(parseThresholdInput('abc')).toBeNull();
    expect(parseThresholdInput('NaN')).toBeNull();
  });

  it('displays confirmed threshold, Canal 3540202 fallback/metadata, steppers (+/- 0.5 °C), and idle state', async () => {
    setAuthSession({
      access_token: 'op-token-idle',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'operator',
      username: 'operator',
    });

    const onSubmit = jest.fn();
    const latestReading: Reading = {
      channel_id: ACTUATOR_CHANNEL_ID,
      entry_id: 55,
      created_at: '2026-12-10T14:00:00Z',
      fields: { field1: 0, field2: 0, field3: 0, field4: 27.5, field5: 312, field6: 1 },
    };

    await renderWithProviders(
      <AcThresholdControlCard
        status={{
          status: 'idle',
          command_id: null,
          requested_threshold_c: null,
          applied_threshold_c: null,
          device_min_c: 16.0,
          device_max_c: 32.0,
          sent_at: null,
          confirmed_at: null,
          device_entry_id: null,
        }}
        latestActuatorReading={latestReading}
        onSubmitThreshold={onSubmit}
      />
    );

    // Falls back cleanly to Canal 3540202 field4 when applied_threshold_c is null
    expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
      '27.5 °C'
    );
    expect(
      screen.getByTestId('ac-threshold-recommended-range')
    ).toHaveTextContent('16.0 °C – 32.0 °C');
    expect(screen.getByTestId('ac-threshold-channel-meta')).toHaveTextContent(
      /field4: 27\.5 °C.*field5 \(cmd\): #312.*field6: 1 \(aplicado\)/
    );
    expect(screen.getByTestId('ac-threshold-status-badge')).toHaveTextContent(
      'Em espera'
    );

    // Stepper - / + adjusts by 0.5 °C
    await fireEvent.press(screen.getByTestId('ac-threshold-decrement-btn'));
    expect(screen.getByTestId('ac-threshold-input').props.value).toBe('27.0');
    await fireEvent.press(screen.getByTestId('ac-threshold-increment-btn'));
    await fireEvent.press(screen.getByTestId('ac-threshold-increment-btn'));
    expect(screen.getByTestId('ac-threshold-input').props.value).toBe('28.0');

    // Accepts comma decimal input and submits parsed finite number
    await fireEvent.changeText(screen.getByTestId('ac-threshold-input'), '24,5');
    await fireEvent.press(screen.getByTestId('ac-threshold-submit-btn'));
    expect(onSubmit).toHaveBeenCalledWith(24.5);
  });

  it('transitions idle -> 202 sent (preserving applied_threshold_c & short polling) -> applied via WSS Canal 3540202 invalidation and stops polling', async () => {
    jest.useFakeTimers();
    setAuthSession({
      access_token: 'op-token-ws',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'operator',
      username: 'operator',
    });

    const confirmedAtIso = '2026-12-10T15:30:45Z';
    const expectedClock = formatEventClock(confirmedAtIso);

    const idleStatus: AcThresholdStatus = {
      status: 'idle',
      command_id: null,
      requested_threshold_c: null,
      applied_threshold_c: 28.0,
      device_min_c: 16.0,
      device_max_c: 32.0,
      sent_at: null,
      confirmed_at: null,
      device_entry_id: null,
    };
    const sentStatus: AcThresholdStatus = {
      status: 'sent',
      command_id: 401,
      requested_threshold_c: 24.5,
      applied_threshold_c: 28.0,
      device_min_c: 16.0,
      device_max_c: 32.0,
      sent_at: '2026-12-10T15:30:40Z',
      confirmed_at: null,
      device_entry_id: null,
    };
    const appliedStatus: AcThresholdStatus = {
      status: 'applied',
      command_id: 401,
      requested_threshold_c: 24.5,
      applied_threshold_c: 24.5,
      device_min_c: 16.0,
      device_max_c: 32.0,
      sent_at: '2026-12-10T15:30:40Z',
      confirmed_at: confirmedAtIso,
      device_entry_id: 99,
    };

    let serverState: AcThresholdStatus = idleStatus;
    let getCount = 0;

    const fetchMock = jest.fn().mockImplementation(async (input: Request) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = input instanceof Request ? input.method : 'GET';
      if (url.endsWith('/api/v1/actuators/ac-threshold') && method === 'POST') {
        serverState = sentStatus;
        return createJsonResponse(sentStatus, 202);
      }
      if (url.endsWith('/api/v1/actuators/ac-threshold') && method === 'GET') {
        getCount += 1;
        return createJsonResponse(serverState, 200);
      }
      return createJsonResponse({ detail: 'Not found' }, 404);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { queryClient } = await renderWithProviders(
      <ConnectedAcThresholdHarness enableWs />
    );

    await waitFor(() =>
      expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
        '28.0 °C'
      )
    );
    expect(getCount).toBe(1);

    // Connect mock WebSocket
    expect(MockWebSocket.instances).toHaveLength(1);
    const socket = MockWebSocket.instances[0];
    await act(() => {
      socket.emitOpen();
    });

    // Submit 24.5 °C -> 202 Accepted ('sent')
    await fireEvent.changeText(screen.getByTestId('ac-threshold-input'), '24.5');
    await fireEvent.press(screen.getByTestId('ac-threshold-submit-btn'));

    await waitFor(() => {
      expect(
        screen.getByTestId('ac-threshold-lifecycle-message')
      ).toHaveTextContent(
        'Configuração enviada (24.5 °C · aguardando confirmação do ESP32)'
      );
    });

    // Last device-confirmed value (28.0 °C) remains clearly visible while waiting for ESP32
    expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
      '28.0 °C'
    );
    expect(
      screen.getByTestId('ac-threshold-lifecycle-submessage')
    ).toHaveTextContent(/Último limite confirmado pelo ESP32: 28\.0 °C/);

    // Short polling fires while status === 'sent'
    await act(async () => {
      jest.advanceTimersByTime(AC_THRESHOLD_SENT_POLL_INTERVAL_MS);
    });
    await waitFor(() => expect(getCount).toBe(2));

    // WSS receives Canal 3540202 reading confirming field4=24.5, field5=401, field6=1
    serverState = appliedStatus;
    await act(() => {
      socket.emitMessage({
        channel_id: ACTUATOR_CHANNEL_ID,
        entry_id: 99,
        created_at: confirmedAtIso,
        fields: {
          field1: 1,
          field2: 0,
          field3: 0,
          field4: 24.5,
          field5: 401,
          field6: 1,
        },
      });
    });

    await waitFor(() => {
      expect(
        screen.getByTestId('ac-threshold-lifecycle-message')
      ).toHaveTextContent(
        `Configuração aplicada pelo dispositivo (24.5 °C às ${expectedClock})`
      );
    });
    expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
      '24.5 °C'
    );
    expect(screen.getByTestId('ac-threshold-status-badge')).toHaveTextContent(
      'Aplicado'
    );

    const countAfterApplied = getCount;
    await act(async () => {
      jest.advanceTimersByTime(AC_THRESHOLD_SENT_POLL_INTERVAL_MS * 4);
    });
    // Polling stopped once status transitioned to 'applied'
    expect(getCount).toBe(countAfterApplied);

    queryClient.clear();
  });

  it('shows non-blocking out-of-recommended-range warning for 35.0 °C and renders exact rejected wording on ESP32 rejection', async () => {
    setAuthSession({
      access_token: 'op-token-reject',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'operator',
      username: 'operator',
    });

    const idleStatus: AcThresholdStatus = {
      status: 'idle',
      command_id: null,
      requested_threshold_c: null,
      applied_threshold_c: 28.0,
      device_min_c: 16.0,
      device_max_c: 32.0,
      sent_at: null,
      confirmed_at: null,
      device_entry_id: null,
    };
    const rejectedStatus: AcThresholdStatus = {
      status: 'rejected',
      command_id: 402,
      requested_threshold_c: 35.0,
      applied_threshold_c: 28.0,
      device_min_c: 16.0,
      device_max_c: 32.0,
      sent_at: '2026-12-10T16:00:00Z',
      confirmed_at: '2026-12-10T16:00:08Z',
      device_entry_id: 105,
    };

    const fetchMock = jest.fn().mockImplementation(async (input: Request) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = input instanceof Request ? input.method : 'GET';
      if (url.endsWith('/api/v1/actuators/ac-threshold') && method === 'POST') {
        const body = await input.json();
        expect(body).toEqual({ threshold_c: 35 });
        return createJsonResponse(rejectedStatus, 202);
      }
      return createJsonResponse(idleStatus, 200);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { queryClient } = await renderWithProviders(
      <ConnectedAcThresholdHarness />
    );

    await waitFor(() =>
      expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
        '28.0 °C'
      )
    );

    // Type 35.0 °C -> non-blocking warning appears, submit remains enabled
    await fireEvent.changeText(screen.getByTestId('ac-threshold-input'), '35.0');
    expect(screen.getByTestId('ac-threshold-range-warning')).toHaveTextContent(
      /16\.0 °C – 32\.0 °C/
    );
    expect(screen.getByTestId('ac-threshold-submit-btn')).not.toBeDisabled();

    // Submit 35.0 °C -> rejected state displays exact required message
    await fireEvent.press(screen.getByTestId('ac-threshold-submit-btn'));

    await waitFor(() => {
      expect(
        screen.getByTestId('ac-threshold-lifecycle-message')
      ).toHaveTextContent(
        'Configuração rejeitada pelo dispositivo (limite 35.0 °C fora da faixa 16.0–32.0 °C; mantido 28.0 °C)'
      );
    });
    expect(screen.getByTestId('ac-threshold-status-badge')).toHaveTextContent(
      'Rejeitado'
    );
    expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
      '28.0 °C'
    );

    queryClient.clear();
  });

  it('keeps submit clickable for viewer role and renders backend 403 Forbidden error clearly (RBAC demo)', async () => {
    setAuthSession({
      access_token: 'viewer-token-rbac',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'viewer',
      username: 'viewer',
    });

    const fetchMock = jest.fn().mockImplementation(async (input: Request) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = input instanceof Request ? input.method : 'GET';
      if (url.endsWith('/api/v1/actuators/ac-threshold') && method === 'POST') {
        expect(input.headers.get('Authorization')).toBe(
          'Bearer viewer-token-rbac'
        );
        return createJsonResponse(
          { detail: 'Permissão insuficiente: requer papel operator' },
          403
        );
      }
      return createJsonResponse(
        {
          status: 'idle',
          command_id: null,
          requested_threshold_c: null,
          applied_threshold_c: 28.0,
          device_min_c: 16.0,
          device_max_c: 32.0,
          sent_at: null,
          confirmed_at: null,
          device_entry_id: null,
        },
        200
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { queryClient } = await renderWithProviders(
      <ConnectedAcThresholdHarness />
    );

    await waitFor(() =>
      expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
        '28.0 °C'
      )
    );

    // Viewer notice is shown AND submit button stays enabled for RBAC 403 demonstration
    expect(screen.getByTestId('ac-threshold-viewer-notice')).toHaveTextContent(
      /viewer/i
    );
    const submitBtn = screen.getByTestId('ac-threshold-submit-btn');
    expect(submitBtn).not.toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('ac-threshold-input'), '24.0');
    await fireEvent.press(submitBtn);

    await waitFor(() => {
      expect(screen.getByTestId('ac-threshold-error-alert')).toBeTruthy();
    });
    expect(screen.getByTestId('ac-threshold-error-badge')).toHaveTextContent(
      '403 Forbidden'
    );
    expect(screen.getByTestId('ac-threshold-error-message')).toHaveTextContent(
      'Permissão insuficiente: requer papel operator'
    );
    // Confirmed threshold readout must remain intact
    expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
      '28.0 °C'
    );

    queryClient.clear();
  });

  it('allows testing out-of-protocol values (e.g. 95.0 °C) and renders backend 422 validation error clearly', async () => {
    setAuthSession({
      access_token: 'op-token-422',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'operator',
      username: 'operator',
    });

    const fetchMock = jest.fn().mockImplementation(async (input: Request) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = input instanceof Request ? input.method : 'GET';
      if (url.endsWith('/api/v1/actuators/ac-threshold') && method === 'POST') {
        return createJsonResponse(
          {
            detail: [
              {
                loc: ['body', 'threshold_c'],
                msg: 'Input should be less than or equal to 80',
                type: 'less_than_equal',
              },
            ],
          },
          422
        );
      }
      return createJsonResponse(
        {
          status: 'idle',
          command_id: null,
          requested_threshold_c: null,
          applied_threshold_c: 28.0,
          device_min_c: 16.0,
          device_max_c: 32.0,
          sent_at: null,
          confirmed_at: null,
          device_entry_id: null,
        },
        200
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { queryClient } = await renderWithProviders(
      <ConnectedAcThresholdHarness />
    );

    await waitFor(() =>
      expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
        '28.0 °C'
      )
    );

    await fireEvent.changeText(screen.getByTestId('ac-threshold-input'), '95.0');
    expect(
      screen.getByTestId('ac-threshold-protocol-warning')
    ).toHaveTextContent(/422/);

    await fireEvent.press(screen.getByTestId('ac-threshold-submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('ac-threshold-error-alert')).toBeTruthy();
    });
    expect(screen.getByTestId('ac-threshold-error-badge')).toHaveTextContent(
      '422 Validação'
    );
    expect(screen.getByTestId('ac-threshold-error-message')).toHaveTextContent(
      'Input should be less than or equal to 80'
    );

    queryClient.clear();
  });

  it('prompts login and disables submit when unauthenticated, and renders cleanly in Night Rest mode', async () => {
    const onSubmit = jest.fn();
    await renderWithProviders(
      <AcThresholdControlCard onSubmitThreshold={onSubmit} />,
      { initialMode: 'nightRest' }
    );

    expect(screen.getByTestId('ac-threshold-unauth-notice')).toBeTruthy();
    expect(screen.getByTestId('ac-threshold-submit-btn')).toBeDisabled();
    expect(screen.getByTestId('ac-threshold-applied-value')).toHaveTextContent(
      '-- (Indisponível)'
    );
  });
});
