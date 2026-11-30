// Regenerates src/test/resources/ts-reference-output.json from packages/domain (the TypeScript source of truth).
// Usage, from apps/android/core/domain: node scripts/generate-ts-reference.mjs
// Requires Node 22.18+ (built-in TypeScript type stripping).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../../..');
const srcDir = path.join(repo, 'packages/domain/src');
const fixturePath = path.join(repo, 'packages/contracts/fixtures/reconcile.json');
const outPath = path.resolve(here, '../src/test/resources/ts-reference-output.json');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'platepair-domain-'));
for (const file of fs.readdirSync(srcDir).filter((f) => f.endsWith('.ts'))) {
  const text = fs.readFileSync(path.join(srcDir, file), 'utf8').replace(/from '\.\/([a-z-]+)'/g, "from './$1.ts'");
  fs.writeFileSync(path.join(work, file), text);
}
fs.writeFileSync(path.join(work, 'package.json'), '{"type":"module"}');
const d = await import(pathToFileURL(path.join(work, 'index.ts')).href);

const { fixtures } = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const reconcile = fixtures.map((f) => {
  const r = d.reconcile({
    jobId: `job-${f.name}`,
    revision: f.revision ?? 1,
    reviewedRevision: f.reviewedRevision ?? null,
    profile: d.findProfile(f.profileId),
    evidence: f.evidence,
    fields: f.fields,
    resolutions: [],
    today: f.today,
  });
  return {
    name: f.name,
    readiness: r.readiness,
    openBlocking: r.openBlocking,
    openReview: r.openReview,
    advisories: r.advisories,
    dueDate: r.dueDate,
    findings: r.findings.map((x) => ({
      id: x.id,
      ruleId: x.ruleId,
      severity: x.severity,
      messageKey: x.messageKey,
      requirementId: x.requirementId ?? null,
      message: d.findingMessage(x),
      actionLabel: x.action.label,
    })),
  };
});
const prompts = { ferguson_failed_plate: d.buildExtractionPrompt('Failed compressor rating plate') };
const parse = [
  '{"kind":"compressor_plate","fields":[{"key":"serial_number","raw":" 17A123 ","state":"visible"},{"key":"bogus","raw":"x","state":"visible"},{"key":"model_number","raw":"","state":"visible"}],"qualityFlags":["glare","glare","nope"]}',
  '```json\n{"kind":"unit_plate","fields":[],"qualityFlags":[],"notes":["a","b","c","d"]}\n```',
  '{"kind":"unit_plate","fields":[],"qualityFlags":[],"extra":1}',
  '{"kind":"spaceship","fields":[],"qualityFlags":[]}',
  'not json',
  '[1]',
  '{"kind":"invoice","fields":[{"key":"invoice_number","raw":"A1","state":"visible","note":"x"},{"key":"invoice_number","raw":"","state":"unreadable"},{"key":"repair_date","raw":"2026-01-01","state":"ambiguous","visibleText":"  "}],"qualityFlags":"glare"}',
].map((input) => ({ input, result: d.parseExtraction(input) }));
const canon = {
  sample: d.canonicalJson({ b: [1, null, 'x"\n\u0001é'], a: { z: true, y: 'ü' }, ev: [null] }),
  id: d.findingId('job-1', 'p@1', 'R03', { pair: ['b', 'a'], reqs: ['x'] }),
};
fs.writeFileSync(outPath, JSON.stringify({ reconcile, prompts, parse, canon }, null, 1));
fs.rmSync(work, { recursive: true, force: true });
console.log(`Wrote ${outPath}`);
