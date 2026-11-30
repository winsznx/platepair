import { useState } from 'react';
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ClaimProfileVersion, Requirement } from '@platepair/domain';
import { useObjectUrl, useOnline } from '../../app/hooks';
import { useWorkspace } from '../../app/layout';
import { Dialog, Notice, SourceBadge, Spinner, shortHash } from '../../components/ui';
import { cancelReading, readEvidence, type ReadResult } from '../../inference/read-evidence';
import { db, type LocalEvidence } from '../../storage/db';
import { deleteEvidence, getBlob, hasConsent, setConsent } from '../../storage/repo';

const REQUIREDNESS_LABEL: Record<Requirement['requiredness'], string> = {
  issuer_required: 'Issuer required',
  issuer_guidance: 'Issuer guidance',
  product_required: 'PlatePair required',
  recommended: 'Recommended',
  informational: 'Optional',
};

export function RequirednessTag({ requirement }: { requirement: Requirement }) {
  const strong = requirement.requiredness === 'issuer_required' || requirement.requiredness === 'product_required';
  return <span className={`tag ${strong ? 'text-ink' : 'text-ink-3'}`}>{REQUIREDNESS_LABEL[requirement.requiredness]}</span>;
}

function failureCopy(result: Extract<ReadResult, { ok: false }>): { title: string; body: string } {
  switch (result.code) {
    case 'restricted_no_local':
      return { title: 'Local AI is unavailable. Restricted evidence has not been sent to the cloud.', body: 'Enter the details manually, prepare local AI, or allow cloud reading for this item.' };
    case 'local_unavailable':
      return { title: 'Local AI is not ready on this device.', body: 'Prepare it while connected, or enter details manually.' };
    case 'quota':
      return { title: 'AI reading is temporarily unavailable. Your job is saved.', body: 'Enter details manually or try again later.' };
    case 'canceled':
      return { title: 'Reading canceled.', body: 'Your photograph is saved.' };
    case 'timeout':
      return { title: 'Label reading did not complete. Your photograph is saved.', body: 'Reading took longer than 45 seconds.' };
    case 'stale':
      return { title: 'This evidence changed while it was being read.', body: 'The result was discarded. Read the current photo again.' };
    case 'app_check':
      return { title: 'This app could not be verified.', body: 'Reload the page and try again.' };
    case 'network':
      return { title: 'Label reading did not complete. Your photograph is saved.', body: 'The connection failed. Retry when you have a signal.' };
    default:
      return { title: 'Label reading did not complete. Your photograph is saved.', body: result.message.slice(0, 200) };
  }
}

export function EvidenceThumb({ evidence, className = '' }: { evidence: LocalEvidence; className?: string }) {
  const blob = useLiveQuery(() => getBlob(evidence.id, 'derivative'), [evidence.id]);
  const url = useObjectUrl(blob);
  if (!url) return <div className={`flex items-center justify-center bg-canvas text-xs text-ink-3 ${className}`}>No preview</div>;
  return <img src={url} alt={`Saved evidence ${evidence.fileName}`} className={`object-cover ${className}`} />;
}

export function EvidenceSlot({ requirement, evidence, profile, jobId, readOnly }: { requirement: Requirement; evidence: LocalEvidence[]; profile: ClaimProfileVersion; jobId: string; readOnly: boolean }) {
  const { base, uid } = useWorkspace();
  const active = evidence.filter((e) => e.requirementId === requirement.id && e.status === 'active');
  const captureLabel = requirement.role === 'failed' ? 'Capture failed plate' : requirement.role === 'replacement' ? 'Capture replacement plate' : 'Capture evidence';
  const isFull = requirement.maxCount !== undefined && active.length >= requirement.maxCount;
  return (
    <section aria-labelledby={`slot-${requirement.id}`} className="panel p-4" id={`req-${requirement.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id={`slot-${requirement.id}`} className="font-medium">{requirement.label}</h3>
          <p className="text-sm text-ink-3">{requirement.description}</p>
        </div>
        <RequirednessTag requirement={requirement} />
      </div>
      {active.length === 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="tag text-ink-3">● Not captured</span>
          {!readOnly && <Link to={`${base}/jobs/${jobId}/capture/${encodeURIComponent(requirement.id)}`} className="btn btn-primary btn-sm">{captureLabel}</Link>}
        </div>
      ) : (
        <ul className="mt-3 space-y-3">
          {active.map((e) => <EvidenceItem key={e.id} evidence={e} requirement={requirement} profile={profile} uid={uid} readOnly={readOnly} retakeTo={`${base}/jobs/${jobId}/capture/${encodeURIComponent(requirement.id)}?replace=${e.id}`} detailTo={`${base}/jobs/${jobId}/evidence/${e.id}`} />)}
          {!readOnly && !isFull && (
            <li><Link to={`${base}/jobs/${jobId}/capture/${encodeURIComponent(requirement.id)}`} className="btn btn-ghost btn-sm">Add another file</Link></li>
          )}
        </ul>
      )}
    </section>
  );
}

function EvidenceItem({ evidence, requirement, profile, uid, readOnly, retakeTo, detailTo }: { evidence: LocalEvidence; requirement: Requirement; profile: ClaimProfileVersion; uid: string; readOnly: boolean; retakeTo: string; detailTo: string }) {
  const online = useOnline();
  const [result, setResult] = useState<ReadResult | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const cloudAllowed = useLiveQuery(() => hasConsent(evidence, 'cloud_inference'), [evidence.id, evidence.derivativeHash]);
  const latestObservation = useLiveQuery(
    () => db.observations.where('evidenceId').equals(evidence.id).sortBy('createdAt').then((o) => o.at(-1)),
    [evidence.id],
  );
  const reading = evidence.readState === 'reading';

  const read = async (cloudOnly = false) => {
    setResult(null);
    const supportingText = evidence.pageIndex !== undefined ? (await db.settings.get(`pagetext:${evidence.id}`))?.value as string | undefined : undefined;
    setResult(await readEvidence(evidence, requirement, profile, { cloudOnly, supportingText }));
  };

  return (
    <li className="flex flex-col gap-3 rounded-md border border-rule p-3 sm:flex-row">
      <Link to={detailTo} className="shrink-0" aria-label={`Open evidence ${evidence.fileName}`}>
        <EvidenceThumb evidence={evidence} className="h-28 w-full rounded border border-rule sm:w-36" />
      </Link>
      <div className="min-w-0 flex-1 space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tag text-teal">✓ Saved on this device</span>
          <span className="mono text-ink-3" title={evidence.sha256}>{shortHash(evidence.sha256)}</span>
          {evidence.pageIndex !== undefined && <span className="text-ink-3">Page {evidence.pageIndex + 1}</span>}
          {cloudAllowed ? <span className="tag text-amber">Cloud reading allowed</span> : <span className="tag text-ink-2">Restricted</span>}
          {latestObservation && <SourceBadge source={latestObservation.source} />}
        </div>
        {evidence.licenseSource && <p className="text-xs text-ink-3">Sample image source: {evidence.licenseSource}</p>}
        {reading && (
          <div className="flex flex-wrap items-center gap-3">
            <Spinner label="Reading the equipment label… Checking visible model and serial numbers." />
            <button className="btn btn-secondary btn-sm" onClick={() => cancelReading(evidence.id)}>Cancel reading</button>
          </div>
        )}
        {!reading && latestObservation && (
          <p className="text-ink-2">
            Looks like: <span className="font-medium">{latestObservation.inferredKind.replace(/_/g, ' ')}</span>
            {latestObservation.qualityFlags.length > 0 && <> · photo quality: {latestObservation.qualityFlags.join(', ').replace(/_/g, ' ')}</>}
            {latestObservation.status === 'partial' && <> · some values were dropped as invalid</>}
          </p>
        )}
        {result && !result.ok && (() => {
          const copy = failureCopy(result);
          return <Notice tone={result.code === 'canceled' ? 'info' : 'warn'} title={copy.title}>{copy.body}</Notice>;
        })()}
        {result?.ok && (
          <p role="status" className="text-teal">Reading completed in {(result.durationMs / 1000).toFixed(1)} s. Review the extracted fields below.</p>
        )}
        {!readOnly && !reading && (
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm" onClick={() => read(false)}>
              {latestObservation ? 'Read label again' : cloudAllowed ? 'Read label' : 'Read on device'}
            </button>
            {cloudAllowed ? (
              <>
                <button className="btn btn-secondary btn-sm" disabled={!online} onClick={() => read(true)} title={online ? undefined : 'Connect to use the cloud'}>Second opinion in the cloud</button>
                <button className="btn btn-ghost btn-sm" onClick={() => setConsent(evidence, 'cloud_inference', 'revoke', uid)}>Keep on device</button>
              </>
            ) : (
              <button className="btn btn-secondary btn-sm" onClick={() => setConsentOpen(true)}>Allow cloud for this evidence</button>
            )}
            <Link to={retakeTo} className="btn btn-secondary btn-sm">Retake</Link>
            <button className="btn btn-ghost btn-sm text-red" onClick={() => setDeleteOpen(true)}>Delete</button>
          </div>
        )}
        {!cloudAllowed && !readOnly && !reading && (
          <p className="text-xs text-ink-3">Read on this device only. This image and its details will not be sent to cloud AI or shared.</p>
        )}
      </div>
      <Dialog
        open={consentOpen}
        title="Allow cloud reading?"
        onClose={() => setConsentOpen(false)}
        actions={
          <>
            <button className="btn btn-secondary" onClick={() => setConsentOpen(false)}>Keep on device</button>
            <button className="btn btn-primary" onClick={async () => { await setConsent(evidence, 'cloud_inference', 'allow', uid); setConsentOpen(false); }}>Allow cloud for this evidence</button>
          </>
        }
      >
        <p>Allow this evidence to be processed by cloud AI if local AI is unavailable? The image and visible details may be sent to Google.</p>
        <p className="mt-2 text-sm">This covers only this exact image ({shortHash(evidence.derivativeHash)}). It does not share it with your workspace. You can revoke it, but a request already sent cannot be recalled.</p>
      </Dialog>
      <Dialog
        open={deleteOpen}
        title="Delete this evidence?"
        onClose={() => setDeleteOpen(false)}
        actions={
          <>
            <button className="btn btn-secondary" onClick={() => setDeleteOpen(false)}>Keep evidence</button>
            <button className="btn btn-danger" onClick={async () => { await deleteEvidence(evidence.id, uid); setDeleteOpen(false); }}>Delete evidence</button>
          </>
        }
      >
        Delete this evidence? Existing reviewed packets will be invalidated.
      </Dialog>
    </li>
  );
}
