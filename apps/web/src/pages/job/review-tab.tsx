import { useState } from 'react';
import { findingMessage } from '@platepair/domain';
import type { JobBundle } from '../../app/hooks';
import { useWorkspace } from '../../app/layout';
import { Dialog, Field, Notice, formatDateTime, shortHash } from '../../components/ui';
import { buildSnapshot, hashSnapshot } from '../../lib/snapshot';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, newId, nowIso, type LocalReview } from '../../storage/db';
import { canCapture } from '../../features/workspaces/workspace';
import { buildProjection, drainOutbox, queueShare } from '../../sync/share';
import { EvidenceThumb } from './evidence-slot';

export function ReviewTab({ bundle, reviews, canReview }: { bundle: JobBundle; reviews: LocalReview[]; canReview: boolean }) {
  const { uid, scope, workspace } = useWorkspace();
  const [shareOpen, setShareOpen] = useState<null | boolean>(null);
  const lastOp = useLiveQuery(() => db.outbox.where('jobId').equals(bundle.job.id).reverse().sortBy('createdAtLocal').then((o) => o[0]), [bundle.job.id]);
  const { job, profile, evidence, fields, result } = bundle;
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [comments, setComments] = useState('');
  const [requested, setRequested] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const current = reviews.find((r) => r.status === 'submitted' && r.snapshotRevision === job.revision);
  const history = [...reviews].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const snapshotHash = hashSnapshot(buildSnapshot(job, profile, evidence, fields, result));
  const confirmedFields = profile.requirements.filter((r) => r.kind === 'field' || r.kind === 'attestation');

  const submit = async () => {
    await db.transaction('rw', [db.reviews, db.activity], async () => {
      await db.reviews.add({
        id: newId(),
        accountScope: scope,
        jobId: job.id,
        snapshotRevision: job.revision,
        snapshotHash,
        profileVersion: profile.id,
        actorUid: uid,
        mode: 'local',
        status: 'submitted',
        comments: '',
        requestedFieldKeys: [],
        createdAt: nowIso(),
        completedAt: null,
      });
      await db.activity.add({ id: newId(), accountScope: scope, jobId: job.id, type: 'submitted_for_review', at: nowIso(), actor: uid, detail: `Revision ${job.revision}` });
    });
    setConfirmSubmit(false);
  };

  const decide = async (decision: 'approved' | 'changes_requested') => {
    if (!current) return;
    setError(null);
    const fresh = await db.jobs.get(job.id);
    const freshHash = hashSnapshot(buildSnapshot(job, profile, evidence, fields, result));
    if (!fresh || fresh.revision !== current.snapshotRevision || freshHash !== current.snapshotHash) {
      setError('This job changed after it was sent for review. Review the latest revision.');
      return;
    }
    if (decision === 'approved' && result.readiness !== 'ready_for_review') {
      setError('Open issues remain. Request corrections instead, or resolve them first.');
      return;
    }
    if (decision === 'changes_requested' && comments.trim().length < 5) {
      setError('Describe the corrections you need.');
      return;
    }
    await db.transaction('rw', [db.reviews, db.jobs, db.activity], async () => {
      await db.reviews.update(current.id, { status: decision, comments: comments.trim(), requestedFieldKeys: requested, completedAt: nowIso() });
      if (decision === 'approved') await db.jobs.update(job.id, { reviewedRevision: job.revision });
      await db.activity.add({ id: newId(), accountScope: scope, jobId: job.id, type: decision === 'approved' ? 'review_approved' : 'review_changes_requested', at: nowIso(), actor: uid, detail: comments.trim().slice(0, 200) });
    });
    setComments('');
    setRequested([]);
  };

  return (
    <div className="space-y-6">
      {job.reviewedRevision === job.revision ? (
        <Notice tone="ok" title="Evidence review complete. This does not mean the warranty claim is approved.">Revision {job.revision} was reviewed. Any change to evidence or fields reopens review.</Notice>
      ) : current ? (
        <Notice tone="info" title={`Revision ${job.revision} is waiting for review.`}>Snapshot {shortHash(current.snapshotHash)}. Editing the job now supersedes this submission.</Notice>
      ) : (
        <div className="panel p-4">
          <h2 className="font-semibold">Send this revision to the office for review?</h2>
          <p className="mt-1 text-sm text-ink-2">
            {result.readiness === 'ready_for_review'
              ? 'All checks pass. The reviewer sees exactly this revision.'
              : `${result.openBlocking + result.openReview} issues are still open. You can still send it so the reviewer can return specific corrections.`}
          </p>
          <p className="mt-1 text-sm text-ink-3">{workspace.shared ? 'This sends the revision for review on this device. To use an office reviewer on another device, use Share with the office below.' : 'Review happens on this device by the workspace owner. Turn on sharing in Team to use an office reviewer.'}</p>
          <div className="mt-3 flex gap-2">
            <button className="btn btn-primary" onClick={() => setConfirmSubmit(true)}>Send for review</button>
          </div>
        </div>
      )}

      {workspace.shared && canCapture(workspace.role) && (
        <section className="panel p-4" aria-labelledby="share-heading">
          <h2 id="share-heading" className="font-semibold">Share with the office</h2>
          <p className="mt-1 text-sm text-ink-2">Send the confirmed, non-restricted fields, findings and photo fingerprints of revision {job.revision} to your workspace. Photos and restricted customer details stay on this device.</p>
          <p className="mt-1 text-sm text-ink-3">
            {job.syncState === 'synced' && job.sharedRevision === job.revision ? `Revision ${job.revision} is shared.` :
              job.syncState === 'pending' ? 'Waiting to send. It sends automatically when you are online.' :
              job.syncState === 'conflict' ? 'This job changed on another device. Compare revisions before continuing.' :
              job.syncState === 'failed' ? 'Sharing could not complete. The local copy is safe.' :
              job.sharedRevision ? `Revision ${job.sharedRevision} was shared earlier. The current revision is ${job.revision}.` : 'Not shared yet.'}
            {lastOp?.lastError && job.syncState !== 'synced' ? ` ${lastOp.lastError}` : ''}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={() => setShareOpen(true)}>Send for office review</button>
            <button className="btn btn-secondary" onClick={() => setShareOpen(false)}>Share without review</button>
            {(job.syncState === 'pending' || job.syncState === 'failed') && <button className="btn btn-ghost" onClick={() => void drainOutbox(scope)}>Retry sync</button>}
          </div>
        </section>
      )}

      {current && canReview && (
        <section className="panel p-4" aria-labelledby="review-heading">
          <h2 id="review-heading" className="text-lg font-semibold">Review revision {current.snapshotRevision}</h2>
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 font-medium">Evidence</h3>
              <ul className="grid grid-cols-2 gap-3">
                {evidence.filter((e) => e.status === 'active').map((e) => (
                  <li key={e.id} className="text-sm">
                    <EvidenceThumb evidence={e} className="h-32 w-full rounded border border-rule" />
                    <p className="mt-1">{profile.requirements.find((r) => r.id === e.requirementId)?.label}</p>
                    <p className="mono text-xs text-ink-3">{shortHash(e.sha256)}</p>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-2 font-medium">Fields</h3>
              <table className="w-full text-left text-sm">
                <thead className="text-ink-3"><tr><th className="py-1 font-medium">Field</th><th className="py-1 font-medium">Read</th><th className="py-1 font-medium">Confirmed</th><th className="py-1"><span className="sr-only">Request correction</span></th></tr></thead>
                <tbody className="divide-y divide-rule">
                  {confirmedFields.map((r) => {
                    const f = fields.find((x) => x.key === r.key);
                    const candidate = f?.candidates.find((c) => c.state === 'visible')?.value;
                    return (
                      <tr key={r.key}>
                        <td className="py-1.5 pr-2">{r.label}</td>
                        <td className="mono py-1.5 pr-2 text-ink-3">{candidate ?? '-'}</td>
                        <td className={`mono py-1.5 pr-2 ${candidate && f?.confirmedValue && candidate !== f.confirmedValue ? 'text-amber' : ''}`}>{f?.notApplicable ? 'n/a' : (f?.confirmedValue ?? <span className="text-red">missing</span>)}</td>
                        <td className="py-1.5">
                          <label className="inline-flex items-center gap-1 text-xs">
                            <input type="checkbox" className="accent-teal" checked={requested.includes(r.key)} onChange={(e) => setRequested((prev) => (e.target.checked ? [...prev, r.key] : prev.filter((k) => k !== r.key)))} />
                            Fix
                          </label>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          {result.findings.filter((f) => f.status === 'open' && f.severity !== 'advisory').length > 0 && (
            <div className="mt-4">
              <h3 className="mb-1 font-medium">Open issues</h3>
              <ul className="list-disc pl-5 text-sm">{result.findings.filter((f) => f.status === 'open' && f.severity !== 'advisory').map((f) => <li key={f.id}>{findingMessage(f)}</li>)}</ul>
            </div>
          )}
          <div className="mt-4 max-w-2xl">
            <Field label="Reviewer comments" hint="Required when you request corrections.">
              {(id, d) => <textarea id={id} aria-describedby={d} className="input min-h-20" maxLength={1000} value={comments} onChange={(e) => setComments(e.target.value)} />}
            </Field>
          </div>
          {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={() => decide('approved')}>Approve this revision</button>
            <button className="btn btn-secondary" onClick={() => decide('changes_requested')}>Return for correction</button>
          </div>
        </section>
      )}

      {history.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Review history</h2>
          <ul className="panel divide-y divide-rule text-sm">
            {history.map((r) => (
              <li key={r.id} className="px-4 py-3">
                <p><span className="font-medium">{r.status.replace(/_/g, ' ')}</span> · revision {r.snapshotRevision} · {formatDateTime(r.completedAt ?? r.createdAt)}</p>
                {r.comments && <p className="text-ink-2">{r.comments}</p>}
                {r.requestedFieldKeys.length > 0 && <p className="text-ink-3">Fields to fix: {r.requestedFieldKeys.map((k) => profile.requirements.find((x) => x.key === k)?.label ?? k).join(', ')}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {shareOpen !== null && (() => {
        const { projection, omittedRestricted } = buildProjection(job, profile, evidence, fields, result, shareOpen);
        return (
          <Dialog
            open
            title="Share with this workspace?"
            onClose={() => setShareOpen(null)}
            actions={
              <>
                <button className="btn btn-secondary" onClick={() => setShareOpen(null)}>Keep on device</button>
                <button className="btn btn-primary" onClick={async () => { await queueShare(scope, workspace.id, job, projection); setShareOpen(null); void drainOutbox(scope); }}>Share selected items</button>
              </>
            }
          >
            <p>Share the selected evidence and confirmed fields with this workspace? This is separate from cloud AI permission.</p>
            <ul className="mt-3 max-h-48 list-disc overflow-auto pl-5 text-sm">
              {Object.values(projection.fields).map((f) => <li key={f.label}>{f.label}: <span className="mono">{f.notApplicable ? 'n/a' : f.value}</span></li>)}
              <li>{projection.evidence.length} photo fingerprints (SHA-256 only, no images)</li>
              <li>{projection.findings.length} check results</li>
            </ul>
            {omittedRestricted.length > 0 && <p className="mt-2 text-sm">Not shared (restricted): {omittedRestricted.map((k) => profile.requirements.find((r) => r.key === k)?.label ?? k).join(', ')}.</p>}
          </Dialog>
        );
      })()}
      <Dialog
        open={confirmSubmit}
        title="Send for review"
        onClose={() => setConfirmSubmit(false)}
        actions={<><button className="btn btn-secondary" onClick={() => setConfirmSubmit(false)}>Keep editing</button><button className="btn btn-primary" onClick={submit}>Send for review</button></>}
      >
        Send this revision to the office for review?
      </Dialog>
    </div>
  );
}
