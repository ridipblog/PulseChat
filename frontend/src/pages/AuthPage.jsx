import { useState } from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import ThemeToggle from '../components/ThemeToggle';

const NAME_REGEX = /^[\p{L}\p{N} ._-]{2,60}$/u;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REGISTER_PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d).{6,100}$/;

function validateFields({ isRegister, username, email, password }) {
  const errors = {};
  const trimmedName = username.trim();
  const trimmedEmail = email.trim();

  if (isRegister) {
    if (!trimmedName) {
      errors.username = 'Please enter your name.';
    } else if (trimmedName.length < 2 || trimmedName.length > 60) {
      errors.username = 'Name must be between 2 and 60 characters.';
    } else if (!NAME_REGEX.test(trimmedName)) {
      errors.username = 'Use only letters, numbers, spaces, dots, underscores, or hyphens.';
    }
  }

  if (!trimmedEmail) {
    errors.email = 'Please enter your email address.';
  } else if (!EMAIL_REGEX.test(trimmedEmail)) {
    errors.email = 'Enter an email address in the format you@example.com.';
  }

  if (!password) {
    errors.password = 'Please enter your password.';
  } else if (password.length < 6) {
    errors.password = 'Password must be at least 6 characters.';
  } else if (isRegister && !REGISTER_PASSWORD_REGEX.test(password)) {
    errors.password = 'Include at least one letter and one number.';
  }

  return errors;
}

function BrandLogo() {
  return (
    <div className="flex items-center justify-center gap-2.5">
      <svg
        width="30"
        height="30"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="text-[var(--brand-primary)]"
      >
        <path
          d="M6 27V7.5C6 6.12 7.12 5 8.5 5H17.5C18.88 5 20 6.12 20 7.5V27H15.5V15.5H10.5V27H6Z"
          fill="currentColor"
        />
        <path
          d="M22 9.5L27 12.2V27H22V9.5Z"
          fill="currentColor"
          fillOpacity="0.72"
        />
      </svg>
      <span className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
        PulseChat<span className="text-[var(--brand-primary)]">.</span>
      </span>
    </div>
  );
}

export default function AuthPage() {
  const { loginSuccess } = useAuth();
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isRegister = mode === 'register';
  const fieldErrors = validateFields({ isRegister, username, email, password });

  const showNameError = isRegister && (touched.username || submitted) && fieldErrors.username;
  const showEmailError = (touched.email || submitted) && fieldErrors.email;
  const showPasswordError = (touched.password || submitted) && fieldErrors.password;

  function switchMode(nextMode) {
    setMode(nextMode);
    setError('');
    setTouched({});
    setSubmitted(false);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitted(true);
    setError('');

    if (Object.keys(fieldErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isRegister ? '/auth/register' : '/auth/login';
      const payload = isRegister
        ? { username: username.trim(), email: email.trim(), password }
        : { email: email.trim(), password };

      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      loginSuccess(data.token, data.user);
    } catch (err) {
      setError(err?.message ?? 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4 sm:p-6 lg:p-10 text-[var(--text-primary)]">
      {/* Main Split Card */}
      <div className="relative grid w-full max-w-5xl grid-cols-1 overflow-hidden rounded-[32px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-2xl shadow-black/10 lg:grid-cols-12 lg:p-5">
        {/* Top-left subtle theme toggle */}
        <div className="absolute left-5 top-5 z-20">
          <ThemeToggle className="border border-[var(--border-subtle)] bg-[var(--bg-elevated)]" />
        </div>

        {/* Left Side — Auth Form */}
        <div className="flex flex-col justify-center px-5 py-12 sm:px-10 lg:col-span-5 lg:px-8">
          <div className="mx-auto w-full max-w-sm">
            <div className="mb-6 text-center">
              <BrandLogo />
              <h1 className="mt-5 text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                {isRegister ? 'Create Account' : 'Welcome Back'}
              </h1>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                {isRegister
                  ? 'Join PulseChat for instant messaging & file sharing'
                  : "Let's login to connect with your team & friends"}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-500"
              >
                {error}
              </div>
            )}

            {/* Social Login Buttons (UI only for now) */}
            <div className="space-y-2.5">
              <button
                type="button"
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] shadow-xs transition hover:bg-[var(--bg-hover)]"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                Continue with Google
              </button>

              <button
                type="button"
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] shadow-xs transition hover:bg-[var(--bg-hover)]"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#1877F2"
                    d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.97h-1.514c-1.491 0-1.956.93-1.956 1.886v2.267h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073Z"
                  />
                </svg>
                Continue with Facebook
              </button>
            </div>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-[var(--border-subtle)]" />
              <span className="text-xs italic text-[var(--text-muted)]">Or</span>
              <div className="h-px flex-1 bg-[var(--border-subtle)]" />
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
              {isRegister && (
                <div>
                  <div
                    className={`auth-field rounded-xl border bg-[var(--bg-elevated)] px-3.5 py-2 transition focus-within:border-[var(--brand-primary)] focus-within:ring-2 focus-within:ring-[var(--ring-active)] ${
                      showNameError ? 'border-rose-500' : 'border-[var(--border-subtle)]'
                    }`}
                  >
                    <label
                      htmlFor="username"
                      className="block text-[11px] font-medium text-[var(--text-muted)]"
                    >
                      Full Name / Username
                    </label>
                    <input
                      id="username"
                      name="username"
                      type="text"
                      autoComplete="name"
                      enterKeyHint="next"
                      required
                      minLength={2}
                      maxLength={60}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      onBlur={() => setTouched((prev) => ({ ...prev, username: true }))}
                      aria-invalid={Boolean(showNameError)}
                      aria-describedby={showNameError ? 'username-error' : undefined}
                      placeholder="Alex Rivera"
                      className="mt-0.5 w-full bg-transparent text-sm font-medium text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none"
                    />
                  </div>
                  {showNameError && (
                    <p id="username-error" className="mt-1 flex items-center gap-1 text-xs text-rose-500">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {fieldErrors.username}
                    </p>
                  )}
                </div>
              )}

              <div>
                <div
                  className={`auth-field rounded-xl border bg-[var(--bg-elevated)] px-3.5 py-2 transition focus-within:border-[var(--brand-primary)] focus-within:ring-2 focus-within:ring-[var(--ring-active)] ${
                    showEmailError ? 'border-rose-500' : 'border-[var(--border-subtle)]'
                  }`}
                >
                  <label
                    htmlFor="email"
                    className="block text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    Email
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    spellCheck={false}
                    enterKeyHint="next"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
                    aria-invalid={Boolean(showEmailError)}
                    aria-describedby={showEmailError ? 'email-error' : undefined}
                    placeholder="you@example.com"
                    className="mt-0.5 w-full bg-transparent text-sm font-medium text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none"
                  />
                </div>
                {showEmailError && (
                  <p id="email-error" className="mt-1 flex items-center gap-1 text-xs text-rose-500">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div>
                {isRegister && (
                  <p id="password-hint" className="mb-1 text-[11px] text-[var(--text-muted)]">
                    Minimum 6 characters with at least 1 letter &amp; 1 number
                  </p>
                )}
                <div
                  className={`auth-field relative rounded-xl border bg-[var(--bg-elevated)] px-3.5 py-2 pr-11 transition focus-within:border-[var(--brand-primary)] focus-within:ring-2 focus-within:ring-[var(--ring-active)] ${
                    showPasswordError ? 'border-rose-500' : 'border-[var(--border-subtle)]'
                  }`}
                >
                  <label
                    htmlFor="password"
                    className="block text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    Password
                  </label>
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isRegister ? 'new-password' : 'current-password'}
                    enterKeyHint="done"
                    required
                    minLength={6}
                    pattern={isRegister ? '(?=.*[A-Za-z])(?=.*\\d).{6,100}' : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                    aria-invalid={Boolean(showPasswordError)}
                    aria-describedby={
                      [isRegister ? 'password-hint' : '', showPasswordError ? 'password-error' : '']
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    placeholder="••••••••••••"
                    className="mt-0.5 w-full bg-transparent text-sm font-medium text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {showPasswordError && (
                  <p id="password-error" className="mt-1 flex items-center gap-1 text-xs text-rose-500">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              {!isRegister && (
                <div className="flex items-center justify-between pt-0.5 text-xs">
                  <label className="flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-[var(--border-subtle)]"
                    />
                    Remember me
                  </label>
                  <span className="text-[var(--text-muted)]">Self-hosted &amp; Free</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 w-full rounded-xl bg-[var(--brand-primary)] px-4 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting
                  ? isRegister
                    ? 'Creating account...'
                    : 'Logging in...'
                  : isRegister
                    ? 'Create account'
                    : 'Login'}
              </button>
            </form>

            <p className="mt-6 text-center text-xs text-[var(--text-secondary)]">
              {isRegister ? 'Already have an account? ' : "Don't have an account? "}
              <button
                type="button"
                onClick={() => switchMode(isRegister ? 'login' : 'register')}
                className="font-semibold text-[var(--text-primary)] underline decoration-[var(--brand-primary)] underline-offset-4 transition hover:text-[var(--brand-text)]"
              >
                {isRegister ? 'Sign In' : 'Sign Up'}
              </button>
            </p>
          </div>
        </div>

        {/* Right Side — Featured Artwork Panel */}
        <div className="relative hidden min-h-[560px] overflow-hidden rounded-[28px] lg:col-span-7 lg:block">
          <img
            src="/hero-portal.jpg"
            alt="PulseChat portal connecting people and files"
            className="h-full w-full object-cover"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/55 via-transparent to-slate-950/35" />

          {/* Corner organic notches matching the reference card */}
          <div className="pointer-events-none absolute left-0 top-0 h-14 w-14 rounded-br-[28px] bg-[var(--bg-surface)]" />
          <div className="pointer-events-none absolute bottom-0 right-0 h-14 w-14 rounded-tl-[28px] bg-[var(--bg-surface)]" />

          <div className="absolute right-7 top-7 max-w-xs text-right">
            <p className="text-base font-medium leading-snug text-white drop-shadow-md">
              Connect instantly with 1-to-1 chats, group rooms, and seamless file sharing.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
