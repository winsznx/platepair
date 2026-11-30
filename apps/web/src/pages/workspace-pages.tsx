import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useWorkspace } from '../app/layout';
import { useOnline } from '../app/hooks';
import { useAuth } from '../features/auth/auth';
import { createInvite, decideShared, publishWorkspace, revokeMember, SyncError, watchMembers, watchSharedJob, watchSubmitted, type MemberRow, type SharedJobDoc } from '../sync/share';
import { Dialog, EmptyState, Field, Notice, PageHeader, Spinner, formatDateTime } from '../components/ui';
import { canReview, removeWorkspace, saveWorkspace } from '../features/workspaces/workspace';
import { db } from '../storage/db';
import { deleteJobLocal } from '../storage/repo';

export function ReviewQueuePage() {
  const { scope, workspace, base } = useWorkspace();
  const online = useOnline();
  const [remote, setRemote] = useState<SharedJobDoc[] | null>(null);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  useEffect(() => {
    if (!workspace.shared || !canReview(workspace.role)) return;
    return watchSubmitted(workspace.id, setRemote, (e) => setRemoteError(e.message));
  }, [workspace.id, workspace.shared, workspace.role]);
  const items = useLiveQuery(async () => {
    const reviews = await db.reviews.where('accountScope').equals(scope).filter((r) => r.status === 'submitted').toArray();
    const out = [];
    for (const r of reviews) {
      const job = await db.jobs.get(r.jobId);
      if (job && job.workspaceId === workspace.id && job.revision === r.snapshotRevision) out.push({ review: r, job });
    }
    return out.sort((a, b) => a.review.createdAt.localeCompare(b.review.createdAt));
  }, [scope, workspace.id]);
  if (!canReview(workspace.role)) return <EmptyState title="This page is unavailable or you do not have access." action={<Link to={`${base}/jobs`} className="btn btn-primary">Back to jobs</Link>} />;
  const empty = items !== undefined && items.length === 0 && (!remote || remote.length === 0);
  return (
    <>
      <PageHeader title="Review queue" description="Revisions sent for review. A revision leaves the queue if it is edited after submission." />
      {!online && workspace.shared && <div className="mb-4"><Notice tone="warn">You are offline. Shared submissions load when you reconnect.</Notice></div>}
      {remoteError && <div className="mb-4"><Notice tone="error">{remoteError}</Notice></div>}
      {items === undefined ? <Spinner label="Loading review queue…" /> : empty ? (
        <EmptyState title="No jobs waiting for review." action={<Link to={`${base}/jobs`} className="btn btn-secondary">View jobs</Link>} />
      ) : (
        <ul className="panel divide-y divide-rule">
          {(remote ?? []).map((d) => (
            <li key={`remote-${d.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="font-medium">{d.jobReference} <span className="tag ml-1 text-ink-2">Shared by a technician</span></p>
                <p className="text-sm text-ink-3">Revision {d.revision} · {d.findings.filter((f) => f.status === 'open' && f.severity !== 'advisory').length} open issues</p>
              </div>
              <Link to={`${base}/shared/${d.id}`} className="btn btn-primary btn-sm">Review</Link>
            </li>
          ))}
          {(items ?? []).map(({ review, job }) => (
            <li key={review.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="font-medium">{job.jobReference} <span className="tag ml-1 text-ink-2">On this device</span></p>
                <p className="text-sm text-ink-3">Revision {review.snapshotRevision} · sent {formatDateTime(review.createdAt)}</p>
              </div>
              <Link to={`${base}/jobs/${job.id}?tab=review`} className="btn btn-primary btn-sm">Review</Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function SharedReviewPage() {
  const { jobId } = useParams();
  const { workspace, base, uid } = useWorkspace();
  const [shared, setShared] = useState<SharedJobDoc | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [comments, setComments] = useState('');
  const [requested, setRequested] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!jobId || !workspace.shared) return;
    return watchSharedJob(workspace.id, jobId, setShared, (e) => setError(e.message));
  }, [workspace.id, workspace.shared, jobId]);
  if (!canReview(workspace.role) || !workspace.shared) return <EmptyState title="This job is unavailable or you do not have access." action={<Link to={`${base}/review`} className="btn btn-primary">Back to review queue</Link>} />;
  if (shared === undefined) return error ? <Notice tone="error">{error}</Notice> : <Spinner label="Loading shared revision…" />;
  if (shared === null) return <EmptyState title="This job is unavailable or you do not have access." action={<Link to={`${base}/review`} className="btn btn-primary">Back to review queue</Link>} />;
  const open = shared.findings.filter((f) => f.status === 'open' && f.severity !== 'advisory');
  const decide = async (decision: 'approved' | 'changes_requested') => {
    setError(null);
    if (decision === 'changes_requested' && comments.trim().length < 5) { setError('Describe the corrections you need.'); return; }
    if (decision === 'approved' && shared.readiness !== 'ready_for_review') { setError('Open issues remain on this revision. Request corrections instead.'); return; }
    setBusy(true);
    try {
      await decideShared(workspace.id, shared, uid, decision, comments.trim(), requested);
    } catch (e) {
      setError(e instanceof SyncError ? e.message : 'The decision could not be saved.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm"><Link to={`${base}/review`} className="link">Review queue</Link></nav>
      <PageHeader eyebrow="Shared revision" title={shared.jobReference} description={<span className="text-sm">Revision {shared.revision} · snapshot <span className="mono">{shared.snapshotHash.slice(0, 10)}</span> · {shared.profileId}</span>} />
      {shared.status !== 'submitted' && <div className="mb-4"><Notice tone={shared.status === 'approved' ? 'ok' : 'info'}>{shared.status === 'approved' ? 'Evidence review complete. This does not mean the warranty claim is approved.' : shared.status === 'changes_requested' ? 'Corrections requested. Waiting for the technician to resubmit.' : 'Shared for reference, not submitted for review.'}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel p-4">
          <h2 className="font-semibold">Confirmed fields</h2>
          <table className="mt-2 w-full text-left text-sm">
            <tbody className="divide-y divide-rule">
              {Object.entries(shared.fields).map(([key, f]) => (
                <tr key={key}>
                  <td className="py-1.5 pr-2">{f.label}</td>
                  <td className="mono py-1.5 pr-2">{f.notApplicable ? 'n/a' : f.value}</td>
                  <td className="py-1.5 text-xs text-ink-3">{f.source === 'manual' ? 'manual' : 'from evidence'}</td>
                  {shared.status === 'submitted' && <td className="py-1.5"><label className="inline-flex items-center gap-1 text-xs"><input type="checkbox" className="accent-teal" checked={requested.includes(key)} onChange={(e) => setRequested((p) => (e.target.checked ? [...p, key] : p.filter((k) => k !== key)))} />Fix</label></td>}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-ink-3">Restricted customer details and photos are not shared. Photo fingerprints below let you match the technician's packet.</p>
        </section>
        <section className="space-y-4">
          <div className="panel p-4">
            <h2 className="font-semibold">Evidence fingerprints</h2>
            <ul className="mt-2 space-y-1 text-sm">{shared.evidence.map((e) => <li key={e.sha256 + e.requirementId}>{e.label} <span className="mono text-xs text-ink-3">{e.sha256.slice(0, 12)}</span></li>)}</ul>
          </div>
          <div className="panel p-4">
            <h2 className="font-semibold">Open issues ({open.length})</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{open.map((f) => <li key={f.id}>{f.message}</li>)}</ul>
            {open.length === 0 && <p className="text-sm text-ink-3">None.</p>}
          </div>
        </section>
      </div>
      {shared.status === 'submitted' && (
        <div className="mt-6 max-w-2xl space-y-3">
          <Field label="Reviewer comments" hint="Required when you request corrections.">{(id, d) => <textarea id={id} aria-describedby={d} className="input min-h-20" maxLength={1000} value={comments} onChange={(e) => setComments(e.target.value)} />}</Field>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={busy} onClick={() => decide('approved')}>Approve this revision</button>
            <button className="btn btn-secondary" disabled={busy} onClick={() => decide('changes_requested')}>Return for correction</button>
          </div>
        </div>
      )}
    </>
  );
}

export function TeamPage() {
  const { workspace, uid } = useWorkspace();
  const { user } = useAuth();
  const online = useOnline();
  const [members, setMembers] = useState<MemberRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<'technician' | 'reviewer'>('technician');
  const [invite, setInvite] = useState<{ link: string; expiresAt: Date } | null>(null);
  const [busy, setBusy] = useState(false);
  const [revoke, setRevoke] = useState<string | null>(null);
  useEffect(() => {
    if (!workspace.shared) return;
    return watchMembers(workspace.id, setMembers, (e) => setError(e.message));
  }, [workspace.id, workspace.shared]);
  if (workspace.role !== 'owner') return <EmptyState title="This page is unavailable or you do not have access." />;

  const enable = async () => {
    setBusy(true);
    setError(null);
    try { await publishWorkspace(uid, workspace); } catch (e) { setError(e instanceof SyncError ? e.message : 'Sharing could not be enabled.'); } finally { setBusy(false); }
  };
  const create = async () => {
    setBusy(true);
    setError(null);
    try { setInvite(await createInvite(uid, workspace, role)); } catch (e) { setError(e instanceof SyncError ? e.message : 'The invitation could not be created.'); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title="Team" description="Invite technicians and reviewers. Members see only the job records a technician chooses to share. Photos and restricted details stay on the technician's device." />
      {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {!workspace.shared ? (
        <div className="panel max-w-xl p-5">
          <h2 className="font-semibold">Sharing is off for this workspace</h2>
          <p className="mt-1 text-sm text-ink-2">Turn it on to invite people and send approved records to the office.</p>
          {user?.isAnonymous ? <p className="mt-3 text-sm text-ink-3">Sample sessions cannot share. Create an account to use shared workspaces.</p> : (
            <button className="btn btn-primary mt-4" disabled={busy || !online} onClick={enable}>{online ? 'Turn on sharing' : 'Connect to turn on sharing'}</button>
          )}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <section>
            <h2 className="mb-2 font-semibold">Members</h2>
            {!members ? <Spinner label="Loading members…" /> : (
              <ul className="panel divide-y divide-rule text-sm">
                {members.map((m) => (
                  <li key={m.uid} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span><span className="mono">{m.uid.slice(0, 10)}</span>{m.uid === uid ? ' (you)' : ''}</span>
                    <span className="flex items-center gap-2"><span className="tag text-ink-2">{m.role}</span>{m.uid !== uid && <button className="btn btn-ghost btn-sm text-red" onClick={() => setRevoke(m.uid)}>Remove</button>}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="panel space-y-3 p-4">
            <h2 className="font-semibold">Invite someone</h2>
            <label className="label" htmlFor="invite-role">Role</label>
            <select id="invite-role" className="input" value={role} onChange={(e) => setRole(e.target.value as 'technician' | 'reviewer')}>
              <option value="technician">Technician: captures evidence and shares approved records</option>
              <option value="reviewer">Reviewer: reviews shared revisions</option>
            </select>
            <button className="btn btn-primary" disabled={busy || !online} onClick={create}>Create invitation link</button>
            {invite && (
              <Notice tone="ok" title="Invitation created. It works once and expires in 3 days.">
                <p className="mono mt-1 break-all text-xs">{invite.link}</p>
                <button className="btn btn-secondary btn-sm mt-2" onClick={() => void navigator.clipboard.writeText(invite.link)}>Copy link</button>
                <p className="mt-2">This link is shown only now. Send it privately.</p>
              </Notice>
            )}
          </section>
        </div>
      )}
      <Dialog
        open={Boolean(revoke)}
        title="Remove this member?"
        onClose={() => setRevoke(null)}
        actions={<><button className="btn btn-secondary" onClick={() => setRevoke(null)}>Cancel</button><button className="btn btn-danger" onClick={async () => { if (revoke) { try { await revokeMember(workspace.id, revoke); } catch (e) { setError(e instanceof SyncError ? e.message : 'The member could not be removed.'); } } setRevoke(null); }}>Remove member</button></>}
      >
        They lose access to shared records immediately when they next connect. Copies they already downloaded are not affected.
      </Dialog>
    </>
  );
}

export function WorkspaceSettingsPage() {
  const { workspace, uid, scope } = useWorkspace();
  const navigate = useNavigate();
  const [name, setName] = useState(workspace.name);
  const [retention, setRetention] = useState(String(workspace.retentionDays));
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typed, setTyped] = useState('');
  const retentionValid = /^\d+$/.test(retention) && Number(retention) >= 30 && Number(retention) <= 365;

  if (workspace.role !== 'owner') {
    return <><PageHeader title="Settings" /><Notice tone="info">Only the workspace owner can change workspace settings. Your device settings are under Device and local AI.</Notice></>;
  }
  const save = async () => {
    await saveWorkspace(uid, { ...workspace, name: name.trim().slice(0, 80) || workspace.name, retentionDays: Number(retention) });
    setSaved(true);
  };
  const remove = async () => {
    const jobs = await db.jobs.where('accountScope').equals(scope).filter((j) => j.workspaceId === workspace.id).toArray();
    for (const j of jobs) await deleteJobLocal(j.id);
    await removeWorkspace(uid, workspace.id);
    navigate('/setup');
  };
  return (
    <>
      <PageHeader title="Workspace settings" />
      <div className="max-w-xl space-y-5">
        {saved && <Notice tone="ok">Settings saved.</Notice>}
        <Field label="Workspace name">{(id) => <input id={id} className="input" value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setSaved(false); }} />}</Field>
        <Field label="Shared evidence retention (days)" hint="Between 30 and 365. Applies to evidence shared with the workspace. Evidence on this device is kept until you delete it." error={retentionValid ? undefined : 'Enter a number from 30 to 365.'}>
          {(id, d) => <input id={id} aria-describedby={d} aria-invalid={!retentionValid} inputMode="numeric" className="input" value={retention} onChange={(e) => { setRetention(e.target.value); setSaved(false); }} />}
        </Field>
        <div>
          <p className="label">Default privacy</p>
          <p className="text-ink-2">All new evidence is restricted. Cloud reading and sharing are granted per item.</p>
        </div>
        <button className="btn btn-primary" disabled={!retentionValid} onClick={save}>Save settings</button>
        <section className="mt-8 rounded-md border border-red/40 p-4">
          <h2 className="font-semibold text-red">Delete workspace</h2>
          <p className="mt-1 text-sm text-ink-2">Removes the workspace and every job, photo and packet in it from this device. Exported files are not affected.</p>
          <button className="btn btn-danger mt-3" onClick={() => setConfirmDelete(true)}>Delete workspace</button>
        </section>
      </div>
      <Dialog
        open={confirmDelete}
        title="Delete this workspace?"
        onClose={() => setConfirmDelete(false)}
        actions={<><button className="btn btn-secondary" onClick={() => setConfirmDelete(false)}>Cancel</button><button className="btn btn-danger" disabled={typed !== workspace.name} onClick={remove}>Delete workspace</button></>}
      >
        <p>Type the workspace name to confirm.</p>
        <input className="input mt-3" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Workspace name" />
      </Dialog>
    </>
  );
}
