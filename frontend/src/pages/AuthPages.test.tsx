import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { ApiError, apiClient } from '../api/client';
import { AuthProvider } from '../context/AuthContext';

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      login: vi.fn(),
      register: vi.fn(),
      listEvents: vi.fn().mockResolvedValue([]),
      listMyBookings: vi.fn().mockResolvedValue([]),
    },
  };
});

function createValidJwt(role: 'USER' | 'ADMIN' = 'USER'): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(
    JSON.stringify({
      sub: 'user-1',
      email: 'alice@example.com',
      role,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  );
  return `${header}.${payload}.test-signature`;
}

function renderWithRouter(initialPath: string) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Auth Pages & Protected Routing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('redirects unauthenticated users from / and /bookings to /login', async () => {
    renderWithRouter('/');
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument();

    renderWithRouter('/bookings');
    expect(await screen.findAllByRole('heading', { name: /sign in/i })).not.toHaveLength(0);
  });

  it('validates login inputs client-side and surfaces server 401 error messages', async () => {
    const user = userEvent.setup();
    renderWithRouter('/login');

    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(apiClient.login).not.toHaveBeenCalled();

    vi.mocked(apiClient.login).mockRejectedValueOnce(
      new ApiError(401, 'UNAUTHORIZED', 'Invalid email or password'),
    );

    await user.type(screen.getByLabelText(/email/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'WrongPass123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });

  it('logs in user, persists token, and redirects to dashboard /', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.login).mockResolvedValueOnce({
      token: createValidJwt('USER'),
      expiresIn: '1h',
      user: {
        id: 'user-1',
        name: 'Alice',
        email: 'alice@example.com',
        role: 'USER',
        createdAt: '2026-06-01T12:00:00.000Z',
      },
    });

    renderWithRouter('/login');

    await user.type(screen.getByLabelText(/email/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Secret123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(apiClient.login).toHaveBeenCalledWith({
        email: 'alice@example.com',
        password: 'Secret123',
      });
    });

    expect(await screen.findByRole('heading', { name: /upcoming events/i })).toBeInTheDocument();
    expect(localStorage.getItem('stagepass_token')).toBeTruthy();
  });

  it('validates register inputs client-side, displays 409 error, and auto-logs in on success', async () => {
    const user = userEvent.setup();
    renderWithRouter('/register');

    await user.type(screen.getByLabelText(/full name/i), 'A');
    await user.type(screen.getByLabelText(/email/i), 'not-an-email');
    await user.type(screen.getByLabelText(/password/i), 'short');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText(/name must be at least 2 characters/i)).toBeInTheDocument();
    expect(apiClient.register).not.toHaveBeenCalled();

    vi.mocked(apiClient.register).mockRejectedValueOnce(
      new ApiError(409, 'CONFLICT', 'An account with this email already exists'),
    );

    await user.clear(screen.getByLabelText(/full name/i));
    await user.type(screen.getByLabelText(/full name/i), 'Alice Dev');
    await user.clear(screen.getByLabelText(/email/i));
    await user.type(screen.getByLabelText(/email/i), 'alice@example.com');
    await user.clear(screen.getByLabelText(/password/i));
    await user.type(screen.getByLabelText(/password/i), 'StrongPass1');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An account with this email already exists',
    );

    vi.mocked(apiClient.register).mockResolvedValueOnce({
      id: 'user-1',
      name: 'Alice Dev',
      email: 'alice@example.com',
      role: 'USER',
      createdAt: '2026-06-01T12:00:00.000Z',
    });
    vi.mocked(apiClient.login).mockResolvedValueOnce({
      token: createValidJwt('USER'),
      expiresIn: '1h',
      user: {
        id: 'user-1',
        name: 'Alice Dev',
        email: 'alice@example.com',
        role: 'USER',
        createdAt: '2026-06-01T12:00:00.000Z',
      },
    });

    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(apiClient.register).toHaveBeenCalledWith({
        name: 'Alice Dev',
        email: 'alice@example.com',
        password: 'StrongPass1',
      });
      expect(apiClient.login).toHaveBeenCalledWith({
        email: 'alice@example.com',
        password: 'StrongPass1',
      });
    });

    expect(await screen.findByRole('heading', { name: /upcoming events/i })).toBeInTheDocument();
  });

  it('TC96 – clears persisted session on logout and redirects back to /login', async () => {
    const user = userEvent.setup();
    localStorage.setItem('stagepass_token', createValidJwt('USER'));
    localStorage.setItem(
      'stagepass_user',
      JSON.stringify({
        id: 'user-1',
        name: 'Alice',
        email: 'alice@example.com',
        role: 'USER',
        createdAt: '2026-06-01T12:00:00.000Z',
      }),
    );

    renderWithRouter('/');
    expect(await screen.findByRole('heading', { name: /upcoming events/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /logout/i }));

    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument();
    expect(localStorage.getItem('stagepass_token')).toBeNull();
    expect(localStorage.getItem('stagepass_user')).toBeNull();
  });

  it('automatically logs out and redirects to /login when stagepass:unauthorized fires mid-session (expired token)', async () => {
    localStorage.setItem('stagepass_token', createValidJwt('USER'));
    localStorage.setItem(
      'stagepass_user',
      JSON.stringify({
        id: 'user-1',
        name: 'Alice',
        email: 'alice@example.com',
        role: 'USER',
        createdAt: '2026-06-01T12:00:00.000Z',
      }),
    );

    renderWithRouter('/');
    expect(await screen.findByRole('heading', { name: /upcoming events/i })).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new CustomEvent('stagepass:unauthorized'));
    });

    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument();
    expect(localStorage.getItem('stagepass_token')).toBeNull();
    expect(localStorage.getItem('stagepass_user')).toBeNull();
  });
});
