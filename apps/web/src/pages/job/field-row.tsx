import { useState } from 'react';
import { Link } from 'react-router';
import { findingMessage, normalizeIdentifier, type Finding, type Requirement } from '@platepair/domain';
import { useWorkspace } from '../../app/layout';
import { SeverityTag } from '../../components/ui';
import type { LocalEvidence, LocalField } from '../../storage/db';
import { confirmField, setNotApplicable } from '../../storage/repo';
import { RequirednessTag } from './evidence-slot';

export function FieldRow({ requirement, field, evidence, findings, jobId, readOnly }: { requirement: Requirement; field: LocalField | undefined; evidence: LocalEvidence[]; findings: Finding[]; jobId: string; readOnly: boolean }) {
  const { scope, uid, base } = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(field?.confirmedValue ?? '');
  const [error, setError] = useState<string | null>(null);
  const candidates = (field?.candidates ?? []).filter((c) => evidence.some((e) => e.id === c.evidenceId && e.status === 'active'));
  const isIdentifier = requirement.fieldType === 'serial' || requirement.fieldType === 'model' || requirement.extractKey === 'part_number';
  const related = findings.filter((f) => f.status === 'open' && f.affectedFieldKeys.includes(requirement.key) && f.severity !== 'advisory');
  const inputId = `field-${requirement.key}`;

  const save = async (value: string, source: 'candidate' | 'manual') => {
    if (requirement.fieldType === 'date' && value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      setError('Use the date format YYYY-MM-DD.');
      return;
    }
    if (requirement.fieldType === 'count' && value && !/^\d{1,3}$/.test(value)) {
      setError('Enter a whole number.');
      return;
    }
    setError(null);
    await confirmField(scope, jobId, requirement.key, value, uid, source);
    setEditing(false);
  };

  const input = () => {
    if (requirement.fieldType === 'enum') {
      return (
        <select id={inputId} className="input" value={draft} onChange={(e) => setDraft(e.target.value)}>
          <option value="">Choose…</option>
          {requirement.enumValues?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
    }
    if (requirement.fieldType === 'date') return <input id={inputId} type="date" className="input" value={draft} onChange={(e) => setDraft(e.target.value)} />;
    if (requirement.fieldType === 'longtext') return <textarea id={inputId} className="input min-h-20" maxLength={400} value={draft} onChange={(e) => setDraft(e.target.value)} />;
    return <input id={inputId} className={`input ${isIdentifier ? 'mono' : ''}`} maxLength={160} inputMode={requirement.fieldType === 'count' ? 'numeric' : undefined} spellCheck={false} autoCapitalize={isIdentifier ? 'characters' : undefined} value={draft} onChange={(e) => setDraft(e.target.value)} aria-invalid={Boolean(error)} />;
  };

  const display = (value: string) => requirement.enumValues?.find((o) => o.value === value)?.label ?? value;

  return (
    <div className="border-b border-rule py-3 last:border-b-0" id={`req-${requirement.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <label htmlFor={inputId} className="font-medium">{requirement.label}</label>
          {requirement.privacy === 'restricted' && <span className="tag ml-2 text-ink-2">Restricted</span>}
          {requirement.description && <p className="text-sm text-ink-3">{requirement.description}</p>}
        </div>
        <RequirednessTag requirement={requirement} />
      </div>

      {field?.confirmedValue && !editing ? (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className={`${isIdentifier ? 'mono text-base' : ''} rounded bg-teal-tint px-2 py-1`}>{display(field.confirmedValue)}</span>
          <span className="tag text-teal">✓ {field.confirmationSource === 'manual' ? 'Entered manually' : 'Confirmed from evidence'}</span>
          {!readOnly && <button className="btn btn-ghost btn-sm" onClick={() => { setDraft(field.confirmedValue ?? ''); setEditing(true); }}>Edit</button>}
        </div>
      ) : field?.notApplicable && !editing ? (
        <div className="mt-2 flex items-center gap-3">
          <span className="tag text-ink-2">Not applicable</span>
          {!readOnly && <button className="btn btn-ghost btn-sm" onClick={() => setNotApplicable(scope, jobId, requirement.key, uid, false)}>Undo</button>}
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          {candidates.length > 0 && (
            <ul className="space-y-1.5">
              {candidates.map((c) => {
                const ev = evidence.find((e) => e.id === c.evidenceId);
                return (
                  <li key={c.observationId + c.evidenceId} className="flex flex-wrap items-center gap-2 text-sm">
                    {c.state === 'visible' && c.value ? (
                      <>
                        <span className="mono rounded border border-amber/50 bg-amber-tint px-2 py-0.5 text-base">{c.value}</span>
                        <span className="text-ink-3">candidate from <Link className="link" to={`${base}/jobs/${jobId}/evidence/${c.evidenceId}`}>{ev?.fileName ?? 'evidence'}</Link>{isIdentifier && normalizeIdentifier(c.value) !== c.value ? ` (compared as ${normalizeIdentifier(c.value)})` : ''}</span>
                        {!readOnly && <button className="btn btn-secondary btn-sm" onClick={() => save(c.value, 'candidate')}>Confirm {c.value}</button>}
                      </>
                    ) : (
                      <span className="text-ink-2">We could not read this value clearly ({c.state.replace(/_/g, ' ')}).</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {candidates.length > 0 && isIdentifier && <p className="text-xs text-ink-3">Check each character against the plate. The model can misread similar characters such as 0 and O.</p>}
          {!readOnly && (
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-56 flex-1">{input()}</div>
              <button className="btn btn-secondary" disabled={!draft.trim()} onClick={() => save(draft, 'manual')}>{editing ? 'Save' : 'Enter manually'}</button>
              {editing && <button className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button>}
              {!editing && requirement.requiredness !== 'issuer_required' && (
                <button className="btn btn-ghost" onClick={() => setNotApplicable(scope, jobId, requirement.key, uid, true)}>Not applicable</button>
              )}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-red">{error}</p>}
        </div>
      )}
      {related.length > 0 && (
        <ul className="mt-2 space-y-1">
          {related.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2 text-sm"><SeverityTag severity={f.severity} /><span className="text-ink-2">{findingMessage(f)}</span></li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AttestationRow({ requirement, field, jobId, readOnly }: { requirement: Requirement; field: LocalField | undefined; jobId: string; readOnly: boolean }) {
  const { scope, uid } = useWorkspace();
  const checked = field?.confirmedValue === 'yes';
  return (
    <div className="flex items-start justify-between gap-3 border-b border-rule py-3 last:border-b-0" id={`req-${requirement.id}`}>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-5 w-5 accent-teal"
          checked={checked}
          disabled={readOnly}
          onChange={(e) => confirmField(scope, jobId, requirement.key, e.target.checked ? 'yes' : '', uid, 'manual')}
        />
        <span>
          <span className="font-medium">{requirement.label}</span>
          <span className="block text-sm text-ink-3">{requirement.description}</span>
        </span>
      </label>
      <RequirednessTag requirement={requirement} />
    </div>
  );
}
