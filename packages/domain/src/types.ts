export const SCHEMA_VERSION = 1;

export type ComponentRole = 'base_unit' | 'failed' | 'replacement';

export type Requiredness =
  | 'issuer_required'
  | 'issuer_guidance'
  | 'product_required'
  | 'recommended'
  | 'informational';

export type RequirementKind = 'field' | 'photo' | 'document' | 'attestation' | 'informational';

export type FieldType = 'text' | 'serial' | 'model' | 'date' | 'enum' | 'longtext' | 'count';

export type PrivacyLabel = 'restricted' | 'shareable_candidate';

export const EXTRACT_KEYS = [
  'manufacturer',
  'model_number',
  'serial_number',
  'part_number',
  'invoice_number',
  'purchase_order',
  'repair_date',
  'install_date',
  'failure_date',
  'line_description',
] as const;
export type ExtractKey = (typeof EXTRACT_KEYS)[number];

export const EVIDENCE_KINDS = [
  'unit_plate',
  'compressor_plate',
  'component_photo',
  'invoice',
  'contactor_capacitor',
  'capacitor_top',
  'installation_photo',
  'other',
  'unknown',
] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const QUALITY_FLAGS = ['glare', 'blur', 'cropped', 'low_light', 'occluded', 'unknown'] as const;
export type QualityFlag = (typeof QUALITY_FLAGS)[number];

export const FIELD_STATES = ['visible', 'unreadable', 'ambiguous', 'not_visible'] as const;
export type ExtractedFieldState = (typeof FIELD_STATES)[number];

/** Restricted declarative condition. No expressions, only equality on another field's confirmed value. */
export interface Condition {
  field: string;
  equals: string;
}

export interface SourceRef {
  id: string;
  title: string;
  url: string;
  checkedAt: string;
}

export interface Requirement {
  id: string;
  key: string;
  label: string;
  kind: RequirementKind;
  requiredness: Requiredness;
  description: string;
  role?: ComponentRole;
  fieldType?: FieldType;
  extractKey?: ExtractKey;
  enumValues?: { value: string; label: string }[];
  condition?: Condition;
  sourceRefId?: string;
  maxCount?: number;
  maxBytes?: number;
  allowedMimeTypes?: string[];
  expectedKinds?: EvidenceKind[];
  privacy?: PrivacyLabel;
  /** Name used for the issuer portal attachment subset in exports. */
  portalFileName?: string;
}

export interface DeadlinePolicy {
  basisField: string;
  days: number;
  sourceRefId: string;
  note: string;
}

export interface ClaimProfileVersion {
  id: string;
  profileId: string;
  version: number;
  issuer: string;
  label: string;
  claimType: string;
  applicantRole: string;
  origin: 'builtin' | 'custom';
  sourceRefs: SourceRef[];
  requirements: Requirement[];
  deadlinePolicy?: DeadlinePolicy;
  externalReviewNotes: { id: string; text: string; sourceRefId?: string }[];
  /** Field key holding the applicant role enum, when the issuer restricts who can file. */
  applicantRoleField?: { key: string; authorizedValue: string };
  singlePartField?: string;
  publishedAt: string;
  publishedBy?: string;
  schemaVersion: number;
}

export interface EvidenceRecord {
  id: string;
  requirementId: string;
  role?: ComponentRole;
  sha256: string;
  derivativeHash?: string;
  dhash?: string;
  status: 'active' | 'superseded' | 'deleted';
  inferredKind?: EvidenceKind;
  qualityFlags?: QualityFlag[];
  linkedComponent?: ComponentRole;
  mime: string;
  bytes: number;
}

export interface Candidate {
  value: string;
  evidenceId: string;
  observationId: string;
  state: ExtractedFieldState;
}

export interface FieldRecord {
  key: string;
  confirmedValue?: string | null;
  confirmedBy?: string;
  confirmedAt?: string;
  notApplicable?: boolean;
  candidates: Candidate[];
}

export interface ResolutionRecord {
  findingId: string;
  resolutionType: 'confirmed_distinct' | 'confirmed_role' | 'acknowledged' | 'external_review_done';
  note: string;
  resolvedBy: string;
  resolvedAt: string;
}

export type Severity = 'blocking' | 'review' | 'advisory';

export type RuleId =
  | 'R01' | 'R02' | 'R03' | 'R04' | 'R05' | 'R06' | 'R07' | 'R08'
  | 'R09' | 'R10' | 'R11' | 'R12' | 'R13' | 'R14' | 'R15' | 'R16';

export type ActionKind = 'capture' | 'retake' | 'enter' | 'confirm' | 'compare' | 'review_source' | 'new_job' | 'recompute';

export interface Finding {
  id: string;
  ruleId: RuleId;
  severity: Severity;
  messageKey: string;
  args: Record<string, string>;
  requirementId?: string;
  affectedFieldKeys: string[];
  affectedEvidenceIds: string[];
  action: { kind: ActionKind; requirementId?: string; label: string };
  /** Whether a documented human resolution can clear this finding. */
  resolvable: boolean;
  status: 'open' | 'resolved';
  resolution?: ResolutionRecord;
}

export interface ReconcileInput {
  jobId: string;
  revision: number;
  profile: ClaimProfileVersion;
  evidence: EvidenceRecord[];
  fields: FieldRecord[];
  resolutions: ResolutionRecord[];
  today: string;
  reviewedRevision?: number | null;
  sharedProjection?: { omittedRestrictedKeys: string[] } | null;
}

export type Readiness = 'incomplete' | 'needs_correction' | 'ready_for_review';

export interface ReconcileResult {
  findings: Finding[];
  readiness: Readiness;
  openBlocking: number;
  openReview: number;
  advisories: number;
  revision: number;
  dueDate: string | null;
}
