import Dexie, { type EntityTable } from 'dexie';
import type {
  Candidate,
  ClaimProfileVersion,
  ComponentRole,
  EvidenceKind,
  ExtractedField,
  PrivacyLabel,
  QualityFlag,
  ResolutionRecord,
} from '@platepair/domain';

export type JobStage =
  | 'draft'
  | 'collecting'
  | 'needs_correction'
  | 'ready_for_review'
  | 'in_review'
  | 'reviewed'
  | 'archived';

export type SyncState = 'local_only' | 'pending' | 'uploading' | 'synced' | 'conflict' | 'failed';

export interface LocalJob {
  id: string;
  accountScope: string;
  workspaceId: string | null;
  ownerUid: string;
  jobReference: string;
  profileId: string;
  claimType: string;
  unitContext: string;
  assignedTechnicianUid: string | null;
  assignedReviewerUid: string | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
  stage: JobStage;
  reviewedRevision: number | null;
  archivedAt: string | null;
  isDemo: boolean;
  syncState: SyncState;
  sharedRevision: number | null;
  schemaVersion: number;
}

export type ReadState = 'persisted' | 'queued_for_read' | 'reading' | 'candidate_ready' | 'manual_needed' | 'read_failed' | 'canceled';

export interface LocalEvidence {
  id: string;
  accountScope: string;
  jobId: string;
  requirementId: string;
  role?: ComponentRole;
  linkedComponent?: ComponentRole;
  fileName: string;
  originalMime: string;
  derivedMime: string;
  bytes: number;
  derivedBytes: number;
  sha256: string;
  derivativeHash: string;
  dhash?: string;
  width: number;
  height: number;
  pageIndex?: number;
  parentEvidenceId?: string;
  capturedAt: string;
  addedBy: string;
  privacyLabel: PrivacyLabel;
  status: 'active' | 'superseded' | 'deleted';
  readState: ReadState;
  inferredKind?: EvidenceKind;
  qualityFlags?: QualityFlag[];
  licenseSource?: string;
  revision: number;
  metadataStripped: boolean;
  shareAssetId?: string;
  createdAt: string;
}

export interface StoredBlob {
  key: string;
  accountScope: string;
  evidenceId: string;
  blob: Blob;
}

export interface LocalField {
  id: string;
  accountScope: string;
  jobId: string;
  key: string;
  confirmedValue: string | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  confirmationSource: 'candidate' | 'manual' | null;
  confirmationNote: string | null;
  notApplicable: boolean;
  candidates: Candidate[];
  revision: number;
}

export type InferenceSourceLabel = 'ON_DEVICE' | 'IN_CLOUD' | 'UNKNOWN' | 'MANUAL';

export interface LocalObservation {
  id: string;
  accountScope: string;
  jobId: string;
  evidenceId: string;
  inputHash: string;
  requestId: string;
  promptVersion: string;
  inferredKind: EvidenceKind;
  extractedFields: ExtractedField[];
  qualityFlags: QualityFlag[];
  notes: string[];
  createdAt: string;
  status: 'valid' | 'partial' | 'invalid';
  source: InferenceSourceLabel;
}

export type RequestedMode = 'only_on_device' | 'prefer_on_device' | 'only_in_cloud' | 'prefer_in_cloud';

export interface InferenceRun {
  requestId: string;
  accountScope: string;
  jobId: string;
  evidenceId: string;
  contentHash: string;
  platform: 'web';
  appVersion: string;
  sdkVersion: string;
  requestedMode: RequestedMode;
  source: InferenceSourceLabel | null;
  modelIdentifier: string | null;
  startedAt: string;
  completedMs: number | null;
  outcome: 'success' | 'invalid_output' | 'error' | 'canceled' | 'timeout' | 'stale';
  errorCode: string | null;
  inputBytes: number;
  promptVersion: string;
  retryOf: string | null;
  consentId: string | null;
  online: boolean;
}

export interface LocalConsent {
  id: string;
  accountScope: string;
  jobId: string;
  evidenceId: string;
  contentHash: string;
  kind: 'cloud_inference' | 'workspace_share';
  decision: 'allow' | 'revoke';
  actorUid: string;
  at: string;
  policyVersion: number;
}

export interface LocalResolution extends ResolutionRecord {
  id: string;
  accountScope: string;
  jobId: string;
}

export interface LocalReview {
  id: string;
  accountScope: string;
  jobId: string;
  snapshotRevision: number;
  snapshotHash: string;
  profileVersion: string;
  actorUid: string;
  mode: 'local' | 'shared';
  status: 'submitted' | 'changes_requested' | 'approved' | 'superseded';
  comments: string;
  requestedFieldKeys: string[];
  createdAt: string;
  completedAt: string | null;
}

export interface LocalPacket {
  id: string;
  accountScope: string;
  jobId: string;
  jobRevision: number;
  snapshotHash: string;
  profileVersion: string;
  reviewId: string | null;
  status: 'draft' | 'reviewed' | 'superseded';
  generatedAt: string;
  manifestHash: string;
  externalFilingRef: string | null;
}

export interface LocalActivity {
  id: string;
  accountScope: string;
  jobId: string;
  type: string;
  at: string;
  actor: string;
  detail: string;
}

export interface OutboxOp {
  opId: string;
  accountScope: string;
  workspaceId: string;
  jobId: string | null;
  type: string;
  payload: unknown;
  payloadHash: string;
  baseRevision: number | null;
  createdAtLocal: string;
  status: 'queued' | 'sending' | 'acked' | 'conflict' | 'retry' | 'denied';
  attempts: number;
  lastError: string | null;
  nextRetryAt: string | null;
}

export interface LocalCustomProfile {
  id: string;
  accountScope: string;
  workspaceId: string | null;
  profile: ClaimProfileVersion;
}

export interface Setting {
  key: string;
  value: unknown;
}

export class PlatePairDb extends Dexie {
  jobs!: EntityTable<LocalJob, 'id'>;
  evidence!: EntityTable<LocalEvidence, 'id'>;
  blobs!: EntityTable<StoredBlob, 'key'>;
  fields!: EntityTable<LocalField, 'id'>;
  observations!: EntityTable<LocalObservation, 'id'>;
  runs!: EntityTable<InferenceRun, 'requestId'>;
  consents!: EntityTable<LocalConsent, 'id'>;
  resolutions!: EntityTable<LocalResolution, 'id'>;
  reviews!: EntityTable<LocalReview, 'id'>;
  packets!: EntityTable<LocalPacket, 'id'>;
  activity!: EntityTable<LocalActivity, 'id'>;
  outbox!: EntityTable<OutboxOp, 'opId'>;
  customProfiles!: EntityTable<LocalCustomProfile, 'id'>;
  settings!: EntityTable<Setting, 'key'>;

  constructor(name = 'platepair') {
    super(name);
    this.version(1).stores({
      jobs: 'id, accountScope, [accountScope+updatedAt], workspaceId, stage',
      evidence: 'id, accountScope, jobId, [jobId+status], sha256',
      blobs: 'key, accountScope, evidenceId',
      fields: 'id, accountScope, jobId, [jobId+key]',
      observations: 'id, accountScope, jobId, evidenceId',
      runs: 'requestId, accountScope, jobId, evidenceId, startedAt',
      consents: 'id, accountScope, jobId, evidenceId, [evidenceId+kind]',
      resolutions: 'id, accountScope, jobId',
      reviews: 'id, accountScope, jobId',
      packets: 'id, accountScope, jobId',
      activity: 'id, accountScope, jobId, at',
      outbox: 'opId, accountScope, jobId, status, createdAtLocal',
      customProfiles: 'id, accountScope, workspaceId',
      settings: 'key',
    });
  }
}

export const db = new PlatePairDb();

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
