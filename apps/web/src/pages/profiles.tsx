import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BUILTIN_PROFILES,
  findProfile,
  publishCustomProfile,
  validateCustomProfile,
  type ClaimProfileVersion,
  type CustomProfileDraft,
  type Requirement,
} from '@platepair/domain';
import { useWorkspace } from '../app/layout';
import { EmptyState, Field, Notice, PageHeader, Spinner } from '../components/ui';
import { db, nowIso, todayLocal } from '../storage/db';
import { customProfiles } from '../storage/repo';
import { RequirednessTag } from './job/evidence-slot';

export function ProfilesPage() {
  const { scope, base, workspace } = useWorkspace();
  const custom = useLiveQuery(() => customProfiles(scope), [scope]);
  const all: ClaimProfileVersion[] = [...BUILTIN_PROFILES, ...(custom ?? [])];
  return (
    <>
      <PageHeader
        title="Claim profiles"
        description="Each profile lists what an issuer asks for, taken from its public page, plus PlatePair recommendations labeled as such."
        actions={workspace.role === 'owner' && <Link to={`${base}/profiles/new`} className="btn btn-primary">Create custom profile</Link>}
      />
      <ul className="grid gap-4 md:grid-cols-2">
        {all.map((p) => (
          <li key={p.id} className="panel flex flex-col p-4">
            <p className="eyebrow">{p.origin === 'builtin' ? 'Built-in' : 'Custom'} · version {p.version}</p>
            <h2 className="mt-1 font-semibold">{p.label}</h2>
            <p className="mt-1 text-sm text-ink-2">{p.applicantRole}</p>
            <p className="mt-2 text-sm text-ink-3">
              {p.requirements.filter((r) => r.requiredness === 'issuer_required').length} issuer required ·{' '}
              {p.requirements.filter((r) => r.requiredness === 'recommended').length} recommended ·
              {' '}source checked {p.sourceRefs[0]?.checkedAt}
            </p>
            <Link to={`${base}/profiles/${encodeURIComponent(p.id)}`} className="btn btn-secondary btn-sm mt-4 self-start">View requirements</Link>
          </li>
        ))}
      </ul>
    </>
  );
}

const KIND_LABEL: Record<Requirement['kind'], string> = { field: 'Field', photo: 'Photo', document: 'Document', attestation: 'Confirmation', informational: 'Note' };

export function ProfileDetailPage() {
  const { profileId } = useParams();
  const { scope, base } = useWorkspace();
  const custom = useLiveQuery(() => customProfiles(scope), [scope]);
  if (custom === undefined) return <Spinner label="Loading profile…" />;
  const profile = profileId ? findProfile(decodeURIComponent(profileId), custom) : undefined;
  if (!profile) return <EmptyState title="This claim profile is not saved here. Connect to load it or choose a saved profile." action={<Link to={`${base}/profiles`} className="btn btn-primary">Choose profile</Link>} />;
  const sources = new Map(profile.sourceRefs.map((s) => [s.id, s]));
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm"><Link to={`${base}/profiles`} className="link">Claim profiles</Link></nav>
      <PageHeader eyebrow={`${profile.issuer} · version ${profile.version}`} title={profile.label} description={profile.applicantRole} />
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <section className="panel p-4">
          <h2 className="font-semibold">Sources</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {profile.sourceRefs.map((s) => <li key={s.id}><span className="mono">{s.id}</span> <a className="link" href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a>, checked {s.checkedAt}</li>)}
          </ul>
          {profile.deadlinePolicy && <p className="mt-3 text-sm text-ink-2">Filing window: {profile.deadlinePolicy.note} PlatePair shows this as an advisory date only.</p>}
        </section>
        <section className="panel p-4">
          <h2 className="font-semibold">Check before filing</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{profile.externalReviewNotes.map((n) => <li key={n.id}>{n.text}</li>)}</ul>
        </section>
      </div>
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-rule text-ink-3"><tr><th className="px-4 py-3 font-medium">Requirement</th><th className="px-4 py-3 font-medium">Type</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 font-medium">When</th><th className="px-4 py-3 font-medium">Source</th></tr></thead>
          <tbody className="divide-y divide-rule">
            {profile.requirements.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-2.5"><span className="font-medium">{r.label}</span>{r.privacy === 'restricted' && <span className="tag ml-2 text-ink-2">Restricted</span>}{r.description && <span className="block text-ink-3">{r.description}</span>}</td>
                <td className="px-4 py-2.5">{KIND_LABEL[r.kind]}</td>
                <td className="px-4 py-2.5"><RequirednessTag requirement={r} /></td>
                <td className="px-4 py-2.5 text-ink-3">{r.condition ? `If ${profile.requirements.find((x) => x.key === r.condition!.field)?.label ?? r.condition.field} is "${r.condition.equals}"` : 'Always'}</td>
                <td className="px-4 py-2.5">{r.sourceRefId ? sources.get(r.sourceRefId)?.id : <span className="text-ink-3">PlatePair</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const TEMPLATE: CustomProfileDraft = {
  profileId: '',
  issuer: '',
  label: '',
  claimType: 'compressor_replacement',
  applicantRole: '',
  sourceUrl: 'https://',
  sourceTitle: '',
  sourceCheckedAt: todayLocal(),
  deadline: null,
  notes: [],
  requirements: [
    { id: 'failed.plate_photo', key: 'failed.plate_photo', label: 'Failed compressor rating plate', kind: 'photo', requiredness: 'issuer_required', role: 'failed', maxCount: 1, allowedMimeTypes: ['image/jpeg', 'image/png'], expectedKinds: ['compressor_plate'], description: 'Photograph the entire rating plate.' },
    { id: 'replacement.plate_photo', key: 'replacement.plate_photo', label: 'Replacement compressor rating plate', kind: 'photo', requiredness: 'issuer_required', role: 'replacement', maxCount: 1, allowedMimeTypes: ['image/jpeg', 'image/png'], expectedKinds: ['compressor_plate'], description: 'Photograph the entire rating plate.' },
    { id: 'failed.serial_number', key: 'failed.serial_number', label: 'Failed compressor serial number', kind: 'field', requiredness: 'issuer_required', role: 'failed', fieldType: 'serial', extractKey: 'serial_number', description: '' },
    { id: 'replacement.serial_number', key: 'replacement.serial_number', label: 'Replacement compressor serial number', kind: 'field', requiredness: 'issuer_required', role: 'replacement', fieldType: 'serial', extractKey: 'serial_number', description: '' },
    { id: 'failure_date', key: 'failure_date', label: 'Failure date', kind: 'field', requiredness: 'issuer_required', fieldType: 'date', extractKey: 'failure_date', description: '' },
  ],
};

export function ProfileEditorPage() {
  const { scope, uid, base, workspace } = useWorkspace();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<CustomProfileDraft>(TEMPLATE);
  const [requirementsJson, setRequirementsJson] = useState(JSON.stringify(TEMPLATE.requirements, null, 2));
  const [errors, setErrors] = useState<string[]>([]);
  const [confirmedSources, setConfirmedSources] = useState(false);
  const [previewed, setPreviewed] = useState(false);

  if (workspace.role !== 'owner') return <Notice tone="error">Only the workspace owner can publish profiles.</Notice>;

  const parse = (): CustomProfileDraft | null => {
    try {
      const requirements = JSON.parse(requirementsJson) as Requirement[];
      if (!Array.isArray(requirements)) throw new Error('not array');
      return { ...draft, requirements };
    } catch {
      setErrors(['Requirements must be a valid JSON array.']);
      return null;
    }
  };
  const validate = () => {
    const d = parse();
    if (!d) return;
    const r = validateCustomProfile(d);
    setErrors(r.ok ? [] : r.errors);
    setPreviewed(r.ok);
  };
  const publish = async () => {
    const d = parse();
    if (!d) return;
    const r = validateCustomProfile(d);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    const existing = (await customProfiles(scope)).filter((p) => p.profileId === d.profileId);
    if (BUILTIN_PROFILES.some((p) => p.profileId === d.profileId)) {
      setErrors(['That profile ID belongs to a built-in profile. Choose another.']);
      return;
    }
    const version = existing.reduce((m, p) => Math.max(m, p.version), 0) + 1;
    const profile = publishCustomProfile(d, version, uid, nowIso());
    await db.customProfiles.add({ id: `${scope}:${profile.id}`, accountScope: scope, workspaceId: workspace.id, profile });
    navigate(`${base}/profiles/${encodeURIComponent(profile.id)}`);
  };
  const set = <K extends keyof CustomProfileDraft>(k: K, v: CustomProfileDraft[K]) => { setDraft((d) => ({ ...d, [k]: v })); setPreviewed(false); };

  return (
    <>
      <PageHeader title="Create custom profile" description="Publish a profile only from a source you have read. Published versions cannot be edited; changes create a new version and open jobs keep the version they started with." />
      <div className="grid max-w-5xl gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <Field label="Profile ID" hint="Lowercase letters, digits and hyphens, for example acme-coil-claim.">{(id, d) => <input id={id} aria-describedby={d} className="input mono" value={draft.profileId} onChange={(e) => set('profileId', e.target.value)} />}</Field>
          <Field label="Profile name">{(id) => <input id={id} className="input" value={draft.label} onChange={(e) => set('label', e.target.value)} />}</Field>
          <Field label="Issuer">{(id) => <input id={id} className="input" value={draft.issuer} onChange={(e) => set('issuer', e.target.value)} />}</Field>
          <Field label="Who may file">{(id) => <input id={id} className="input" value={draft.applicantRole} onChange={(e) => set('applicantRole', e.target.value)} />}</Field>
          <Field label="Claim type">{(id) => <input id={id} className="input mono" value={draft.claimType} onChange={(e) => set('claimType', e.target.value)} />}</Field>
          <Field label="Source title">{(id) => <input id={id} className="input" value={draft.sourceTitle} onChange={(e) => set('sourceTitle', e.target.value)} />}</Field>
          <Field label="Source URL">{(id) => <input id={id} type="url" className="input" value={draft.sourceUrl} onChange={(e) => set('sourceUrl', e.target.value)} />}</Field>
          <Field label="Source checked on">{(id) => <input id={id} type="date" className="input" value={draft.sourceCheckedAt} onChange={(e) => set('sourceCheckedAt', e.target.value)} />}</Field>
          <Field label="Notes for the reviewer" hint="One per line. Shown as items to check before filing.">{(id, d) => <textarea id={id} aria-describedby={d} className="input min-h-20" value={draft.notes.join('\n')} onChange={(e) => set('notes', e.target.value.split('\n'))} />}</Field>
        </div>
        <div className="space-y-4">
          <Field label="Requirements (JSON)" hint="Keys use the same names as built-in profiles. Conditions are only {&quot;field&quot;, &quot;equals&quot;} checks. Expressions and unknown properties are rejected.">
            {(id, d) => <textarea id={id} aria-describedby={d} className="input mono min-h-[28rem] text-xs" spellCheck={false} value={requirementsJson} onChange={(e) => { setRequirementsJson(e.target.value); setPreviewed(false); }} />}
          </Field>
        </div>
      </div>
      <div className="mt-6 max-w-5xl space-y-4">
        {errors.length > 0 && <Notice tone="error" title="Fix these before publishing"><ul className="list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul></Notice>}
        {previewed && <Notice tone="ok">The profile is valid.</Notice>}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal" checked={confirmedSources} onChange={(e) => setConfirmedSources(e.target.checked)} />
          I read the source and the requirements above match it. Requirements I added myself are marked as recommended.
        </label>
        <div className="flex gap-2">
          <button className="btn btn-secondary" onClick={validate}>Validate</button>
          <button className="btn btn-primary" disabled={!previewed || !confirmedSources} onClick={publish}>Publish version</button>
          <Link to={`${base}/profiles`} className="btn btn-ghost">Cancel</Link>
        </div>
      </div>
    </>
  );
}
