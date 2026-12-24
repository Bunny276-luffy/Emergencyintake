import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { socketService } from '../services/socket';
import { API_BASE_URL } from '../services/api';

export interface UserProfile {
  id: string;
  username: string;
  role: 'CITIZEN' | 'ADMIN' | 'DISPATCHER' | 'AMBULANCE_DRIVER' | 'PARAMEDIC' | 'HOSPITAL';
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  bloodGroup?: string | null;
  emergencyContact?: string | null;
  abhaId?: string | null;
  ambulanceId?: string | null;
  paramedicId?: string | null;
  hospitalId?: string | null;
  isActive?: boolean;
}

interface AuthContextType {
  user: UserProfile | null;
  token: string | null;
  login: (user: UserProfile, token: string, refreshToken?: string) => void;
  logout: () => void;
  isAuthenticated: boolean;
}

export const AuthContext = createContext<AuthContextType>({
  user: null,
  token: null,
  login: () => {},
  logout: () => {},
  isAuthenticated: false,
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(() => {
    try {
      const saved = localStorage.getItem('auth_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [token, setToken] = useState<string | null>(() => localStorage.getItem('auth_token'));

  const clearSession = useCallback(() => {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_refresh_token');
    localStorage.removeItem('auth_user');
    setToken(null);
    setUser(null);
    socketService.disconnect();
  }, []);

  const login = useCallback((newUser: UserProfile, newToken: string, refreshToken?: string) => {
    localStorage.setItem('auth_token', newToken);
    if (refreshToken) {
      localStorage.setItem('auth_refresh_token', refreshToken);
    }
    localStorage.setItem('auth_user', JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
    socketService.reconnect();
  }, []);

  const logout = useCallback(() => {
    fetch(`${API_BASE_URL}/auth/logout`, { method: 'POST' }).catch(() => {});
    clearSession();
    window.location.href = '/login';
  }, [clearSession]);

  // Verify stored JWT against GET /api/auth/me (attempt refresh once on 401)
  useEffect(() => {
    const storedToken = localStorage.getItem('auth_token');
    if (!storedToken) return;

    let cancelled = false;
    const verify = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/auth/me`, {
          headers: { Authorization: `Bearer ${storedToken}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data.user) {
            localStorage.setItem('auth_user', JSON.stringify(data.user));
            setUser(data.user);
          }
          return;
        }
        if (res.status === 401) {
          const refreshToken = localStorage.getItem('auth_refresh_token');
          if (refreshToken) {
            const refRes = await fetch(`${API_BASE_URL}/auth/refresh`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ refreshToken }),
            });
            if (refRes.ok) {
              const refData = await refRes.json();
              if (!cancelled && refData.token && refData.user) {
                login(refData.user, refData.token, refData.refreshToken);
                return;
              }
            }
          }
          if (!cancelled) {
            clearSession();
          }
        }
      } catch {
        // Offline tolerance: keep local cached profile until backend responds
      }
    };

    verify();
    return () => {
      cancelled = true;
    };
  }, [clearSession, login]);

  useEffect(() => {
    const handleUnauthorized = () => {
      logout();
    };

    window.addEventListener('api:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('api:unauthorized', handleUnauthorized);
    };
  }, [logout]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        login,
        logout,
        isAuthenticated: Boolean(token && user),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
