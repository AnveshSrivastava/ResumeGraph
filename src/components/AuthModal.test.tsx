import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AuthProvider } from '../context/AuthContext';
import { AuthModal } from './AuthModal';
import { authApi } from '../services/authApi';
import { ApiError } from '../services/apiClient';

describe('AuthModal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(authApi, 'me').mockResolvedValue(null);
  });

  it('validates registration password limits without trimming password spaces and shows 409/401/429 errors', async () => {
    const registerSpy = vi
      .spyOn(authApi, 'register')
      .mockRejectedValueOnce(new ApiError(409, 'EMAIL_ALREADY_EXISTS', 'Duplicate'))
      .mockResolvedValueOnce({
        user: { id: 'u1', email: 'alice@example.com', fullName: 'Alice' },
        csrfToken: 'csrf-1',
        expiresAt: '2026-12-31T00:00:00.000Z',
      });

    const onClose = vi.fn();

    render(
      <AuthProvider>
        <AuthModal isOpen={true} initialMode="register" onClose={onClose} />
      </AuthProvider>
    );

    // No fake Google OAuth button
    expect(screen.queryByText(/Google/i)).toBeNull();

    // Too short password rejected client-side
    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'alice@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'short' } });
    fireEvent.submit(screen.getByLabelText(/Password/i).closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 12 characters/i);

    // Preserves untrimmed password with spaces and surfaces 409 EMAIL_ALREADY_EXISTS
    const spacedPassword = '  My-Untrimmed-Pass-99  ';
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: spacedPassword } });
    fireEvent.submit(screen.getByLabelText(/Password/i).closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent(/already exists/i);
    expect(registerSpy).toHaveBeenCalledWith({
      email: 'alice@example.com',
      fullName: 'Alice',
      password: spacedPassword,
    });

    // Successful registration closes modal
    fireEvent.submit(screen.getByLabelText(/Password/i).closest('form')!);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('displays generic 401 and 429 errors on Sign In', async () => {
    vi.spyOn(authApi, 'login')
      .mockRejectedValueOnce(new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'))
      .mockRejectedValueOnce(new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'Too many login attempts'));

    render(
      <AuthProvider>
        <AuthModal isOpen={true} initialMode="login" onClose={vi.fn()} />
      </AuthProvider>
    );

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'alice@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'wrong-password' },
    });
    fireEvent.submit(screen.getByLabelText(/Password/i).closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Invalid email or password/i);

    fireEvent.submit(screen.getByLabelText(/Password/i).closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Too many attempts/i);
  });
});
