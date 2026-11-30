import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <div className="mt-1 max-w-2xl text-ink-2">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="panel flex flex-col items-start gap-3 px-6 py-10">
      <h2 className="text-lg font-semibold">{title}</h2>
      {body && <p className="max-w-xl text-ink-2">{body}</p>}
      {action}
    </div>
  );
}

export function Notice({ tone = 'info', title, children, action }: { tone?: 'info' | 'warn' | 'error' | 'ok'; title?: string; children?: ReactNode; action?: ReactNode }) {
  const styles = {
    info: 'border-rule-strong bg-paper',
    warn: 'border-amber/40 bg-amber-tint',
    error: 'border-red/40 bg-red-tint',
    ok: 'border-teal/40 bg-teal-tint',
  }[tone];
  const icon = { info: 'i', warn: '!', error: '×', ok: '✓' }[tone];
  const iconColor = { info: 'text-ink-2', warn: 'text-amber', error: 'text-red', ok: 'text-teal' }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex gap-3 rounded-md border px-4 py-3 ${styles}`}>
      <span aria-hidden className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-xs font-semibold ${iconColor}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className="text-sm text-ink-2">{children}</div>}
        {action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-2 text-ink-2">
      <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-rule-strong border-t-teal" />
      {label}
    </span>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      {children(id, describedBy)}
      {hint && <p id={hintId} className="hint">{hint}</p>}
      {error && <p id={errorId} className="mt-1 text-sm text-red">{error}</p>}
    </div>
  );
}

export function Dialog({ open, title, children, onClose, actions }: { open: boolean; title: string; children: ReactNode; onClose: () => void; actions: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-rule bg-paper p-0 text-ink shadow-xl backdrop:bg-ink/40"
    >
      <div className="p-6">
        <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
        <div className="mt-2 text-ink-2">{children}</div>
        <div className="mt-6 flex flex-wrap justify-end gap-2">{actions}</div>
      </div>
    </dialog>
  );
}

export function SourceBadge({ source }: { source: string | null | undefined }) {
  if (source === 'ON_DEVICE') return <span className="tag text-teal">Read on this device</span>;
  if (source === 'IN_CLOUD') return <span className="tag text-amber">Read in the cloud</span>;
  if (source === 'MANUAL') return <span className="tag text-ink-2">Entered manually</span>;
  if (source === 'UNKNOWN') return <span className="tag text-ink-2">Execution location could not be verified</span>;
  return null;
}

export function SeverityTag({ severity }: { severity: 'blocking' | 'review' | 'advisory' }) {
  const map = {
    blocking: ['Must fix', 'text-red', '■'],
    review: ['Needs review', 'text-amber', '▲'],
    advisory: ['Advisory', 'text-ink-2', '●'],
  } as const;
  const [label, color, glyph] = map[severity];
  return (
    <span className={`tag ${color}`}>
      <span aria-hidden>{glyph}</span>
      {label}
    </span>
  );
}

export function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link to={to} className="link">{children}</Link>;
}

export function shortHash(hash: string): string {
  return hash.slice(0, 10);
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
