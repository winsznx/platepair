import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { JobBundle } from '../../app/hooks';
import { useWorkspace } from '../../app/layout';
import { Notice, Spinner, formatDateTime, shortHash } from '../../components/ui';
import type { Packet } from '../../lib/packet';
import { db, newId, nowIso, type LocalReview } from '../../storage/db';
import { getBlob } from '../../storage/repo';

async function saveFile(blob: Blob, name: string): Promise<void> {
  const { download } = await import('../../lib/packet');
  download(blob, name);
}

export function ExportTab({ bundle, reviews }: { bundle: JobBundle; reviews: LocalReview[] }) {
  const { scope, uid } = useWorkspace();
  const { job, profile, evidence, fields, result } = bundle;
  const [includeRestricted, setIncludeRestricted] = useState(false);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [packet, setPacket] = useState<Packet | null>(null);
  const history = useLiveQuery(() => db.packets.where('jobId').equals(job.id).reverse().sortBy('generatedAt'), [job.id]);
  const approved = reviews.find((r) => r.status === 'approved' && r.snapshotRevision === job.revision) ?? null;
  const active = evidence.filter((e) => e.status === 'active');
  const willBeDraft = !approved || result.openBlocking > 0 || excluded.size > 0;

  const generate = async () => {
    setBusy(true);
    setError(null);
    setPacket(null);
    try {
      const generatedAt = nowIso();
      const { buildPacket } = await import('../../lib/packet');
      const p = await buildPacket({ job, profile, evidence, fields, result, review: approved, includeRestricted, excludedEvidenceIds: excluded, loadBlob: getBlob, generatedAt });
      await db.transaction('rw', [db.packets, db.activity], async () => {
        await db.packets.add({
          id: newId(),
          accountScope: scope,
          jobId: job.id,
          jobRevision: job.revision,
          snapshotHash: p.snapshotHash,
          profileVersion: profile.id,
          reviewId: approved?.id ?? null,
          status: p.status === 'REVIEWED' ? 'reviewed' : 'draft',
          generatedAt,
          manifestHash: p.manifestHash,
          externalFilingRef: null,
        });
        await db.activity.add({ id: newId(), accountScope: scope, jobId: job.id, type: 'packet_generated', at: generatedAt, actor: uid, detail: p.status });
      });
      setPacket(p);
    } catch (err) {
      console.error('Packet generation failed', err instanceof Error ? err.name : 'unknown');
      setError('The packet could not be generated. Your reviewed evidence is unchanged.');
    } finally {
      setBusy(false);
    }
  };

  const base = `platepair-${job.jobReference.replace(/[^\w-]+/g, '_')}-r${job.revision}`;
  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
      <div className="space-y-4">
        {willBeDraft ? (
          <Notice tone="warn" title="This packet contains unresolved or private items. It will be marked as a draft.">
            {!approved ? 'This revision has not been reviewed. ' : ''}{result.openBlocking > 0 ? `${result.openBlocking} issues must be fixed. ` : ''}{excluded.size > 0 ? 'Some evidence is excluded.' : ''}
          </Notice>
        ) : (
          <Notice tone="ok" title="Packet ready to file. Submit it through your distributor's existing process." />
        )}
        <fieldset className="panel p-4">
          <legend className="px-1 font-semibold">Include in this export</legend>
          <ul className="mt-2 space-y-2 text-sm">
            {active.map((e) => (
              <li key={e.id}>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="h-4 w-4 accent-teal" checked={!excluded.has(e.id)} onChange={(ev) => setExcluded((prev) => { const next = new Set(prev); if (ev.target.checked) next.delete(e.id); else next.add(e.id); return next; })} />
                  {profile.requirements.find((r) => r.id === e.requirementId)?.label} <span className="mono text-ink-3">{shortHash(e.sha256)}</span>
                </label>
              </li>
            ))}
            {active.length === 0 && <li className="text-ink-3">No evidence captured yet.</li>}
          </ul>
          <label className="mt-4 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal" checked={includeRestricted} onChange={(e) => setIncludeRestricted(e.target.checked)} />
            <span>Include restricted customer and contact details in this local file. The file is created on this device only. Anyone you give it to can read these details.</span>
          </label>
        </fieldset>
        <button className="btn btn-primary" onClick={generate} disabled={busy}>{busy ? 'Generating packet…' : willBeDraft ? 'Export draft' : 'Generate packet'}</button>
        {busy && <Spinner label="Building PDF, JSON and ZIP on this device…" />}
        {error && <Notice tone="error" title={error} action={<button className="btn btn-secondary btn-sm" onClick={generate}>Retry export</button>} />}
        {packet && (
          <div className="panel space-y-3 p-4" role="status">
            <p className="font-medium">{packet.status === 'REVIEWED' ? 'Reviewed packet generated.' : 'Draft packet generated.'}</p>
            <p className="text-sm text-ink-3">Snapshot <span className="mono">{shortHash(packet.snapshotHash)}</span> · manifest <span className="mono">{shortHash(packet.manifestHash)}</span>{packet.omitted.length > 0 ? ` · ${packet.omitted.length} items omitted` : ''}</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary btn-sm" onClick={() => void saveFile(packet.pdf, `${base}.pdf`)}>Download PDF</button>
              <button className="btn btn-secondary btn-sm" onClick={() => void saveFile(packet.zip, `${base}.zip`)}>Download ZIP</button>
              <button className="btn btn-secondary btn-sm" onClick={() => void saveFile(packet.json, `${base}.json`)}>Download JSON</button>
            </div>
          </div>
        )}
      </div>
      <section>
        <h2 className="mb-2 font-semibold">Packet history</h2>
        {!history ? <Spinner label="Loading…" /> : history.length === 0 ? <p className="text-ink-3">No packets generated yet.</p> : (
          <ul className="panel divide-y divide-rule text-sm">
            {history.map((p) => (
              <li key={p.id} className="px-4 py-3">
                <p className="font-medium">
                  {p.status === 'superseded' ? 'Superseded' : p.status === 'reviewed' ? 'Reviewed' : 'Draft'} · revision {p.jobRevision}
                </p>
                <p className="text-ink-3">{formatDateTime(p.generatedAt)} · <span className="mono">{shortHash(p.snapshotHash)}</span></p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-sm text-ink-3">PlatePair does not file claims. Packets are evidence for your existing distributor process.</p>
      </section>
    </div>
  );
}
