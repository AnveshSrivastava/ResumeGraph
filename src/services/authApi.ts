import { apiClient, ApiClient, ApiError } from './apiClient';
import type {
  AuthSessionData,
  LoginRequest,
  LogoutAllData,
  RegisterRequest,
} from '../types/api';

export function createAuthApi(client: ApiClient = apiClient) {
  return {
    async register(payload: RegisterRequest): Promise<AuthSessionData> {
      const data = await client.post<AuthSessionData>('/api/auth/register', payload, {
        skipUnauthorizedHandler: true,
        skipCsrfRetry: true,
      });
      client.setCsrfToken(data.csrfToken);
      return data;
    },

    async login(payload: LoginRequest): Promise<AuthSessionData> {
      const data = await client.post<AuthSessionData>('/api/auth/login', payload, {
        skipUnauthorizedHandler: true,
        skipCsrfRetry: true,
      });
      client.setCsrfToken(data.csrfToken);
      return data;
    },

    async me(options?: { signal?: AbortSignal }): Promise<AuthSessionData | null> {
      try {
        const data = await client.get<AuthSessionData>('/api/auth/me', {
          skipUnauthorizedHandler: true,
          signal: options?.signal,
        });
        client.setCsrfToken(data.csrfToken);
        return data;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          client.setCsrfToken(null);
          return null;
        }
        throw error;
      }
    },

    async logout(): Promise<void> {
      try {
        await client.post<unknown>('/api/auth/logout', undefined, {
          skipUnauthorizedHandler: true,
        });
      } catch (error) {
        // An already-expired/revoked session should still complete client logout cleanly
        if (!(error instanceof ApiError && error.status === 401)) {
          throw error;
        }
      } finally {
        client.setCsrfToken(null);
      }
    },

    async logoutAll(): Promise<LogoutAllData> {
      try {
        return await client.post<LogoutAllData>('/api/auth/logout-all', undefined, {
          skipUnauthorizedHandler: true,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          return { revokedCount: 0 };
        }
        throw error;
      } finally {
        client.setCsrfToken(null);
      }
    },
  };
}

export const authApi = createAuthApi();
