import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { FERGUSON_COMPRESSOR } from '@platepair/domain';
import { ConfigMissing, Logo, PublicShell } from '../app/layout';
import { useOnline } from '../app/hooks';
import { Field, Notice, Spinner } from '../components/ui';
import { authErrorMessage, useAuth } from '../features/auth/auth';
import { createLocalWorkspace, listWorkspaces } from '../features/workspaces/workspace';
import { acceptInvite, publishWorkspace, SyncError } from '../sync/share';
import { db } from '../storage/db';
import { createJob, deleteJobLocal } from '../storage/repo';

export function SetupPage() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const workspaces = useLiveQuery(() => (user ? listWorkspaces(user.uid) : Promise.resolve([])), [user?.uid]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const online = useOnline();
  const verificationSent = (location.state as { verificationSent?: boolean } | null)?.verificationSent;
  if (!user) return null;

  const join = async (e: FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    setBusy(true);
    try {
      const raw = token.includes('#') ? token.slice(token.indexOf('#') + 1) : token;
      const ws = await acceptInvite(user.uid, raw);
      navigate(`/app/${ws.id}/jobs`);
    } catch (err) {
      setJoinError(err instanceof SyncError ? err.message : 'This invitation is not valid.');
    } finally {
      setBusy(false);
    }
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const ws = await createLocalWorkspace(user.uid, name);
      if (!user.isAnonymous && online) {
        try {
          await publishWorkspace(user.uid, ws);
        } catch (err) {
          setNotice(err instanceof SyncError ? `${err.message} The workspace works on this device; enable sharing later from Team.` : 'Sharing could not be enabled yet.');
          return;
        }
      }
      navigate(`/app/${ws.id}/jobs`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-rule bg-paper">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <Logo />
          <button className="btn btn-ghost btn-sm" onClick={() => signOut().then(() => navigate('/'))}>Sign out</button>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-10 outline-none">
        <h1 className="text-2xl font-semibold tracking-tight">Workspaces</h1>
        <p className="mt-1 text-ink-2">{user.isAnonymous ? 'Sample session' : user.email}</p>
        {verificationSent && !user.emailVerified && (
          <div className="mt-4"><Notice tone="info" title="Verify your email">We sent a verification link to {user.email}. You can set up a workspace now.</Notice></div>
        )}
        {workspaces === undefined ? (
          <div className="mt-6"><Spinner label="Loading workspaces…" /></div>
        ) : (
          <>
            {workspaces.length > 0 && (
              <ul className="panel mt-6 divide-y divide-rule">
                {workspaces.map((w) => (
                  <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <p className="font-medium">{w.name}</p>
                      <p className="text-sm text-ink-3">Role: {w.role}{w.isDemo ? ' · sample workspace' : ''}</p>
                    </div>
                    <Link to={`/app/${w.id}/jobs`} className="btn btn-secondary btn-sm">Open</Link>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={create} className="panel mt-6 space-y-4 p-5">
              <h2 className="text-lg font-semibold">Create a workspace</h2>
              <p className="text-sm text-ink-2">As the owner you can capture evidence and review it yourself. Evidence is restricted to this device by default.</p>
              <Field label="Workspace name" hint="For example, your company or crew name.">
                {(id, d) => <input id={id} aria-describedby={d} className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}
              </Field>
              <button className="btn btn-primary" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create workspace'}</button>
            </form>
            {notice && <div className="mt-4"><Notice tone="warn">{notice}</Notice></div>}
            <form onSubmit={join} className="panel mt-6 space-y-4 p-5">
              <h2 className="text-lg font-semibold">Join a workspace</h2>
              {user.isAnonymous ? (
                <p className="text-sm text-ink-2">Sample sessions cannot join workspaces. <Link to="/register" className="link">Create an account</Link> to accept an invitation.</p>
              ) : (
                <>
                  <Field label="Invitation link" hint="Paste the one-time link the workspace owner sent you." error={joinError ?? undefined}>
                    {(id, d) => <input id={id} aria-describedby={d} aria-invalid={Boolean(joinError)} className="input mono text-sm" value={token} onChange={(e) => setToken(e.target.value)} />}
                  </Field>
                  <button className="btn btn-secondary" disabled={busy || !token.trim() || !online}>{online ? 'Join workspace' : 'Connect to join'}</button>
                </>
              )}
            </form>
          </>
        )}
      </main>
    </div>
  );
}

export function JoinPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const token = typeof location !== 'undefined' ? window.location.hash.slice(1) : '';
  if (!user) return null;
  const join = async () => {
    setState('busy');
    try {
      const ws = await acceptInvite(user.uid, token);
      history.replaceState(null, '', '/join');
      navigate(`/app/${ws.id}/jobs`, { replace: true });
    } catch (err) {
      setState('error');
      setMessage(err instanceof SyncError ? err.message : 'This invitation is not valid.');
    }
  };
  return (
    <PublicShell>
      <div className="mx-auto max-w-lg px-4 py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Join a workspace</h1>
        {!token ? <div className="mt-4"><Notice tone="error">This invitation link is incomplete. Ask the owner to send it again.</Notice></div> : user.isAnonymous ? (
          <div className="mt-4"><Notice tone="info">Sample sessions cannot join workspaces. <Link to="/register" className="link">Create an account</Link>, then open the link again.</Notice></div>
        ) : (
          <div className="mt-4 space-y-4">
            <p className="text-ink-2">You are signed in as {user.email}. Joining gives the workspace owner and reviewers access to the jobs you choose to share. Photos stay on your device.</p>
            {state === 'error' && <Notice tone="error">{message}</Notice>}
            <button className="btn btn-primary" disabled={state === 'busy'} onClick={join}>{state === 'busy' ? 'Joining…' : 'Join workspace'}</button>
          </div>
        )}
      </div>
    </PublicShell>
  );
}

export function DemoPage() {
  const { startDemo, configured, user } = useAuth();
  const navigate = useNavigate();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!configured) return <ConfigMissing />;

  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const account = await startDemo();
      const existing = (await listWorkspaces(account.uid)).find((w) => w.isDemo);
      const ws = existing ?? (await createLocalWorkspace(account.uid, 'Sample warranty jobs', true));
      const jobs = await db.jobs.where('accountScope').equals(account.uid).filter((j) => j.workspaceId === ws.id && j.isDemo).toArray();
      const job = jobs[0] ?? (await createJob({
        scope: account.uid,
        uid: account.uid,
        profileId: FERGUSON_COMPRESSOR.id,
        jobReference: 'SAMPLE-001',
        unitContext: 'Constructed warranty scenario using real equipment photos.',
        workspaceId: ws.id,
        isDemo: true,
      }));
      navigate(`/app/${ws.id}/jobs/${job.id}`);
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!user) return;
    setBusy(true);
    try {
      const jobs = await db.jobs.where('accountScope').equals(user.uid).filter((j) => j.isDemo).toArray();
      for (const j of jobs) await deleteJobLocal(j.id);
    } finally {
      setBusy(false);
    }
    await open();
  };

  return (
    <PublicShell>
      <div className="mx-auto max-w-2xl px-4 py-12">
        <p className="eyebrow">Sample claim</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Try the evidence check</h1>
        <div className="mt-4 space-y-3 text-ink-2">
          <p>This is a constructed warranty scenario. It opens a Ferguson compressor replacement job in a private sample session that only you can see. Sample rating plate photos are openly licensed images with their source shown next to each one.</p>
          <p>Add the same photo to the failed and replacement slots, or two photos of the same plate, and watch the check flag it. Then add a different plate and confirm the serial numbers.</p>
          <p>Reading runs on this device when Chrome's built-in model is ready. Cloud reading happens only for an item you explicitly allow.</p>
        </div>
        {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
        {!online && !user && <div className="mt-4"><Notice tone="warn">You are offline. Connect once to start a sample session.</Notice></div>}
        <div className="mt-8 flex flex-wrap gap-3">
          <button className="btn btn-primary" onClick={open} disabled={busy || (!online && !user)}>{busy ? 'Opening sample claim…' : 'Open a sample claim'}</button>
          {user && <button className="btn btn-secondary" onClick={reset} disabled={busy}>Reset my sample data</button>}
        </div>
      </div>
    </PublicShell>
  );
}
