import { canonicalJson, hammingDistanceHex, sha256Hex } from './hash';
import { identifiersEqual, identifiersNear, addDays, daysBetween, isValidCalendarDate, normalizeIdentifier } from './normalize';
import { isMandatory, requirementApplies } from './profiles';
import type {
  ActionKind,
  EvidenceRecord,
  FieldRecord,
  Finding,
  ReconcileInput,
  ReconcileResult,
  Requirement,
  ResolutionRecord,
  RuleId,
  Severity,
} from './types';

const NEAR_DUPLICATE_MAX_DISTANCE = 5;
const DEADLINE_WARNING_DAYS = 7;
const QUALITY_PROBLEM_FLAGS = new Set(['glare', 'blur', 'cropped', 'low_light', 'occluded']);
const CORRECTION_RULES = new Set<RuleId>(['R03', 'R04', 'R05', 'R06', 'R07', 'R08', 'R13', 'R14']);
const SEVERITY_ORDER: Record<Severity, number> = { blocking: 0, review: 1, advisory: 2 };

interface Draft {
  ruleId: RuleId;
  severity: Severity;
  messageKey: string;
  args: Record<string, string>;
  subjects: unknown;
  requirementId?: string;
  affectedFieldKeys?: string[];
  affectedEvidenceIds?: string[];
  action: { kind: ActionKind; requirementId?: string; label: string };
  resolvable: boolean;
}

export function findingId(jobId: string, profileId: string, ruleId: RuleId, subjects: unknown): string {
  return sha256Hex(canonicalJson({ jobId, profileId, ruleId, subjects })).slice(0, 24);
}

function confirmedMap(fields: readonly FieldRecord[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const f of fields) {
    if (!f.notApplicable && typeof f.confirmedValue === 'string' && f.confirmedValue.trim() !== '') {
      map.set(f.key, f.confirmedValue);
    }
  }
  return map;
}

const DATE_ORDER: [string, string][] = [
  ['install_date', 'failure_date'],
  ['startup_date', 'failure_date'],
  ['failure_date', 'repair_date'],
  ['install_date', 'repair_date'],
];

export function reconcile(input: ReconcileInput): ReconcileResult {
  const { profile, jobId, today } = input;
  const drafts: Draft[] = [];
  const confirmed = confirmedMap(input.fields);
  const fieldsByKey = new Map(input.fields.map((f) => [f.key, f]));
  const active = input.evidence.filter((e) => e.status === 'active');
  const requirementById = new Map(profile.requirements.map((r) => [r.id, r]));
  const requirementOrder = new Map(profile.requirements.map((r, i) => [r.id, i]));
  const evidenceKindOf = (e: EvidenceRecord): Requirement['kind'] | undefined => requirementById.get(e.requirementId)?.kind;

  for (const req of profile.requirements) {
    const applies = requirementApplies(req, confirmed);
    if (applies === 'no') continue;
    if (applies === 'unknown') {
      if (isMandatory(req)) {
        drafts.push({
          ruleId: 'R12',
          severity: 'review',
          messageKey: 'condition_unknown',
          args: { requirement: req.label, conditionField: labelFor(profile.requirements, req.condition!.field) },
          subjects: { req: req.id, condition: req.condition },
          requirementId: req.condition!.field,
          affectedFieldKeys: [req.condition!.field],
          action: { kind: 'enter', requirementId: req.condition!.field, label: 'Enter details' },
          resolvable: false,
        });
      }
      continue;
    }

    const mandatory = isMandatory(req);
    if (req.kind === 'photo' || req.kind === 'document') {
      const present = active.filter((e) => e.requirementId === req.id);
      if (present.length === 0 && mandatory) {
        drafts.push({
          ruleId: 'R01',
          severity: 'blocking',
          messageKey: 'missing_evidence',
          args: { profileName: profile.label, requirement: req.label },
          subjects: { req: req.id },
          requirementId: req.id,
          action: { kind: 'capture', requirementId: req.id, label: 'Capture evidence' },
          resolvable: false,
        });
      }
      if (req.maxCount && present.length > req.maxCount) {
        drafts.push({
          ruleId: 'R13',
          severity: 'review',
          messageKey: 'too_many_files',
          args: { requirement: req.label, maxCount: String(req.maxCount) },
          subjects: { req: req.id, ids: present.map((e) => e.sha256).sort() },
          requirementId: req.id,
          affectedEvidenceIds: present.map((e) => e.id),
          action: { kind: 'review_source', requirementId: req.id, label: 'Review evidence' },
          resolvable: false,
        });
      }
      for (const e of present) {
        if (req.maxBytes && e.bytes > req.maxBytes) {
          drafts.push({
            ruleId: 'R13',
            severity: 'review',
            messageKey: 'file_too_large',
            args: { requirement: req.label, maxMb: String(Math.round(req.maxBytes / 1024 / 1024)) },
            subjects: { req: req.id, sha: e.sha256 },
            requirementId: req.id,
            affectedEvidenceIds: [e.id],
            action: { kind: 'retake', requirementId: req.id, label: 'Capture again' },
            resolvable: false,
          });
        }
      }
      continue;
    }

    if (req.kind === 'attestation') {
      if (mandatory && confirmed.get(req.key) !== 'yes') {
        drafts.push({
          ruleId: 'R10',
          severity: 'blocking',
          messageKey: 'attestation_missing',
          args: { requirement: req.label },
          subjects: { req: req.id },
          requirementId: req.id,
          affectedFieldKeys: [req.key],
          action: { kind: 'confirm', requirementId: req.id, label: 'Confirm from documents' },
          resolvable: false,
        });
      }
      continue;
    }

    if (req.kind === 'field') {
      const record = fieldsByKey.get(req.key);
      if (record?.notApplicable || confirmed.has(req.key)) continue;
      const candidates = record?.candidates ?? [];
      const readable = candidates.filter((c) => c.state === 'visible' && c.value.trim() !== '');
      if (!mandatory) {
        if (req.requiredness === 'issuer_guidance') {
          drafts.push({
            ruleId: 'R02',
            severity: 'advisory',
            messageKey: 'guidance_field_missing',
            args: { requirement: req.label, profileName: profile.label },
            subjects: { req: req.id, candidates: readable.length },
            requirementId: req.id,
            affectedFieldKeys: [req.key],
            action: { kind: 'enter', requirementId: req.id, label: 'Enter details' },
            resolvable: false,
          });
        }
        continue;
      }
      const unreadable = candidates.length > 0 && readable.length === 0;
      drafts.push({
        ruleId: 'R02',
        severity: 'blocking',
        messageKey: readable.length > 0 ? 'field_unconfirmed' : unreadable ? 'field_unreadable' : 'missing_field',
        args: { requirement: req.label, profileName: profile.label },
        subjects: { req: req.id, candidates: readable.map((c) => c.value).sort(), unreadable },
        requirementId: req.id,
        affectedFieldKeys: [req.key],
        affectedEvidenceIds: candidates.map((c) => c.evidenceId),
        action:
          readable.length > 0
            ? { kind: 'confirm', requirementId: req.id, label: 'Review extracted fields' }
            : unreadable
              ? { kind: 'retake', requirementId: req.id, label: 'Retake photo' }
              : { kind: 'enter', requirementId: req.id, label: 'Enter details' },
        resolvable: false,
      });
    }
  }

  // R03 / R05: identical or near-identical files in different evidence slots.
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!;
      const b = active[j]!;
      if (a.requirementId === b.requirementId) continue;
      const hashesA = [a.sha256, a.derivativeHash].filter(Boolean);
      const hashesB = new Set([b.sha256, b.derivativeHash].filter(Boolean));
      const [first, second] = [a, b].sort((x, y) => (requirementOrder.get(x.requirementId) ?? 0) - (requirementOrder.get(y.requirementId) ?? 0)) as [EvidenceRecord, EvidenceRecord];
      const firstReq = requirementById.get(first.requirementId);
      const secondReq = requirementById.get(second.requirementId);
      if (hashesA.some((h) => hashesB.has(h))) {
        drafts.push({
          ruleId: 'R03',
          severity: 'blocking',
          messageKey: 'same_file',
          args: { role: firstReq?.label ?? first.requirementId, otherRole: secondReq?.label ?? second.requirementId },
          subjects: { pair: [a.sha256, b.sha256].sort(), reqs: [a.requirementId, b.requirementId].sort() },
          requirementId: second.requirementId,
          affectedEvidenceIds: [first.id, second.id],
          action: { kind: 'retake', requirementId: second.requirementId, label: `Capture ${lowerFirst(secondReq?.label ?? 'evidence')} again` },
          resolvable: false,
        });
        continue;
      }
      if (a.dhash && b.dhash && a.role && b.role && a.role !== b.role) {
        const distance = hammingDistanceHex(a.dhash, b.dhash);
        if (distance !== null && distance <= NEAR_DUPLICATE_MAX_DISTANCE) {
          drafts.push({
            ruleId: 'R05',
            severity: 'review',
            messageKey: 'near_duplicate',
            args: { role: firstReq?.label ?? '', otherRole: secondReq?.label ?? '' },
            subjects: { pair: [a.sha256, b.sha256].sort() },
            requirementId: second.requirementId,
            affectedEvidenceIds: [first.id, second.id],
            action: { kind: 'compare', requirementId: second.requirementId, label: 'Compare evidence' },
            resolvable: true,
          });
        }
      }
    }
  }

  // R04 / R05: failed and replacement identifiers.
  for (const idKey of ['serial_number', 'part_number'] as const) {
    const failedKey = `failed.${idKey}`;
    const replacementKey = `replacement.${idKey}`;
    if (!requirementById.has(failedKey) || !requirementById.has(replacementKey)) continue;
    const failedConfirmed = confirmed.get(failedKey);
    const replacementConfirmed = confirmed.get(replacementKey);
    const label = idKey === 'serial_number' ? 'serial numbers' : 'part numbers';
    if (failedConfirmed && replacementConfirmed && identifiersEqual(failedConfirmed, replacementConfirmed)) {
      drafts.push({
        ruleId: 'R04',
        severity: 'blocking',
        messageKey: 'confirmed_identifier_match',
        args: { identifier: label },
        subjects: { idKey, value: normalizeIdentifier(failedConfirmed) },
        requirementId: replacementKey,
        affectedFieldKeys: [failedKey, replacementKey],
        affectedEvidenceIds: evidenceForRole(active, 'replacement').concat(evidenceForRole(active, 'failed')),
        action: { kind: 'retake', requirementId: 'replacement.plate_photo', label: 'Retake replacement plate' },
        resolvable: false,
      });
      continue;
    }
    const shaOf = (id?: string): string | null => active.find((e) => e.id === id)?.sha256 ?? null;
    const failedValues = valuesFor(fieldsByKey.get(failedKey), failedConfirmed);
    const replacementValues = valuesFor(fieldsByKey.get(replacementKey), replacementConfirmed);
    let matched = false;
    for (const f of failedValues) {
      for (const r of replacementValues) {
        if (matched) break;
        if (identifiersEqual(f.value, r.value)) {
          matched = true;
          drafts.push({
            ruleId: 'R05',
            severity: 'review',
            messageKey: 'candidate_identifier_match',
            args: { identifier: label, value: f.value },
            subjects: { idKey, value: normalizeIdentifier(f.value), kind: 'equal', ev: [shaOf(f.evidenceId), shaOf(r.evidenceId)] },
            requirementId: replacementKey,
            affectedFieldKeys: [failedKey, replacementKey],
            affectedEvidenceIds: [f.evidenceId, r.evidenceId].filter((x): x is string => Boolean(x)),
            action: { kind: 'retake', requirementId: 'replacement.plate_photo', label: 'Retake replacement plate' },
            resolvable: true,
          });
        } else if (identifiersNear(f.value, r.value)) {
          matched = true;
          drafts.push({
            ruleId: 'R05',
            severity: 'review',
            messageKey: 'identifier_near_match',
            args: { identifier: label, failed: f.value, replacement: r.value },
            subjects: { idKey, values: [normalizeIdentifier(f.value), normalizeIdentifier(r.value)], kind: 'near', ev: [shaOf(f.evidenceId), shaOf(r.evidenceId)] },
            requirementId: replacementKey,
            affectedFieldKeys: [failedKey, replacementKey],
            affectedEvidenceIds: [f.evidenceId, r.evidenceId].filter((x): x is string => Boolean(x)),
            action: { kind: 'compare', requirementId: replacementKey, label: 'Review both serial numbers' },
            resolvable: true,
          });
        }
      }
    }
  }

  // R06: model-inferred kind disagrees with the slot. R13: quality problems on required identity photos.
  for (const e of active) {
    const req = requirementById.get(e.requirementId);
    if (!req) continue;
    if (e.inferredKind && e.inferredKind !== 'unknown' && req.expectedKinds && !req.expectedKinds.includes(e.inferredKind)) {
      drafts.push({
        ruleId: 'R06',
        severity: 'review',
        messageKey: 'kind_mismatch',
        args: { requirement: req.label, inferredKind: e.inferredKind.replace(/_/g, ' ') },
        subjects: { sha: e.sha256, req: req.id, kind: e.inferredKind },
        requirementId: req.id,
        affectedEvidenceIds: [e.id],
        action: { kind: 'retake', requirementId: req.id, label: 'Confirm role or capture again' },
        resolvable: true,
      });
    }
    const problems = (e.qualityFlags ?? []).filter((f) => QUALITY_PROBLEM_FLAGS.has(f));
    if (problems.length > 0 && e.role) {
      const unconfirmedIds = profile.requirements.filter(
        (r) => r.kind === 'field' && r.role === e.role && isMandatory(r) && (r.fieldType === 'serial' || r.fieldType === 'model') && !confirmed.has(r.key),
      );
      if (unconfirmedIds.length > 0) {
        drafts.push({
          ruleId: 'R13',
          severity: 'review',
          messageKey: 'quality_problem',
          args: { requirement: req.label, flags: problems.join(', ').replace(/_/g, ' ') },
          subjects: { sha: e.sha256, problems },
          requirementId: req.id,
          affectedEvidenceIds: [e.id],
          affectedFieldKeys: unconfirmedIds.map((r) => r.key),
          action: { kind: 'retake', requirementId: req.id, label: 'Retake photo' },
          resolvable: false,
        });
      }
    }
  }

  // R07: document values conflict with the confirmed value of the field they were linked to.
  for (const record of input.fields) {
    const value = confirmed.get(record.key);
    if (!value) continue;
    const req = requirementById.get(record.key);
    for (const c of record.candidates) {
      if (c.state !== 'visible' || !c.value.trim()) continue;
      const source = active.find((e) => e.id === c.evidenceId);
      if (!source || evidenceKindOf(source) !== 'document') continue;
      if (!identifiersEqual(c.value, value)) {
        drafts.push({
          ruleId: 'R07',
          severity: req && req.requiredness === 'issuer_required' ? 'blocking' : 'review',
          messageKey: 'document_conflict',
          args: { field: req?.label ?? record.key, documentValue: c.value, confirmedValue: value },
          subjects: { key: record.key, doc: normalizeIdentifier(c.value), confirmed: normalizeIdentifier(value), sha: source.sha256 },
          requirementId: record.key,
          affectedFieldKeys: [record.key],
          affectedEvidenceIds: [source.id],
          action: { kind: 'compare', requirementId: record.key, label: 'Compare evidence' },
          resolvable: true,
        });
      }
    }
  }

  // R08: dates.
  const dateReqs = profile.requirements.filter((r) => r.kind === 'field' && r.fieldType === 'date');
  const validDates = new Map<string, string>();
  for (const r of dateReqs) {
    const v = confirmed.get(r.key);
    if (!v) continue;
    if (!isValidCalendarDate(v)) {
      drafts.push(dateFinding('invalid_date', r.key, { field: r.label, value: v }, { key: r.key, v }));
      continue;
    }
    if (v > today) {
      drafts.push(dateFinding('future_date', r.key, { field: r.label, value: v }, { key: r.key, v, today }));
      continue;
    }
    validDates.set(r.key, v);
  }
  for (const [earlier, later] of DATE_ORDER) {
    const a = validDates.get(earlier);
    const b = validDates.get(later);
    if (a && b && a > b) {
      drafts.push(
        dateFinding(
          'date_order',
          later,
          { earlier: labelFor(profile.requirements, earlier), later: labelFor(profile.requirements, later) },
          { earlier, later, a, b },
          [earlier, later],
        ),
      );
    }
  }

  // R09: filing window advisory.
  let dueDate: string | null = null;
  if (profile.deadlinePolicy) {
    const basis = validDates.get(profile.deadlinePolicy.basisField);
    if (basis) {
      dueDate = addDays(basis, profile.deadlinePolicy.days);
      const remaining = daysBetween(today, dueDate);
      if (remaining < 0 || remaining <= DEADLINE_WARNING_DAYS) {
        drafts.push({
          ruleId: 'R09',
          severity: 'advisory',
          messageKey: remaining < 0 ? 'deadline_past' : 'deadline_near',
          args: { dueDate, days: String(Math.abs(remaining)), note: profile.deadlinePolicy.note },
          subjects: { dueDate, past: remaining < 0 },
          affectedFieldKeys: [profile.deadlinePolicy.basisField],
          action: { kind: 'review_source', label: 'Check issuer instructions' },
          resolvable: false,
        });
      }
    }
  }

  // R11: applicant role.
  if (profile.applicantRoleField) {
    const role = confirmed.get(profile.applicantRoleField.key);
    if (role && role !== profile.applicantRoleField.authorizedValue) {
      drafts.push({
        ruleId: 'R11',
        severity: 'review',
        messageKey: 'applicant_role',
        args: { issuer: profile.issuer, applicantRole: profile.applicantRole },
        subjects: { role },
        requirementId: profile.applicantRoleField.key,
        affectedFieldKeys: [profile.applicantRoleField.key],
        action: { kind: 'review_source', requirementId: profile.applicantRoleField.key, label: 'Review applicant role' },
        resolvable: true,
      });
    }
  }

  // R12: external review notes.
  for (const note of profile.externalReviewNotes) {
    drafts.push({
      ruleId: 'R12',
      severity: 'review',
      messageKey: 'external_review',
      args: { text: note.text },
      subjects: { note: note.id },
      action: { kind: 'review_source', label: 'Review source' },
      resolvable: true,
    });
  }

  // R14: single-part profiles.
  if (profile.singlePartField) {
    const count = confirmed.get(profile.singlePartField);
    if (count !== undefined && Number(count) !== 1) {
      drafts.push({
        ruleId: 'R14',
        severity: 'blocking',
        messageKey: 'single_part',
        args: { profileName: profile.label, count },
        subjects: { count },
        requirementId: profile.singlePartField,
        affectedFieldKeys: [profile.singlePartField],
        action: { kind: 'new_job', label: 'Create a separate job for each part' },
        resolvable: false,
      });
    }
  }

  // R15: shared projection without required restricted fields.
  if (input.sharedProjection) {
    const omitted = input.sharedProjection.omittedRestrictedKeys.filter((k) => {
      const r = requirementById.get(k);
      return r && isMandatory(r);
    });
    if (omitted.length > 0) {
      drafts.push({
        ruleId: 'R15',
        severity: 'review',
        messageKey: 'shared_projection_incomplete',
        args: { count: String(omitted.length) },
        subjects: { omitted: [...omitted].sort() },
        affectedFieldKeys: omitted,
        action: { kind: 'review_source', label: 'Review shared items' },
        resolvable: true,
      });
    }
  }

  // R16: review made against an older revision.
  if (input.reviewedRevision != null && input.reviewedRevision !== input.revision) {
    drafts.push({
      ruleId: 'R16',
      severity: 'blocking',
      messageKey: 'stale_review',
      args: { reviewed: String(input.reviewedRevision), current: String(input.revision) },
      subjects: { reviewed: input.reviewedRevision, current: input.revision },
      action: { kind: 'recompute', label: 'Review the latest revision' },
      resolvable: false,
    });
  }

  const resolutions = new Map<string, ResolutionRecord>(input.resolutions.map((r) => [r.findingId, r]));
  const seen = new Set<string>();
  const findings: Finding[] = [];
  for (const d of drafts) {
    const id = findingId(jobId, profile.id, d.ruleId, d.subjects);
    if (seen.has(id)) continue;
    seen.add(id);
    const resolution = d.resolvable ? resolutions.get(id) : undefined;
    findings.push({
      id,
      ruleId: d.ruleId,
      severity: d.severity,
      messageKey: d.messageKey,
      args: d.args,
      requirementId: d.requirementId,
      affectedFieldKeys: d.affectedFieldKeys ?? [],
      affectedEvidenceIds: d.affectedEvidenceIds ?? [],
      action: d.action,
      resolvable: d.resolvable,
      status: resolution ? 'resolved' : 'open',
      resolution,
    });
  }

  findings.sort((a, b) => {
    const s = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (s !== 0) return s;
    const ra = a.requirementId !== undefined ? (requirementOrder.get(a.requirementId) ?? 999) : 999;
    const rb = b.requirementId !== undefined ? (requirementOrder.get(b.requirementId) ?? 999) : 999;
    if (ra !== rb) return ra - rb;
    return a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : a.id < b.id ? -1 : 1;
  });

  const open = findings.filter((f) => f.status === 'open' && f.ruleId !== 'R16');
  const openBlocking = open.filter((f) => f.severity === 'blocking').length;
  const openReview = open.filter((f) => f.severity === 'review').length;
  const needsCorrection = open.some((f) => f.severity !== 'advisory' && CORRECTION_RULES.has(f.ruleId));
  const readiness = needsCorrection
    ? 'needs_correction'
    : openBlocking + openReview > 0
      ? 'incomplete'
      : 'ready_for_review';

  return {
    findings,
    readiness,
    openBlocking,
    openReview,
    advisories: findings.filter((f) => f.severity === 'advisory').length,
    revision: input.revision,
    dueDate,
  };
}

function dateFinding(
  messageKey: string,
  key: string,
  args: Record<string, string>,
  subjects: unknown,
  keys: string[] = [key],
): Draft {
  return {
    ruleId: 'R08',
    severity: 'blocking',
    messageKey,
    args,
    subjects,
    requirementId: key,
    affectedFieldKeys: keys,
    action: { kind: 'enter', requirementId: key, label: 'Correct the date' },
    resolvable: false,
  };
}

function lowerFirst(value: string): string {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function labelFor(requirements: readonly Requirement[], key: string): string {
  return requirements.find((r) => r.key === key)?.label ?? key;
}

function evidenceForRole(active: readonly EvidenceRecord[], role: string): string[] {
  return active.filter((e) => e.role === role).map((e) => e.id);
}

function valuesFor(record: FieldRecord | undefined, confirmedValue: string | undefined): { value: string; evidenceId?: string }[] {
  if (confirmedValue) return [{ value: confirmedValue }];
  return (record?.candidates ?? [])
    .filter((c) => c.state === 'visible' && c.value.trim() !== '')
    .map((c) => ({ value: c.value, evidenceId: c.evidenceId }));
}
