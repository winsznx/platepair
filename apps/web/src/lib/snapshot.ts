import { snapshotHash, type ClaimProfileVersion, type ReconcileResult } from '@platepair/domain';
import type { LocalEvidence, LocalField, LocalJob } from '../storage/db';

export interface JobSnapshot {
  schemaVersion: 1;
  jobId: string;
  jobReference: string;
  profileVersion: string;
  jobRevision: number;
  fields: { key: string; value: string | null; notApplicable: boolean; source: string | null; confirmedAt: string | null }[];
  evidence: { id: string; requirementId: string; sha256: string; derivativeHash: string; status: string }[];
  findings: { id: string; ruleId: string; status: string }[];
}

/** Canonical content snapshot used for review binding and packet hashing. Excludes timestamps that change on read. */
export function buildSnapshot(job: LocalJob, profile: ClaimProfileVersion, evidence: LocalEvidence[], fields: LocalField[], result: ReconcileResult): JobSnapshot {
  return {
    schemaVersion: 1,
    jobId: job.id,
    jobReference: job.jobReference,
    profileVersion: profile.id,
    jobRevision: job.revision,
    fields: fields
      .filter((f) => f.confirmedValue !== null || f.notApplicable)
      .map((f) => ({ key: f.key, value: f.confirmedValue, notApplicable: f.notApplicable, source: f.confirmationSource, confirmedAt: f.confirmedAt }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    evidence: evidence
      .filter((e) => e.status === 'active')
      .map((e) => ({ id: e.id, requirementId: e.requirementId, sha256: e.sha256, derivativeHash: e.derivativeHash, status: e.status }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    findings: result.findings.map((f) => ({ id: f.id, ruleId: f.ruleId, status: f.status })).sort((a, b) => a.id.localeCompare(b.id)),
  };
}

export function hashSnapshot(snapshot: JobSnapshot): string {
  return snapshotHash(snapshot);
}
