import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient, TOKEN_STORAGE_KEY, USER_STORAGE_KEY } from './client';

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
});
