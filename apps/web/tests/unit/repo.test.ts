import { beforeEach, describe, expect, it } from 'vitest';
import { FERGUSON_COMPRESSOR } from '@platepair/domain';
import { db } from '../../src/storage/db';
import {
  addEvidence,
  confirmField,
  createJob,
  deleteEvidence,
  hasConsent,
  recordObservation,
  setConsent,
  StaleUpdateError,
  targetFields,
} from '../../src/storage/repo';

const scope = 'user-a';
const failedReq = FERGUSON_COMPRESSOR.requirements.find((r) => r.id === 'failed.plate_photo')!;

async function newJob() {
  return createJob({ scope, uid: scope, profileId: FERGUSON_COMPRESSOR.id, jobReference: 'WO-1', unitContext: '', workspaceId: 'w1' });
}

async function add(jobId: string, hash = 'a'.repeat(64), replacesEvidenceId?: string) {
  return addEvidence({
    scope,
    uid: scope,
    jobId,
    requirement: failedReq,
    original: new Blob(['orig']),
    originalMime: 'image/jpeg',
    fileName: 'plate.jpg',
    derivative: { blob: new Blob(['deriv']), width: 10, height: 10, dhash: '' },
    sha256: hash,
    derivativeHash: `d${hash.slice(1)}`,
    replacesEvidenceId,
  });
}

const extraction = { kind: 'compressor_plate' as const, fields: [{ key: 'serial_number' as const, raw: '0017A12', state: 'visible' as const, visibleText: null }], qualityFlags: [], notes: [] };

describe('local repository', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });

  it('persists evidence with both blobs and bumps the revision', async () => {
    const job = await newJob();
    const ev = await add(job.id);
    expect(await db.blobs.get(`${ev.id}:original`)).toBeDefined();
    expect(await db.blobs.get(`${ev.id}:derivative`)).toBeDefined();
    expect((await db.jobs.get(job.id))!.revision).toBe(2);
    expect(ev.privacyLabel).toBe('restricted');
  });

  it('maps extracted values to fields of the evidence role only', () => {
    const keys = targetFields(FERGUSON_COMPRESSOR, { role: 'failed' }, 'serial_number').map((r) => r.key);
    expect(keys).toEqual(['failed.serial_number']);
    expect(targetFields(FERGUSON_COMPRESSOR, { role: undefined }, 'invoice_number').map((r) => r.key)).toEqual(['invoice_number']);
  });

  it('stores candidates without confirming them', async () => {
    const job = await newJob();
    const ev = await add(job.id);
    await recordObservation({ scope, evidenceId: ev.id, expectedHash: ev.derivativeHash, profile: FERGUSON_COMPRESSOR, extraction, status: 'valid', source: 'ON_DEVICE', requestId: 'r', promptVersion: 'v1' });
    const field = await db.fields.get(`${job.id}:failed.serial_number`);
    expect(field!.candidates[0]!.value).toBe('0017A12');
    expect(field!.confirmedValue).toBeNull();
  });

  it('rejects a late result for evidence that was retaken', async () => {
    const job = await newJob();
    const first = await add(job.id);
    await add(job.id, 'b'.repeat(64), first.id);
    await expect(
      recordObservation({ scope, evidenceId: first.id, expectedHash: first.derivativeHash, profile: FERGUSON_COMPRESSOR, extraction, status: 'valid', source: 'ON_DEVICE', requestId: 'r', promptVersion: 'v1' }),
    ).rejects.toBeInstanceOf(StaleUpdateError);
    expect((await db.evidence.get(first.id))!.status).toBe('superseded');
  });

  it('removes candidates and blobs when evidence is deleted', async () => {
    const job = await newJob();
    const ev = await add(job.id);
    await recordObservation({ scope, evidenceId: ev.id, expectedHash: ev.derivativeHash, profile: FERGUSON_COMPRESSOR, extraction, status: 'valid', source: 'ON_DEVICE', requestId: 'r', promptVersion: 'v1' });
    await deleteEvidence(ev.id, scope);
    expect((await db.fields.get(`${job.id}:failed.serial_number`))!.candidates).toHaveLength(0);
    expect(await db.blobs.where('evidenceId').equals(ev.id).count()).toBe(0);
  });

  it('binds cloud consent to the exact derivative and lets revocation win', async () => {
    const job = await newJob();
    const ev = await add(job.id);
    expect(await hasConsent(ev, 'cloud_inference')).toBe(false);
    await setConsent(ev, 'cloud_inference', 'allow', scope);
    expect(await hasConsent(ev, 'cloud_inference')).toBe(true);
    expect(await hasConsent(ev, 'workspace_share')).toBe(false);
    expect(await hasConsent({ ...ev, derivativeHash: 'other' }, 'cloud_inference')).toBe(false);
    await new Promise((r) => setTimeout(r, 5));
    await setConsent(ev, 'cloud_inference', 'revoke', scope);
    expect(await hasConsent(ev, 'cloud_inference')).toBe(false);
  });

  it('supersedes a reviewed packet when a field changes', async () => {
    const job = await newJob();
    await db.packets.add({ id: 'p1', accountScope: scope, jobId: job.id, jobRevision: 1, snapshotHash: 'x', profileVersion: 'v', reviewId: null, status: 'reviewed', generatedAt: '', manifestHash: '', externalFilingRef: null });
    await confirmField(scope, job.id, 'repair_date', '2026-11-20', scope, 'manual');
    expect((await db.packets.get('p1'))!.status).toBe('superseded');
    const field = await db.fields.get(`${job.id}:repair_date`);
    expect(field!.confirmationSource).toBe('manual');
    expect(field!.confirmedBy).toBe(scope);
  });

  it('strips control characters from confirmed values', async () => {
    const job = await newJob();
    await confirmField(scope, job.id, 'invoice_number', ' INV\u0007-1 ', scope, 'manual');
    expect((await db.fields.get(`${job.id}:invoice_number`))!.confirmedValue).toBe('INV-1');
  });
});
