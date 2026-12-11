import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiClient,
  DEFAULT_REQUEST_TIMEOUT_MS,
  normalizeApiBaseUrl,
  TOKEN_STORAGE_KEY,
  USER_STORAGE_KEY,
} from './client';

describe('apiClient session & error resilience', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('clears persisted session and emits stagepass:unauthorized when a protected request returns 401', async () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, 'expired.jwt.token');
    localStorage.setItem(
      USER_STORAGE_KEY,
      JSON.stringify({
        id: 'u1',
        name: 'Alice',
        email: 'a@b.com',
        role: 'USER',
        createdAt: '2026-06-01T00:00:00.000Z',
      }),
    );

    const onUnauthorized = vi.fn();
    window.addEventListener('stagepass:unauthorized', onUnauthorized);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'UNAUTHORIZED', message: 'Invalid or expired authentication token' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    try {
      await expect(apiClient.listEvents()).rejects.toThrow(ApiError);
      expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
      expect(localStorage.getItem(USER_STORAGE_KEY)).toBeNull();
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('stagepass:unauthorized', onUnauthorized);
    }
  });

  it('does not emit stagepass:unauthorized on 401 invalid credentials during /auth/login', async () => {
    const onUnauthorized = vi.fn();
    window.addEventListener('stagepass:unauthorized', onUnauthorized);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    try {
      await expect(
        apiClient.login({ email: 'alice@example.com', password: 'WrongPassword1' }),
      ).rejects.toThrow(ApiError);
      expect(onUnauthorized).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('stagepass:unauthorized', onUnauthorized);
    }
  });

  it('wraps non-JSON error responses (e.g. proxy 502 HTML) as ApiError instead of SyntaxError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response('<html><body>502 Bad Gateway</body></html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    );

    await expect(apiClient.listEvents()).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      code: 'REQUEST_FAILED',
    });
  });

  it('aborts hung requests after the timeout window and throws ApiError 408 REQUEST_TIMEOUT', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn().mockImplementation(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('The operation was aborted.', 'AbortError'));
            });
          }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const pending = apiClient.listEvents();
      expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);

      const assertion = expect(pending).rejects.toMatchObject({
        name: 'ApiError',
        status: 408,
        code: 'REQUEST_TIMEOUT',
      });

      await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('normalizes VITE_API_BASE_URL values cleanly with or without /api suffix and trailing slashes', () => {
    expect(DEFAULT_REQUEST_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000);
    expect(normalizeApiBaseUrl(undefined)).toBe('http://localhost:4000/api');
    expect(normalizeApiBaseUrl('https://event-api.onrender.com')).toBe(
      'https://event-api.onrender.com/api',
    );
    expect(normalizeApiBaseUrl('https://event-api.onrender.com/')).toBe(
      'https://event-api.onrender.com/api',
    );
    expect(normalizeApiBaseUrl('https://event-api.onrender.com/api/')).toBe(
      'https://event-api.onrender.com/api',
    );
  });
});
