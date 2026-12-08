import type { ApiErrorEnvelope, ApiSuccessEnvelope, AuthSessionData } from '../types/api';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Skip triggering the global unauthorized handler (e.g., initial /auth/me boot check or /auth/login) */
  skipUnauthorizedHandler?: boolean;
  /** Disable single automatic retry on 403 CSRF_INVALID */
  skipCsrfRetry?: boolean;
}

export interface ApiClientConfig {
  baseUrl?: string;
  csrfHeaderName?: string;
  fetchImpl?: typeof fetch;
}

function resolveDefaultBaseUrl(): string {
  const metaEnv = (
    import.meta as unknown as { env?: { VITE_API_BASE_URL?: unknown; DEV?: boolean } }
  ).env;
  const configured = metaEnv?.VITE_API_BASE_URL;
  if (typeof configured === 'string') {
    return configured.trim().replace(/\/+$/, '');
  }
  return metaEnv?.DEV ? 'http://localhost:4000' : '';
}

export function createApiClient(config: ApiClientConfig = {}) {
  const baseUrl = (config.baseUrl ?? resolveDefaultBaseUrl()).replace(/\/+$/, '');
  const csrfHeaderName = (config.csrfHeaderName ?? 'x-csrf-token').toLowerCase();
  const fetchFn = config.fetchImpl ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));

  // Kept strictly in module memory — never persisted to localStorage or sessionStorage
  let inMemoryCsrfToken: string | null = null;
  let unauthorizedHandler: (() => void) | null = null;

  const buildUrl = (path: string): string => {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    return `${baseUrl}${normalizedPath}`;
  };

  async function refreshCsrfTokenFromServer(signal?: AbortSignal): Promise<string | null> {
    let res: Response;
    try {
      res = await fetchFn(buildUrl('/api/auth/me'), {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
        },
        signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        'Unable to connect to the server. Please check your connection and try again.'
      );
    }

    let parsedBody: unknown = null;
    try {
      parsedBody = await res.json();
    } catch {
      parsedBody = null;
    }

    if (!res.ok) {
      const errBody = parsedBody as Partial<ApiErrorEnvelope> | null;
      const code = errBody?.error?.code || (res.status === 401 ? 'UNAUTHORIZED' : 'HTTP_ERROR');
      const message = errBody?.error?.message || `Session check failed (${res.status})`;
      if (res.status === 401) {
        inMemoryCsrfToken = null;
        unauthorizedHandler?.();
      }
      throw new ApiError(res.status, code, message, errBody?.error?.details);
    }

    const okBody = parsedBody as ApiSuccessEnvelope<AuthSessionData> | null;
    const refreshedToken = okBody?.data?.csrfToken ?? null;
    inMemoryCsrfToken = refreshedToken;
    return refreshedToken;
  }

  async function executeRequest<T>(
    path: string,
    options: ApiRequestOptions = {},
    hasRetriedCsrf = false
  ): Promise<T> {
    const method = (options.method ?? 'GET').toUpperCase();
    const isUnsafe = UNSAFE_METHODS.has(method);
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...options.headers,
    };

    if (isFormData) {
      // Never manually set multipart Content-Type; let browser generate boundary
      delete headers['Content-Type'];
      delete headers['content-type'];
    } else if (options.body !== undefined && !headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }

    if (isUnsafe && inMemoryCsrfToken) {
      headers[csrfHeaderName] = inMemoryCsrfToken;
    }

    let response: Response;
    try {
      response = await fetchFn(buildUrl(path), {
        method,
        credentials: 'include',
        headers,
        body:
          options.body === undefined
            ? undefined
            : isFormData
              ? (options.body as FormData)
              : JSON.stringify(options.body),
        signal: options.signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        'Unable to connect to the server. Please check your connection and try again.'
      );
    }

    let parsedBody: unknown = null;
    const contentType = response.headers.get('content-type') || '';
    if (response.status !== 204 && contentType.includes('application/json')) {
      try {
        parsedBody = await response.json();
      } catch {
        parsedBody = null;
      }
    } else if (response.status !== 204) {
      try {
        parsedBody = await response.json();
      } catch {
        parsedBody = null;
      }
    }

    if (!response.ok) {
      const errBody = parsedBody as Partial<ApiErrorEnvelope> | null;
      const code =
        errBody?.error?.code ||
        (response.status === 401
          ? 'UNAUTHORIZED'
          : response.status === 429
            ? 'RATE_LIMIT_EXCEEDED'
            : 'HTTP_ERROR');
      const message =
        errBody?.error?.message || `Request failed with status ${response.status}`;
      const details = errBody?.error?.details;

      // Retry ONLY 403 CSRF_INVALID, at most once, after obtaining a fresh CSRF token from /api/auth/me.
      // Never retry 403 ORIGIN_FORBIDDEN.
      if (
        response.status === 403 &&
        code === 'CSRF_INVALID' &&
        isUnsafe &&
        !hasRetriedCsrf &&
        !options.skipCsrfRetry
      ) {
        const refreshed = await refreshCsrfTokenFromServer(options.signal);
        if (refreshed) {
          return executeRequest<T>(path, options, true);
        }
      }

      if (response.status === 401) {
        inMemoryCsrfToken = null;
        if (!options.skipUnauthorizedHandler) {
          unauthorizedHandler?.();
        }
      }

      throw new ApiError(response.status, code, message, details);
    }

    const okBody = parsedBody as ApiSuccessEnvelope<T> | null;
    if (okBody && typeof okBody === 'object' && 'data' in okBody) {
      return okBody.data;
    }

    return parsedBody as T;
  }

  return {
    getCsrfToken(): string | null {
      return inMemoryCsrfToken;
    },

    setCsrfToken(token: string | null): void {
      inMemoryCsrfToken = token;
    },

    setUnauthorizedHandler(handler: (() => void) | null): void {
      unauthorizedHandler = handler;
    },

    request<T>(path: string, options?: ApiRequestOptions): Promise<T> {
      return executeRequest<T>(path, options, false);
    },

    get<T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>): Promise<T> {
      return executeRequest<T>(path, { ...options, method: 'GET' }, false);
    },

    post<T>(
      path: string,
      body?: unknown,
      options?: Omit<ApiRequestOptions, 'method' | 'body'>
    ): Promise<T> {
      return executeRequest<T>(path, { ...options, method: 'POST', body }, false);
    },

    patch<T>(
      path: string,
      body?: unknown,
      options?: Omit<ApiRequestOptions, 'method' | 'body'>
    ): Promise<T> {
      return executeRequest<T>(path, { ...options, method: 'PATCH', body }, false);
    },

    del<T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>): Promise<T> {
      return executeRequest<T>(path, { ...options, method: 'DELETE' }, false);
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
export const apiClient = createApiClient();
