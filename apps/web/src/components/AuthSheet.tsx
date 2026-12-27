import type { AuthResponse } from '@krikbuzz/shared';
import { useEffect, useId, useState } from 'react';
import type { ComponentProps, FormEvent } from 'react';
import { api, ApiError } from '../lib/api.js';
import { BottomSheet } from './BottomSheet.js';

interface Props {
  open: boolean;
  onClose: () => void;
  onSignedIn: (auth: AuthResponse) => void;
  /** which form it opens on; the link at the bottom still switches */
  startMode?: Mode;
  /** why the sheet opened, e.g. "Sign in to predict" */
  reason?: string;
}

export type Mode = 'login' | 'signup';

/** The server's checks are the real ones; these only save a round trip for obvious slips. */
function localProblems(mode: Mode, name: string, email: string, password: string): Partial<Record<'name' | 'email' | 'password', string>> {
  const problems: Partial<Record<'name' | 'email' | 'password', string>> = {};
  if (mode === 'signup' && name.trim() === '') problems.name = 'Enter a display name.';
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) problems.email = 'Enter an email address like name@example.com.';
  if (mode === 'signup' ? password.length < 8 : password === '') problems.password = mode === 'signup' ? 'Use at least 8 characters.' : 'Enter your password.';
  return problems;
}

/** Sign up or log in, in a bottom sheet so the live score stays visible. */
export function AuthSheet({ open, onClose, onSignedIn, reason, startMode = 'signup' }: Props) {
  const [mode, setMode] = useState<Mode>(startMode);
  // "Sign in" opens it on Log in, "Create account" on Sign up
  useEffect(() => { if (open) setMode(startMode); }, [open, startMode]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problems, setProblems] = useState<ReturnType<typeof localProblems>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = localProblems(mode, name, email, password);
    setProblems(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      const body = mode === 'signup' ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password };
      const auth = await api<AuthResponse>(`/api/auth/${mode}`, { method: 'POST', body });
      onSignedIn(auth);
      setPassword('');
      onClose();
    } catch (error) {
      setFormError(messageFor(mode, error));
    } finally {
      setBusy(false);
    }
  }

  const field = (key: 'name' | 'email' | 'password', label: string, input: ComponentProps<'input'>) => (
    <div>
      <label htmlFor={`${id}-${key}`} className="mb-1 block text-base font-medium">{label}</label>
      <input
        id={`${id}-${key}`}
        className="min-h-11 w-full rounded-md border border-line-strong bg-raised px-3 text-base text-primary"
        aria-invalid={problems[key] ? true : undefined}
        aria-describedby={problems[key] ? `${id}-${key}-error` : undefined}
        {...input}
      />
      {problems[key] && <p id={`${id}-${key}-error`} className="mt-1 text-base text-error">{problems[key]}</p>}
    </div>
  );

  return (
    <BottomSheet open={open} onClose={onClose} title={mode === 'signup' ? 'Create an account' : 'Log in'}>
      {reason && <p className="mb-3 text-base text-muted">{reason}</p>}
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3">
        {mode === 'signup' && field('name', 'Display name', { value: name, onChange: (e) => setName(e.target.value), autoComplete: 'nickname', maxLength: 80 })}
        {field('email', 'Email', { type: 'email', value: email, onChange: (e) => setEmail(e.target.value), autoComplete: 'email', maxLength: 254 })}
        {field('password', 'Password', { type: 'password', value: password, onChange: (e) => setPassword(e.target.value), autoComplete: mode === 'signup' ? 'new-password' : 'current-password', maxLength: 128 })}
        {formError && <p role="alert" className="text-base text-error">{formError}</p>}
        <button type="submit" disabled={busy} className="min-h-11 w-full rounded-md bg-accent font-semibold text-on-accent disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted">
          {busy ? 'Please wait…' : mode === 'signup' ? 'Sign up' : 'Log in'}
        </button>
      </form>
      <p className="mt-4 text-center text-base text-muted">
        {mode === 'signup' ? 'Already have an account?' : 'New here?'}{' '}
        <button
          type="button"
          className="min-h-11 font-semibold text-info underline"
          onClick={() => {
            setMode(mode === 'signup' ? 'login' : 'signup');
            setProblems({});
            setFormError(null);
          }}
        >
          {mode === 'signup' ? 'Log in' : 'Create an account'}
        </button>
      </p>
    </BottomSheet>
  );
}

function messageFor(mode: Mode, error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (error.status === 0) return error.message;
  if (error.status === 401) return 'That email and password do not match an account.';
  if (error.status === 409) return 'An account with this email already exists. Log in instead.';
  if (error.status === 429) return `Too many attempts. Try again in ${error.retryAfter ?? 60} seconds.`;
  if (error.status === 400) return error.message;
  return mode === 'signup' ? 'Could not create the account. Please try again.' : 'Could not log in. Please try again.';
}
