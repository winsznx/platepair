import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PROFILES,
  FERGUSON_COMPRESSOR,
  findProfile,
  findingMessage,
  reconcile,
  type EvidenceRecord,
  type FieldRecord,
  type ReconcileInput,
} from '../src';

interface Fixture {
  name: string;
  profileId: string;
  today: string;
  revision?: number;
  reviewedRevision?: number;
  evidence: EvidenceRecord[];
  fields: FieldRecord[];
  expect: { readiness?: string; mustInclude?: string[]; mustExclude?: string[]; dueDate?: string };
}

const fixturePath = fileURLToPath(new URL('../../contracts/fixtures/reconcile.json', import.meta.url));
const { fixtures } = JSON.parse(readFileSync(fixturePath, 'utf8')) as { fixtures: Fixture[] };

function run(f: Fixture, resolutions: ReconcileInput['resolutions'] = []) {
  const profile = findProfile(f.profileId);
  if (!profile) throw new Error(`Unknown profile ${f.profileId}`);
  return reconcile({
    jobId: `job-${f.name}`,
    revision: f.revision ?? 1,
    reviewedRevision: f.reviewedRevision ?? null,
    profile,
    evidence: f.evidence,
    fields: f.fields,
    resolutions,
    today: f.today,
  });
}

const tags = (r: ReturnType<typeof run>) => r.findings.map((x) => `${x.ruleId}:${x.messageKey}`);

describe('golden reconciliation fixtures', () => {
  for (const f of fixtures) {
    it(f.name, () => {
      const result = run(f);
      const found = tags(result);
      if (f.expect.readiness) expect(result.readiness).toBe(f.expect.readiness);
      for (const t of f.expect.mustInclude ?? []) expect(found).toContain(t);
      for (const t of f.expect.mustExclude ?? []) expect(found.some((x) => x === t || x.startsWith(`${t}:`))).toBe(false);
      if (f.expect.dueDate) expect(result.dueDate).toBe(f.expect.dueDate);
      for (const finding of result.findings) expect(findingMessage(finding)).not.toMatch(/undefined|\{|\}/);
    });
  }
});

describe('engine properties', () => {
  const fixture = fixtures.find((f) => f.name === 'ferguson_candidate_serial_match')!;

  it('is deterministic and idempotent', () => {
    expect(run(fixture)).toEqual(run(fixture));
  });

  it('produces stable ids independent of input ordering', () => {
    const reversed = { ...fixture, evidence: [...fixture.evidence].reverse(), fields: [...fixture.fields].reverse() };
    expect(run(reversed).findings.map((f) => f.id).sort()).toEqual(run(fixture).findings.map((f) => f.id).sort());
  });

  it('lets a documented resolution clear a review finding but not a blocking one', () => {
    const first = run(fixture);
    const review = first.findings.find((f) => f.ruleId === 'R05')!;
    const blocker = first.findings.find((f) => f.ruleId === 'R01')!;
    const resolved = run(fixture, [
      { findingId: review.id, resolutionType: 'confirmed_distinct', note: 'Checked plates', resolvedBy: 'u1', resolvedAt: '2026-11-30T00:00:00.000Z' },
      { findingId: blocker.id, resolutionType: 'acknowledged', note: 'ignore', resolvedBy: 'u1', resolvedAt: '2026-11-30T00:00:00.000Z' },
    ]);
    expect(resolved.findings.find((f) => f.id === review.id)?.status).toBe('resolved');
    expect(resolved.findings.find((f) => f.id === blocker.id)?.status).toBe('open');
  });

  it('drops a resolution when the underlying evidence changes', () => {
    const first = run(fixture);
    const review = first.findings.find((f) => f.ruleId === 'R05')!;
    const resolution = { findingId: review.id, resolutionType: 'confirmed_distinct' as const, note: 'x', resolvedBy: 'u', resolvedAt: '2026-11-30T00:00:00.000Z' };
    expect(run(fixture, [resolution]).findings.find((f) => f.ruleId === 'R05')?.status).toBe('resolved');
    const retaken = { ...fixture, evidence: fixture.evidence.map((e) => (e.id === 'e2' ? { ...e, sha256: 'd'.repeat(64) } : e)) };
    expect(run(retaken, [resolution]).findings.find((f) => f.ruleId === 'R05')?.status).toBe('open');
  });

  it('ignores superseded and deleted evidence', () => {
    const r = run({
      ...fixture,
      evidence: fixture.evidence.map((e) => (e.id === 'e2' ? { ...e, status: 'superseded' as const, sha256: fixture.evidence[0]!.sha256 } : e)),
      fields: [],
    });
    expect(tags(r)).not.toContain('R03:same_file');
    expect(tags(r)).toContain('R01:missing_evidence');
  });

  it('never marks a job ready while a required item is missing', () => {
    for (const profile of BUILTIN_PROFILES) {
      const r = reconcile({ jobId: 'j', revision: 1, profile, evidence: [], fields: [], resolutions: [], today: '2026-11-30' });
      expect(r.readiness).not.toBe('ready_for_review');
    }
  });

  it('reaches ready for review once all checks are satisfied and external notes reviewed', () => {
    const complete = fixtures.find((f) => f.name === 'ferguson_complete_only_external_review')!;
    const first = run(complete);
    const resolutions = first.findings
      .filter((f) => f.resolvable && f.status === 'open')
      .map((f) => ({ findingId: f.id, resolutionType: 'external_review_done' as const, note: 'Checked portal', resolvedBy: 'u', resolvedAt: '2026-11-30T00:00:00.000Z' }));
    expect(run(complete, resolutions).readiness).toBe('ready_for_review');
  });

  it('keeps every built-in requirement id unique and every source reference resolvable', () => {
    for (const p of BUILTIN_PROFILES) {
      const ids = p.requirements.map((r) => r.id);
      expect(new Set(ids).size).toBe(ids.length);
      const sources = new Set(p.sourceRefs.map((s) => s.id));
      for (const r of p.requirements) if (r.sourceRefId) expect(sources.has(r.sourceRefId)).toBe(true);
    }
    expect(FERGUSON_COMPRESSOR.deadlinePolicy?.days).toBe(30);
  });
});
