// Regenerates src/test/resources/share-reference.json from the web client's snapshot code and the TS domain.
// Usage, from apps/android/app: node scripts/generate-share-reference.mjs (Node 22.18+ for type stripping).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'platepair-share-'));
const domainDir = path.join(repo, 'packages/domain/src');
for (const file of fs.readdirSync(domainDir).filter((f) => f.endsWith('.ts'))) {
  fs.writeFileSync(path.join(work, file), fs.readFileSync(path.join(domainDir, file), 'utf8').replace(/from '\.\/([a-z-]+)'/g, "from './$1.ts'"));
}
const snapshotSource = fs.readFileSync(path.join(repo, 'apps/web/src/lib/snapshot.ts'), 'utf8')
  .replace(/from '@platepair\/domain'/g, "from './index.ts'")
  .replace(/^import type .*$/gm, '');
fs.writeFileSync(path.join(work, 'snapshot.ts'), snapshotSource);
fs.writeFileSync(path.join(work, 'package.json'), '{"type":"module"}');
const d = await import(pathToFileURL(path.join(work, 'index.ts')).href);
const { buildSnapshot, hashSnapshot } = await import(pathToFileURL(path.join(work, 'snapshot.ts')).href);

const vector = {
  job: { id: '7d3f0a52-1c2b-4c55-9b1e-2f3a4b5c6d7e', jobReference: 'WO-2291', revision: 7 },
  profileId: 'arrco-distributor-compressor@1',
  today: '2026-11-30',
  evidence: [
    { id: 'f0e1d2c3-0000-4000-8000-000000000002', requirementId: 'replacement.plate_photo', role: 'replacement', sha256: 'b'.repeat(64), derivativeHash: 'c'.repeat(64), status: 'active' },
    { id: 'a0e1d2c3-0000-4000-8000-000000000001', requirementId: 'failed.plate_photo', role: 'failed', sha256: 'a'.repeat(64), derivativeHash: 'd'.repeat(64), status: 'active' },
    { id: '00e1d2c3-0000-4000-8000-000000000003', requirementId: 'failed.plate_photo', role: 'failed', sha256: 'e'.repeat(64), derivativeHash: 'f'.repeat(64), status: 'superseded' },
  ],
  fields: [
    { key: 'replacement.serial_number', confirmedValue: '17B0099', notApplicable: false, confirmationSource: 'candidate', confirmedAt: '2026-11-30T10:00:00.000Z' },
    { key: 'replacement_status', confirmedValue: 'replacement_needed', notApplicable: false, confirmationSource: 'manual', confirmedAt: '2026-11-30T10:01:00.250Z' },
    { key: 'applicant_role', confirmedValue: 'preparing_for_distributor', notApplicable: false, confirmationSource: 'manual', confirmedAt: '2026-11-30T10:02:00.000Z' },
    { key: 'shipping_name', confirmedValue: 'Restricted Person', notApplicable: false, confirmationSource: 'manual', confirmedAt: '2026-11-30T10:03:00.000Z' },
    { key: 'symptoms', confirmedValue: null, notApplicable: true, confirmationSource: 'manual', confirmedAt: '2026-11-30T10:04:00.000Z' },
    { key: 'failed.serial_number', confirmedValue: '17A0042', notApplicable: false, confirmationSource: 'candidate', confirmedAt: '2026-11-30T09:59:00.000Z' },
    { key: 'install_date', confirmedValue: null, notApplicable: false, confirmationSource: null, confirmedAt: null },
  ],
};

const profile = d.findProfile(vector.profileId);
const result = d.reconcile({
  jobId: vector.job.id,
  revision: vector.job.revision,
  reviewedRevision: null,
  profile,
  evidence: vector.evidence.map((e) => ({ ...e, mime: 'image/jpeg', bytes: 1000 })),
  fields: vector.fields.map((f) => ({ key: f.key, confirmedValue: f.confirmedValue, notApplicable: f.notApplicable, candidates: [] })),
  resolutions: [],
  today: vector.today,
});
const snapshot = buildSnapshot(vector.job, profile, vector.evidence, vector.fields, result);
const collation = [
  'replacement.serial_number', 'replacement_status', 'replacement.model_number', 'failed.serial_number', 'failed_part_count',
  'failed.part_number', 'attest.repair_completed', 'applicant_role', 'arrco.capacitor_top', 'arrco.contactor_capacitor',
  'a-b', 'a_b', 'a.b', 'a1', 'aB', 'ab', 'Ab', 'a', 'b', '0a', 'f0e1d2c3', 'a0e1d2c3', '00e1d2c3', 'e332cca45375953d113c2bf1', '1a2b',
];
fs.writeFileSync(
  path.join(here, '../src/test/resources/share-reference.json'),
  JSON.stringify({ vector, snapshotHash: hashSnapshot(snapshot), findingIds: result.findings.map((f) => f.id), collation: [...collation].sort((a, b) => a.localeCompare(b)) }, null, 1),
);
fs.rmSync(work, { recursive: true, force: true });
console.log('Wrote share-reference.json');
