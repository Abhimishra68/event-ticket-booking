import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { apiClient, TOKEN_STORAGE_KEY, USER_STORAGE_KEY } from '../api/client';
import type { PublicUserDto } from '../types/api';

interface AuthContextValue {
  user: PublicUserDto | null;
  token: string | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<PublicUserDto>;
  register: (name: string, email: string, password: string) => Promise<PublicUserDto>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isJwtExpired(token: string): boolean {
  try {
    const payloadSegment = token.split('.')[1];
    if (!payloadSegment) {
      return true;
    }
    const base64 = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const decoded = JSON.parse(atob(padded)) as { exp?: unknown };
    if (typeof decoded.exp !== 'number') {
      return false;
    }
    return decoded.exp * 1000 <= Date.now();
  } catch {
    return true;
  }
}

function loadInitialSession(): { token: string | null; user: PublicUserDto | null } {
  if (typeof window === 'undefined') {
    return { token: null, user: null };
  }
  const storedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
  const storedUserRaw = localStorage.getItem(USER_STORAGE_KEY);
  if (!storedToken || !storedUserRaw || isJwtExpired(storedToken)) {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    return { token: null, user: null };
  }
  try {
    const parsedUser = JSON.parse(storedUserRaw) as PublicUserDto;
    if (!parsedUser || !parsedUser.id || !parsedUser.role) {
      throw new Error('Invalid stored user');
    }
    return { token: storedToken, user: parsedUser };
  } catch {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    return { token: null, user: null };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<{ token: string | null; user: PublicUserDto | null }>(
    loadInitialSession,
  );

  const persistSession = useCallback((token: string, user: PublicUserDto) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    setSession({ token, user });
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<PublicUserDto> => {
      const result = await apiClient.login({ email, password });
      persistSession(result.token, result.user);
      return result.user;
    },
    [persistSession],
  );

  const register = useCallback(
    async (name: string, email: string, password: string): Promise<PublicUserDto> => {
      await apiClient.register({ name, email, password });
      return login(email, password);
    },
    [login],
  );

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    setSession({ token: null, user: null });
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      logout();
    };
    window.addEventListener('stagepass:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('stagepass:unauthorized', handleUnauthorized);
    };
  }, [logout]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session.user,
      token: session.token,
      isAuthenticated: Boolean(session.token && session.user),
      isAdmin: session.user?.role === 'ADMIN',
      login,
      register,
      logout,
    }),
    [session, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
