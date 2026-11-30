import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useJobBundle, useObjectUrl } from '../../app/hooks';
import { useWorkspace } from '../../app/layout';
import { EmptyState, Notice, PageHeader, Spinner } from '../../components/ui';
import { EvidenceFileError, MAX_IMAGE_BYTES, MAX_PDF_BYTES, formatBytes, makeDerivative, sha256Blob, sniffType, type CropRect } from '../../lib/image';
import type { OpenedPdf } from '../../lib/pdf';
import { readEvidence } from '../../inference/read-evidence';
import { db, type LocalEvidence } from '../../storage/db';
import { addEvidence } from '../../storage/repo';

interface Sample {
  file: string;
  title: string;
  sourcePage: string;
  author: string;
  license: string;
  kind: string;
}

type Selected = { blob: Blob; name: string; mime: string; license?: string; pdf?: { doc: OpenedPdf; page: number; text: string; original: Blob } };

export function CapturePage() {
  const { jobId, requirementId } = useParams();
  const [params] = useSearchParams();
  const replaceId = params.get('replace') ?? undefined;
  const { scope, uid, base } = useWorkspace();
  const navigate = useNavigate();
  const bundle = useJobBundle(scope, jobId);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'validating' | 'saving' | 'saved'>('idle');
  const [saved, setSaved] = useState<LocalEvidence | null>(null);
  const [samples, setSamples] = useState<Sample[] | null>(null);

  useEffect(() => () => { void selected?.pdf?.doc.close(); }, [selected]);

  if (bundle === undefined) return <Spinner label="Loading…" />;
  const requirement = bundle?.profile.requirements.find((r) => r.id === requirementId);
  if (!bundle || !requirement || (requirement.kind !== 'photo' && requirement.kind !== 'document')) {
    return <EmptyState title="This job is unavailable or you do not have access." action={<Link to={`${base}/jobs`} className="btn btn-primary">Back to jobs</Link>} />;
  }
  const acceptsPdf = requirement.allowedMimeTypes?.includes('application/pdf') ?? false;
  const backTo = `${base}/jobs/${bundle.job.id}`;

  const accept = async (blob: Blob, name: string, license?: string) => {
    setError(null);
    setCrop(null);
    setRotation(0);
    setStatus('validating');
    try {
      const type = await sniffType(blob);
      if (type === 'image/heic') throw new EvidenceFileError('heic', 'HEIC photos are not supported in the browser. Change your camera to "Most compatible" (JPEG) or convert the image first.');
      if (type === null || (type === 'application/pdf' && !acceptsPdf)) throw new EvidenceFileError('unsupported', 'This file cannot be read. Choose a clear JPEG or PNG image, or convert it first.');
      if (type === 'application/pdf') {
        if (blob.size > MAX_PDF_BYTES) throw new EvidenceFileError('too_large', `This PDF is larger than ${formatBytes(MAX_PDF_BYTES)}.`);
        const { openPdf } = await import('../../lib/pdf');
        const doc = await openPdf(blob);
        const page = await doc.renderPage(0);
        setSelected({ blob: page.image, name, mime: type, pdf: { doc, page: 0, text: page.text, original: blob } });
      } else {
        if (blob.size > MAX_IMAGE_BYTES) throw new EvidenceFileError('too_large', `This image is larger than ${formatBytes(MAX_IMAGE_BYTES)}. Choose a smaller image.`);
        setSelected({ blob, name, mime: type, license });
      }
    } catch (err) {
      setSelected(null);
      setError(err instanceof EvidenceFileError ? err.message : 'This file cannot be read. Choose a clear JPEG or PNG image, or convert it first.');
    } finally {
      setStatus('idle');
    }
  };

  const changePage = async (page: number) => {
    if (!selected?.pdf) return;
    setStatus('validating');
    const rendered = await selected.pdf.doc.renderPage(page);
    setSelected({ ...selected, blob: rendered.image, pdf: { ...selected.pdf, page, text: rendered.text } });
    setCrop(null);
    setStatus('idle');
  };

  const save = async () => {
    if (!selected) return;
    setStatus('saving');
    setError(null);
    try {
      const derivative = await makeDerivative(selected.blob, rotation, crop);
      const original = selected.pdf ? selected.pdf.original : selected.blob;
      const [sha, derivativeHash] = await Promise.all([sha256Blob(original), sha256Blob(derivative.blob)]);
      const ev = await addEvidence({
        scope,
        uid,
        jobId: bundle.job.id,
        requirement,
        original,
        originalMime: selected.mime,
        fileName: selected.pdf ? `${selected.name} (page ${selected.pdf.page + 1})` : selected.name,
        derivative,
        sha256: selected.pdf ? `${sha}` : sha,
        derivativeHash,
        pageIndex: selected.pdf?.page,
        replacesEvidenceId: replaceId,
        licenseSource: selected.license,
      });
      if (selected.pdf?.text) await db.settings.put({ key: `pagetext:${ev.id}`, value: selected.pdf.text });
      setSaved(ev);
      setStatus('saved');
    } catch (err) {
      const quota = err instanceof Error && /quota/i.test(err.name + err.message);
      setError(quota ? 'This device is out of storage for PlatePair. Free up space or export and delete old jobs. Nothing was saved.' : err instanceof EvidenceFileError ? err.message : 'The evidence could not be saved on this device. Nothing was lost; try again.');
      setStatus('idle');
    }
  };

  const loadSamples = async () => {
    try {
      const res = await fetch('/samples/manifest.json');
      if (!res.ok) throw new Error('missing');
      setSamples((await res.json()) as Sample[]);
    } catch {
      setSamples([]);
    }
  };

  const pickSample = async (s: Sample) => {
    const res = await fetch(`/samples/${s.file}`);
    if (!res.ok) {
      setError('The sample image could not be loaded. Connect and try again.');
      return;
    }
    await accept(await res.blob(), s.file, `${s.title}, ${s.author}, ${s.license}, ${s.sourcePage}`);
  };

  if (status === 'saved' && saved) {
    return (
      <>
        <PageHeader eyebrow={bundle.job.jobReference} title={requirement.label} />
        <div className="max-w-xl space-y-4">
          <Notice tone="ok" title="Evidence saved on this device." />
          <div className="flex flex-wrap gap-2">
            <button
              className="btn btn-primary"
              onClick={() => {
                void readEvidence(saved, requirement, bundle.profile, { supportingText: selected?.pdf?.text });
                navigate(backTo);
              }}
            >
              Read label
            </button>
            <Link to={backTo} className="btn btn-secondary">Back to job</Link>
          </div>
          <p className="text-sm text-ink-3">Reading uses this device's model unless you allowed cloud reading for this exact image.</p>
        </div>
      </>
    );
  }

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm"><Link to={backTo} className="link">{bundle.job.jobReference}</Link> <span className="text-ink-3">/ capture</span></nav>
      <PageHeader eyebrow={replaceId ? 'Retake' : 'Capture'} title={requirement.label} description={requirement.kind === 'photo' ? 'Photograph the entire rating plate. Keep the model and serial number in focus.' : requirement.description} />
      {replaceId && <div className="mb-4"><Notice tone="info">The new file replaces the current one. The previous file stays in the job history as superseded.</Notice></div>}
      {error && <div className="mb-4"><Notice tone="error" title={error} action={<button className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>Choose another image</button>} /></div>}

      <input ref={cameraRef} type="file" accept="image/jpeg,image/png" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void accept(f, f.name); e.target.value = ''; }} />
      <input ref={fileRef} type="file" accept={acceptsPdf ? 'image/jpeg,image/png,application/pdf' : 'image/jpeg,image/png'} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void accept(f, f.name); e.target.value = ''; }} />

      {!selected ? (
        <div className="max-w-xl space-y-4">
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={() => cameraRef.current?.click()}>Take photo</button>
            <button className="btn btn-secondary" onClick={() => fileRef.current?.click()}>{acceptsPdf ? 'Choose image or PDF' : 'Choose image'}</button>
            <button className="btn btn-ghost" onClick={loadSamples}>Use a sample photo</button>
          </div>
          {status === 'validating' && <Spinner label="Checking the file…" />}
          <p className="text-sm text-ink-3">JPEG or PNG up to {formatBytes(MAX_IMAGE_BYTES)}{acceptsPdf ? `, or PDF up to ${formatBytes(MAX_PDF_BYTES)} and 30 pages` : ''}. The original is kept on this device unchanged. A copy without location metadata is used for reading.</p>
          {samples && (
            samples.length === 0 ? <Notice tone="info">No sample photos are bundled with this build.</Notice> : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {samples.map((s) => (
                  <li key={s.file} className="panel p-3 text-sm">
                    <img src={`/samples/${s.file}`} alt={s.title} className="h-36 w-full rounded object-cover" loading="lazy" />
                    <p className="mt-2 font-medium">{s.title}</p>
                    <p className="text-xs text-ink-3">{s.author}, {s.license}. <a className="link" href={s.sourcePage} target="_blank" rel="noopener noreferrer">Source</a></p>
                    <button className="btn btn-secondary btn-sm mt-2" onClick={() => pickSample(s)}>Use this photo</button>
                  </li>
                ))}
              </ul>
            )
          )}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <CropPreview blob={selected.blob} rotation={rotation} crop={crop} onCrop={setCrop} />
          <div className="space-y-4">
            <p className="text-sm text-ink-2">{selected.name} · {formatBytes(selected.blob.size)}</p>
            {selected.pdf && (
              <div className="flex items-center gap-2">
                <button className="btn btn-secondary btn-sm" disabled={selected.pdf.page === 0} onClick={() => changePage(selected.pdf!.page - 1)}>Previous page</button>
                <span className="text-sm">Page {selected.pdf.page + 1} of {selected.pdf.doc.pageCount}</span>
                <button className="btn btn-secondary btn-sm" disabled={selected.pdf.page + 1 >= selected.pdf.doc.pageCount} onClick={() => changePage(selected.pdf!.page + 1)}>Next page</button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-secondary btn-sm" onClick={() => setRotation(((rotation + 270) % 360) as 0 | 90 | 180 | 270)}>Rotate left</button>
              <button className="btn btn-secondary btn-sm" onClick={() => setRotation(((rotation + 90) % 360) as 0 | 90 | 180 | 270)}>Rotate right</button>
              {crop && <button className="btn btn-ghost btn-sm" onClick={() => setCrop(null)}>Clear crop</button>}
            </div>
            <p className="text-sm text-ink-3">Drag on the image to crop to the label. Rotation is applied when you save.</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" onClick={save} disabled={status === 'saving'}>{status === 'saving' ? 'Saving evidence on this device…' : 'Save evidence'}</button>
              <button className="btn btn-secondary" onClick={() => { setSelected(null); setCrop(null); }}>Retake</button>
              <Link to={backTo} className="btn btn-ghost">Cancel</Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function CropPreview({ blob, rotation, crop, onCrop }: { blob: Blob; rotation: number; crop: CropRect | null; onCrop: (c: CropRect | null) => void }) {
  const url = useObjectUrl(blob);
  const imgRef = useRef<HTMLImageElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const point = (e: PointerEvent) => {
    const rect = imgRef.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(rect.width, e.clientX - rect.left)), y: Math.max(0, Math.min(rect.height, e.clientY - rect.top)), rect };
  };
  const onDown = (e: PointerEvent) => {
    if (rotation !== 0) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = point(e);
    start.current = { x: p.x, y: p.y };
    setDrag({ x: p.x, y: p.y, w: 0, h: 0 });
  };
  const onMove = (e: PointerEvent) => {
    if (!start.current) return;
    const p = point(e);
    setDrag({ x: Math.min(p.x, start.current.x), y: Math.min(p.y, start.current.y), w: Math.abs(p.x - start.current.x), h: Math.abs(p.y - start.current.y) });
  };
  const onUp = () => {
    const img = imgRef.current;
    if (!start.current || !drag || !img) return;
    start.current = null;
    if (drag.w < 20 || drag.h < 20) {
      setDrag(null);
      return;
    }
    const sx = img.naturalWidth / img.clientWidth;
    const sy = img.naturalHeight / img.clientHeight;
    onCrop({ x: Math.round(drag.x * sx), y: Math.round(drag.y * sy), width: Math.round(drag.w * sx), height: Math.round(drag.h * sy) });
  };

  if (!url) return <Spinner label="Loading preview…" />;
  const shown = drag ?? (crop && imgRef.current ? { x: crop.x / (imgRef.current.naturalWidth / imgRef.current.clientWidth), y: crop.y / (imgRef.current.naturalHeight / imgRef.current.clientHeight), w: crop.width / (imgRef.current.naturalWidth / imgRef.current.clientWidth), h: crop.height / (imgRef.current.naturalHeight / imgRef.current.clientHeight) } : null);
  return (
    <div className="panel overflow-hidden p-2">
      <div className="relative mx-auto w-fit touch-none select-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
        <img ref={imgRef} src={url} alt="Preview of the selected evidence" className="max-h-[60vh] max-w-full" style={{ transform: `rotate(${rotation}deg)` }} draggable={false} />
        {shown && rotation === 0 && <div className="pointer-events-none absolute border-2 border-teal bg-teal/10" style={{ left: shown.x, top: shown.y, width: shown.w, height: shown.h }} />}
      </div>
      {rotation !== 0 && <p className="mt-2 text-center text-xs text-ink-3">Set rotation back to upright to crop.</p>}
    </div>
  );
}
