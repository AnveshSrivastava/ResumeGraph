import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiClient, ApiError } from '../services/apiClient';
import { authApi } from '../services/authApi';
import type { AuthUser, LoginRequest, RegisterRequest } from '../types/api';
import { clearUserDrafts } from '../utils/draftStorage';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface LogoutOptions {
  /** Shared-device option: remove locally cached unsaved drafts for this user upon sign-out (defaults to false). */
  clearLocalDrafts?: boolean;
}

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  authNotice: string | null;
  login: (payload: LoginRequest) => Promise<AuthUser>;
  register: (payload: RegisterRequest) => Promise<AuthUser>;
  logout: (options?: LogoutOptions) => Promise<void>;
  logoutAll: (options?: LogoutOptions) => Promise<number>;
  refreshSession: () => Promise<AuthUser | null>;
  clearNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const statusRef = useRef<AuthStatus>(status);
  statusRef.current = status;
  const userRef = useRef<AuthUser | null>(user);
  userRef.current = user;

  const handleUnauthorized = useCallback(() => {
    const wasAuthenticated = statusRef.current === 'authenticated';
    apiClient.setCsrfToken(null);
    setUser(null);
    setStatus('unauthenticated');
    if (wasAuthenticated) {
      setAuthNotice('Your session expired. Please sign in again to continue.');
    }
  }, []);

  const refreshSession = useCallback(async (signal?: AbortSignal): Promise<AuthUser | null> => {
    try {
      const session = await authApi.me({ signal });
      if (!session) {
        setUser(null);
        setStatus('unauthenticated');
        return null;
      }
      setUser(session.user);
      setStatus('authenticated');
      setAuthNotice(null);
      return session.user;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return null;
      }
      if (error instanceof ApiError && error.code === 'NETWORK_ERROR') {
        setAuthNotice('Unable to verify session with server. Check your connection.');
        if (statusRef.current === 'authenticated') {
          return userRef.current;
        }
      }
      setUser(null);
      setStatus('unauthenticated');
      return null;
    }
  }, []);

  useEffect(() => {
    apiClient.setUnauthorizedHandler(handleUnauthorized);
    const controller = new AbortController();
    void refreshSession(controller.signal);

    return () => {
      controller.abort();
      apiClient.setUnauthorizedHandler(null);
    };
  }, [handleUnauthorized, refreshSession]);

  const login = useCallback(async (payload: LoginRequest): Promise<AuthUser> => {
    const result = await authApi.login(payload);
    setUser(result.user);
    setStatus('authenticated');
    setAuthNotice(null);
    return result.user;
  }, []);

  const register = useCallback(async (payload: RegisterRequest): Promise<AuthUser> => {
    const result = await authApi.register(payload);
    setUser(result.user);
    setStatus('authenticated');
    setAuthNotice(null);
    return result.user;
  }, []);

  const logout = useCallback(
    async (options: LogoutOptions = {}): Promise<void> => {
      const activeUserId = user?.id;
      try {
        await authApi.logout();
      } finally {
        if (options.clearLocalDrafts && activeUserId) {
          clearUserDrafts(activeUserId);
        }
        setUser(null);
        setStatus('unauthenticated');
        setAuthNotice(null);
      }
    },
    [user?.id]
  );

  const logoutAll = useCallback(
    async (options: LogoutOptions = {}): Promise<number> => {
      const activeUserId = user?.id;
      try {
        const res = await authApi.logoutAll();
        return res.revokedCount;
      } finally {
        if (options.clearLocalDrafts && activeUserId) {
          clearUserDrafts(activeUserId);
        }
        setUser(null);
        setStatus('unauthenticated');
        setAuthNotice(null);
      }
    },
    [user?.id]
  );

  const clearNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        authNotice,
        login,
        register,
        logout,
        logoutAll,
        refreshSession: () => refreshSession(),
        clearNotice,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
