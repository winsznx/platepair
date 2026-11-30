import { canonicalJson } from './hash';
import { EVIDENCE_KINDS, EXTRACT_KEYS, SCHEMA_VERSION, type ClaimProfileVersion, type Requirement } from './types';

const KEY_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$/;
const KINDS = new Set(['field', 'photo', 'document', 'attestation', 'informational']);
const REQUIREDNESS = new Set(['issuer_required', 'issuer_guidance', 'product_required', 'recommended', 'informational']);
const FIELD_TYPES = new Set(['text', 'serial', 'model', 'date', 'enum', 'longtext', 'count']);
const ROLES = new Set(['base_unit', 'failed', 'replacement']);
const MIME = new Set(['image/jpeg', 'image/png', 'application/pdf']);
const REQUIREMENT_KEYS = new Set([
  'id', 'key', 'label', 'kind', 'requiredness', 'description', 'role', 'fieldType', 'extractKey', 'enumValues',
  'condition', 'sourceRefId', 'maxCount', 'maxBytes', 'allowedMimeTypes', 'expectedKinds', 'privacy', 'portalFileName',
]);

export interface CustomProfileDraft {
  profileId: string;
  issuer: string;
  label: string;
  claimType: string;
  applicantRole: string;
  sourceUrl: string;
  sourceTitle: string;
  sourceCheckedAt: string;
  deadline?: { basisField: string; days: number; note: string } | null;
  notes: string[];
  requirements: Requirement[];
}

export type ValidationResult = { ok: true } | { ok: false; errors: string[] };

/** Validates a custom profile. Conditions are equality checks only; no executable expressions are accepted. */
export function validateCustomProfile(draft: CustomProfileDraft): ValidationResult {
  const errors: string[] = [];
  const text = (v: unknown, name: string, max = 160): void => {
    if (typeof v !== 'string' || v.trim() === '') errors.push(`${name} is required.`);
    else if (v.length > max) errors.push(`${name} is longer than ${max} characters.`);
  };
  text(draft.issuer, 'Issuer');
  text(draft.label, 'Profile name');
  text(draft.claimType, 'Claim type', 60);
  text(draft.applicantRole, 'Applicant role');
  text(draft.sourceTitle, 'Source title');
  if (!/^https:\/\/[^\s]+$/.test(draft.sourceUrl ?? '')) errors.push('Source URL must be an https link.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.sourceCheckedAt ?? '')) errors.push('Source checked date must be YYYY-MM-DD.');
  if (!/^[a-z0-9-]{3,60}$/.test(draft.profileId ?? '')) errors.push('Profile ID must use lowercase letters, digits and hyphens.');
  if (!Array.isArray(draft.requirements) || draft.requirements.length === 0) errors.push('Add at least one requirement.');
  if (draft.requirements.length > 80) errors.push('A profile can have at most 80 requirements.');

  const ids = new Set<string>();
  const keys = new Map<string, Requirement>();
  for (const [index, r] of (draft.requirements ?? []).entries()) {
    const where = `Requirement ${index + 1}`;
    for (const k of Object.keys(r)) if (!REQUIREMENT_KEYS.has(k)) errors.push(`${where} has an unknown property "${k}".`);
    if (!KEY_PATTERN.test(r.key ?? '')) errors.push(`${where} key "${r.key}" is not a valid field key.`);
    if (r.id !== r.key) errors.push(`${where} id must equal its key.`);
    if (ids.has(r.id)) errors.push(`${where} duplicates ID "${r.id}".`);
    ids.add(r.id);
    if (!keys.has(r.key)) keys.set(r.key, r);
    text(r.label, `${where} label`);
    if (!KINDS.has(r.kind)) errors.push(`${where} kind is not supported.`);
    if (!REQUIREDNESS.has(r.requiredness)) errors.push(`${where} requiredness is not supported.`);
    if (r.fieldType && !FIELD_TYPES.has(r.fieldType)) errors.push(`${where} field type is not supported.`);
    if (r.role && !ROLES.has(r.role)) errors.push(`${where} component role is not supported.`);
    if (r.extractKey && !(EXTRACT_KEYS as readonly string[]).includes(r.extractKey)) errors.push(`${where} extract key is not supported.`);
    if (r.allowedMimeTypes?.some((m) => !MIME.has(m))) errors.push(`${where} lists an unsupported file type.`);
    if (r.expectedKinds?.some((k) => !(EVIDENCE_KINDS as readonly string[]).includes(k))) errors.push(`${where} lists an unsupported evidence kind.`);
    if (r.fieldType === 'enum' && (!r.enumValues || r.enumValues.length === 0)) errors.push(`${where} is a choice field without options.`);
    if (r.maxCount !== undefined && (!Number.isInteger(r.maxCount) || r.maxCount < 1 || r.maxCount > 20)) errors.push(`${where} file count must be 1 to 20.`);
    if (r.condition) {
      if (typeof r.condition !== 'object' || Object.keys(r.condition).sort().join(',') !== 'equals,field') {
        errors.push(`${where} condition must be a single "field equals value" check.`);
      } else if (typeof r.condition.equals !== 'string' || typeof r.condition.field !== 'string') {
        errors.push(`${where} condition values must be text.`);
      }
    }
  }

  for (const r of draft.requirements ?? []) {
    if (!r.condition) continue;
    const target = keys.get(r.condition.field);
    if (!target) errors.push(`Condition on "${r.key}" refers to unknown field "${r.condition.field}".`);
    else if (target.condition) errors.push(`Condition on "${r.key}" depends on another conditional field. Chained conditions are not supported.`);
    if (r.condition.field === r.key) errors.push(`Condition on "${r.key}" refers to itself.`);
  }

  if (draft.deadline) {
    if (!keys.get(draft.deadline.basisField) || keys.get(draft.deadline.basisField)?.fieldType !== 'date') {
      errors.push('Deadline basis must be a date field in this profile.');
    }
    if (!Number.isInteger(draft.deadline.days) || draft.deadline.days < 1 || draft.deadline.days > 3650) {
      errors.push('Deadline days must be between 1 and 3650.');
    }
  }

  if (canonicalJson(draft).length > 128 * 1024) errors.push('Profile is larger than 128 KB.');
  return errors.length > 0 ? { ok: false, errors } : { ok: true };
}

export function publishCustomProfile(
  draft: CustomProfileDraft,
  version: number,
  publishedBy: string,
  publishedAt: string,
): ClaimProfileVersion {
  const result = validateCustomProfile(draft);
  if (!result.ok) throw new Error(result.errors.join(' '));
  return {
    id: `${draft.profileId}@${version}`,
    profileId: draft.profileId,
    version,
    issuer: draft.issuer.trim(),
    label: draft.label.trim(),
    claimType: draft.claimType.trim(),
    applicantRole: draft.applicantRole.trim(),
    origin: 'custom',
    sourceRefs: [{ id: 'C01', title: draft.sourceTitle.trim(), url: draft.sourceUrl.trim(), checkedAt: draft.sourceCheckedAt }],
    requirements: draft.requirements.map((r) => ({ ...r, sourceRefId: r.sourceRefId ? 'C01' : undefined })),
    deadlinePolicy: draft.deadline
      ? { basisField: draft.deadline.basisField, days: draft.deadline.days, note: draft.deadline.note, sourceRefId: 'C01' }
      : undefined,
    externalReviewNotes: draft.notes.filter((n) => n.trim()).map((text, i) => ({ id: `note-${i + 1}`, text: text.trim(), sourceRefId: 'C01' })),
    publishedAt,
    publishedBy,
    schemaVersion: SCHEMA_VERSION,
  };
}

export interface ProfileDiffEntry {
  key: string;
  change: 'added' | 'removed' | 'changed';
  before?: string;
  after?: string;
}

export function diffProfiles(before: ClaimProfileVersion, after: ClaimProfileVersion): ProfileDiffEntry[] {
  const a = new Map(before.requirements.map((r) => [r.key, r]));
  const b = new Map(after.requirements.map((r) => [r.key, r]));
  const out: ProfileDiffEntry[] = [];
  for (const [key, r] of a) {
    const next = b.get(key);
    if (!next) out.push({ key, change: 'removed', before: r.label });
    else if (canonicalJson(r) !== canonicalJson(next)) out.push({ key, change: 'changed', before: `${r.label} (${r.requiredness})`, after: `${next.label} (${next.requiredness})` });
  }
  for (const [key, r] of b) if (!a.has(key)) out.push({ key, change: 'added', after: r.label });
  return out;
}
