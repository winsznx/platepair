import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { PublicShell, ConfigMissing } from '../app/layout';
import { useOnline } from '../app/hooks';
import { Field, Notice } from '../components/ui';
import { authErrorMessage, useAuth } from '../features/auth/auth';

function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <PublicShell>
      <div className="mx-auto max-w-md px-4 py-12">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <div className="panel mt-6 p-6">{children}</div>
      </div>
    </PublicShell>
  );
}

function useSubmit(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = useOnline();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!online) {
      setError('You are offline. Connect to sign in.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

export function SignInPage() {
  const { signIn, configured } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const from = (location.state as { from?: string } | null)?.from ?? '/setup';
  const { busy, error, submit } = useSubmit(async () => {
    await signIn(email, password);
    navigate(from, { replace: true });
  });
  if (!configured) return <ConfigMissing />;
  return (
    <AuthCard title="Sign in">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Notice tone="error">{error}</Notice>}
        <Field label="Email">{(id) => <input id={id} type="email" autoComplete="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Password">{(id) => <input id={id} type="password" autoComplete="current-password" required className="input" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <button className="btn btn-primary w-full" disabled={busy || !email || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <div className="mt-5 flex flex-wrap justify-between gap-2 text-sm">
        <Link to="/reset-password" className="link">Forgot password</Link>
        <Link to="/register" className="link">Create a workspace</Link>
      </div>
    </AuthCard>
  );
}

export function RegisterPage() {
  const { register, configured } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const tooShort = password.length > 0 && password.length < 8;
  const { busy, error, submit } = useSubmit(async () => {
    if (password.length < 8) throw Object.assign(new Error('weak'), { code: 'auth/weak-password' });
    await register(email, password);
    navigate('/setup', { replace: true, state: { verificationSent: true } });
  });
  if (!configured) return <ConfigMissing />;
  return (
    <AuthCard title="Create your account">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Notice tone="error">{error}</Notice>}
        <Field label="Email">{(id) => <input id={id} type="email" autoComplete="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Password" hint="At least 8 characters." error={tooShort ? 'Use a password with at least 8 characters.' : undefined}>
          {(id, d) => <input id={id} aria-describedby={d} aria-invalid={tooShort} type="password" autoComplete="new-password" required className="input" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <button className="btn btn-primary w-full" disabled={busy || !email || password.length < 8}>{busy ? 'Creating account…' : 'Create account'}</button>
        <p className="text-sm text-ink-3">We send a verification email. Your evidence stays on this device unless you choose to share it.</p>
      </form>
      <p className="mt-5 text-sm">Already have an account? <Link to="/sign-in" className="link">Sign in</Link></p>
    </AuthCard>
  );
}

export function ResetPasswordPage() {
  const { resetPassword, configured } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, submit } = useSubmit(async () => {
    await resetPassword(email);
    setSent(true);
  });
  if (!configured) return <ConfigMissing />;
  return (
    <AuthCard title="Reset your password">
      {sent ? (
        <Notice tone="ok" title="Check your email">If an account exists for {email}, a reset link is on its way. The link expires after a short time.</Notice>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && <Notice tone="error">{error}</Notice>}
          <Field label="Email">{(id) => <input id={id} type="email" autoComplete="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          <button className="btn btn-primary w-full" disabled={busy || !email}>{busy ? 'Sending…' : 'Send reset link'}</button>
        </form>
      )}
      <p className="mt-5 text-sm"><Link to="/sign-in" className="link">Back to sign in</Link></p>
    </AuthCard>
  );
}
