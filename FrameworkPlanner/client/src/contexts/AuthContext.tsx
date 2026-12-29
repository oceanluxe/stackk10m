import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { useLocation } from 'wouter';
import { AuthApiError, type AuthErrorBody } from '@/lib/authApiError';

interface User {
  id: number;
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  companyName?: string;
  licenseNumber?: string;
  role: string;
  isSuperAdmin: boolean;
  avatarUrl?: string;
  isActive: boolean;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  verify2FA: (tempToken: string, code: string) => Promise<void>;
  requestMagicLink: (email: string) => Promise<void>;
  consumeMagicLink: (token: string) => Promise<void>;
  devBypass: (email: string, employeeCode: string) => Promise<void>;
  signup: (data: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    employeeCode: string;
    teamInviteCode?: string;
    programSlug?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [, setLocation] = useLocation();

  const setToken = (token: string | null) => {
    try {
      if (!token) {
        localStorage.removeItem('authToken');
        localStorage.removeItem('token');
      } else {
        localStorage.setItem('authToken', token);
        localStorage.setItem('token', token);
      }
    } catch {}
  };

  const getToken = () => {
    try {
      return localStorage.getItem('authToken') || localStorage.getItem('token');
    } catch {
      return null;
    }
  };

  const postTimeclock = async (path: string) => {
    const token = getToken();
    const payload = {
      clientNow: new Date().toISOString(),
      tzOffsetMinutes: new Date().getTimezoneOffset(),
    };
    await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
      credentials: 'include',
    });
  };

  useEffect(() => {
    checkAuth();
  }, []);

  const checkAuth = async () => {
    try {
      const token = getToken();
      const res = await fetch('/api/auth/me', {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (res.ok) {
        const userData = await res.json();
        setUser(userData);
      } else {
        setUser(null);
      }
    } catch (error) {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  const login = async (email: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      credentials: 'include',
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as AuthErrorBody | null;
      throw new AuthApiError(res.status, body, 'Login failed');
    }

    const data = await res.json();
    if (data.requires2FA) {
      throw Object.assign(new Error('2FA_REQUIRED'), { requires2FA: true, tempToken: data.tempToken });
    }

    const { user: userData, token } = data;
    if (token) setToken(token);
    setUser(userData);
    try {
      await postTimeclock('/api/timeclock/auto-start');
    } catch {}
    setLocation('/');
  };

  const verify2FA: AuthContextType['verify2FA'] = async (tempToken, code) => {
    const res = await fetch('/api/auth/login/2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tempToken, code }),
      credentials: 'include',
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as AuthErrorBody | null;
      throw new AuthApiError(res.status, body, '2FA verification failed');
    }

    const { user: userData, token } = await res.json();
    if (token) setToken(token);
    setUser(userData);
    try {
      await postTimeclock('/api/timeclock/auto-start');
    } catch {}
    setLocation('/');
  };

  const requestMagicLink: AuthContextType['requestMagicLink'] = async (email) => {
    const res = await fetch('/api/auth/magic-link/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as AuthErrorBody | null;
      throw new AuthApiError(res.status, body, 'Magic link request failed');
    }
  };

  const consumeMagicLink: AuthContextType['consumeMagicLink'] = async (token) => {
    const res = await fetch('/api/auth/magic-link/consume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      credentials: 'include',
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as AuthErrorBody | null;
      throw new AuthApiError(res.status, body, 'Magic link sign-in failed');
    }

    const { user: userData } = await res.json();
    setUser(userData);
    try {
      await postTimeclock('/api/timeclock/auto-start');
    } catch {}
    setLocation('/');
  };

  const devBypass: AuthContextType['devBypass'] = async (email, employeeCode) => {
    const res = await fetch('/api/auth/dev-bypass', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, employeeCode }),
      credentials: 'include',
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as AuthErrorBody | null;
      throw new AuthApiError(res.status, body, 'Dev bypass failed');
    }

    const { user: userData, token } = await res.json();
    if (token) setToken(token);
    setUser(userData);
    try {
      await postTimeclock('/api/timeclock/auto-start');
    } catch {}
    setLocation('/');
  };

  const signup: AuthContextType['signup'] = async ({ firstName, lastName, email, password, employeeCode, teamInviteCode, programSlug }) => {
    const res = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firstName,
        lastName,
        email,
        password,
        employeeCode,
        teamInviteCode,
        programSlug,
        role: 'employee',
        isSuperAdmin: false,
        isActive: true,
      }),
      credentials: 'include',
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as AuthErrorBody | null;
      throw new AuthApiError(res.status, body, 'Signup failed');
    }

    const { user: userData, token } = await res.json();
    if (token) setToken(token);
    setUser(userData);
    try {
      await postTimeclock('/api/timeclock/auto-start');
    } catch {}
    setLocation('/');
  };

  const logout = async () => {
    try {
      await postTimeclock('/api/timeclock/auto-stop');
    } catch {}
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } catch {}
    setToken(null);
    setUser(null);
    setLocation('/login');
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, verify2FA, requestMagicLink, consumeMagicLink, devBypass, signup, logout, isAuthenticated: !!user }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
