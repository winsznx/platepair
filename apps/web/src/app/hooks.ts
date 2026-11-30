import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { reconcile, type ClaimProfileVersion, type FieldRecord, type ReconcileResult } from '@platepair/domain';
import { checkLocalReadiness, type LocalReadiness } from '../inference/readiness';
import { db, todayLocal, type LocalEvidence, type LocalField, type LocalJob } from '../storage/db';
import { resolveProfile } from '../storage/repo';

function subscribeOnline(cb: () => void): () => void {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

export function useLocalReadiness(): { readiness: LocalReadiness | null; refresh: () => void } {
  const [readiness, setReadiness] = useState<LocalReadiness | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    checkLocalReadiness().then((r) => active && setReadiness(r)).catch(() => active && setReadiness('unknown'));
    return () => {
      active = false;
    };
  }, [tick]);
  return { readiness, refresh: () => setTick((t) => t + 1) };
}

export interface JobBundle {
  job: LocalJob;
  profile: ClaimProfileVersion;
  evidence: LocalEvidence[];
  fields: LocalField[];
  result: ReconcileResult;
}

export function toFieldRecords(fields: LocalField[]): FieldRecord[] {
  return fields.map((f) => ({
    key: f.key,
    confirmedValue: f.confirmedValue,
    notApplicable: f.notApplicable,
    candidates: f.candidates,
  }));
}

/** Live job state from the local database with findings recomputed from the current records. */
export function useJobBundle(scope: string | undefined, jobId: string | undefined): JobBundle | null | undefined {
  const data = useLiveQuery(async () => {
    if (!scope || !jobId) return null;
    const job = await db.jobs.get(jobId);
    if (!job || job.accountScope !== scope) return null;
    const [profile, evidence, fields, resolutions] = await Promise.all([
      resolveProfile(scope, job.profileId),
      db.evidence.where('jobId').equals(jobId).toArray(),
      db.fields.where('jobId').equals(jobId).toArray(),
      db.resolutions.where('jobId').equals(jobId).toArray(),
    ]);
    if (!profile) return null;
    return { job, profile, evidence, fields, resolutions };
  }, [scope, jobId]);

  return useMemo(() => {
    if (data === undefined) return undefined;
    if (data === null) return null;
    const result = reconcile({
      jobId: data.job.id,
      revision: data.job.revision,
      reviewedRevision: data.job.reviewedRevision,
      profile: data.profile,
      evidence: data.evidence
        .filter((e) => e.status !== 'deleted')
        .map((e) => ({
          id: e.id,
          requirementId: e.requirementId,
          role: e.role,
          sha256: e.sha256,
          derivativeHash: e.derivativeHash,
          dhash: e.dhash,
          status: e.status,
          inferredKind: e.inferredKind,
          qualityFlags: e.qualityFlags,
          linkedComponent: e.linkedComponent,
          mime: e.originalMime,
          bytes: e.bytes,
        })),
      fields: toFieldRecords(data.fields),
      resolutions: data.resolutions,
      today: todayLocal(),
    });
    return { job: data.job, profile: data.profile, evidence: data.evidence, fields: data.fields, result };
  }, [data]);
}

export type DisplayStage = 'Draft' | 'Collecting' | 'Needs correction' | 'Ready for review' | 'In review' | 'Reviewed' | 'Archived';

export function displayStage(job: LocalJob, result: ReconcileResult, evidenceCount: number, inReview: boolean): DisplayStage {
  if (job.archivedAt) return 'Archived';
  if (job.reviewedRevision === job.revision) return 'Reviewed';
  if (inReview) return 'In review';
  if (evidenceCount === 0 && result.findings.every((f) => f.ruleId !== 'R08')) return 'Draft';
  if (result.readiness === 'needs_correction') return 'Needs correction';
  if (result.readiness === 'ready_for_review') return 'Ready for review';
  return 'Collecting';
}

export function useObjectUrl(blob: Blob | undefined | null): string | null {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  return url;
}
