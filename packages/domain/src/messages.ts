import type { Finding } from './types';

type Template = (args: Record<string, string>) => string;

const TEMPLATES: Record<string, Template> = {
  missing_evidence: (a) => `The ${a.profileName} profile still needs ${lower(a.requirement)}.`,
  missing_field: (a) => `The ${a.profileName} profile still needs ${lower(a.requirement)}.`,
  field_unconfirmed: (a) => `${a.requirement} was read but is not confirmed yet.`,
  field_unreadable: (a) => `We could not read ${lower(a.requirement)} clearly.`,
  guidance_field_missing: (a) => `${a.requirement} is listed in the issuer guidance and is still empty.`,
  attestation_missing: (a) => `Confirm before filing: ${lower(a.requirement)}.`,
  condition_unknown: (a) => `Enter ${lower(a.conditionField)} to know whether ${lower(a.requirement)} is needed.`,
  same_file: (a) => `This is the same image already used for ${lower(a.role)}.`,
  near_duplicate: (a) => `The ${lower(a.role)} and ${lower(a.otherRole)} photographs look nearly identical. Check that they show different parts.`,
  confirmed_identifier_match: () => 'The failed and replacement serial numbers match. Check the replacement rating plate.',
  candidate_identifier_match: (a) => `The failed and replacement ${a.identifier} both read ${a.value}. Check the replacement rating plate.`,
  identifier_near_match: (a) => `The failed (${a.failed}) and replacement (${a.replacement}) ${a.identifier} differ by one character. Review both.`,
  kind_mismatch: (a) => `This image looks like a ${a.inferredKind}, not ${lower(a.requirement)}.`,
  quality_problem: (a) => `The ${lower(a.requirement)} photo may be hard to read (${a.flags}). Confirm the identifiers or retake it.`,
  too_many_files: (a) => `${a.requirement} accepts ${a.maxCount} file. Keep one and remove the rest.`,
  file_too_large: (a) => `${a.requirement} is larger than the ${a.maxMb} MB upload limit.`,
  document_conflict: (a) => `The invoice and rating plate show different ${lower(a.field)} values (${a.documentValue} and ${a.confirmedValue}). Review both sources.`,
  invalid_date: (a) => `${a.field} is not a valid calendar date.`,
  future_date: (a) => `${a.field} is in the future.`,
  date_order: (a) => `${a.later} is earlier than ${lower(a.earlier)}.`,
  deadline_past: (a) => `The estimated filing date ${a.dueDate} has passed. ${a.note} Check with the issuer.`,
  deadline_near: (a) => `Estimated filing date ${a.dueDate}, ${a.days} days away. ${a.note}`,
  applicant_role: (a) => `${a.issuer} accepts this claim from: ${lower(a.applicantRole)}. Hand the packet to an authorized filer.`,
  external_review: (a) => a.text ?? '',
  single_part: (a) => `The ${a.profileName} profile allows one part per claim. Create a separate job for each part.`,
  shared_projection_incomplete: (a) => `${a.count} required restricted items are not shared with the office.`,
  stale_review: (a) => `The review covered revision ${a.reviewed}. The job is now at revision ${a.current}.`,
};

function lower(value: string | undefined): string {
  if (!value) return '';
  return value.charAt(0).toLowerCase() + value.slice(1);
}

export function findingMessage(finding: Pick<Finding, 'messageKey' | 'args'>): string {
  const template = TEMPLATES[finding.messageKey];
  return template ? template(finding.args) : finding.messageKey;
}

export const SEVERITY_LABEL = {
  blocking: 'Must fix',
  review: 'Needs review',
  advisory: 'Advisory',
} as const;
