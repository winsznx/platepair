import { SCHEMA_VERSION, type ClaimProfileVersion, type Requirement } from './types';

const CHECKED = '2026-11-30';
const IMAGE_MIME = ['image/jpeg', 'image/png'];
const DOC_MIME = ['image/jpeg', 'image/png', 'application/pdf'];

function field(
  key: string,
  label: string,
  requiredness: Requirement['requiredness'],
  extra: Partial<Requirement> = {},
): Requirement {
  return {
    id: key,
    key,
    label,
    kind: 'field',
    requiredness,
    fieldType: 'text',
    description: '',
    ...extra,
  };
}

function photo(
  key: string,
  label: string,
  requiredness: Requirement['requiredness'],
  extra: Partial<Requirement> = {},
): Requirement {
  return {
    id: key,
    key,
    label,
    kind: 'photo',
    requiredness,
    maxCount: 1,
    allowedMimeTypes: IMAGE_MIME,
    description: 'Photograph the entire rating plate. Keep the model and serial number in focus.',
    ...extra,
  };
}

export const FERGUSON_COMPRESSOR: ClaimProfileVersion = {
  id: 'ferguson-hvac-compressor@1',
  profileId: 'ferguson-hvac-compressor',
  version: 1,
  issuer: 'Ferguson',
  label: 'Ferguson HVAC compressor replacement',
  claimType: 'compressor_replacement',
  applicantRole: 'Contractor purchasing the replacement part through Ferguson',
  origin: 'builtin',
  sourceRefs: [
    {
      id: 'S01',
      title: 'Ferguson HVAC warranty information',
      url: 'https://www.ferguson.com/content/customer-support/warranty-information/hvac-warranty/',
      checkedAt: CHECKED,
    },
  ],
  deadlinePolicy: {
    basisField: 'repair_date',
    days: 30,
    sourceRefId: 'S01',
    note: 'Published guidance asks for claims within 30 days of the repair date.',
  },
  externalReviewNotes: [
    {
      id: 'ferguson-form-fields',
      text: 'Field requiredness was taken from the public guidance page. Confirm mandatory fields, failure codes and the 7 MB total upload limit in the Ferguson claim form before filing.',
      sourceRefId: 'S01',
    },
  ],
  requirements: [
    field('claim_variant', 'Claim variant', 'product_required', {
      fieldType: 'enum',
      enumValues: [
        { value: 'compressor', label: 'Compressor replacement' },
        { value: 'unit', label: 'Full unit exchange' },
      ],
      description: 'Full unit exchanges need prior authorization from Ferguson.',
    }),
    photo('failed.plate_photo', 'Failed compressor rating plate', 'issuer_required', {
      role: 'failed',
      sourceRefId: 'S01',
      expectedKinds: ['compressor_plate', 'unit_plate'],
      portalFileName: '01-failed-compressor-plate',
    }),
    photo('replacement.plate_photo', 'Replacement compressor rating plate', 'issuer_required', {
      role: 'replacement',
      sourceRefId: 'S01',
      expectedKinds: ['compressor_plate', 'unit_plate'],
      portalFileName: '02-replacement-compressor-plate',
    }),
    photo('base_unit.plate_photo', 'Equipment rating plate', 'recommended', {
      role: 'base_unit',
      expectedKinds: ['unit_plate'],
      description: 'PlatePair recommendation: a photo of the base unit plate backs up the unit serial number.',
    }),
    {
      id: 'invoice_document',
      key: 'invoice_document',
      label: 'Ferguson invoice for the replacement part',
      kind: 'document',
      requiredness: 'issuer_required',
      maxCount: 3,
      allowedMimeTypes: DOC_MIME,
      expectedKinds: ['invoice'],
      sourceRefId: 'S01',
      description: 'A Ferguson invoice is required for all claims.',
      portalFileName: '03-ferguson-invoice',
    },
    field('base_unit.model_number', 'Unit model number', 'issuer_guidance', { role: 'base_unit', fieldType: 'model', extractKey: 'model_number', sourceRefId: 'S01' }),
    field('base_unit.serial_number', 'Unit serial number', 'issuer_required', { role: 'base_unit', fieldType: 'serial', extractKey: 'serial_number', sourceRefId: 'S01', description: 'A valid serial number must be included.' }),
    field('failed.model_number', 'Failed compressor model number', 'product_required', { role: 'failed', fieldType: 'model', extractKey: 'model_number' }),
    field('failed.serial_number', 'Failed compressor serial number', 'issuer_required', { role: 'failed', fieldType: 'serial', extractKey: 'serial_number', sourceRefId: 'S01' }),
    field('replacement.model_number', 'Replacement compressor model number', 'product_required', { role: 'replacement', fieldType: 'model', extractKey: 'model_number' }),
    field('replacement.serial_number', 'Replacement compressor serial number', 'issuer_required', { role: 'replacement', fieldType: 'serial', extractKey: 'serial_number', sourceRefId: 'S01' }),
    field('invoice_number', 'Ferguson invoice number of replacement part', 'issuer_required', { extractKey: 'invoice_number', sourceRefId: 'S01' }),
    field('install_date', 'Install date', 'issuer_guidance', { fieldType: 'date', extractKey: 'install_date', sourceRefId: 'S01' }),
    field('failure_date', 'Failure date', 'issuer_guidance', { fieldType: 'date', extractKey: 'failure_date', sourceRefId: 'S01' }),
    field('repair_date', 'Repair date', 'issuer_required', { fieldType: 'date', extractKey: 'repair_date', sourceRefId: 'S01' }),
    field('homeowner_name', 'Homeowner name', 'issuer_required', { privacy: 'restricted', sourceRefId: 'S01', description: 'Restricted by default. Kept on this device unless you share it.' }),
    field('homeowner_address', 'Homeowner address', 'issuer_required', { privacy: 'restricted', fieldType: 'longtext', sourceRefId: 'S01', description: 'Restricted by default. Kept on this device unless you share it.' }),
    field('authorization_reference', 'Authorization or case number', 'issuer_required', {
      condition: { field: 'claim_variant', equals: 'unit' },
      sourceRefId: 'S01',
      description: 'Prior authorization is required for all unit exchanges.',
    }),
    field('service_notes', 'Explanation of service performed', 'recommended', { fieldType: 'longtext' }),
    {
      id: 'attest.repair_completed',
      key: 'attest.repair_completed',
      label: 'The repair is complete',
      kind: 'attestation',
      requiredness: 'issuer_required',
      sourceRefId: 'S01',
      description: 'The repair must be completed before submitting the claim.',
    },
    {
      id: 'attest.purchased_through_ferguson',
      key: 'attest.purchased_through_ferguson',
      label: 'The replacement part was purchased through Ferguson',
      kind: 'attestation',
      requiredness: 'issuer_required',
      sourceRefId: 'S01',
      description: 'Confirm from the invoice, not from memory.',
    },
    {
      id: 'attest.prior_authorization',
      key: 'attest.prior_authorization',
      label: 'Ferguson authorized this unit exchange before it was performed',
      kind: 'attestation',
      requiredness: 'issuer_required',
      condition: { field: 'claim_variant', equals: 'unit' },
      sourceRefId: 'S01',
      description: 'Without valid authorization no unit exchange claim will be filed.',
    },
  ],
  publishedAt: `${CHECKED}T00:00:00.000Z`,
  schemaVersion: SCHEMA_VERSION,
};

const RETURN_REASONS = ['Will Not Start', 'Will Not Pump', 'Open Winding', 'Grinding', 'High Amps', 'Noise', 'Other'];

export const ARRCO_DISTRIBUTOR_COMPRESSOR: ClaimProfileVersion = {
  id: 'arrco-distributor-compressor@1',
  profileId: 'arrco-distributor-compressor',
  version: 1,
  issuer: 'ARRCO',
  label: 'ARRCO authorized distributor compressor claim',
  claimType: 'compressor_replacement',
  applicantRole: 'ARRCO authorized distributor only',
  origin: 'builtin',
  sourceRefs: [
    { id: 'S02', title: 'ARRCO distributor warranty claim form', url: 'https://arrcoair.com/warranty-distributor/', checkedAt: CHECKED },
  ],
  applicantRoleField: { key: 'applicant_role', authorizedValue: 'authorized_distributor' },
  externalReviewNotes: [
    {
      id: 'arrco-installer-path',
      text: 'Installers use a separate ARRCO form. This profile prepares evidence for an authorized distributor to file.',
      sourceRefId: 'S02',
    },
  ],
  requirements: [
    field('applicant_role', 'Who will file this claim', 'issuer_required', {
      fieldType: 'enum',
      sourceRefId: 'S02',
      enumValues: [
        { value: 'authorized_distributor', label: 'I am an ARRCO authorized distributor' },
        { value: 'preparing_for_distributor', label: 'I am preparing this for an authorized distributor' },
      ],
      description: 'The form is intended for ARRCO authorized distributors only.',
    }),
    photo('arrco.contactor_capacitor', 'Contactor and capacitor in one picture', 'issuer_required', {
      maxBytes: 10 * 1024 * 1024,
      sourceRefId: 'S02',
      expectedKinds: ['contactor_capacitor', 'component_photo', 'installation_photo'],
      description: 'One photo showing the contactor and capacitor together. Do not touch live components.',
      portalFileName: '01-contactor-and-capacitor',
    }),
    photo('arrco.capacitor_top', 'Top of the capacitor', 'issuer_required', {
      maxBytes: 10 * 1024 * 1024,
      sourceRefId: 'S02',
      expectedKinds: ['capacitor_top', 'component_photo'],
      description: 'Photograph the top of the capacitor.',
      portalFileName: '02-capacitor-top',
    }),
    photo('arrco.failed_brazed', 'Failed compressor brazed into the system', 'issuer_required', {
      role: 'failed',
      maxBytes: 10 * 1024 * 1024,
      sourceRefId: 'S02',
      expectedKinds: ['installation_photo', 'component_photo', 'compressor_plate'],
      description: 'Photograph the failed compressor while it is still brazed into the system.',
      portalFileName: '03-failed-compressor-brazed',
    }),
    photo('failed.plate_photo', 'Failed compressor rating plate', 'recommended', {
      role: 'failed',
      expectedKinds: ['compressor_plate'],
      description: 'PlatePair recommendation for identity proof. Not one of the three ARRCO uploads.',
    }),
    photo('replacement.plate_photo', 'Replacement compressor rating plate', 'recommended', {
      role: 'replacement',
      expectedKinds: ['compressor_plate'],
      description: 'PlatePair recommendation for identity proof. Not one of the three ARRCO uploads.',
    }),
    field('replacement_status', 'Is a replacement compressor needed?', 'issuer_required', {
      fieldType: 'enum',
      sourceRefId: 'S02',
      enumValues: [
        { value: 'replacement_needed', label: 'Yes, a replacement is needed' },
        { value: 'already_processed', label: 'No, ARRCO already processed this claim' },
      ],
    }),
    field('purchase_order', 'Purchase order number', 'issuer_required', { extractKey: 'purchase_order', sourceRefId: 'S02' }),
    field('failed.serial_number', 'Compressor serial number', 'issuer_required', { role: 'failed', fieldType: 'serial', extractKey: 'serial_number', sourceRefId: 'S02' }),
    field('failed.model_number', 'Failed compressor model number', 'recommended', { role: 'failed', fieldType: 'model', extractKey: 'model_number' }),
    field('install_date', 'Date compressor originally installed', 'issuer_required', { fieldType: 'date', extractKey: 'install_date', sourceRefId: 'S02' }),
    field('failure_date', 'Date compressor failed', 'issuer_required', { fieldType: 'date', extractKey: 'failure_date', sourceRefId: 'S02' }),
    field('return_reason', 'Reason for return', 'issuer_required', {
      fieldType: 'enum',
      sourceRefId: 'S02',
      enumValues: RETURN_REASONS.map((r) => ({ value: r, label: r })),
    }),
    field('symptoms', 'Detail of symptoms', 'informational', { fieldType: 'longtext', sourceRefId: 'S02' }),
    field('shipping_name', 'Ship replacement to: name', 'issuer_required', { privacy: 'restricted', sourceRefId: 'S02' }),
    field('shipping_address', 'Ship replacement to: address', 'issuer_required', { privacy: 'restricted', fieldType: 'longtext', sourceRefId: 'S02' }),
    field('distributor_company', 'Distributor company name', 'issuer_required', { sourceRefId: 'S02' }),
    field('distributor_address', 'Distributor company address', 'issuer_required', { fieldType: 'longtext', sourceRefId: 'S02' }),
    field('distributor_phone', 'Distributor company phone', 'issuer_required', { sourceRefId: 'S02' }),
    field('distributor_contact_name', 'Distributor contact name', 'issuer_required', { privacy: 'restricted', sourceRefId: 'S02' }),
    field('distributor_contact_email', 'Distributor contact email', 'issuer_required', { privacy: 'restricted', sourceRefId: 'S02' }),
    field('replacement.model_number', 'Replacement compressor model number', 'issuer_required', { role: 'replacement', fieldType: 'model', extractKey: 'model_number', sourceRefId: 'S02' }),
    field('replacement.serial_number', 'Replacement compressor serial number', 'issuer_required', { role: 'replacement', fieldType: 'serial', extractKey: 'serial_number', sourceRefId: 'S02' }),
    field('additional_notes', 'Additional notes', 'informational', { fieldType: 'longtext', sourceRefId: 'S02' }),
  ],
  publishedAt: `${CHECKED}T00:00:00.000Z`,
  schemaVersion: SCHEMA_VERSION,
};

export const SOLAIR_SINGLE_PART: ClaimProfileVersion = {
  id: 'solair-compressor-single-part@1',
  profileId: 'solair-compressor-single-part',
  version: 1,
  issuer: 'Solair',
  label: 'Solair compressor claim, single part',
  claimType: 'compressor_replacement',
  applicantRole: 'Distributor or dealer filing a Solair warranty claim',
  origin: 'builtin',
  sourceRefs: [
    { id: 'S03', title: 'Solair warranty claim form', url: 'https://www.solairhvac.com/index.php/warranty-and-returns/warranty?view=form', checkedAt: CHECKED },
  ],
  singlePartField: 'failed_part_count',
  deadlinePolicy: {
    basisField: 'failure_date',
    days: 90,
    sourceRefId: 'S03',
    note: 'The form asks for the completed claim within 90 days from the date of failure.',
  },
  externalReviewNotes: [
    {
      id: 'solair-wb07-1',
      text: 'For compressor warranties Solair refers to bulletin WB07-1. Read the bulletin and confirm its requirements before filing.',
      sourceRefId: 'S03',
    },
    {
      id: 'solair-required-markers',
      text: 'The Solair form marks no individual field as required and states that complete data are required. PlatePair treats the listed claim fields as required.',
      sourceRefId: 'S03',
    },
  ],
  requirements: [
    field('filing_date', 'Filing date', 'issuer_guidance', { fieldType: 'date', sourceRefId: 'S03' }),
    field('return_material_tag', 'Return material tag', 'informational', { sourceRefId: 'S03', description: 'Include if Solair issued one.' }),
    field('customer_reference', 'Customer reference number', 'informational', { sourceRefId: 'S03' }),
    field('customer_name', 'Customer name', 'issuer_guidance', { privacy: 'restricted', sourceRefId: 'S03' }),
    field('customer_email', 'Customer email address', 'issuer_guidance', { privacy: 'restricted', sourceRefId: 'S03' }),
    field('distributor_name', 'Distributor name', 'issuer_guidance', { sourceRefId: 'S03' }),
    field('distributor_number', 'Distributor number', 'issuer_guidance', { sourceRefId: 'S03' }),
    field('dealer_name', 'Dealer name', 'issuer_guidance', { sourceRefId: 'S03' }),
    field('base_unit.model_number', 'Unit model number', 'issuer_required', { role: 'base_unit', fieldType: 'model', extractKey: 'model_number', sourceRefId: 'S03', description: 'Model and serial numbers are required and must be correct.' }),
    field('base_unit.serial_number', 'Unit serial number', 'issuer_required', { role: 'base_unit', fieldType: 'serial', extractKey: 'serial_number', sourceRefId: 'S03', description: 'Invalid or incomplete serial numbers stop the claim process.' }),
    field('startup_date', 'Start up date', 'issuer_guidance', { fieldType: 'date', extractKey: 'install_date', sourceRefId: 'S03' }),
    field('failure_date', 'Failure date', 'issuer_guidance', { fieldType: 'date', extractKey: 'failure_date', sourceRefId: 'S03' }),
    field('repair_date', 'Repaired date', 'issuer_guidance', { fieldType: 'date', extractKey: 'repair_date', sourceRefId: 'S03' }),
    field('failed_part_count', 'Number of failed parts on this claim', 'issuer_required', {
      fieldType: 'count',
      sourceRefId: 'S03',
      description: 'Enter only one part per claim form.',
    }),
    field('failed.part_number', 'Failed part number', 'issuer_guidance', { role: 'failed', extractKey: 'part_number', sourceRefId: 'S03' }),
    field('failed.description', 'Failed part description', 'issuer_guidance', { role: 'failed', sourceRefId: 'S03' }),
    field('failed.serial_number', 'Failed part serial number', 'issuer_required', { role: 'failed', fieldType: 'serial', extractKey: 'serial_number', sourceRefId: 'S03' }),
    field('failure_explanation', 'Explanation of failure', 'issuer_guidance', { fieldType: 'longtext', sourceRefId: 'S03', description: 'Describe the failure specifically. Do not write only "defective".' }),
    field('replacement.part_number', 'Replacement part number', 'issuer_guidance', { role: 'replacement', extractKey: 'part_number', sourceRefId: 'S03' }),
    field('replacement.description', 'Replacement part description', 'issuer_guidance', { role: 'replacement', sourceRefId: 'S03' }),
    field('replacement.serial_number', 'Replacement part serial number', 'issuer_required', { role: 'replacement', fieldType: 'serial', extractKey: 'serial_number', sourceRefId: 'S03' }),
    photo('base_unit.plate_photo', 'Equipment rating plate', 'recommended', { role: 'base_unit', expectedKinds: ['unit_plate'], description: 'PlatePair recommendation: backs up the unit model and serial number.' }),
    photo('failed.plate_photo', 'Failed compressor rating plate', 'recommended', { role: 'failed', expectedKinds: ['compressor_plate'], description: 'PlatePair recommendation for identity proof.' }),
    photo('replacement.plate_photo', 'Replacement compressor rating plate', 'recommended', { role: 'replacement', expectedKinds: ['compressor_plate'], description: 'PlatePair recommendation for identity proof.' }),
    {
      id: 'attest.failed_part_retained',
      key: 'attest.failed_part_retained',
      label: 'The failed part is being kept until Solair gives instructions',
      kind: 'attestation',
      requiredness: 'issuer_guidance',
      sourceRefId: 'S03',
      description: 'The failed part must be kept until credit is received or otherwise directed.',
    },
  ],
  publishedAt: `${CHECKED}T00:00:00.000Z`,
  schemaVersion: SCHEMA_VERSION,
};

export const BUILTIN_PROFILES: readonly ClaimProfileVersion[] = [
  FERGUSON_COMPRESSOR,
  ARRCO_DISTRIBUTOR_COMPRESSOR,
  SOLAIR_SINGLE_PART,
];

export function findProfile(id: string, custom: readonly ClaimProfileVersion[] = []): ClaimProfileVersion | undefined {
  return [...BUILTIN_PROFILES, ...custom].find((p) => p.id === id);
}

/** Requirements whose declarative condition holds (or that have none). Unknown condition values return 'unknown'. */
export function requirementApplies(
  requirement: Requirement,
  confirmed: ReadonlyMap<string, string>,
): 'yes' | 'no' | 'unknown' {
  if (!requirement.condition) return 'yes';
  const value = confirmed.get(requirement.condition.field);
  if (value === undefined || value === '') return 'unknown';
  return value === requirement.condition.equals ? 'yes' : 'no';
}

export function isMandatory(requirement: Requirement): boolean {
  return requirement.requiredness === 'issuer_required' || requirement.requiredness === 'product_required';
}
