import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { applyRemoteDecision, drainOutbox, watchMyShared } from '../sync/share';
import { Link, NavLink, Navigate, Outlet, useLocation, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from '../features/auth/auth';
import { canReview, listWorkspaces, type LocalWorkspace } from '../features/workspaces/workspace';
import { missingConfig } from '../firebase/client';
import { db } from '../storage/db';
import { Spinner } from '../components/ui';
import { useLocalReadiness, useOnline } from './hooks';

interface WorkspaceCtx {
  uid: string;
  scope: string;
  workspace: LocalWorkspace;
  base: string;
}

const WorkspaceContext = createContext<WorkspaceCtx | null>(null);

export function useWorkspace(): WorkspaceCtx {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside a workspace route');
  return ctx;
}

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="flex items-center gap-2 font-semibold tracking-tight text-ink">
      <img src="/favicon.svg" alt="" className="h-7 w-7" />
      <span>PlatePair</span>
    </Link>
  );
}

export function ConfigMissing() {
  const missing = missingConfig();
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <Logo />
      <h1 className="mt-8 text-2xl font-semibold">Firebase is not configured for this build</h1>
      <p className="mt-2 text-ink-2">
        Copy <code className="mono">apps/web/.env.example</code> to <code className="mono">apps/web/.env.local</code>, fill in your Firebase web app values and restart the dev server.
      </p>
      {missing.length > 0 && (
        <ul className="mt-4 list-disc pl-6 text-sm text-ink-2">
          {missing.map((m) => <li key={m} className="mono">{m}</li>)}
        </ul>
      )}
    </main>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, configured } = useAuth();
  const location = useLocation();
  if (!configured) return <ConfigMissing />;
  if (loading) return <div className="p-8"><Spinner label="Loading your account…" /></div>;
  if (!user) return <Navigate to="/sign-in" replace state={{ from: location.pathname + location.search + location.hash }} />;
  return <>{children}</>;
}

function useTitleAndFocus(): void {
  const location = useLocation();
  useEffect(() => {
    const h1 = document.querySelector('main h1');
    document.title = h1?.textContent ? `${h1.textContent} | PlatePair` : 'PlatePair';
    (document.getElementById('main') as HTMLElement | null)?.focus({ preventScroll: true });
  }, [location.pathname]);
}

export function WorkspaceLayout() {
  const { user } = useAuth();
  const { workspaceId } = useParams();
  const workspaces = useLiveQuery(() => (user ? listWorkspaces(user.uid) : Promise.resolve([])), [user?.uid]);
  useTitleAndFocus();
  if (!user) return null;
  if (workspaces === undefined) return <div className="p-8"><Spinner label="Loading warranty jobs…" /></div>;
  const workspace = workspaces.find((w) => w.id === workspaceId);
  if (!workspace) {
    return (
      <main id="main" tabIndex={-1} className="mx-auto max-w-xl px-4 py-16">
        <Logo />
        <h1 className="mt-8 text-2xl font-semibold">This workspace is unavailable or you do not have access.</h1>
        <Link to="/setup" className="btn btn-primary mt-6">Back to workspaces</Link>
      </main>
    );
  }
  const ctx: WorkspaceCtx = { uid: user.uid, scope: user.uid, workspace, base: `/app/${workspace.id}` };
  return (
    <WorkspaceContext.Provider value={ctx}>
      <Shell>
        <Outlet />
      </Shell>
    </WorkspaceContext.Provider>
  );
}

function useSyncAgent(scope: string, workspace: LocalWorkspace, uid: string, online: boolean): void {
  useEffect(() => {
    if (!online) return;
    void drainOutbox(scope);
    const timer = setInterval(() => void drainOutbox(scope), 15_000);
    return () => clearInterval(timer);
  }, [scope, online]);
  useEffect(() => {
    if (!workspace.shared || !online) return;
    return watchMyShared(workspace.id, uid, (docs) => {
      for (const d of docs) void applyRemoteDecision(scope, d);
    });
  }, [scope, workspace.id, workspace.shared, uid, online]);
}

function Shell({ children }: { children: ReactNode }) {
  const { workspace, base, scope, uid } = useWorkspace();
  const online = useOnline();
  useSyncAgent(scope, workspace, uid, online);
  const { readiness } = useLocalReadiness();
  const pending = useLiveQuery(() => db.outbox.where('accountScope').equals(scope).filter((o) => o.status === 'queued' || o.status === 'retry' || o.status === 'sending').count(), [scope]) ?? 0;
  const nav = [
    { to: `${base}/jobs`, label: 'Jobs' },
    ...(canReview(workspace.role) ? [{ to: `${base}/review`, label: 'Review' }] : []),
    { to: `${base}/profiles`, label: 'Claim profiles' },
    ...(workspace.role === 'owner' ? [{ to: `${base}/team`, label: 'Team' }] : []),
    { to: `${base}/settings`, label: 'Settings' },
  ];
  const readinessLabel =
    readiness === 'available' ? 'Local AI ready' :
    readiness === 'downloadable' || readiness === 'downloading' ? 'Local AI not prepared' :
    readiness === null ? 'Checking local AI' : 'Local AI unavailable';
  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded focus:bg-paper focus:px-3 focus:py-2">Skip to content</a>
      <aside className="hidden border-r border-rule bg-paper md:flex md:flex-col">
        <div className="border-b border-rule px-5 py-4"><Logo to={`${base}/jobs`} /></div>
        <nav aria-label="Workspace" className="flex flex-col gap-0.5 p-3">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => `rounded-md px-3 py-2.5 text-[15px] ${isActive ? 'bg-teal-tint font-medium text-teal' : 'text-ink-2 hover:bg-canvas'}`}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto border-t border-rule p-3 text-sm">
          <NavLink to="/settings/device" className="block rounded-md px-3 py-2 text-ink-2 hover:bg-canvas">Device and local AI</NavLink>
          <NavLink to="/settings/account" className="block rounded-md px-3 py-2 text-ink-2 hover:bg-canvas">Account</NavLink>
          <NavLink to="/help" className="block rounded-md px-3 py-2 text-ink-2 hover:bg-canvas">Help</NavLink>
        </div>
      </aside>
      <div className="flex min-w-0 flex-col pb-20 md:pb-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule bg-paper px-4 py-2.5 text-sm md:px-8">
          <div className="md:hidden"><Logo to={`${base}/jobs`} /></div>
          <Link to="/setup" className="font-medium text-ink hover:underline" title="Switch workspace">{workspace.name}{workspace.isDemo ? ' (sample)' : ''}</Link>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <span className={`tag ${online ? 'text-teal' : 'text-amber'}`} aria-live="polite">
              <span aria-hidden>{online ? '●' : '○'}</span>{online ? 'Online' : 'Offline'}
            </span>
            <Link to="/settings/device" className={`tag ${readiness === 'available' ? 'text-teal' : 'text-ink-2'}`}>{readinessLabel}</Link>
            {pending > 0 && <button className="tag text-amber" onClick={() => void drainOutbox(scope)} title="Retry sync">{pending} changes waiting to sync.</button>}
            {workspace.shared && <span className="tag text-ink-2">Shared workspace · {workspace.role}</span>}
          </span>
        </div>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 outline-none md:px-8 md:py-8">
          {children}
        </main>
      </div>
      <nav aria-label="Workspace" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-rule bg-paper md:hidden">
        {[nav[0]!, ...(canReview(workspace.role) ? [nav[1]!] : []), { to: `${base}/settings`, label: 'Settings' }].map((item) => (
          <NavLink key={item.to} to={item.to} className={({ isActive }) => `flex min-h-14 items-center justify-center text-sm ${isActive ? 'font-semibold text-teal' : 'text-ink-2'}`}>
            {item.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function PublicShell({ children }: { children: ReactNode }) {
  useTitleAndFocus();
  return (
    <div className="min-h-screen">
      <header className="border-b border-rule bg-paper">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 md:px-8">
          <Logo />
          <nav aria-label="Main" className="flex items-center gap-1 text-sm">
            <Link to="/help" className="btn btn-ghost btn-sm">Help</Link>
            <Link to="/sign-in" className="btn btn-secondary btn-sm">Sign in</Link>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="outline-none">{children}</main>
    </div>
  );
}

export function PlainOutlet() {
  useTitleAndFocus();
  return <Outlet />;
}
