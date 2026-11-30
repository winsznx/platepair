import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ComponentRole } from '@platepair/domain';
import { useJobBundle, useObjectUrl } from '../app/hooks';
import { useWorkspace } from '../app/layout';
import { EmptyState, PageHeader, SourceBadge, Spinner, formatDateTime } from '../components/ui';
import { formatBytes } from '../lib/image';
import { db } from '../storage/db';
import { getBlob, linkEvidenceComponent } from '../storage/repo';

export function EvidenceDetailPage() {
  const { jobId, evidenceId } = useParams();
  const { scope, base } = useWorkspace();
  const bundle = useJobBundle(scope, jobId);
  const [view, setView] = useState<'derivative' | 'original'>('derivative');
  const ev = useLiveQuery(() => (evidenceId ? db.evidence.get(evidenceId) : undefined), [evidenceId]);
  const blob = useLiveQuery(() => (evidenceId ? getBlob(evidenceId, view) : undefined), [evidenceId, view]);
  const observations = useLiveQuery(() => (evidenceId ? db.observations.where('evidenceId').equals(evidenceId).reverse().sortBy('createdAt') : []), [evidenceId]);
  const consents = useLiveQuery(() => (evidenceId ? db.consents.where('evidenceId').equals(evidenceId).sortBy('at') : []), [evidenceId]);
  const url = useObjectUrl(blob && blob.type !== 'application/pdf' ? blob : null);

  if (bundle === undefined || ev === undefined) return <Spinner label="Loading evidence…" />;
  if (!bundle || !ev || ev.accountScope !== scope || ev.jobId !== jobId) {
    return <EmptyState title="This evidence is unavailable or you do not have access." action={<Link to={`${base}/jobs`} className="btn btn-primary">Back to jobs</Link>} />;
  }
  const req = bundle.profile.requirements.find((r) => r.id === ev.requirementId);
  const isDocument = req?.kind === 'document';
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm"><Link to={`${base}/jobs/${bundle.job.id}`} className="link">{bundle.job.jobReference}</Link> <span className="text-ink-3">/ evidence</span></nav>
      <PageHeader eyebrow={ev.status === 'active' ? 'Active evidence' : ev.status === 'superseded' ? 'Superseded evidence' : 'Deleted evidence'} title={req?.label ?? 'Evidence'} />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="panel p-2">
          <div className="mb-2 flex gap-2 px-2 pt-1" role="group" aria-label="Image version">
            <button className={`btn btn-sm ${view === 'derivative' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setView('derivative')}>Copy used for reading</button>
            <button className={`btn btn-sm ${view === 'original' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setView('original')}>Original</button>
          </div>
          {ev.status === 'deleted' ? <p className="p-6 text-ink-3">The files were removed from this device.</p> : url ? <img src={url} alt={`${req?.label ?? 'Evidence'} full size`} className="mx-auto max-h-[70vh]" /> : blob?.type === 'application/pdf' ? <p className="p-6 text-ink-3">The original is a PDF. Page {(ev.pageIndex ?? 0) + 1} was rendered for reading.</p> : <Spinner label="Loading image…" />}
        </div>
        <div className="space-y-4 text-sm">
          <dl className="panel divide-y divide-rule">
            {[
              ['File', ev.fileName],
              ['Original SHA-256', ev.sha256],
              ['Reading copy SHA-256', ev.derivativeHash],
              ['Original size', `${formatBytes(ev.bytes)} · ${ev.originalMime}`],
              ['Reading copy', `${ev.width} × ${ev.height} px · ${formatBytes(ev.derivedBytes)} · metadata removed`],
              ['Saved', formatDateTime(ev.capturedAt)],
              ['Privacy', ev.privacyLabel === 'restricted' ? 'Restricted to this device' : 'Cloud reading allowed for this exact copy'],
              ...(ev.licenseSource ? [['Sample source', ev.licenseSource]] : []),
              ...(ev.parentEvidenceId ? [['Replaces', ev.parentEvidenceId.slice(0, 8)]] : []),
            ].map(([k, v]) => (
              <div key={k} className="grid grid-cols-[9rem_1fr] gap-2 px-3 py-2"><dt className="text-ink-3">{k}</dt><dd className="mono break-all text-xs">{v}</dd></div>
            ))}
          </dl>
          {isDocument && ev.status === 'active' && (
            <label className="block">
              <span className="label">Which component does this document describe?</span>
              <select className="input" value={ev.linkedComponent ?? ''} onChange={(e) => linkEvidenceComponent(ev.id, (e.target.value || null) as ComponentRole | null)}>
                <option value="">Not linked to a component</option>
                <option value="replacement">Replacement component</option>
                <option value="failed">Failed component</option>
                <option value="base_unit">Equipment</option>
              </select>
              <span className="hint block">Model and serial values read from a linked document are compared with the confirmed plate values. Read the document again after linking.</span>
            </label>
          )}
          <section>
            <h2 className="mb-2 font-semibold">Readings</h2>
            {!observations?.length ? <p className="text-ink-3">Not read yet.</p> : (
              <ul className="space-y-3">
                {observations.map((o) => (
                  <li key={o.id} className="panel p-3">
                    <div className="flex flex-wrap items-center gap-2"><SourceBadge source={o.source} /><span className="text-ink-3">{formatDateTime(o.createdAt)}</span></div>
                    <p className="mt-1">Kind: {o.inferredKind.replace(/_/g, ' ')}{o.qualityFlags.length ? ` · ${o.qualityFlags.join(', ')}` : ''}</p>
                    <table className="mt-2 w-full text-left text-xs">
                      <tbody>
                        {o.extractedFields.map((f) => (
                          <tr key={f.key} className="border-t border-rule"><td className="py-1 pr-2 text-ink-3">{f.key.replace(/_/g, ' ')}</td><td className="mono py-1">{f.raw ?? `(${f.state.replace(/_/g, ' ')})`}</td></tr>
                        ))}
                      </tbody>
                    </table>
                    {o.notes.length > 0 && <p className="mt-1 text-xs text-ink-3">Model notes (untrusted): {o.notes.join(' · ')}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h2 className="mb-2 font-semibold">Permission history</h2>
            {!consents?.length ? <p className="text-ink-3">No permissions granted. This evidence is restricted.</p> : (
              <ul className="space-y-1">{consents.map((c) => <li key={c.id}>{c.kind === 'cloud_inference' ? 'Cloud reading' : 'Workspace sharing'} {c.decision === 'allow' ? 'allowed' : 'revoked'} · {formatDateTime(c.at)}</li>)}</ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
