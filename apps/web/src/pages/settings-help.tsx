import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { BUILTIN_PROFILES } from '@platepair/domain';
import { SDK_VERSION } from 'firebase/app';
import { useLocalReadiness, useOnline } from '../app/hooks';
import { Logo, PublicShell } from '../app/layout';
import { Dialog, Notice, PageHeader } from '../components/ui';
import { useAuth } from '../features/auth/auth';
import { listWorkspaces } from '../features/workspaces/workspace';
import { browserSummary, prepareLocalModel } from '../inference/readiness';
import { SOURCE_URL } from '../firebase/config';
import { formatBytes } from '../lib/image';
import { db, type InferenceRun } from '../storage/db';
import { deleteJobLocal } from '../storage/repo';

function BackToApp() {
  const { user } = useAuth();
  const ws = useLiveQuery(() => (user ? listWorkspaces(user.uid) : Promise.resolve([])), [user?.uid]);
  const first = ws?.[0];
  return first ? <Link to={`/app/${first.id}/jobs`} className="link text-sm">Back to jobs</Link> : <Link to="/" className="link text-sm">Home</Link>;
}

function SettingsFrame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-rule bg-paper"><div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3"><Logo /><BackToApp /></div></header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-8 outline-none">
        <PageHeader title={title} />
        {children}
      </main>
    </div>
  );
}

export function DeviceSettingsPage() {
  const { readiness, refresh } = useLocalReadiness();
  const online = useOnline();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const storage = useLiveQuery(async () => (navigator.storage?.estimate ? navigator.storage.estimate() : null), []);
  const [persisted, setPersisted] = useState<boolean | null>(null);

  const prepare = async () => {
    setError(null);
    setProgress(0);
    try {
      await prepareLocalModel((p) => setProgress(p));
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message.slice(0, 200) : 'Chrome could not prepare the model.');
    } finally {
      setProgress(null);
    }
  };

  const status = {
    available: ['ok', 'Local AI is ready on this device.', 'Restricted evidence is read on this device, including offline.'],
    downloadable: ['warn', 'Local AI is not ready on this device. Prepare it while connected.', 'Chrome downloads the model once. It needs free disk space and stays on this device.'],
    downloading: ['warn', 'Preparing local AI. Keep this device connected.', 'You can continue capturing evidence while the model downloads.'],
    unavailable: ['error', 'Local AI is not supported on this device.', 'Use cloud for approved evidence, or enter details manually.'],
    no_api: ['error', 'Local AI is not supported on this device.', 'This browser does not expose Chrome\'s built-in Prompt API. Use desktop Chrome with the multimodal Prompt API enabled, cloud for approved evidence, or manual entry.'],
    unknown: ['info', 'Local AI status could not be determined.', 'Try again, or use manual entry.'],
  } as const;
  const s = readiness ? status[readiness] : null;

  return (
    <SettingsFrame title="Device and local AI">
      <div className="space-y-6">
        {s ? <Notice tone={s[0]} title={s[1]}>{s[2]}</Notice> : <Notice tone="info">Checking local AI…</Notice>}
        {progress !== null && <p role="status" aria-live="polite">Downloading: {Math.round(progress * 100)}% reported by Chrome</p>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-wrap gap-2">
          {(readiness === 'downloadable' || readiness === 'downloading') && <button className="btn btn-primary" disabled={!online || progress !== null} onClick={prepare}>Prepare local AI</button>}
          <button className="btn btn-secondary" onClick={refresh}>Check again</button>
        </div>
        <dl className="panel divide-y divide-rule text-sm">
          {[
            ['Browser', browserSummary()],
            ['Connection', online ? 'Online' : 'Offline'],
            ['Prompt API status', readiness ?? 'checking'],
            ['Firebase JS SDK', SDK_VERSION],
            ['Inference path', 'Firebase AI Logic hybrid: on-device Gemini Nano in Chrome, cloud Gemini only for evidence you allow'],
            ['Storage used', storage ? `${formatBytes(storage.usage ?? 0)} of ${formatBytes(storage.quota ?? 0)} available to this site` : 'Not reported by this browser'],
            ['Persistent storage', persisted === null ? 'Not requested' : persisted ? 'Granted' : 'Not granted by the browser'],
          ].map(([k, v]) => <div key={k} className="grid grid-cols-[10rem_1fr] gap-2 px-4 py-2.5"><dt className="text-ink-3">{k}</dt><dd>{v}</dd></div>)}
        </dl>
        <button className="btn btn-secondary" onClick={async () => setPersisted(navigator.storage?.persist ? await navigator.storage.persist() : false)}>Ask the browser to keep PlatePair data</button>
        <RunExport />
        <section className="panel p-4 text-sm">
          <h2 className="text-base font-semibold">Set up local AI in Chrome</h2>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-ink-2">
            <li>Use current desktop Chrome on Windows, macOS, Linux or ChromeOS with enough free disk space for the model. Chrome lists its hardware requirements on its built-in AI page.</li>
            <li>Open <span className="mono">chrome://flags/#prompt-api-for-gemini-nano-multimodal-input</span>, set it to Enabled and restart Chrome if your version requires it.</li>
            <li>Return here while connected and select Prepare local AI. Chrome decides whether this device is eligible and downloads the model.</li>
            <li>Check progress at <span className="mono">chrome://on-device-internals</span>.</li>
          </ol>
          <p className="mt-2 text-ink-3">Phones and other browsers can capture, enter details manually and use cloud reading for evidence you allow. The native Android app uses Gemini Nano on supported phones.</p>
        </section>
      </div>
    </SettingsFrame>
  );
}

function RunExport() {
  const { user } = useAuth();
  const runs = useLiveQuery(() => (user ? db.runs.where('accountScope').equals(user.uid).toArray() : Promise.resolve([] as InferenceRun[])), [user?.uid]);
  if (!user || !runs) return null;
  const exportCsv = () => {
    const header = ['startedAt', 'platform', 'browser', 'sdkVersion', 'requestedMode', 'source', 'outcome', 'errorCode', 'durationMs', 'inputBytes', 'online', 'promptVersion'];
    const rows = runs.map((r) => [r.startedAt, r.platform, browserSummary(), r.sdkVersion, r.requestedMode, r.source ?? '', r.outcome, r.errorCode ?? '', r.completedMs ?? '', r.inputBytes, r.online, r.promptVersion]);
    const csv = [header, ...rows].map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'platepair-reading-runs.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return (
    <section className="panel p-4 text-sm">
      <h2 className="text-base font-semibold">Reading runs on this device</h2>
      <p className="mt-1 text-ink-2">{runs.length} recorded. Each record has the requested mode, the SDK-reported source, outcome and duration. No image, text or identifier is stored in these records.</p>
      <button className="btn btn-secondary btn-sm mt-3" disabled={runs.length === 0} onClick={exportCsv}>Export runs as CSV</button>
    </section>
  );
}

export function AccountSettingsPage() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'signout' | 'discard' | null>(null);
  const counts = useLiveQuery(async () => (user ? { jobs: await db.jobs.where('accountScope').equals(user.uid).count(), evidence: await db.evidence.where('accountScope').equals(user.uid).filter((e) => e.status === 'active').count() } : null), [user?.uid]);
  if (!user) return null;

  const exportCopy = async () => {
    const jobs = await db.jobs.where('accountScope').equals(user.uid).toArray();
    const payload = {
      exportedAt: new Date().toISOString(),
      account: user.uid,
      jobs: await Promise.all(jobs.map(async (j) => ({
        job: j,
        fields: await db.fields.where('jobId').equals(j.id).toArray(),
        evidence: (await db.evidence.where('jobId').equals(j.id).toArray()).map(({ accountScope: _a, ...rest }) => rest),
        reviews: await db.reviews.where('jobId').equals(j.id).toArray(),
      }))),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'platepair-local-copy.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const discard = async () => {
    const jobs = await db.jobs.where('accountScope').equals(user.uid).toArray();
    for (const j of jobs) await deleteJobLocal(j.id);
    await db.settings.delete(`workspaces:${user.uid}`);
    await db.customProfiles.where('accountScope').equals(user.uid).delete();
    await signOut();
    navigate('/');
  };

  return (
    <SettingsFrame title="Account">
      <div className="space-y-6">
        <dl className="panel divide-y divide-rule text-sm">
          <div className="grid grid-cols-[10rem_1fr] gap-2 px-4 py-2.5"><dt className="text-ink-3">Account</dt><dd>{user.isAnonymous ? 'Sample session (anonymous)' : user.email}{!user.isAnonymous && !user.emailVerified ? ' · email not verified' : ''}</dd></div>
          <div className="grid grid-cols-[10rem_1fr] gap-2 px-4 py-2.5"><dt className="text-ink-3">On this device</dt><dd>{counts ? `${counts.jobs} jobs, ${counts.evidence} evidence files` : '…'}</dd></div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-secondary" onClick={exportCopy}>Export local copy</button>
          <button className="btn btn-secondary" onClick={() => setDialog('signout')}>Sign out</button>
          <button className="btn btn-ghost text-red" onClick={() => setDialog('discard')}>Delete my data on this device</button>
        </div>
        <section className="text-sm text-ink-2">
          <h2 className="text-base font-semibold text-ink">Your data</h2>
          <p className="mt-1">Jobs, photos and fields are stored in this browser for your account only. Another account signed in on this browser cannot open them. Clearing site data in the browser removes them, so export packets you need to keep.</p>
          <p className="mt-2">To delete your account itself, use Delete my data on this device, then ask the workspace owner to remove you. Account deletion on the server is not available in this deployment.</p>
        </section>
      </div>
      <Dialog
        open={dialog === 'signout'}
        title="Sign out"
        onClose={() => setDialog(null)}
        actions={
          <>
            <button className="btn btn-secondary" onClick={exportCopy}>Export local copy</button>
            <button className="btn btn-primary" onClick={async () => { await signOut(); navigate('/'); }}>Sign out and keep locked data</button>
            <button className="btn btn-danger" onClick={discard}>Discard local data</button>
          </>
        }
      >
        Some evidence exists only on this device. Export a copy or keep this account's local data before signing out. Kept data stays locked to this account until you sign in again.
      </Dialog>
      <Dialog
        open={dialog === 'discard'}
        title="Delete all your PlatePair data on this device?"
        onClose={() => setDialog(null)}
        actions={<><button className="btn btn-secondary" onClick={() => setDialog(null)}>Cancel</button><button className="btn btn-danger" onClick={discard}>Delete and sign out</button></>}
      >
        Every job, photo and packet for this account is removed from this browser. This cannot be undone.
      </Dialog>
    </SettingsFrame>
  );
}

export function HelpPage() {
  return (
    <PublicShell>
      <div className="mx-auto max-w-3xl space-y-10 px-4 py-12">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Help</h1>
          <p className="mt-2 text-ink-2">PlatePair checks warranty evidence while you are still at the equipment. It does not approve warranties, file claims, diagnose equipment or replace safety procedures.</p>
        </div>
        <section>
          <h2 className="text-xl font-semibold">Terms</h2>
          <dl className="mt-3 space-y-3">
            {[
              ['Claim profile', 'The list of photos, fields and confirmations an issuer asks for, with the source page and the date it was checked.'],
              ['Candidate value', 'A value the model read from a photo. It is not used for anything until you confirm it.'],
              ['Confirmed value', 'A value you checked and confirmed, with your account and the time recorded.'],
              ['Finding', 'A check result such as a missing photo, the same photo in two slots or matching failed and replacement serial numbers.'],
              ['Restricted evidence', 'The default for every photo. It is read only on this device and never sent to cloud AI or shared.'],
              ['Packet', 'A PDF, JSON and ZIP export of one job revision. A draft packet is watermarked.'],
            ].map(([k, v]) => <div key={k}><dt className="font-medium">{k}</dt><dd className="text-ink-2">{v}</dd></div>)}
          </dl>
        </section>
        <section>
          <h2 className="text-xl font-semibold">Walkthrough</h2>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-ink-2">
            <li>Create a job and choose the claim profile for the distributor.</li>
            <li>Photograph the failed and replacement rating plates and any other required items.</li>
            <li>Select Read on device. Check every character of the candidate values against the plate and confirm them.</li>
            <li>Fix every item marked Must fix. Retake photos when asked.</li>
            <li>Send for review, then export the packet and file it through the distributor's process.</li>
          </ol>
          <Link to="/demo" className="btn btn-secondary mt-4">Open a sample claim</Link>
        </section>
        <section id="privacy">
          <h2 className="text-xl font-semibold">Privacy and data handling</h2>
          <div className="mt-3 space-y-2 text-ink-2">
            <p>Photos, fields and packets are stored in your browser on this device, scoped to your account. They are not uploaded unless you allow it for a specific item.</p>
            <p>Cloud reading is separate permission per photo. When allowed and local AI is unavailable, the photo copy without location metadata is sent to Google through Firebase AI Logic. That request cannot be recalled after it is sent. Google's handling of these requests is described in the Firebase and Gemini API terms; PlatePair does not claim zero retention.</p>
            <p>Your account email and authentication are handled by Firebase Authentication. Firebase App Check verifies requests come from this app.</p>
            <p>Local data can be removed from the browser by clearing site data. PlatePair cannot wipe a device remotely.</p>
          </div>
        </section>
        <section id="sources">
          <h2 className="text-xl font-semibold">Claim profile sources</h2>
          <ul className="mt-3 space-y-2">
            {BUILTIN_PROFILES.map((p) => p.sourceRefs.map((s) => (
              <li key={p.id + s.id}><a className="link" href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a> <span className="text-ink-3">· {p.label} · checked {s.checkedAt}</span></li>
            )))}
          </ul>
          <p className="mt-3 text-sm text-ink-3">PlatePair is independent and not affiliated with these companies. Issuer procedures change; confirm current requirements before filing.</p>
        </section>
        <section>
          <h2 className="text-xl font-semibold">Limitations</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-ink-2">
            <li>Local AI needs a supported, prepared device. Model readings can be wrong or incomplete.</li>
            <li>Different serial numbers do not prove the right part was installed. Matching serials are a prompt to check, not proof of fraud.</li>
            <li>Shared workspaces send confirmed fields, findings and photo fingerprints. Photos themselves are not uploaded in this deployment; reviewers match them against the technician's packet.</li>
          </ul>
          <p className="mt-3"><a className="link" href={SOURCE_URL}>Source code and setup</a></p>
        </section>
      </div>
    </PublicShell>
  );
}

export function NotFoundPage() {
  return (
    <PublicShell>
      <div className="mx-auto max-w-xl px-4 py-16">
        <h1 className="text-2xl font-semibold">This page is unavailable or you do not have access.</h1>
        <div className="mt-6 flex gap-2"><Link to="/" className="btn btn-primary">Home</Link><Link to="/setup" className="btn btn-secondary">Back to jobs</Link></div>
      </div>
    </PublicShell>
  );
}
