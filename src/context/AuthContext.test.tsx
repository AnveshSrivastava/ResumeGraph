import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { AuthProvider, useAuth } from './AuthContext';
import { apiClient, ApiError } from '../services/apiClient';
import { authApi } from '../services/authApi';
import { MASTER_RESUME_DATA } from '../data/initialData';
import { loadUnsavedDraft, saveUnsavedDraft } from '../utils/draftStorage';

const TestProbe: React.FC = () => {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="status">{auth.status}</span>
      <span data-testid="user-email">{auth.user?.email ?? 'none'}</span>
      <span data-testid="notice">{auth.authNotice ?? 'none'}</span>
      <button onClick={() => void auth.logout()}>logout</button>
      <button onClick={() => void auth.logout({ clearLocalDrafts: true })}>logoutClear</button>
      <button onClick={() => void auth.logoutAll({ clearLocalDrafts: true })}>logoutAllClear</button>
    </div>
  );
};

describe('AuthContext', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    apiClient.setCsrfToken(null);
  });

  it('restores authenticated session via /api/auth/me without storing tokens in localStorage', async () => {
    vi.spyOn(authApi, 'me').mockImplementationOnce(async () => {
      apiClient.setCsrfToken('csrf-from-me');
      return {
        user: { id: 'u-1', email: 'alice@example.com', fullName: 'Alice' },
        csrfToken: 'csrf-from-me',
        expiresAt: '2026-12-31T00:00:00.000Z',
      };
    });

    render(
      <AuthProvider>
        <TestProbe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    expect(screen.getByTestId('user-email')).toHaveTextContent('alice@example.com');
    expect(apiClient.getCsrfToken()).toBe('csrf-from-me');
    expect(window.localStorage.length).toBe(0);
  });

  it('preserves unsaved drafts on plain logout and clears ONLY current user drafts when explicitly requested', async () => {
    window.localStorage.setItem('resumeflow_branches', '["legacy"]');
    saveUnsavedDraft('u-alice', 'res-1', 'br-1', MASTER_RESUME_DATA);
    saveUnsavedDraft('u-bob', 'res-2', 'br-2', MASTER_RESUME_DATA);

    vi.spyOn(authApi, 'me')
      .mockResolvedValueOnce({
        user: { id: 'u-alice', email: 'alice@example.com', fullName: 'Alice' },
        csrfToken: 'csrf-a',
        expiresAt: '2026-12-31T00:00:00.000Z',
      })
      .mockResolvedValueOnce({
        user: { id: 'u-alice', email: 'alice@example.com', fullName: 'Alice' },
        csrfToken: 'csrf-a2',
        expiresAt: '2026-12-31T00:00:00.000Z',
      });
    vi.spyOn(authApi, 'logout').mockResolvedValue();

    const { unmount } = render(
      <AuthProvider>
        <TestProbe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));

    // Plain logout MUST NOT silently wipe unsaved drafts
    await act(async () => {
      screen.getByText('logout').click();
    });
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
    expect(loadUnsavedDraft('u-alice', 'res-1', 'br-1')).not.toBeNull();
    unmount();

    // Shared-device explicit erase removes ONLY Alice's drafts, preserving Bob's & legacy keys
    render(
      <AuthProvider>
        <TestProbe />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    await act(async () => {
      screen.getByText('logoutClear').click();
    });
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
    expect(loadUnsavedDraft('u-alice', 'res-1', 'br-1')).toBeNull();
    expect(loadUnsavedDraft('u-bob', 'res-2', 'br-2')).not.toBeNull();
    expect(window.localStorage.getItem('resumeflow_branches')).toBe('["legacy"]');
  });

  it('transitions to unauthenticated with expiry notice on mid-session 401 without wiping drafts, and ignores network errors', async () => {
    saveUnsavedDraft('u-alice', 'res-1', 'br-1', MASTER_RESUME_DATA);
    vi.spyOn(authApi, 'me').mockResolvedValueOnce({
      user: { id: 'u-alice', email: 'alice@example.com', fullName: 'Alice' },
      csrfToken: 'csrf-a',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Offline'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Expired' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
      );

    render(
      <AuthProvider>
        <TestProbe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));

    // Network failure on an API request does NOT log out
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try {
      await expect(apiClient.get('/api/resumes')).rejects.toMatchObject({
        code: 'NETWORK_ERROR',
      });
      expect(screen.getByTestId('status')).toHaveTextContent('authenticated');

      // 401 from server triggers session expiration notice while keeping draft intact for recovery
      await expect(apiClient.get('/api/resumes')).rejects.toBeInstanceOf(ApiError);
      await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
      expect(screen.getByTestId('notice')).toHaveTextContent(/session expired/i);
      expect(loadUnsavedDraft('u-alice', 'res-1', 'br-1')).not.toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
