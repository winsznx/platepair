import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb, degrees, type PDFFont, type PDFPage } from 'pdf-lib';
import { canonicalJson, findingMessage, isMandatory, requirementApplies, type ClaimProfileVersion, type ReconcileResult } from '@platepair/domain';
import { sha256Blob } from './image';
import { buildSnapshot, hashSnapshot } from './snapshot';
import type { LocalEvidence, LocalField, LocalJob, LocalReview } from '../storage/db';

export interface PacketOptions {
  job: LocalJob;
  profile: ClaimProfileVersion;
  evidence: LocalEvidence[];
  fields: LocalField[];
  result: ReconcileResult;
  review: LocalReview | null;
  includeRestricted: boolean;
  excludedEvidenceIds: Set<string>;
  loadBlob: (evidenceId: string, kind: 'original' | 'derivative') => Promise<Blob | undefined>;
  generatedAt: string;
}

export interface Packet {
  status: 'DRAFT' | 'REVIEWED';
  pdf: Blob;
  json: Blob;
  zip: Blob;
  snapshotHash: string;
  manifestHash: string;
  omitted: { item: string; reason: string }[];
}

const INK = rgb(0.078, 0.169, 0.169);
const MUTED = rgb(0.37, 0.44, 0.43);
const TEAL = rgb(0.078, 0.412, 0.365);
const RED = rgb(0.706, 0.137, 0.094);

/** WinAnsi-safe text for the standard font; characters outside it are replaced rather than dropped silently. */
function safe(text: string): string {
  return text.normalize('NFKC').replace(/[^\x20-\x7E -ÿ]/g, '?');
}

class Writer {
  page!: PDFPage;
  y = 0;
  pageNo = 0;
  constructor(
    private doc: PDFDocument,
    private font: PDFFont,
    private bold: PDFFont,
    private mono: PDFFont,
    private draft: boolean,
    private footer: string,
  ) {
    this.newPage();
  }
  newPage(): void {
    this.page = this.doc.addPage([612, 792]);
    this.pageNo++;
    this.y = 740;
    if (this.draft) {
      this.page.drawText('DRAFT', { x: 150, y: 330, size: 110, font: this.bold, color: rgb(0.85, 0.3, 0.25), opacity: 0.12, rotate: degrees(35) });
    }
    this.page.drawText(safe(`${this.footer}  ·  Page ${this.pageNo}`), { x: 48, y: 28, size: 8, font: this.font, color: MUTED });
  }
  ensure(space: number): void {
    if (this.y - space < 56) this.newPage();
  }
  text(value: string, opts: { size?: number; bold?: boolean; mono?: boolean; color?: ReturnType<typeof rgb>; indent?: number; gap?: number } = {}): void {
    const size = opts.size ?? 10;
    const font = opts.mono ? this.mono : opts.bold ? this.bold : this.font;
    const x = 48 + (opts.indent ?? 0);
    const width = 516 - (opts.indent ?? 0);
    for (const line of wrap(safe(value), font, size, width)) {
      this.ensure(size + 4);
      this.page.drawText(line, { x, y: this.y, size, font, color: opts.color ?? INK });
      this.y -= size + 4;
    }
    this.y -= opts.gap ?? 2;
  }
  row(label: string, value: string, color = INK): void {
    const size = 9.5;
    const labelLines = wrap(safe(label), this.font, size, 200);
    const valueLines = wrap(safe(value), this.mono, size, 300);
    const lines = Math.max(labelLines.length, valueLines.length);
    this.ensure(lines * (size + 4) + 6);
    labelLines.forEach((l, i) => this.page.drawText(l, { x: 48, y: this.y - i * (size + 4), size, font: this.font, color: MUTED }));
    valueLines.forEach((l, i) => this.page.drawText(l, { x: 264, y: this.y - i * (size + 4), size, font: this.mono, color }));
    this.y -= lines * (size + 4) + 4;
    this.page.drawLine({ start: { x: 48, y: this.y + 2 }, end: { x: 564, y: this.y + 2 }, thickness: 0.4, color: rgb(0.85, 0.87, 0.86) });
    this.y -= 4;
  }
  heading(value: string): void {
    this.ensure(40);
    this.y -= 8;
    this.text(value, { size: 14, bold: true, gap: 6 });
  }
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= width) {
        line = candidate;
        continue;
      }
      if (line) out.push(line);
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > width) {
        let cut = rest.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut--;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    out.push(line);
  }
  return out;
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'file';
}

export async function buildPacket(o: PacketOptions): Promise<Packet> {
  const reviewed = Boolean(o.review && o.review.status === 'approved' && o.review.snapshotRevision === o.job.revision && o.job.reviewedRevision === o.job.revision);
  const omitted: { item: string; reason: string }[] = [];
  const restrictedKeys = new Set(o.profile.requirements.filter((r) => r.privacy === 'restricted').map((r) => r.key));
  const confirmed = new Map(o.fields.filter((f) => f.confirmedValue).map((f) => [f.key, f.confirmedValue!]));
  const activeEvidence = o.evidence.filter((e) => e.status === 'active');
  const includedEvidence = activeEvidence.filter((e) => !o.excludedEvidenceIds.has(e.id));
  for (const e of activeEvidence) if (o.excludedEvidenceIds.has(e.id)) omitted.push({ item: e.fileName, reason: 'Excluded by user' });
  const missingRequired = o.profile.requirements.some(
    (r) => isMandatory(r) && requirementApplies(r, confirmed) === 'yes' && (r.kind === 'photo' || r.kind === 'document') && !includedEvidence.some((e) => e.requirementId === r.id),
  );
  const restrictedOmitted = !o.includeRestricted && [...restrictedKeys].some((k) => confirmed.has(k));
  const status: Packet['status'] = reviewed && !missingRequired && !restrictedOmitted && o.result.openBlocking === 0 ? 'REVIEWED' : 'DRAFT';
  const snapshot = buildSnapshot(o.job, o.profile, o.evidence, o.fields, o.result);
  const snapshotHash = hashSnapshot(snapshot);

  const fieldValue = (key: string): string => {
    const f = o.fields.find((x) => x.key === key);
    if (f?.notApplicable) return 'Not applicable';
    if (!f?.confirmedValue) return 'Missing';
    if (restrictedKeys.has(key) && !o.includeRestricted) {
      omitted.push({ item: key, reason: 'Restricted field excluded from this export' });
      return 'Withheld (restricted)';
    }
    return f.confirmedValue;
  };

  const doc = await PDFDocument.create();
  doc.setTitle(`PlatePair warranty evidence packet ${o.job.jobReference}`);
  doc.setProducer('PlatePair');
  doc.setCreator('PlatePair');
  doc.setCreationDate(new Date(o.generatedAt));
  const [font, bold, mono] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    doc.embedFont(StandardFonts.Courier),
  ]);
  const w = new Writer(doc, font, bold, mono, status === 'DRAFT', `PlatePair packet ${o.job.jobReference} · revision ${o.job.revision} · ${snapshotHash.slice(0, 12)}`);

  w.text('PlatePair warranty evidence packet', { size: 20, bold: true, gap: 8 });
  w.text(status === 'DRAFT' ? 'DRAFT: contains unresolved, unreviewed or withheld items.' : 'REVIEWED evidence packet', { size: 11, bold: true, color: status === 'DRAFT' ? RED : TEAL, gap: 10 });
  w.row('Job reference', o.job.jobReference);
  w.row('Claim profile', `${o.profile.label} (version ${o.profile.version})`);
  w.row('Issuer', o.profile.issuer);
  w.row('Claim type', o.profile.claimType.replace(/_/g, ' '));
  w.row('Job revision', String(o.job.revision));
  w.row('Snapshot SHA-256', snapshotHash);
  w.row('Generated', o.generatedAt);
  if (reviewed && o.review) w.row('Reviewed', `${o.review.completedAt ?? ''} by reviewer ${o.review.actorUid.slice(0, 8)}`);
  if (o.result.dueDate) w.row('Estimated filing date', `${o.result.dueDate} (advisory, see issuer instructions)`);
  w.y -= 6;
  w.text('Evidence review only; not a warranty approval or submitted claim. File through the issuer\'s existing process.', { size: 9.5, color: MUTED, gap: 4 });

  w.heading('Field sheet');
  for (const r of o.profile.requirements) {
    if (r.kind !== 'field') continue;
    if (requirementApplies(r, confirmed) === 'no') continue;
    const value = fieldValue(r.key);
    const f = o.fields.find((x) => x.key === r.key);
    const src = f?.confirmationSource === 'manual' ? ' [entered manually]' : f?.confirmationSource === 'candidate' ? ' [confirmed from evidence]' : '';
    w.row(r.label, value === 'Missing' ? 'Missing' : `${value}${src}`, value === 'Missing' ? RED : INK);
  }

  w.heading('Requirement checklist');
  for (const r of o.profile.requirements) {
    const applies = requirementApplies(r, confirmed);
    if (applies === 'no') continue;
    let state: string;
    if (r.kind === 'photo' || r.kind === 'document') {
      const items = includedEvidence.filter((e) => e.requirementId === r.id);
      state = items.length ? `Attached: ${items.map((e) => e.sha256.slice(0, 10)).join(', ')}` : 'Not attached';
    } else if (r.kind === 'attestation') {
      state = confirmed.get(r.key) === 'yes' ? 'Confirmed by user' : 'Not confirmed';
    } else {
      state = confirmed.has(r.key) ? 'Confirmed' : o.fields.find((x) => x.key === r.key)?.notApplicable ? 'Not applicable' : 'Missing';
    }
    const label = r.requiredness.replace(/_/g, ' ');
    w.row(`${r.label} (${label})`, applies === 'unknown' ? 'Condition unknown, review required' : state);
  }
  for (const s of o.profile.sourceRefs) w.text(`Source ${s.id}: ${s.title}, ${s.url} (checked ${s.checkedAt})`, { size: 8.5, color: MUTED });

  w.heading('Findings and exceptions');
  const shown = o.result.findings.filter((f) => f.severity !== 'advisory' || f.status === 'open');
  if (shown.length === 0) w.text('No findings.', { size: 10 });
  for (const f of shown) {
    const head = `${f.status === 'resolved' ? 'Resolved' : f.severity === 'blocking' ? 'Must fix' : f.severity === 'review' ? 'Needs review' : 'Advisory'} [${f.ruleId}]`;
    w.text(`${head}: ${findingMessage(f)}`, { size: 9.5, color: f.status === 'open' && f.severity === 'blocking' ? RED : INK });
    if (f.resolution) w.text(`Resolution: ${f.resolution.note} (${f.resolution.resolvedAt})`, { size: 8.5, color: MUTED, indent: 12 });
  }
  if (o.review) {
    w.heading('Reviewer confirmation');
    w.row('Review status', o.review.status.replace(/_/g, ' '));
    w.row('Reviewed revision', String(o.review.snapshotRevision));
    w.row('Snapshot hash at review', o.review.snapshotHash);
    if (o.review.comments) w.row('Comments', o.review.comments);
  }

  const attachments: { path: string; blob: Blob; evidence: LocalEvidence; group: 'required' | 'supporting' }[] = [];
  const usedNames = new Set<string>();
  for (const e of includedEvidence) {
    const req = o.profile.requirements.find((r) => r.id === e.requirementId);
    const group = req && req.portalFileName && isMandatory(req) ? 'required' : 'supporting';
    const original = await o.loadBlob(e.id, e.originalMime === 'application/pdf' && e.pageIndex === undefined ? 'original' : 'derivative');
    if (!original) {
      omitted.push({ item: e.fileName, reason: 'File missing from this device' });
      continue;
    }
    const ext = original.type === 'application/pdf' ? 'pdf' : 'jpg';
    let name = `${req?.portalFileName ?? slug(req?.label ?? e.requirementId)}.${ext}`;
    let n = 2;
    while (usedNames.has(`${group}/${name}`)) name = `${req?.portalFileName ?? slug(req?.label ?? 'file')}-${n++}.${ext}`;
    usedNames.add(`${group}/${name}`);
    attachments.push({ path: `attachments/${group}/${name}`, blob: original, evidence: e, group });
  }

  w.heading('Photo appendix');
  for (const a of attachments) {
    if (a.blob.type === 'application/pdf') continue;
    const req = o.profile.requirements.find((r) => r.id === a.evidence.requirementId);
    const bytes = new Uint8Array(await a.blob.arrayBuffer());
    const image = await doc.embedJpg(bytes).catch(() => null);
    w.ensure(250);
    w.text(`${req?.label ?? a.evidence.requirementId}`, { bold: true, size: 10.5 });
    w.text(`${a.path} · SHA-256 ${a.evidence.sha256.slice(0, 16)} · captured ${a.evidence.capturedAt}${a.evidence.licenseSource ? ` · source ${a.evidence.licenseSource}` : ''}`, { size: 8, color: MUTED });
    if (image) {
      const scale = Math.min(380 / image.width, 220 / image.height, 1);
      const h = image.height * scale;
      w.ensure(h + 10);
      w.page.drawImage(image, { x: 48, y: w.y - h, width: image.width * scale, height: h });
      w.y -= h + 14;
    }
  }

  const pdf = new Blob([new Uint8Array(await doc.save())], { type: 'application/pdf' });

  const json = {
    schemaVersion: 1,
    jobReference: o.job.jobReference,
    profileVersion: o.profile.id,
    jobRevision: o.job.revision,
    snapshotHash,
    status,
    generatedAt: o.generatedAt,
    fields: o.profile.requirements
      .filter((r) => r.kind === 'field' || r.kind === 'attestation')
      .map((r) => {
        const f = o.fields.find((x) => x.key === r.key);
        const restricted = restrictedKeys.has(r.key) && !o.includeRestricted;
        return {
          key: r.key,
          label: r.label,
          requiredness: r.requiredness,
          component: r.role ?? null,
          value: restricted ? null : (f?.confirmedValue ?? null),
          withheld: restricted && Boolean(f?.confirmedValue),
          notApplicable: f?.notApplicable ?? false,
          source: f?.confirmationSource ?? null,
          sourceEvidence: f?.candidates.filter((c) => c.value === f.confirmedValue).map((c) => c.evidenceId) ?? [],
          confirmedAt: f?.confirmedAt ?? null,
        };
      }),
    findings: o.result.findings.map((f) => ({ id: f.id, ruleId: f.ruleId, severity: f.severity, status: f.status, message: findingMessage(f), resolution: f.resolution ?? null })),
    review: o.review ? { status: o.review.status, revision: o.review.snapshotRevision, snapshotHash: o.review.snapshotHash, completedAt: o.review.completedAt, comments: o.review.comments } : null,
    attachments: await Promise.all(
      attachments.map(async (a) => ({
        path: a.path,
        group: a.group,
        requirementId: a.evidence.requirementId,
        mime: a.blob.type,
        bytes: a.blob.size,
        sha256: await sha256Blob(a.blob),
        originalSha256: a.evidence.sha256,
        derivativeOf: a.blob.type === 'application/pdf' ? null : a.evidence.sha256,
      })),
    ),
    omitted,
    sources: o.profile.sourceRefs,
  };
  const jsonBlob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });

  const manifest = {
    schemaVersion: 1,
    snapshotHash,
    status,
    files: [
      { path: 'claim.pdf', sha256: await sha256Blob(pdf), bytes: pdf.size },
      { path: 'claim.json', sha256: await sha256Blob(jsonBlob), bytes: jsonBlob.size },
      ...json.attachments.map((a) => ({ path: a.path, sha256: a.sha256, bytes: a.bytes })),
    ],
    omittedCount: omitted.length,
    omitted,
  };
  const manifestText = JSON.stringify(manifest, null, 2);
  const manifestHash = await sha256Blob(new Blob([canonicalJson(manifest)]));

  const zip = new JSZip();
  zip.file('claim.pdf', pdf);
  zip.file('claim.json', jsonBlob);
  zip.file('manifest.json', manifestText);
  zip.folder('attachments/required');
  zip.folder('attachments/supporting');
  for (const a of attachments) zip.file(a.path, a.blob);
  zip.file(
    'README.txt',
    [
      `PlatePair warranty evidence packet for job ${o.job.jobReference}`,
      `Status: ${status}`,
      `Profile: ${o.profile.label} (version ${o.profile.version})`,
      '',
      'This packet is evidence assistance only. It is not a warranty approval or a submitted claim.',
      'File it through the issuer\'s existing process:',
      ...o.profile.sourceRefs.map((s) => `  ${s.title}: ${s.url}`),
      '',
      'attachments/required/ holds files named for the issuer portal. attachments/supporting/ holds other evidence.',
      'manifest.json lists the SHA-256 of every file.',
    ].join('\n'),
  );
  const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return { status, pdf, json: jsonBlob, zip: zipBlob, snapshotHash, manifestHash, omitted };
}

export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
