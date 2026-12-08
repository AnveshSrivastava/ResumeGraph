import { describe, it, expect, vi } from 'vitest';
import { ApiError, createApiClient } from './apiClient';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('apiClient', () => {
  it('always sends credentials: "include" and injects in-memory X-CSRF-Token only on unsafe methods', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      jsonResponse(200, { success: true, data: { ok: true } })
    );

    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
      fetchImpl: fetchMock,
    });
    client.setCsrfToken('csrf-secret-123');

    await client.get('/api/resumes');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [getUrl, getInit] = fetchMock.mock.calls[0];
    expect(getUrl).toBe('http://localhost:4000/api/resumes');
    expect(getInit?.credentials).toBe('include');
    expect((getInit?.headers as Record<string, string>)['x-csrf-token']).toBeUndefined();

    await client.post('/api/resumes', { title: 'Test' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, postInit] = fetchMock.mock.calls[1];
    const postHeaders = postInit?.headers as Record<string, string>;
    expect(postInit?.credentials).toBe('include');
    expect(postHeaders['x-csrf-token']).toBe('csrf-secret-123');
    expect(postHeaders['Content-Type']).toBe('application/json');
  });

  it('omits Content-Type for FormData so the browser sets multipart boundaries automatically', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse(201, { success: true, data: { id: 'r1' } })
    );

    const client = createApiClient({ baseUrl: 'http://localhost:4000', fetchImpl: fetchMock });
    client.setCsrfToken('csrf-form');

    const fd = new FormData();
    fd.append('resume', new Blob(['pdf-bytes'], { type: 'application/pdf' }), 'resume.pdf');

    await client.post('/api/resumes/import/preview', fd);
    const [, init] = fetchMock.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBeUndefined();
    expect(headers['content-type']).toBeUndefined();
    expect(headers['x-csrf-token']).toBe('csrf-form');
    expect(init?.body).toBe(fd);
  });

  it('retries 403 CSRF_INVALID once after refreshing token via /api/auth/me, and never retries 403 ORIGIN_FORBIDDEN', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      // 1st POST fails with CSRF_INVALID
      .mockResolvedValueOnce(
        jsonResponse(403, {
          success: false,
          error: { code: 'CSRF_INVALID', message: 'Invalid CSRF token' },
        })
      )
      // Refresh via /api/auth/me returns new CSRF token
      .mockResolvedValueOnce(
        jsonResponse(200, {
          success: true,
          data: {
            user: { id: 'u1', email: 'a@b.com', fullName: 'Alice' },
            csrfToken: 'fresh-csrf-456',
            expiresAt: '2026-12-31T00:00:00.000Z',
          },
        })
      )
      // Retried POST succeeds
      .mockResolvedValueOnce(
        jsonResponse(201, { success: true, data: { created: true } })
      );

    const client = createApiClient({ baseUrl: 'http://localhost:4000', fetchImpl: fetchMock });
    client.setCsrfToken('stale-csrf');

    const result = await client.post<{ created: boolean }>('/api/resumes', { title: 'Test' });
    expect(result.created).toBe(true);
    expect(client.getCsrfToken()).toBe('fresh-csrf-456');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const retryHeaders = fetchMock.mock.calls[2][1]?.headers as Record<string, string>;
    expect(retryHeaders['x-csrf-token']).toBe('fresh-csrf-456');

    // Does not retry a second time if 403 CSRF_INVALID repeats
    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(403, { success: false, error: { code: 'CSRF_INVALID', message: 'Bad' } })
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          success: true,
          data: {
            user: { id: 'u1', email: 'a@b.com', fullName: 'Alice' },
            csrfToken: 'still-csrf',
            expiresAt: '2026-12-31T00:00:00.000Z',
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse(403, { success: false, error: { code: 'CSRF_INVALID', message: 'Still bad' } })
      );

    await expect(client.post('/api/resumes', { title: 'Fail' })).rejects.toMatchObject({
      status: 403,
      code: 'CSRF_INVALID',
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Never retries 403 ORIGIN_FORBIDDEN
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(403, {
        success: false,
        error: { code: 'ORIGIN_FORBIDDEN', message: 'Forbidden origin' },
      })
    );

    await expect(client.post('/api/resumes', { title: 'Origin' })).rejects.toMatchObject({
      status: 403,
      code: 'ORIGIN_FORBIDDEN',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('normalizes 401, 409, 429, and network errors accurately without treating network failure as logout', async () => {
    const unauthorizedSpy = vi.fn();
    const fetchMock = vi.fn<typeof fetch>();
    const client = createApiClient({ baseUrl: 'http://localhost:4000', fetchImpl: fetchMock });
    client.setUnauthorizedHandler(unauthorizedSpy);
    client.setCsrfToken('active-csrf');

    // Network error does NOT clear CSRF token or call unauthorizedHandler
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(client.get('/api/resumes')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
    expect(client.getCsrfToken()).toBe('active-csrf');
    expect(unauthorizedSpy).not.toHaveBeenCalled();

    // 409 EMAIL_ALREADY_EXISTS
    fetchMock.mockResolvedValueOnce(
      jsonResponse(409, {
        success: false,
        error: { code: 'EMAIL_ALREADY_EXISTS', message: 'Email exists' },
      })
    );
    await expect(
      client.post('/api/auth/register', { email: 'a@b.com' }, { skipUnauthorizedHandler: true })
    ).rejects.toMatchObject({
      status: 409,
      code: 'EMAIL_ALREADY_EXISTS',
    });

    // 429 RATE_LIMIT_EXCEEDED
    fetchMock.mockResolvedValueOnce(
      jsonResponse(429, {
        success: false,
        error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many requests' },
      })
    );
    await expect(client.post('/api/auth/login', {})).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMIT_EXCEEDED',
    });

    // 401 triggers unauthorizedHandler and clears CSRF token
    fetchMock.mockResolvedValueOnce(
      jsonResponse(401, {
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      })
    );
    await expect(client.get('/api/resumes')).rejects.toBeInstanceOf(ApiError);
    expect(unauthorizedSpy).toHaveBeenCalledTimes(1);
    expect(client.getCsrfToken()).toBeNull();
  });
});
