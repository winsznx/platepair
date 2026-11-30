import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { diffProfiles, findingMessage, requirementApplies, type ComponentRole, type Finding } from '@platepair/domain';
import { displayStage, useJobBundle, type JobBundle } from '../../app/hooks';
import { useWorkspace } from '../../app/layout';
import { Dialog, EmptyState, Field, Notice, PageHeader, SeverityTag, Spinner, formatDateTime } from '../../components/ui';
import { canCapture, canReview } from '../../features/workspaces/workspace';
import { db, type LocalReview } from '../../storage/db';
import { archiveJob, customProfiles, deleteJobLocal, rebaseJobProfile, reopenFinding, resolveFinding } from '../../storage/repo';
import { EvidenceSlot } from './evidence-slot';
import { AttestationRow, FieldRow } from './field-row';
import { ReviewTab } from './review-tab';
import { ExportTab } from './export-tab';

const TABS = [
  ['checklist', 'Checklist'],
  ['issues', 'Issues'],
  ['review', 'Review'],
  ['export', 'Export'],
  ['activity', 'Activity'],
] as const;

const GROUPS: { role: ComponentRole | 'other'; title: string }[] = [
  { role: 'base_unit', title: 'Equipment' },
  { role: 'failed', title: 'Failed component' },
  { role: 'replacement', title: 'Replacement component' },
  { role: 'other', title: 'Claim details' },
];

export function JobPage() {
  const { jobId } = useParams();
  const { scope, base, workspace } = useWorkspace();
  const bundle = useJobBundle(scope, jobId);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'checklist';
  const reviews = useLiveQuery(() => (jobId ? db.reviews.where('jobId').equals(jobId).toArray() : Promise.resolve([] as LocalReview[])), [jobId]);

  if (bundle === undefined) return <Spinner label="Loading warranty job…" />;
  if (bundle === null) {
    return <EmptyState title="This job is unavailable or you do not have access." body="If you expected to see it, it may not be saved on this device." action={<Link to={`${base}/jobs`} className="btn btn-primary">Back to jobs</Link>} />;
  }
  const { job, profile, result, evidence } = bundle;
  const inReview = (reviews ?? []).some((r) => r.status === 'submitted' && r.snapshotRevision === job.revision);
  const stage = displayStage(job, result, evidence.filter((e) => e.status === 'active').length, inReview);
  const returned = (reviews ?? []).filter((r) => r.status === 'changes_requested').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const readOnly = !canCapture(workspace.role) || Boolean(job.archivedAt);
  const open = result.findings.filter((f) => f.status === 'open' && f.severity !== 'advisory');

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm"><Link to={`${base}/jobs`} className="link">Jobs</Link> <span className="text-ink-3">/ {job.jobReference}</span></nav>
      <PageHeader
        eyebrow={profile.label}
        title={job.jobReference}
        description={
          <span className="flex flex-wrap items-center gap-2 text-sm">
            <span className="tag text-ink">{stage}</span>
            <span>Revision {job.revision}</span>
            <span>·</span>
            <span>{job.sharedRevision === null ? 'Saved on this device only' : job.syncState === 'synced' && job.sharedRevision === job.revision ? `Shared revision ${job.sharedRevision}` : job.syncState === 'pending' ? 'Waiting to sync' : job.syncState === 'conflict' ? 'Changed on another device' : job.syncState === 'failed' ? 'Sync blocked' : `Changed since shared revision ${job.sharedRevision}`}</span>
            {result.dueDate && <><span>·</span><span>Estimated filing date <span className="mono">{result.dueDate}</span></span></>}
            {job.isDemo && <span className="tag text-amber">Constructed scenario</span>}
          </span>
        }
        actions={<JobActions bundle={bundle} />}
      />
      {job.unitContext && <p className="-mt-2 mb-5 text-ink-2">{job.unitContext}</p>}
      {returned && job.reviewedRevision !== job.revision && !inReview && (
        <div className="mb-4"><Notice tone="warn" title="Corrections requested by the reviewer." action={<button className="btn btn-secondary btn-sm" onClick={() => setParams({ tab: 'review' })}>View requested corrections</button>}>{returned.comments}</Notice></div>
      )}
      <RebaseNotice bundle={bundle} readOnly={readOnly} />
      <NextAction bundle={bundle} open={open} onTab={(t) => setParams({ tab: t })} />

      <div role="tablist" aria-label="Job sections" className="mb-5 flex gap-1 overflow-x-auto border-b border-rule">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            id={`tab-${id}`}
            onClick={() => setParams({ tab: id }, { replace: true })}
            className={`-mb-px min-h-11 border-b-2 px-4 text-[15px] ${tab === id ? 'border-teal font-medium text-teal' : 'border-transparent text-ink-2 hover:text-ink'}`}
          >
            {label}
            {id === 'issues' && open.length > 0 && <span className="ml-1.5 rounded-full bg-red-tint px-1.5 text-xs text-red">{open.length}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'checklist' && <Checklist bundle={bundle} readOnly={readOnly} />}
        {tab === 'issues' && <IssuesTab bundle={bundle} readOnly={readOnly} />}
        {tab === 'review' && <ReviewTab bundle={bundle} reviews={reviews ?? []} canReview={canReview(workspace.role)} />}
        {tab === 'export' && <ExportTab bundle={bundle} reviews={reviews ?? []} />}
        {tab === 'activity' && <ActivityTab jobId={job.id} />}
      </div>
    </>
  );
}

function RebaseNotice({ bundle, readOnly }: { bundle: JobBundle; readOnly: boolean }) {
  const { scope, uid } = useWorkspace();
  const [open, setOpen] = useState(false);
  const newer = useLiveQuery(async () => {
    if (bundle.profile.origin !== 'custom') return null;
    const all = await customProfiles(scope);
    return all.filter((p) => p.profileId === bundle.profile.profileId && p.version > bundle.profile.version).sort((a, b) => b.version - a.version)[0] ?? null;
  }, [scope, bundle.profile.id]);
  if (!newer) return null;
  const diff = diffProfiles(bundle.profile, newer);
  return (
    <div className="mb-5">
      <Notice tone="info" title={`Version ${newer.version} of this profile is available. This job uses version ${bundle.profile.version}.`} action={!readOnly && <button className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>Compare versions</button>} />
      <Dialog
        open={open}
        title={`Move this job to version ${newer.version}?`}
        onClose={() => setOpen(false)}
        actions={<><button className="btn btn-secondary" onClick={() => setOpen(false)}>Keep version {bundle.profile.version}</button><button className="btn btn-primary" onClick={async () => { await rebaseJobProfile(bundle.job.id, uid, newer.id); setOpen(false); }}>Move to version {newer.version}</button></>}
      >
        <ul className="max-h-60 space-y-1 overflow-auto text-sm">
          {diff.length === 0 ? <li>No requirement changes.</li> : diff.map((d) => <li key={d.key}><span className="mono">{d.key}</span>: {d.change}{d.before ? ` (was ${d.before})` : ''}{d.after ? ` (now ${d.after})` : ''}</li>)}
        </ul>
        <p className="mt-3 text-sm">Checks are recalculated and any review of this job must be done again.</p>
      </Dialog>
    </div>
  );
}

function NextAction({ bundle, open, onTab }: { bundle: JobBundle; open: Finding[]; onTab: (t: string) => void }) {
  const { base } = useWorkspace();
  const { job, result } = bundle;
  if (job.archivedAt) return <div className="mb-5"><Notice tone="info">This job is archived. Restore it to make changes.</Notice></div>;
  if (job.reviewedRevision === job.revision) {
    return <div className="mb-5"><Notice tone="ok" title="Evidence review complete. This does not mean the warranty claim is approved." action={<button className="btn btn-primary btn-sm" onClick={() => onTab('export')}>Prepare packet</button>} /></div>;
  }
  if (result.readiness === 'ready_for_review') {
    return <div className="mb-5"><Notice tone="ok" title="Required evidence is present. Confirm the details before preparing the packet." action={<button className="btn btn-primary btn-sm" onClick={() => onTab('review')}>Review claim</button>} /></div>;
  }
  const first = open[0];
  if (!first) return null;
  const target = first.action.kind === 'capture' || first.action.kind === 'retake' ? (first.action.requirementId && bundle.profile.requirements.find((r) => r.id === first.action.requirementId && (r.kind === 'photo' || r.kind === 'document'))) : null;
  return (
    <div className="mb-5">
      <Notice
        tone={first.severity === 'blocking' ? 'warn' : 'info'}
        title={`Next: ${findingMessage(first)}`}
        action={
          target ? (
            <Link className="btn btn-primary btn-sm" to={`${base}/jobs/${job.id}/capture/${encodeURIComponent(target.id)}${first.action.kind === 'retake' && first.affectedEvidenceIds.length ? `?replace=${bundle.evidence.find((e) => e.requirementId === target.id && e.status === 'active')?.id ?? ''}` : ''}`}>{first.action.label}</Link>
          ) : (
            <button className="btn btn-secondary btn-sm" onClick={() => onTab('issues')}>View all {open.length} issues</button>
          )
        }
      >
        {open.length > 1 && <>{open.length - 1} more open {open.length - 1 === 1 ? 'issue' : 'issues'}.</>}
      </Notice>
    </div>
  );
}

function JobActions({ bundle }: { bundle: JobBundle }) {
  const { uid, base, workspace } = useWorkspace();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null);
  const { job } = bundle;
  if (!canCapture(workspace.role)) return null;
  return (
    <>
      {job.archivedAt ? (
        <button className="btn btn-secondary btn-sm" onClick={() => archiveJob(job.id, uid, false)}>Restore job</button>
      ) : (
        <button className="btn btn-secondary btn-sm" onClick={() => setConfirm('archive')}>Archive</button>
      )}
      {workspace.role === 'owner' && <button className="btn btn-ghost btn-sm text-red" onClick={() => setConfirm('delete')}>Delete job</button>}
      <Dialog
        open={confirm === 'archive'}
        title="Archive this job?"
        onClose={() => setConfirm(null)}
        actions={<><button className="btn btn-secondary" onClick={() => setConfirm(null)}>Cancel</button><button className="btn btn-primary" onClick={async () => { await archiveJob(job.id, uid, true); setConfirm(null); }}>Archive job</button></>}
      >
        Archive this job? It can be restored from archived jobs.
      </Dialog>
      <Dialog
        open={confirm === 'delete'}
        title="Delete this job from this device?"
        onClose={() => setConfirm(null)}
        actions={<><button className="btn btn-secondary" onClick={() => setConfirm(null)}>Keep job</button><button className="btn btn-danger" onClick={async () => { await deleteJobLocal(job.id); navigate(`${base}/jobs`); }}>Delete job</button></>}
      >
        All evidence, fields, reviews and packets for {job.jobReference} are removed from this device. Export a packet first if you need a copy. Files you already downloaded or shared are not affected.
      </Dialog>
    </>
  );
}

function Checklist({ bundle, readOnly }: { bundle: JobBundle; readOnly: boolean }) {
  const { profile, evidence, fields, job, result } = bundle;
  const confirmed = new Map(fields.filter((f) => f.confirmedValue).map((f) => [f.key, f.confirmedValue!]));
  const applicable = profile.requirements.filter((r) => requirementApplies(r, confirmed) !== 'no');
  const slots = applicable.filter((r) => r.kind === 'photo' || r.kind === 'document');
  const fieldReqs = applicable.filter((r) => r.kind === 'field');
  const attestations = applicable.filter((r) => r.kind === 'attestation');
  return (
    <div className="grid gap-6 lg:grid-cols-[1.05fr_1fr]">
      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Evidence</h2>
        {slots.map((r) => <EvidenceSlot key={r.id} requirement={r} evidence={evidence} profile={profile} jobId={job.id} readOnly={readOnly} />)}
      </div>
      <div className="space-y-5">
        {GROUPS.map((g) => {
          const reqs = fieldReqs.filter((r) => (g.role === 'other' ? !r.role : r.role === g.role));
          if (reqs.length === 0) return null;
          return (
            <section key={g.role} className="panel px-4 py-1" aria-labelledby={`group-${g.role}`}>
              <h2 id={`group-${g.role}`} className="pt-3 font-semibold">{g.title}</h2>
              {reqs.map((r) => <FieldRow key={r.id} requirement={r} field={fields.find((f) => f.key === r.key)} evidence={evidence} findings={result.findings} jobId={job.id} readOnly={readOnly} />)}
            </section>
          );
        })}
        {attestations.length > 0 && (
          <section className="panel px-4 py-1" aria-labelledby="group-attest">
            <h2 id="group-attest" className="pt-3 font-semibold">Confirmations</h2>
            <p className="text-sm text-ink-3">Confirm only from your documents. PlatePair does not verify these.</p>
            {attestations.map((r) => <AttestationRow key={r.id} requirement={r} field={fields.find((f) => f.key === r.key)} jobId={job.id} readOnly={readOnly} />)}
          </section>
        )}
      </div>
    </div>
  );
}

function IssuesTab({ bundle, readOnly }: { bundle: JobBundle; readOnly: boolean }) {
  const { scope, uid, base } = useWorkspace();
  const { result, job, profile, evidence } = bundle;
  const [resolving, setResolving] = useState<Finding | null>(null);
  const [note, setNote] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const visible = result.findings.filter((f) => showResolved || f.status === 'open');
  const sources = new Map(profile.sourceRefs.map((s) => [s.id, s]));

  const jump = (f: Finding) => {
    const req = f.action.requirementId ? profile.requirements.find((r) => r.id === f.action.requirementId) : undefined;
    if (req && (req.kind === 'photo' || req.kind === 'document') && (f.action.kind === 'capture' || f.action.kind === 'retake')) {
      const replace = f.action.kind === 'retake' ? evidence.find((e) => e.requirementId === req.id && e.status === 'active')?.id : undefined;
      return <Link className="btn btn-primary btn-sm" to={`${base}/jobs/${job.id}/capture/${encodeURIComponent(req.id)}${replace ? `?replace=${replace}` : ''}`}>{f.action.label}</Link>;
    }
    if (f.requirementId || f.affectedFieldKeys[0]) {
      const anchor = f.requirementId ?? f.affectedFieldKeys[0];
      return <Link className="btn btn-secondary btn-sm" to={`?tab=checklist#req-${anchor}`}>{f.action.label}</Link>;
    }
    return null;
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-2">{result.openBlocking} must fix · {result.openReview} need review · {result.advisories} advisory</p>
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-teal" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />Show resolved</label>
      </div>
      {visible.length === 0 ? (
        <EmptyState title="No open issues." body="Every check for this profile currently passes." />
      ) : (
        <ul className="space-y-3">
          {visible.map((f) => {
            const req = f.requirementId ? profile.requirements.find((r) => r.id === f.requirementId) : undefined;
            const source = req?.sourceRefId ? sources.get(req.sourceRefId) : undefined;
            return (
              <li key={f.id} className={`panel p-4 ${f.status === 'resolved' ? 'opacity-70' : ''}`}>
                <div className="flex flex-wrap items-center gap-2">
                  {f.status === 'resolved' ? <span className="tag text-teal">✓ Resolved</span> : <SeverityTag severity={f.severity} />}
                  <span className="mono text-xs text-ink-3">{f.ruleId}</span>
                </div>
                <p className="mt-2">{findingMessage(f)}</p>
                {f.affectedEvidenceIds.length > 0 && (
                  <p className="mt-1 text-sm text-ink-3">Evidence: {f.affectedEvidenceIds.map((id) => evidence.find((e) => e.id === id)?.fileName ?? 'removed').join(', ')}</p>
                )}
                {source && <p className="mt-1 text-sm text-ink-3">Source: <a className="link" href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>, checked {source.checkedAt}</p>}
                {f.resolution && <p className="mt-1 text-sm text-ink-2">Resolved: {f.resolution.note} ({formatDateTime(f.resolution.resolvedAt)})</p>}
                {!readOnly && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {f.status === 'open' && jump(f)}
                    {f.status === 'open' && f.resolvable && <button className="btn btn-secondary btn-sm" onClick={() => { setResolving(f); setNote(''); }}>{f.ruleId === 'R12' ? 'Mark source reviewed' : 'Confirm with reason'}</button>}
                    {f.status === 'resolved' && <button className="btn btn-ghost btn-sm" onClick={() => reopenFinding(job.id, f.id)}>Reopen</button>}
                  </div>
                )}
                {f.status === 'open' && !f.resolvable && f.severity === 'blocking' && <p className="mt-2 text-xs text-ink-3">This can only be cleared by new evidence or corrected details.</p>}
              </li>
            );
          })}
        </ul>
      )}
      <Dialog
        open={Boolean(resolving)}
        title="Record your decision"
        onClose={() => setResolving(null)}
        actions={
          <>
            <button className="btn btn-secondary" onClick={() => setResolving(null)}>Cancel</button>
            <button
              className="btn btn-primary"
              disabled={note.trim().length < 5}
              onClick={async () => {
                if (!resolving) return;
                await resolveFinding(scope, job.id, {
                  findingId: resolving.id,
                  resolutionType: resolving.ruleId === 'R12' ? 'external_review_done' : resolving.ruleId === 'R06' ? 'confirmed_role' : resolving.ruleId === 'R05' ? 'confirmed_distinct' : 'acknowledged',
                  note: note.trim(),
                  resolvedBy: uid,
                });
                setResolving(null);
              }}
            >
              Save decision
            </button>
          </>
        }
      >
        {resolving && <p className="mb-3">{findingMessage(resolving)}</p>}
        <Field label="Reason" hint="Describe what you checked. This is recorded with your account and the time, and appears in the packet.">
          {(id, d) => <textarea id={id} aria-describedby={d} className="input min-h-24" maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </Dialog>
    </div>
  );
}

function ActivityTab({ jobId }: { jobId: string }) {
  const items = useLiveQuery(() => db.activity.where('jobId').equals(jobId).reverse().sortBy('at'), [jobId]);
  const runs = useLiveQuery(() => db.runs.where('jobId').equals(jobId).reverse().sortBy('startedAt'), [jobId]);
  if (!items || !runs) return <Spinner label="Loading activity…" />;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section>
        <h2 className="mb-2 font-semibold">Job history</h2>
        <ol className="panel divide-y divide-rule text-sm">
          {items.map((a) => (
            <li key={a.id} className="flex justify-between gap-3 px-4 py-2.5"><span>{a.type.replace(/_/g, ' ')}{a.detail ? `: ${a.detail}` : ''}</span><span className="shrink-0 text-ink-3">{formatDateTime(a.at)}</span></li>
          ))}
        </ol>
      </section>
      <section>
        <h2 className="mb-2 font-semibold">Label reading runs</h2>
        <p className="mb-2 text-sm text-ink-3">Recorded on this device only. No image or text content is stored here.</p>
        {runs.length === 0 ? <p className="text-ink-3">No reading attempts yet.</p> : (
          <div className="panel overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="border-b border-rule text-ink-3"><tr><th className="px-3 py-2 font-medium">Started</th><th className="px-3 py-2 font-medium">Mode</th><th className="px-3 py-2 font-medium">Source</th><th className="px-3 py-2 font-medium">Outcome</th><th className="px-3 py-2 font-medium">Time</th></tr></thead>
              <tbody className="divide-y divide-rule">
                {runs.map((r) => (
                  <tr key={r.requestId}>
                    <td className="px-3 py-2">{formatDateTime(r.startedAt)}</td>
                    <td className="px-3 py-2 mono text-xs">{r.requestedMode}</td>
                    <td className="px-3 py-2">{r.source ?? '-'}</td>
                    <td className="px-3 py-2">{r.outcome}{r.errorCode && r.errorCode !== r.outcome ? ` (${r.errorCode})` : ''}</td>
                    <td className="px-3 py-2 mono">{r.completedMs != null ? `${(r.completedMs / 1000).toFixed(1)} s` : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
