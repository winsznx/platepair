import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useWorkspace } from '../app/layout';
import { Dialog, EmptyState, Field, Notice, PageHeader, Spinner, formatDateTime } from '../components/ui';
import { canReview, removeWorkspace, saveWorkspace } from '../features/workspaces/workspace';
import { db } from '../storage/db';
import { deleteJobLocal } from '../storage/repo';

export function ReviewQueuePage() {
  const { scope, workspace, base } = useWorkspace();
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
  return (
    <>
      <PageHeader title="Review queue" description="Revisions sent for review. A revision leaves the queue if it is edited after submission." />
      {items === undefined ? <Spinner label="Loading review queue…" /> : items.length === 0 ? (
        <EmptyState title="No jobs waiting for review." action={<Link to={`${base}/jobs`} className="btn btn-secondary">View jobs</Link>} />
      ) : (
        <ul className="panel divide-y divide-rule">
          {items.map(({ review, job }) => (
            <li key={review.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="font-medium">{job.jobReference}</p>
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

export function TeamPage() {
  const { workspace, uid } = useWorkspace();
  return (
    <>
      <PageHeader title="Team" description="Members and roles for this workspace." />
      <div className="panel mb-6 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-rule text-ink-3"><tr><th className="px-4 py-3 font-medium">Member</th><th className="px-4 py-3 font-medium">Role</th><th className="px-4 py-3 font-medium">Can do</th></tr></thead>
          <tbody>
            <tr><td className="px-4 py-3">You ({uid.slice(0, 8)})</td><td className="px-4 py-3">{workspace.role}</td><td className="px-4 py-3">Capture evidence, review revisions, export packets, manage profiles</td></tr>
          </tbody>
        </table>
      </div>
      <Notice tone="info" title="Invitations are not available in this deployment.">
        Inviting technicians and reviewers needs the PlatePair sync service (Cloud Functions and Cloud Storage), which requires the Firebase Blaze plan and is not enabled here. Until then, each person uses their own workspace and hands over exported packets.
      </Notice>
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
