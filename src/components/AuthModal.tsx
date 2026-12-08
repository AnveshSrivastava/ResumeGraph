import React, { useEffect, useRef, useState } from 'react';
import { Lock, Mail, User, UserCheck, AlertCircle, Loader2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../services/apiClient';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_LENGTH = 128;
const PASSWORD_MAX_BYTES = 128;

export interface AuthModalProps {
  isOpen: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
}

function getUtf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function formatApiError(err: unknown, mode: 'login' | 'register'): string {
  if (err instanceof ApiError) {
    if (err.code === 'EMAIL_ALREADY_EXISTS' || err.status === 409) {
      return 'An account with this email already exists. Try signing in instead.';
    }
    if (err.code === 'INVALID_CREDENTIALS' || (mode === 'login' && err.status === 401)) {
      return 'Invalid email or password.';
    }
    if (err.code === 'RATE_LIMIT_EXCEEDED' || err.status === 429) {
      return 'Too many attempts. Please wait a few minutes and try again.';
    }
    if (err.code === 'ORIGIN_FORBIDDEN' || err.code === 'CSRF_INVALID') {
      return 'Security verification failed. Please reload the page and try again.';
    }
    if (err.code === 'NETWORK_ERROR') {
      return err.message;
    }
    return err.message;
  }
  return 'An unexpected authentication error occurred.';
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  initialMode = 'login',
  onClose,
}) => {
  const { login, register, authNotice, clearNotice } = useAuth();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useAccessibleModal(isOpen, onClose, dialogRef);
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setErrorMsg(null);
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  const validateBeforeSubmit = (): string | null => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return 'Please enter a valid email address.';
    }

    if (mode === 'register') {
      if (!fullName.trim()) {
        return 'Full name is required.';
      }
      if (password.length < PASSWORD_MIN_LENGTH) {
        return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
      }
      if (password.length > PASSWORD_MAX_LENGTH) {
        return `Password must not exceed ${PASSWORD_MAX_LENGTH} characters.`;
      }
      if (getUtf8ByteLength(password) > PASSWORD_MAX_BYTES) {
        return `Password must not exceed ${PASSWORD_MAX_BYTES} UTF-8 bytes.`;
      }
      if (password.trim().length === 0) {
        return 'Password cannot consist solely of whitespace.';
      }
    } else {
      if (password.length === 0) {
        return 'Password is required.';
      }
      if (
        password.length > PASSWORD_MAX_LENGTH ||
        getUtf8ByteLength(password) > PASSWORD_MAX_BYTES
      ) {
        return 'Invalid email or password.';
      }
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    clearNotice();

    const validationError = validateBeforeSubmit();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        await register({
          email: email.trim(),
          fullName: fullName.trim(),
          password, // Never trim password
        });
      } else {
        await login({
          email: email.trim(),
          password, // Never trim password
        });
      }
      setPassword('');
      onClose();
    } catch (err) {
      setErrorMsg(formatApiError(err, mode));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/75 backdrop-blur-sm animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-[#FAF8F5] border border-[#121212] w-full max-w-md p-6 shadow-[8px_8px_0px_0px_#121212] space-y-5"
      >
        <div className="flex items-center justify-between border-b border-[#121212] pb-3">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-[#121212] text-[#F4F1EA]">
              <UserCheck className="w-4 h-4" />
            </div>
            <h3
              id="auth-modal-title"
              className="font-serif-display font-bold text-lg italic text-[#121212]"
            >
              {mode === 'login' ? 'Sign In to ResumeFlow' : 'Create Your Account'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="text-[#121212] hover:opacity-60 p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 border border-[#121212] bg-[#F4F1EA]">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErrorMsg(null);
            }}
            className={`py-2 text-xs font-sans font-bold uppercase tracking-wider cursor-pointer transition-colors ${
              mode === 'login'
                ? 'bg-[#121212] text-[#F4F1EA]'
                : 'text-[#121212]/75 hover:text-[#121212]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setErrorMsg(null);
            }}
            className={`py-2 text-xs font-sans font-bold uppercase tracking-wider cursor-pointer transition-colors ${
              mode === 'register'
                ? 'bg-[#121212] text-[#F4F1EA]'
                : 'text-[#121212]/75 hover:text-[#121212]'
            }`}
          >
            Create Account
          </button>
        </div>

        {authNotice && !errorMsg && (
          <div
            role="status"
            className="flex items-start gap-2 p-3 bg-[#FFF8E6] border border-[#946B12] text-xs text-[#121212]"
          >
            <AlertCircle className="w-4 h-4 text-[#946B12] shrink-0 mt-0.5" />
            <span>{authNotice}</span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 bg-[#FEF2F2] border border-[#991B1B] text-xs text-[#991B1B]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-full-name"
                className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
              >
                Full Name
              </label>
              <div className="relative">
                <User className="w-3.5 h-3.5 text-[#121212]/50 absolute left-3 top-2.5" />
                <input
                  id="auth-full-name"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Rivera"
                  disabled={submitting}
                  className="w-full pl-9 pr-3 py-2 bg-[#FAF8F5] border border-[#121212] text-xs text-[#121212] focus:outline-none shadow-[2px_2px_0px_0px_#121212]"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-3.5 h-3.5 text-[#121212]/50 absolute left-3 top-2.5" />
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alex@example.com"
                disabled={submitting}
                className="w-full pl-9 pr-3 py-2 bg-[#FAF8F5] border border-[#121212] text-xs text-[#121212] focus:outline-none shadow-[2px_2px_0px_0px_#121212]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-[#121212]/50 absolute left-3 top-2.5" />
              <input
                id="auth-password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  mode === 'register' ? 'At least 12 characters' : 'Enter your password'
                }
                disabled={submitting}
                className="w-full pl-9 pr-3 py-2 bg-[#FAF8F5] border border-[#121212] text-xs text-[#121212] focus:outline-none shadow-[2px_2px_0px_0px_#121212]"
              />
            </div>
            {mode === 'register' && (
              <p className="text-[10px] font-mono text-[#121212]/60 mt-1">
                12–128 characters (max 128 UTF-8 bytes).
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 bg-[#121212] hover:bg-[#2A2A2A] disabled:opacity-60 text-[#F4F1EA] font-sans font-bold text-xs uppercase tracking-wider border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {submitting
                ? mode === 'login'
                  ? 'Signing In...'
                  : 'Creating Account...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
