import {
  findProfile,
  SCHEMA_VERSION,
  type Candidate,
  type ClaimProfileVersion,
  type ComponentRole,
  type Extraction,
  type Requirement,
  type ResolutionRecord,
} from '@platepair/domain';
import {
  db,
  newId,
  nowIso,
  type InferenceRun,
  type InferenceSourceLabel,
  type LocalConsent,
  type LocalEvidence,
  type LocalField,
  type LocalJob,
} from './db';

export class StaleUpdateError extends Error {}

export async function customProfiles(scope: string): Promise<ClaimProfileVersion[]> {
  return (await db.customProfiles.where('accountScope').equals(scope).toArray()).map((p) => p.profile);
}

export async function resolveProfile(scope: string, profileId: string): Promise<ClaimProfileVersion | undefined> {
  return findProfile(profileId, await customProfiles(scope));
}

async function logActivity(scope: string, jobId: string, actor: string, type: string, detail: string): Promise<void> {
  await db.activity.add({ id: newId(), accountScope: scope, jobId, type, at: nowIso(), actor, detail });
}

/** Every change to evidence, fields or resolutions increments the job revision and invalidates prior review. */
async function bumpRevision(jobId: string): Promise<LocalJob> {
  const job = await db.jobs.get(jobId);
  if (!job) throw new Error('Job not found');
  const revision = job.revision + 1;
  await db.jobs.update(jobId, { revision, updatedAt: nowIso() });
  const reviewed = await db.packets.where('jobId').equals(jobId).filter((p) => p.status === 'reviewed').toArray();
  for (const p of reviewed) await db.packets.update(p.id, { status: 'superseded' });
  const open = await db.reviews.where('jobId').equals(jobId).filter((r) => r.status === 'submitted' || r.status === 'approved').toArray();
  for (const r of open) if (r.snapshotRevision !== revision) await db.reviews.update(r.id, { status: 'superseded' });
  return { ...job, revision };
}

export interface NewJobInput {
  scope: string;
  uid: string;
  profileId: string;
  jobReference: string;
  unitContext: string;
  workspaceId: string | null;
  isDemo?: boolean;
}

export async function createJob(input: NewJobInput): Promise<LocalJob> {
  const profile = await resolveProfile(input.scope, input.profileId);
  if (!profile) throw new Error('This claim profile is not saved here.');
  const now = nowIso();
  const job: LocalJob = {
    id: newId(),
    accountScope: input.scope,
    workspaceId: input.workspaceId,
    ownerUid: input.uid,
    jobReference: input.jobReference.trim().slice(0, 80),
    profileId: profile.id,
    claimType: profile.claimType,
    unitContext: input.unitContext.trim().slice(0, 400),
    assignedTechnicianUid: input.uid,
    assignedReviewerUid: null,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    stage: 'draft',
    reviewedRevision: null,
    archivedAt: null,
    isDemo: input.isDemo ?? false,
    syncState: 'local_only',
    sharedRevision: null,
    schemaVersion: SCHEMA_VERSION,
  };
  await db.transaction('rw', [db.jobs, db.activity], async () => {
    await db.jobs.add(job);
    await logActivity(input.scope, job.id, input.uid, 'job_created', `Created with ${profile.label}`);
  });
  return job;
}

export async function updateJobMeta(jobId: string, uid: string, patch: Partial<Pick<LocalJob, 'jobReference' | 'unitContext'>>): Promise<void> {
  await db.transaction('rw', [db.jobs, db.activity, db.packets, db.reviews], async () => {
    const job = await db.jobs.get(jobId);
    if (!job) throw new Error('Job not found');
    await db.jobs.update(jobId, { ...patch, updatedAt: nowIso() });
    await logActivity(job.accountScope, jobId, uid, 'job_renamed', 'Updated job details');
  });
}

export async function archiveJob(jobId: string, uid: string, archived: boolean): Promise<void> {
  await db.transaction('rw', [db.jobs, db.activity], async () => {
    const job = await db.jobs.get(jobId);
    if (!job) throw new Error('Job not found');
    await db.jobs.update(jobId, { archivedAt: archived ? nowIso() : null, updatedAt: nowIso() });
    await logActivity(job.accountScope, jobId, uid, archived ? 'job_archived' : 'job_restored', archived ? 'Archived' : 'Restored');
  });
}

export async function deleteJobLocal(jobId: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.jobs, db.evidence, db.blobs, db.fields, db.observations, db.runs, db.consents, db.resolutions, db.reviews, db.packets, db.activity, db.outbox],
    async () => {
      const evidenceIds = (await db.evidence.where('jobId').equals(jobId).toArray()).map((e) => e.id);
      await db.blobs.where('evidenceId').anyOf(evidenceIds).delete();
      for (const table of [db.evidence, db.fields, db.observations, db.runs, db.consents, db.resolutions, db.reviews, db.packets, db.activity, db.outbox]) {
        await (table as typeof db.evidence).where('jobId').equals(jobId).delete();
      }
      await db.jobs.delete(jobId);
    },
  );
}

export interface AddEvidenceInput {
  scope: string;
  uid: string;
  jobId: string;
  requirement: Requirement;
  original: Blob;
  originalMime: string;
  fileName: string;
  derivative: { blob: Blob; width: number; height: number; dhash: string };
  sha256: string;
  derivativeHash: string;
  pageIndex?: number;
  replacesEvidenceId?: string;
  licenseSource?: string;
  linkedComponent?: ComponentRole;
}

/** Persist metadata and both blobs in one transaction before any network or model call. */
export async function addEvidence(input: AddEvidenceInput): Promise<LocalEvidence> {
  const id = newId();
  const now = nowIso();
  const evidence: LocalEvidence = {
    id,
    accountScope: input.scope,
    jobId: input.jobId,
    requirementId: input.requirement.id,
    role: input.requirement.role,
    linkedComponent: input.linkedComponent,
    fileName: input.fileName.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'evidence',
    originalMime: input.originalMime,
    derivedMime: 'image/jpeg',
    bytes: input.original.size,
    derivedBytes: input.derivative.blob.size,
    sha256: input.sha256,
    derivativeHash: input.derivativeHash,
    dhash: input.derivative.dhash || undefined,
    width: input.derivative.width,
    height: input.derivative.height,
    pageIndex: input.pageIndex,
    parentEvidenceId: input.replacesEvidenceId,
    capturedAt: now,
    addedBy: input.uid,
    privacyLabel: 'restricted',
    status: 'active',
    readState: 'persisted',
    licenseSource: input.licenseSource,
    revision: 1,
    metadataStripped: true,
    createdAt: now,
  };
  await db.transaction('rw', [db.evidence, db.blobs, db.jobs, db.activity, db.packets, db.reviews, db.fields], async () => {
    if (input.replacesEvidenceId) {
      await db.evidence.update(input.replacesEvidenceId, { status: 'superseded' });
      await dropCandidatesFrom(input.replacesEvidenceId);
    }
    await db.evidence.add(evidence);
    await db.blobs.bulkAdd([
      { key: `${id}:original`, accountScope: input.scope, evidenceId: id, blob: input.original },
      { key: `${id}:derivative`, accountScope: input.scope, evidenceId: id, blob: input.derivative.blob },
    ]);
    await bumpRevision(input.jobId);
    await logActivity(input.scope, input.jobId, input.uid, input.replacesEvidenceId ? 'evidence_retaken' : 'evidence_added', input.requirement.label);
  });
  return evidence;
}

async function dropCandidatesFrom(evidenceId: string): Promise<void> {
  const ev = await db.evidence.get(evidenceId);
  if (!ev) return;
  const fields = await db.fields.where('jobId').equals(ev.jobId).toArray();
  for (const f of fields) {
    if (f.candidates.some((c) => c.evidenceId === evidenceId)) {
      await db.fields.update(f.id, { candidates: f.candidates.filter((c) => c.evidenceId !== evidenceId) });
    }
  }
}

export async function deleteEvidence(evidenceId: string, uid: string): Promise<void> {
  await db.transaction('rw', [db.evidence, db.blobs, db.jobs, db.activity, db.fields, db.packets, db.reviews, db.consents], async () => {
    const ev = await db.evidence.get(evidenceId);
    if (!ev) return;
    await db.evidence.update(evidenceId, { status: 'deleted' });
    await db.blobs.where('evidenceId').equals(evidenceId).delete();
    await dropCandidatesFrom(evidenceId);
    await bumpRevision(ev.jobId);
    await logActivity(ev.accountScope, ev.jobId, uid, 'evidence_deleted', ev.fileName);
  });
}

export async function linkEvidenceComponent(evidenceId: string, component: ComponentRole | null): Promise<void> {
  await db.transaction('rw', [db.evidence, db.jobs, db.packets, db.reviews], async () => {
    const ev = await db.evidence.get(evidenceId);
    if (!ev) return;
    await db.evidence.update(evidenceId, { linkedComponent: component ?? undefined });
    await bumpRevision(ev.jobId);
  });
}

export async function getBlob(evidenceId: string, kind: 'original' | 'derivative'): Promise<Blob | undefined> {
  return (await db.blobs.get(`${evidenceId}:${kind}`))?.blob;
}

export async function setReadState(evidenceId: string, readState: LocalEvidence['readState']): Promise<void> {
  await db.evidence.update(evidenceId, { readState });
}

function fieldId(jobId: string, key: string): string {
  return `${jobId}:${key}`;
}

async function getOrCreateField(scope: string, jobId: string, key: string): Promise<LocalField> {
  const existing = await db.fields.get(fieldId(jobId, key));
  if (existing) return existing;
  const field: LocalField = {
    id: fieldId(jobId, key),
    accountScope: scope,
    jobId,
    key,
    confirmedValue: null,
    confirmedBy: null,
    confirmedAt: null,
    confirmationSource: null,
    confirmationNote: null,
    notApplicable: false,
    candidates: [],
    revision: 0,
  };
  await db.fields.add(field);
  return field;
}

/** Map extracted values to profile fields by evidence role (or the component the user linked a document to). */
export function targetFields(profile: ClaimProfileVersion, evidence: Pick<LocalEvidence, 'role' | 'linkedComponent'>, extractKey: string): Requirement[] {
  const role = evidence.role ?? evidence.linkedComponent;
  return profile.requirements.filter((r) => {
    if (r.kind !== 'field' || r.extractKey !== extractKey) return false;
    if (r.role) return r.role === role;
    return true;
  });
}

export interface RecordObservationInput {
  scope: string;
  evidenceId: string;
  expectedHash: string;
  profile: ClaimProfileVersion;
  extraction: Extraction;
  status: 'valid' | 'partial';
  source: InferenceSourceLabel;
  requestId: string;
  promptVersion: string;
}

/**
 * Store an observation and its candidates. Rejects late responses for evidence that was replaced, deleted
 * or changed while the request was in flight.
 */
export async function recordObservation(input: RecordObservationInput): Promise<string> {
  return db.transaction('rw', [db.evidence, db.observations, db.fields, db.jobs, db.packets, db.reviews], async () => {
    const ev = await db.evidence.get(input.evidenceId);
    if (!ev || ev.status !== 'active' || ev.derivativeHash !== input.expectedHash) throw new StaleUpdateError('Evidence changed during reading');
    const observationId = newId();
    await db.observations.add({
      id: observationId,
      accountScope: input.scope,
      jobId: ev.jobId,
      evidenceId: ev.id,
      inputHash: input.expectedHash,
      requestId: input.requestId,
      promptVersion: input.promptVersion,
      inferredKind: input.extraction.kind,
      extractedFields: input.extraction.fields,
      qualityFlags: input.extraction.qualityFlags,
      notes: input.extraction.notes,
      createdAt: nowIso(),
      status: input.status,
      source: input.source,
    });
    await db.evidence.update(ev.id, {
      readState: 'candidate_ready',
      inferredKind: input.extraction.kind,
      qualityFlags: input.extraction.qualityFlags,
    });
    for (const extracted of input.extraction.fields) {
      for (const req of targetFields(input.profile, ev, extracted.key)) {
        const field = await getOrCreateField(input.scope, ev.jobId, req.key);
        const candidate: Candidate = {
          value: extracted.raw ?? '',
          evidenceId: ev.id,
          observationId,
          state: extracted.state,
        };
        await db.fields.update(field.id, {
          candidates: [...field.candidates.filter((c) => c.evidenceId !== ev.id), candidate],
        });
      }
    }
    await bumpRevision(ev.jobId);
    return observationId;
  });
}

export async function recordRun(run: InferenceRun): Promise<void> {
  await db.runs.put(run);
}

export async function confirmField(
  scope: string,
  jobId: string,
  key: string,
  value: string,
  uid: string,
  source: 'candidate' | 'manual',
  note?: string,
): Promise<void> {
  await db.transaction('rw', [db.fields, db.jobs, db.activity, db.packets, db.reviews], async () => {
    const field = await getOrCreateField(scope, jobId, key);
    const trimmed = value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 400);
    await db.fields.update(field.id, {
      confirmedValue: trimmed === '' ? null : trimmed,
      confirmedBy: uid,
      confirmedAt: nowIso(),
      confirmationSource: source,
      confirmationNote: note?.slice(0, 400) ?? null,
      notApplicable: false,
      revision: field.revision + 1,
    });
    await bumpRevision(jobId);
    await logActivity(scope, jobId, uid, 'field_confirmed', key);
  });
}

export async function setNotApplicable(scope: string, jobId: string, key: string, uid: string, notApplicable: boolean): Promise<void> {
  await db.transaction('rw', [db.fields, db.jobs, db.activity, db.packets, db.reviews], async () => {
    const field = await getOrCreateField(scope, jobId, key);
    await db.fields.update(field.id, { notApplicable, revision: field.revision + 1, confirmedBy: uid, confirmedAt: nowIso() });
    await bumpRevision(jobId);
  });
}

export async function resolveFinding(scope: string, jobId: string, record: Omit<ResolutionRecord, 'resolvedAt'>): Promise<void> {
  await db.transaction('rw', [db.resolutions, db.jobs, db.activity, db.packets, db.reviews], async () => {
    await db.resolutions.put({ ...record, resolvedAt: nowIso(), id: `${jobId}:${record.findingId}`, accountScope: scope, jobId });
    await bumpRevision(jobId);
    await logActivity(scope, jobId, record.resolvedBy, 'finding_resolved', record.note);
  });
}

export async function reopenFinding(jobId: string, findingId: string): Promise<void> {
  await db.transaction('rw', [db.resolutions, db.jobs, db.packets, db.reviews], async () => {
    await db.resolutions.delete(`${jobId}:${findingId}`);
    await bumpRevision(jobId);
  });
}

export const CONSENT_POLICY_VERSION = 1;

export async function setConsent(
  ev: LocalEvidence,
  kind: LocalConsent['kind'],
  decision: LocalConsent['decision'],
  uid: string,
): Promise<void> {
  await db.transaction('rw', [db.consents, db.activity, db.evidence], async () => {
    await db.consents.add({
      id: newId(),
      accountScope: ev.accountScope,
      jobId: ev.jobId,
      evidenceId: ev.id,
      contentHash: ev.derivativeHash,
      kind,
      decision,
      actorUid: uid,
      at: nowIso(),
      policyVersion: CONSENT_POLICY_VERSION,
    });
    await db.evidence.update(ev.id, { privacyLabel: decision === 'allow' ? 'shareable_candidate' : 'restricted' });
    await logActivity(ev.accountScope, ev.jobId, uid, `consent_${kind}_${decision}`, ev.fileName);
  });
}

/** Latest decision wins. A grant only covers the exact derivative it was given for. */
export async function hasConsent(ev: Pick<LocalEvidence, 'id' | 'derivativeHash'>, kind: LocalConsent['kind']): Promise<boolean> {
  const events = await db.consents.where('[evidenceId+kind]').equals([ev.id, kind]).sortBy('at');
  const latest = events.at(-1);
  return Boolean(latest && latest.decision === 'allow' && latest.contentHash === ev.derivativeHash && latest.policyVersion === CONSENT_POLICY_VERSION);
}

/** Move a job to a newer profile version. Revision increments, so prior reviews and packets are superseded. */
export async function rebaseJobProfile(jobId: string, uid: string, nextProfileId: string): Promise<void> {
  await db.transaction('rw', [db.jobs, db.activity, db.packets, db.reviews], async () => {
    const job = await db.jobs.get(jobId);
    if (!job) throw new Error('Job not found');
    const previous = job.profileId;
    await db.jobs.update(jobId, { profileId: nextProfileId });
    await bumpRevision(jobId);
    await logActivity(job.accountScope, jobId, uid, 'profile_rebased', `${previous} to ${nextProfileId}`);
  });
}
