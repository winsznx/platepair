import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { BUILTIN_PROFILES, findProfile, reconcile } from '@platepair/domain';
import { useWorkspace } from '../app/layout';
import { displayStage, toFieldRecords, useOnline, type DisplayStage } from '../app/hooks';
import { EmptyState, Field, Notice, PageHeader, Spinner, formatDateTime } from '../components/ui';
import { canCapture } from '../features/workspaces/workspace';
import { db, todayLocal } from '../storage/db';
import { createJob, customProfiles } from '../storage/repo';

interface Row {
  id: string;
  reference: string;
  profileLabel: string;
  stage: DisplayStage;
  blocking: number;
  review: number;
  updatedAt: string;
  syncState: string;
  dueDate: string | null;
  archived: boolean;
  profileId: string;
}

const STAGES: DisplayStage[] = ['Draft', 'Collecting', 'Needs correction', 'Ready for review', 'In review', 'Reviewed'];

export function JobsPage() {
  const { scope, workspace, base } = useWorkspace();
  const online = useOnline();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const stage = params.get('stage') ?? '';
  const profile = params.get('profile') ?? '';
  const showArchived = params.get('archived') === '1';
  const sort = params.get('sort') ?? 'updated';

  const rows = useLiveQuery(async (): Promise<Row[]> => {
    const jobs = await db.jobs.where('accountScope').equals(scope).filter((j) => j.workspaceId === workspace.id).toArray();
    const custom = await customProfiles(scope);
    const out: Row[] = [];
    for (const job of jobs) {
      const p = findProfile(job.profileId, custom);
      if (!p) continue;
      const [evidence, fields, resolutions, reviews] = await Promise.all([
        db.evidence.where('jobId').equals(job.id).filter((e) => e.status !== 'deleted').toArray(),
        db.fields.where('jobId').equals(job.id).toArray(),
        db.resolutions.where('jobId').equals(job.id).toArray(),
        db.reviews.where('jobId').equals(job.id).filter((r) => r.status === 'submitted').toArray(),
      ]);
      const result = reconcile({
        jobId: job.id,
        revision: job.revision,
        reviewedRevision: job.reviewedRevision,
        profile: p,
        evidence: evidence.map((e) => ({ ...e, mime: e.originalMime })),
        fields: toFieldRecords(fields),
        resolutions,
        today: todayLocal(),
      });
      out.push({
        id: job.id,
        reference: job.jobReference,
        profileLabel: p.label,
        profileId: p.profileId,
        stage: displayStage(job, result, evidence.filter((e) => e.status === 'active').length, reviews.some((r) => r.snapshotRevision === job.revision)),
        blocking: result.openBlocking,
        review: result.openReview,
        updatedAt: job.updatedAt,
        syncState: job.syncState,
        dueDate: result.dueDate,
        archived: Boolean(job.archivedAt),
      });
    }
    return out;
  }, [scope, workspace.id]);

  const filtered = useMemo(() => {
    if (!rows) return undefined;
    const needle = q.trim().toLowerCase();
    return rows
      .filter((r) => r.archived === showArchived)
      .filter((r) => !needle || r.reference.toLowerCase().includes(needle) || r.profileLabel.toLowerCase().includes(needle))
      .filter((r) => !stage || r.stage === stage)
      .filter((r) => !profile || r.profileId === profile)
      .sort((a, b) =>
        sort === 'due'
          ? (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
          : sort === 'issues'
            ? b.blocking + b.review - (a.blocking + a.review)
            : b.updatedAt.localeCompare(a.updatedAt),
      );
  }, [rows, q, stage, profile, showArchived, sort]);

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHeader
        title="Warranty jobs"
        description={rows ? `${rows.filter((r) => !r.archived).length} active, ${rows.filter((r) => r.archived).length} archived` : undefined}
        actions={canCapture(workspace.role) && <Link to={`${base}/jobs/new`} className="btn btn-primary">Create job</Link>}
      />
      {!online && <div className="mb-4"><Notice tone="warn">You are offline. Saved jobs are available on this device.</Notice></div>}
      <div className="mb-4 grid gap-3 md:grid-cols-[2fr_1fr_1fr_1fr]">
        <label className="sr-only" htmlFor="job-search">Search jobs</label>
        <input id="job-search" type="search" className="input" placeholder="Search by job reference or profile" value={q} onChange={(e) => set('q', e.target.value)} />
        <label className="sr-only" htmlFor="job-stage">Status</label>
        <select id="job-stage" className="input" value={stage} onChange={(e) => set('stage', e.target.value)}>
          <option value="">All statuses</option>
          {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <label className="sr-only" htmlFor="job-profile">Claim profile</label>
        <select id="job-profile" className="input" value={profile} onChange={(e) => set('profile', e.target.value)}>
          <option value="">All profiles</option>
          {BUILTIN_PROFILES.map((p) => <option key={p.profileId} value={p.profileId}>{p.issuer}</option>)}
        </select>
        <label className="sr-only" htmlFor="job-sort">Sort</label>
        <select id="job-sort" className="input" value={sort} onChange={(e) => set('sort', e.target.value)}>
          <option value="updated">Recently updated</option>
          <option value="due">Filing date</option>
          <option value="issues">Most issues</option>
        </select>
      </div>
      <div className="mb-4">
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showArchived} onChange={(e) => set('archived', e.target.checked ? '1' : '')} className="h-4 w-4 accent-teal" />
          Show archived jobs
        </label>
      </div>
      {filtered === undefined ? (
        <Spinner label="Loading warranty jobs…" />
      ) : rows && rows.length === 0 ? (
        <EmptyState
          title="No warranty jobs yet."
          body="Create a job to collect the equipment, failed part and replacement evidence."
          action={canCapture(workspace.role) && <Link to={`${base}/jobs/new`} className="btn btn-primary">Create job</Link>}
        />
      ) : filtered.length === 0 ? (
        <EmptyState title="No jobs match these filters." action={<button className="btn btn-secondary" onClick={() => setParams({}, { replace: true })}>Clear filters</button>} />
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-rule text-ink-3">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Job</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Open issues</th>
                <th scope="col" className="px-4 py-3 font-medium">Filing date</th>
                <th scope="col" className="px-4 py-3 font-medium">Storage</th>
                <th scope="col" className="px-4 py-3 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {filtered.map((r) => (
                <tr key={r.id} className="hover:bg-canvas">
                  <td className="px-4 py-3">
                    <Link to={`${base}/jobs/${r.id}`} className="font-medium text-teal hover:underline">{r.reference}</Link>
                    <p className="text-ink-3">{r.profileLabel}</p>
                  </td>
                  <td className="px-4 py-3">{r.stage}</td>
                  <td className="px-4 py-3">
                    {r.blocking > 0 && <span className="tag mr-1 text-red">■ {r.blocking} must fix</span>}
                    {r.review > 0 && <span className="tag text-amber">▲ {r.review} review</span>}
                    {r.blocking + r.review === 0 && <span className="text-ink-3">None</span>}
                  </td>
                  <td className="px-4 py-3 mono">{r.dueDate ?? '-'}</td>
                  <td className="px-4 py-3">{r.syncState === 'local_only' ? 'This device' : r.syncState}</td>
                  <td className="px-4 py-3 text-ink-3">{formatDateTime(r.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function NewJobPage() {
  const { scope, uid, workspace, base } = useWorkspace();
  const navigate = useNavigate();
  const custom = useLiveQuery(() => customProfiles(scope), [scope]);
  const profiles = [...BUILTIN_PROFILES, ...(custom ?? [])];
  const [profileId, setProfileId] = useState(BUILTIN_PROFILES[0]!.id);
  const [reference, setReference] = useState('');
  const [context, setContext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const dirty = reference.trim() !== '' || context.trim() !== '';

  if (!canCapture(workspace.role)) {
    return <Notice tone="error">Only technicians and owners can create jobs in this workspace.</Notice>;
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reference.trim()) {
      setError('Enter a job reference.');
      return;
    }
    setBusy(true);
    try {
      const job = await createJob({ scope, uid, profileId, jobReference: reference, unitContext: context, workspaceId: workspace.id });
      navigate(`${base}/jobs/${job.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The job could not be saved.');
      setBusy(false);
    }
  };

  const selected = profiles.find((p) => p.id === profileId);
  return (
    <>
      <PageHeader title="Create job" description="The job is saved on this device first. Nothing is shared until you choose to share it." />
      <form onSubmit={submit} className="max-w-2xl space-y-5" noValidate>
        {error && <Notice tone="error">{error}</Notice>}
        <fieldset>
          <legend className="label">Claim profile</legend>
          <div className="space-y-2">
            {profiles.map((p) => (
              <label key={p.id} className={`panel flex cursor-pointer gap-3 p-4 ${p.id === profileId ? 'border-teal ring-1 ring-teal' : ''}`}>
                <input type="radio" name="profile" value={p.id} checked={p.id === profileId} onChange={() => setProfileId(p.id)} className="mt-1 h-4 w-4 accent-teal" />
                <span>
                  <span className="block font-medium">{p.label}</span>
                  <span className="block text-sm text-ink-3">Version {p.version} · {p.applicantRole} · checked {p.sourceRefs[0]?.checkedAt}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Job reference" hint="An internal reference such as a work order number. Do not use the customer's name or address." error={error && !reference.trim() ? 'Enter a job reference.' : undefined}>
          {(id, d) => <input id={id} aria-describedby={d} className="input" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} required />}
        </Field>
        <Field label="Unit and repair context" hint="Optional. For example, rooftop unit 3, compressor replaced.">
          {(id, d) => <textarea id={id} aria-describedby={d} className="input min-h-24" maxLength={400} value={context} onChange={(e) => setContext(e.target.value)} />}
        </Field>
        {selected && <p className="text-sm text-ink-3">{selected.requirements.filter((r) => r.kind === 'photo' || r.kind === 'document').length} evidence slots and {selected.requirements.filter((r) => r.kind === 'field').length} fields in this profile.</p>}
        <Notice tone="info">Evidence and customer details are restricted to this device by default. Cloud reading and workspace sharing each need your separate permission per item.</Notice>
        <div className="flex gap-2">
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Create job'}</button>
          {confirmCancel ? (
            <>
              <button type="button" className="btn btn-danger" onClick={() => navigate(`${base}/jobs`)}>Discard job</button>
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmCancel(false)}>Keep editing</button>
            </>
          ) : (
            <button type="button" className="btn btn-secondary" onClick={() => (dirty ? setConfirmCancel(true) : navigate(`${base}/jobs`))}>Cancel</button>
          )}
        </div>
      </form>
    </>
  );
}
