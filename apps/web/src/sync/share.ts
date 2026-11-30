import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  updateDoc,
  setDoc,
  deleteDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { findingMessage, sha256Hex, type ClaimProfileVersion, type ReconcileResult } from '@platepair/domain';
import { getFirebase } from '../firebase/client';
import { buildSnapshot, hashSnapshot } from '../lib/snapshot';
import { db, newId, nowIso, type LocalEvidence, type LocalField, type LocalJob, type OutboxOp } from '../storage/db';
import { saveWorkspace, type LocalWorkspace, type Role } from '../features/workspaces/workspace';

export class SyncError extends Error {
  constructor(
    public readonly code: 'not_configured' | 'offline' | 'denied' | 'conflict' | 'invalid' | 'expired' | 'unknown',
    message: string,
  ) {
    super(message);
  }
}

function fs() {
  const fb = getFirebase();
  if (!fb) throw new SyncError('not_configured', 'Firebase is not configured for this build.');
  return fb;
}

function classify(error: unknown): SyncError {
  if (error instanceof SyncError) return error;
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : '';
  if (code === 'permission-denied') return new SyncError('denied', 'You do not have permission for this change, or it changed on another device.');
  if (code === 'unavailable' || code === 'deadline-exceeded') return new SyncError('offline', 'Sharing could not complete. The local copy is safe.');
  if (code === 'not-found') return new SyncError('invalid', 'This item no longer exists.');
  return new SyncError('unknown', 'Sharing could not complete. The local copy is safe.');
}

/** Create the shared workspace and the creator's owner membership atomically. */
export async function publishWorkspace(uid: string, workspace: LocalWorkspace): Promise<LocalWorkspace> {
  const { db: firestore } = fs();
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'workspaces', workspace.id), { name: workspace.name, ownerUid: uid, createdAt: serverTimestamp() });
  batch.set(doc(firestore, 'workspaces', workspace.id, 'members', uid), { role: 'owner', joinedAt: serverTimestamp(), inviteId: null });
  try {
    await batch.commit();
  } catch (error) {
    throw classify(error);
  }
  const shared = { ...workspace, shared: true };
  await saveWorkspace(uid, shared);
  return shared;
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface CreatedInvite {
  link: string;
  expiresAt: Date;
}

/** Only the SHA-256 of the token is stored. The token itself is shown once and travels in the URL fragment. */
export async function createInvite(uid: string, workspace: LocalWorkspace, role: Exclude<Role, 'owner'>): Promise<CreatedInvite> {
  const { db: firestore } = fs();
  const token = randomToken();
  const id = sha256Hex(token);
  const expiresAt = new Date(Date.now() + 3 * 24 * 3600 * 1000);
  try {
    await setDoc(doc(firestore, 'invites', id), {
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      role,
      createdBy: uid,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(expiresAt),
      usedBy: null,
    });
  } catch (error) {
    throw classify(error);
  }
  return { link: `${location.origin}/join#${token}`, expiresAt };
}

export async function acceptInvite(uid: string, token: string): Promise<LocalWorkspace> {
  const { db: firestore } = fs();
  const id = sha256Hex(token.trim());
  let invite;
  try {
    invite = await getDoc(doc(firestore, 'invites', id));
  } catch (error) {
    throw classify(error);
  }
  if (!invite.exists()) throw new SyncError('invalid', 'This invitation is not valid.');
  const data = invite.data() as { workspaceId: string; workspaceName: string; role: Role; expiresAt: Timestamp; usedBy: string | null };
  if (data.usedBy) throw new SyncError('expired', 'This invitation has already been used.');
  if (data.expiresAt.toMillis() < Date.now()) throw new SyncError('expired', 'This invitation has expired. Ask the owner for a new one.');
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'workspaces', data.workspaceId, 'members', uid), { role: data.role, joinedAt: serverTimestamp(), inviteId: id });
  batch.update(doc(firestore, 'invites', id), { usedBy: uid });
  try {
    await batch.commit();
  } catch (error) {
    throw classify(error);
  }
  const workspace: LocalWorkspace = {
    id: data.workspaceId,
    name: data.workspaceName,
    role: data.role,
    ownerUid: '',
    retentionDays: 90,
    createdAt: nowIso(),
    shared: true,
    isDemo: false,
  };
  await saveWorkspace(uid, workspace);
  return workspace;
}

export interface MemberRow {
  uid: string;
  role: Role;
}

export function watchMembers(workspaceId: string, cb: (rows: MemberRow[]) => void, onError: (e: SyncError) => void): Unsubscribe {
  const { db: firestore } = fs();
  return onSnapshot(
    collection(firestore, 'workspaces', workspaceId, 'members'),
    (snap) => cb(snap.docs.map((d) => ({ uid: d.id, role: d.data().role as Role }))),
    (error) => onError(classify(error)),
  );
}

export async function revokeMember(workspaceId: string, uid: string): Promise<void> {
  try {
    await deleteDoc(doc(fs().db, 'workspaces', workspaceId, 'members', uid));
  } catch (error) {
    throw classify(error);
  }
}

export interface SharedProjection {
  jobReference: string;
  profileId: string;
  revision: number;
  baseRevision: number;
  snapshotHash: string;
  status: 'shared' | 'submitted';
  fields: Record<string, { value: string | null; notApplicable: boolean; source: string | null; label: string }>;
  findings: { id: string; ruleId: string; severity: string; status: string; message: string }[];
  evidence: { requirementId: string; label: string; sha256: string }[];
  readiness: ReconcileResult['readiness'];
  schemaVersion: 1;
}

/**
 * Build the projection the user approves. Restricted fields are never included; photos are represented by
 * their SHA-256 only. Nothing here is uploaded until the user confirms the exact list.
 */
export function buildProjection(
  job: LocalJob,
  profile: ClaimProfileVersion,
  evidence: LocalEvidence[],
  fields: LocalField[],
  result: ReconcileResult,
  submit: boolean,
): { projection: SharedProjection; omittedRestricted: string[] } {
  const restricted = new Set(profile.requirements.filter((r) => r.privacy === 'restricted').map((r) => r.key));
  const omittedRestricted: string[] = [];
  const shared: SharedProjection['fields'] = {};
  for (const f of fields) {
    if (!f.confirmedValue && !f.notApplicable) continue;
    if (restricted.has(f.key)) {
      omittedRestricted.push(f.key);
      continue;
    }
    shared[f.key.replace(/\./g, '__')] = {
      value: f.confirmedValue,
      notApplicable: f.notApplicable,
      source: f.confirmationSource,
      label: profile.requirements.find((r) => r.key === f.key)?.label ?? f.key,
    };
  }
  return {
    omittedRestricted,
    projection: {
      jobReference: job.jobReference,
      profileId: profile.id,
      revision: job.revision,
      baseRevision: job.sharedRevision ?? 0,
      snapshotHash: hashSnapshot(buildSnapshot(job, profile, evidence, fields, result)),
      status: submit ? 'submitted' : 'shared',
      fields: shared,
      findings: result.findings.slice(0, 100).map((f) => ({ id: f.id, ruleId: f.ruleId, severity: f.severity, status: f.status, message: findingMessage(f) })),
      evidence: evidence
        .filter((e) => e.status === 'active')
        .slice(0, 100)
        .map((e) => ({ requirementId: e.requirementId, label: profile.requirements.find((r) => r.id === e.requirementId)?.label ?? e.requirementId, sha256: e.sha256 })),
      readiness: result.readiness,
      schemaVersion: 1,
    },
  };
}

/** Durable outbox entry written before any network call. */
export async function queueShare(scope: string, workspaceId: string, job: LocalJob, projection: SharedProjection): Promise<void> {
  await db.transaction('rw', [db.outbox, db.jobs, db.activity], async () => {
    const pending = await db.outbox.where('jobId').equals(job.id).filter((o) => o.status === 'queued' || o.status === 'retry').toArray();
    for (const p of pending) await db.outbox.update(p.opId, { status: 'denied', lastError: 'Replaced by a newer share' });
    await db.outbox.add({
      opId: newId(),
      accountScope: scope,
      workspaceId,
      jobId: job.id,
      type: 'SHARE_JOB',
      payload: projection,
      payloadHash: sha256Hex(JSON.stringify(projection)),
      baseRevision: projection.baseRevision,
      createdAtLocal: nowIso(),
      status: 'queued',
      attempts: 0,
      lastError: null,
      nextRetryAt: null,
    });
    await db.jobs.update(job.id, { syncState: 'pending' });
    await db.activity.add({ id: newId(), accountScope: scope, jobId: job.id, type: projection.status === 'submitted' ? 'queued_for_office_review' : 'queued_share', at: nowIso(), actor: scope, detail: `Revision ${projection.revision}` });
  });
}

let draining = false;

/** Send queued shares one job at a time. Stale payloads are dropped; permission and conflict errors stop retries. */
export async function drainOutbox(scope: string): Promise<void> {
  if (draining || !navigator.onLine || !getFirebase()) return;
  draining = true;
  try {
    const ops = await db.outbox.where('accountScope').equals(scope).filter((o) => o.status === 'queued' || o.status === 'retry').sortBy('createdAtLocal');
    for (const op of ops) {
      if (op.nextRetryAt && op.nextRetryAt > nowIso()) continue;
      await sendOne(op);
    }
  } finally {
    draining = false;
  }
}

async function sendOne(op: OutboxOp): Promise<void> {
  const projection = op.payload as SharedProjection;
  const job = op.jobId ? await db.jobs.get(op.jobId) : undefined;
  if (!job || job.revision !== projection.revision) {
    await db.outbox.update(op.opId, { status: 'denied', lastError: 'The job changed after you approved sharing. Share again.' });
    if (job) await db.jobs.update(job.id, { syncState: 'failed' });
    return;
  }
  await db.outbox.update(op.opId, { status: 'sending', attempts: op.attempts + 1 });
  try {
    await setDoc(doc(fs().db, 'workspaces', op.workspaceId, 'jobs', job.id), {
      ...projection,
      sharedBy: op.accountScope,
      sharedAt: serverTimestamp(),
      review: null,
    });
    await db.transaction('rw', [db.outbox, db.jobs], async () => {
      await db.outbox.update(op.opId, { status: 'acked', lastError: null });
      await db.jobs.update(job.id, { syncState: 'synced', sharedRevision: projection.revision });
    });
  } catch (error) {
    const e = classify(error);
    if (e.code === 'offline' && op.attempts < 6) {
      const delay = Math.min(300_000, 2000 * 2 ** op.attempts) * (0.8 + Math.random() * 0.4);
      await db.outbox.update(op.opId, { status: 'retry', lastError: e.message, nextRetryAt: new Date(Date.now() + delay).toISOString() });
      await db.jobs.update(job.id, { syncState: 'pending' });
    } else {
      await db.outbox.update(op.opId, { status: e.code === 'denied' ? 'conflict' : 'denied', lastError: e.message });
      await db.jobs.update(job.id, { syncState: e.code === 'denied' ? 'conflict' : 'failed' });
    }
  }
}

export interface SharedJobDoc extends Omit<SharedProjection, 'status'> {
  id: string;
  status: 'shared' | 'submitted' | 'approved' | 'changes_requested';
  sharedBy: string;
  review: { decision: 'approved' | 'changes_requested'; comments: string; requestedFieldKeys: string[]; reviewedBy: string; revision: number; snapshotHash: string } | null;
}

export function watchSubmitted(workspaceId: string, cb: (docs: SharedJobDoc[]) => void, onError: (e: SyncError) => void): Unsubscribe {
  return onSnapshot(
    query(collection(fs().db, 'workspaces', workspaceId, 'jobs'), where('status', '==', 'submitted')),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SharedJobDoc, 'id'>) }))),
    (error) => onError(classify(error)),
  );
}

export function watchSharedJob(workspaceId: string, jobId: string, cb: (doc: SharedJobDoc | null) => void, onError: (e: SyncError) => void): Unsubscribe {
  return onSnapshot(
    doc(fs().db, 'workspaces', workspaceId, 'jobs', jobId),
    (snap) => cb(snap.exists() ? { id: snap.id, ...(snap.data() as Omit<SharedJobDoc, 'id'>) } : null),
    (error) => onError(classify(error)),
  );
}

export async function decideShared(workspaceId: string, shared: SharedJobDoc, uid: string, decision: 'approved' | 'changes_requested', comments: string, requestedFieldKeys: string[]): Promise<void> {
  try {
    await updateDoc(doc(fs().db, 'workspaces', workspaceId, 'jobs', shared.id), {
      status: decision,
      review: { decision, comments, requestedFieldKeys, reviewedBy: uid, reviewedAt: serverTimestamp(), revision: shared.revision, snapshotHash: shared.snapshotHash },
    });
  } catch (error) {
    throw classify(error);
  }
}

/** Apply an office decision to the local job only when it covers the exact local revision. */
export async function applyRemoteDecision(scope: string, shared: SharedJobDoc): Promise<'applied' | 'stale' | 'none'> {
  if (!shared.review) return 'none';
  const job = await db.jobs.get(shared.id);
  if (!job || job.accountScope !== scope) return 'none';
  const reviewId = `shared:${shared.id}:${shared.review.revision}`;
  if (await db.reviews.get(reviewId)) return 'none';
  if (shared.review.revision !== job.revision) return 'stale';
  await db.transaction('rw', [db.reviews, db.jobs, db.activity], async () => {
    await db.reviews.add({
      id: reviewId,
      accountScope: scope,
      jobId: job.id,
      snapshotRevision: shared.review!.revision,
      snapshotHash: shared.review!.snapshotHash,
      profileVersion: shared.profileId,
      actorUid: shared.review!.reviewedBy,
      mode: 'shared',
      status: shared.review!.decision,
      comments: shared.review!.comments,
      requestedFieldKeys: shared.review!.requestedFieldKeys.map((k) => k.replace(/__/g, '.')),
      createdAt: nowIso(),
      completedAt: nowIso(),
    });
    if (shared.review!.decision === 'approved') await db.jobs.update(job.id, { reviewedRevision: job.revision });
    await db.activity.add({ id: newId(), accountScope: scope, jobId: job.id, type: `office_${shared.review!.decision}`, at: nowIso(), actor: shared.review!.reviewedBy, detail: shared.review!.comments.slice(0, 200) });
  });
  return 'applied';
}

export function watchMyShared(workspaceId: string, uid: string, cb: (docs: SharedJobDoc[]) => void): Unsubscribe {
  return onSnapshot(
    query(collection(fs().db, 'workspaces', workspaceId, 'jobs'), where('sharedBy', '==', uid)),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SharedJobDoc, 'id'>) }))),
    (error) => console.warn('Shared job listener stopped', classify(error).code),
  );
}
