import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { PublicShell } from '../app/layout';
import { SOURCE_URL } from '../firebase/config';

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="inline-flex items-center gap-2 rounded-full border border-teal/30 bg-teal-tint px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-teal">
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-teal" />
      {children}
    </p>
  );
}

function SplitHeading({ eyebrow, title, children, id }: { eyebrow: string; title: ReactNode; children: ReactNode; id: string }) {
  return (
    <div className="grid items-end gap-6 md:grid-cols-[1.1fr_1fr]">
      <div>
        <Eyebrow>{eyebrow}</Eyebrow>
        <h2 id={id} className="mt-4 text-3xl font-semibold leading-tight tracking-tight md:text-[2.5rem]">{title}</h2>
      </div>
      <p className="max-w-xl text-lg text-ink-2 md:pb-1">{children}</p>
    </div>
  );
}

function Tag({ tone, children }: { tone: 'ok' | 'bad' | 'warn' | 'muted'; children: ReactNode }) {
  const cls = { ok: 'text-teal', bad: 'text-red', warn: 'text-amber', muted: 'text-ink-3' }[tone];
  return <span className={`tag ${cls} bg-paper`}>{children}</span>;
}

function FloatCard({ mark, title, detail, value, tone }: { mark: string; title: string; detail: string; value: string; tone: 'ok' | 'bad' }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-rule bg-paper px-4 py-3 shadow-[0_8px_24px_-12px_rgba(20,43,43,0.35)]">
      <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-base font-semibold ${tone === 'ok' ? 'bg-teal-tint text-teal' : 'bg-red-tint text-red'}`}>{mark}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{title}</p>
        <p className="truncate text-xs text-ink-3">{detail}</p>
      </div>
      <span className={`shrink-0 text-xs font-semibold ${tone === 'ok' ? 'text-teal' : 'text-red'}`}>{value}</span>
    </div>
  );
}

function Window({ title, status, children }: { title: string; status: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-rule bg-paper shadow-[0_24px_48px_-24px_rgba(20,43,43,0.45)]">
      <div className="flex items-center justify-between border-b border-rule bg-canvas px-4 py-2.5 text-xs">
        <span className="flex items-center gap-2 font-medium text-ink-2">
          <span aria-hidden className="flex gap-1"><i className="h-2 w-2 rounded-full bg-rule-strong" /><i className="h-2 w-2 rounded-full bg-rule-strong" /><i className="h-2 w-2 rounded-full bg-rule-strong" /></span>
          {title}
        </span>
        <span className="text-ink-3">{status}</span>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

const WORKFLOW = [
  {
    key: 'capture',
    step: 'Step 1',
    title: 'Capture the right evidence',
    body: 'Choose a claim profile, photograph the required items and review the model and serial numbers.',
    detail: 'Each slot says whether the issuer requires it or PlatePair only recommends it, with the source page and the date it was checked.',
  },
  {
    key: 'correct',
    step: 'Step 2',
    title: 'Correct it on site',
    body: 'See repeated identifiers, missing items and unreadable labels before you pack up.',
    detail: 'Every finding names the exact photo or field and the next action, so the fix happens while the equipment is still in front of you.',
  },
  {
    key: 'package',
    step: 'Step 3',
    title: 'Prepare the claim packet',
    body: 'Confirm the fields, share approved evidence with the office and export the filing packet.',
    detail: 'The packet is a PDF, structured JSON and a ZIP with portal file names and a SHA-256 manifest. Unreviewed packets are marked draft.',
  },
] as const;

function WorkflowMock({ step }: { step: (typeof WORKFLOW)[number]['key'] }) {
  if (step === 'capture') {
    return (
      <Window title="SAMPLE-001 · Ferguson compressor" status="Saved on this device">
        <ul className="divide-y divide-rule text-sm">
          {[
            ['Failed compressor rating plate', 'Issuer required', 'ok', 'Captured'],
            ['Replacement compressor rating plate', 'Issuer required', 'muted', 'Not captured'],
            ['Ferguson invoice for the replacement part', 'Issuer required', 'muted', 'Not captured'],
            ['Equipment rating plate', 'Recommended', 'muted', 'Optional'],
          ].map(([label, req, tone, state]) => (
            <li key={label} className="flex items-center justify-between gap-3 py-2.5">
              <span><span className="block font-medium">{label}</span><span className="text-xs text-ink-3">{req}</span></span>
              <Tag tone={tone as 'ok' | 'muted'}>{tone === 'ok' ? '✓ ' : ''}{state}</Tag>
            </li>
          ))}
        </ul>
        <div className="mt-3 rounded-md border border-amber/40 bg-amber-tint px-3 py-2 text-sm">
          <p className="text-xs text-ink-3">Failed compressor serial number · candidate</p>
          <p className="mono text-base">50681H54116024</p>
        </div>
      </Window>
    );
  }
  if (step === 'correct') {
    return (
      <Window title="Issues · 2 must fix" status="Revision 6">
        <ul className="space-y-2.5 text-sm">
          <li className="rounded-md border border-red/30 bg-red-tint/60 p-3">
            <span className="tag bg-paper text-red">■ Must fix · R03</span>
            <p className="mt-1.5">This is the same image already used for failed compressor rating plate.</p>
            <span className="mt-2 inline-flex rounded-md bg-teal px-3 py-1.5 text-xs font-medium text-white">Capture replacement compressor rating plate again</span>
          </li>
          <li className="rounded-md border border-amber/40 bg-amber-tint/60 p-3">
            <span className="tag bg-paper text-amber">▲ Needs review · R05</span>
            <p className="mt-1.5">The failed (17A1O34567) and replacement (17A1034567) serial numbers differ by one character. Review both.</p>
          </li>
        </ul>
      </Window>
    );
  }
  return (
    <Window title="Export · revision 9" status="Reviewed">
      <ul className="divide-y divide-rule text-sm">
        {[
          ['claim.pdf', 'Cover, field sheet, checklist, photo appendix'],
          ['claim.json', 'Fields with sources and findings'],
          ['attachments/required/01-failed-compressor-plate.jpg', 'Portal file'],
          ['attachments/required/02-replacement-compressor-plate.jpg', 'Portal file'],
          ['manifest.json', 'SHA-256 of every file'],
        ].map(([f, d]) => (
          <li key={f} className="flex flex-wrap items-baseline justify-between gap-2 py-2"><span className="mono text-xs">{f}</span><span className="text-xs text-ink-3">{d}</span></li>
        ))}
      </ul>
      <p className="mt-3 rounded-md bg-teal-tint px-3 py-2 text-sm text-teal">Packet ready to file. Submit it through your distributor's existing process.</p>
    </Window>
  );
}

function WorkflowPanel() {
  const [active, setActive] = useState<(typeof WORKFLOW)[number]['key']>('capture');
  return (
    <div className="mt-10 grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
      <div role="tablist" aria-label="Workflow steps" className="flex flex-col gap-3">
        {WORKFLOW.map((w) => {
          const selected = w.key === active;
          return (
            <button
              key={w.key}
              role="tab"
              aria-selected={selected}
              aria-controls="workflow-panel"
              onClick={() => setActive(w.key)}
              className={`rounded-xl border p-5 text-left transition-colors ${selected ? 'border-teal bg-paper shadow-[0_12px_32px_-20px_rgba(20,105,93,0.6)]' : 'border-rule bg-transparent hover:bg-paper'}`}
            >
              <span className="mono text-xs text-teal">{w.step}</span>
              <span className="mt-1 block text-lg font-semibold">{w.title}</span>
              <span className="mt-1 block text-ink-2">{w.body}</span>
              {selected && <span className="mt-3 block border-t border-rule pt-3 text-sm text-ink-3">{w.detail}</span>}
            </button>
          );
        })}
      </div>
      <div id="workflow-panel" role="tabpanel" className="rounded-2xl border border-rule bg-[linear-gradient(135deg,#e3efec,#f6f7f5_55%)] p-5 md:p-8" aria-live="polite">
        <WorkflowMock step={active} />
      </div>
    </div>
  );
}

const FAQS = [
  {
    q: 'Does PlatePair decide whether a claim is approved?',
    a: 'No. It checks that the evidence is complete and consistent with the claim profile. The distributor decides eligibility through its own process.',
  },
  {
    q: 'What happens to a photo when local AI is not ready?',
    a: 'Nothing leaves the device. Restricted photos are read only with the on-device model. You can enter the value manually, prepare local AI, or allow cloud reading for that one photo.',
  },
  {
    q: 'Can the model mark a serial number as correct?',
    a: 'No. Model readings are candidates. A person confirms each identifier, and the duplicate and matching-serial checks run on confirmed values and file hashes, not on the model.',
  },
  {
    q: 'Which distributors are covered?',
    a: 'Ferguson HVAC compressor replacement, ARRCO authorized distributor claims and Solair single-part claims, each summarized from the public page and dated. Owners can publish reviewed custom profiles.',
  },
];

export function LandingPage() {
  return (
    <PublicShell>
      <section className="relative overflow-hidden border-b border-rule">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(20,43,43,0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(20,43,43,0.05)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
        <div className="relative mx-auto max-w-6xl px-4 pb-14 pt-16 text-center md:px-8 md:pt-20">
          <Eyebrow>Warranty evidence for HVAC contractors</Eyebrow>
          <h1 className="mx-auto mt-5 max-w-4xl text-4xl font-semibold leading-[1.08] tracking-tight md:text-6xl">
            Catch warranty evidence mistakes before you leave the job site.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-ink-2">
            Photograph the failed part, replacement part and equipment rating plates. PlatePair reads visible identifiers, checks your claim requirements and shows what still needs a photograph or confirmation.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/demo" className="btn btn-primary">Open a sample claim</Link>
            <Link to="/register" className="btn btn-secondary">Create a workspace</Link>
          </div>
          <p className="mt-4 text-sm text-ink-3">Local AI works on supported, prepared devices. Cloud processing is optional per evidence item.</p>

          <div className="mt-12 grid gap-5 text-left md:grid-cols-[0.85fr_1.15fr]">
            <div className="flex flex-col justify-center gap-3 rounded-2xl border border-rule bg-[linear-gradient(160deg,#ffffff,#eef2f0)] p-6">
              <FloatCard mark="✓" title="Failed plate read on this device" detail="SDK source: on_device · 50681H54116024" value="Candidate" tone="ok" />
              <FloatCard mark="!" title="Replacement slot uses the same photo" detail="SHA-256 400cd3746b matches the failed plate" value="Retake" tone="bad" />
              <FloatCard mark="✓" title="Cloud reading allowed for one photo" detail="SDK source: in_cloud · gemini-3.5-flash-lite" value="Consented" tone="ok" />
            </div>
            <div className="relative rounded-2xl border border-rule bg-[linear-gradient(135deg,#14695d,#0e5249)] p-5 md:p-8">
              <Window title="SAMPLE-001 · Ferguson HVAC compressor replacement" status="Needs correction">
                <ul className="divide-y divide-rule text-sm">
                  <li className="flex items-center justify-between py-2"><span>Failed compressor rating plate</span><Tag tone="ok">✓ Read on this device</Tag></li>
                  <li className="flex items-center justify-between py-2"><span>Replacement compressor rating plate</span><Tag tone="bad">■ Same image</Tag></li>
                  <li className="flex items-center justify-between py-2"><span>Ferguson invoice</span><Tag tone="muted">● Missing</Tag></li>
                  <li className="flex items-center justify-between py-2"><span>Repair date</span><Tag tone="ok">✓ Confirmed</Tag></li>
                </ul>
              </Window>
              <div className="absolute -bottom-5 right-6 hidden w-60 rounded-lg border border-rule bg-paper p-3 shadow-lg sm:block">
                <p className="text-xs font-semibold">Required evidence</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas"><span className="block h-full w-1/2 rounded-full bg-teal" /></div>
                <p className="mt-1.5 flex justify-between text-xs text-ink-3"><span>2 of 4 issuer items</span><span className="font-semibold text-red">2 open</span></p>
              </div>
            </div>
          </div>

          <div className="mt-14 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-ink-3">
            <span>Built on</span>
            {['Firebase AI Logic', 'Gemini Nano in Chrome', 'Gemini Nano on Android', 'App Check', 'Firestore'].map((s, i) => (
              <span key={s} className="flex items-center gap-6">{i > 0 && <i aria-hidden className="h-4 w-px bg-rule-strong" />}<span className="font-medium text-ink-2">{s}</span></span>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="workflow" className="border-b border-rule">
        <div className="mx-auto max-w-6xl px-4 py-20 md:px-8">
          <SplitHeading id="workflow" eyebrow="How a job runs" title={<>From the plant room to the warranty office</>}>
            A cached form cannot read a new photograph. PlatePair reads it on the device, checks it against the claim profile and tells the technician exactly what to fix.
          </SplitHeading>
          <WorkflowPanel />
        </div>
      </section>

      <section aria-labelledby="example" className="border-b border-rule bg-paper">
        <div className="mx-auto max-w-6xl px-4 py-20 md:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <Eyebrow>The checks that matter</Eyebrow>
            <h2 id="example" className="mt-4 text-3xl font-semibold tracking-tight md:text-[2.5rem]">Two photographs. One serial number.</h2>
            <p className="mt-3 text-lg text-ink-2">If a replacement plate appears to match the failed part, PlatePair flags the conflict and asks you to check the replacement plate.</p>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            <article className="flex flex-col rounded-2xl border border-rule bg-canvas p-6">
              <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-tint font-semibold text-red">≡</span>
              <h3 className="mt-4 text-lg font-semibold">Same photo, two roles</h3>
              <p className="mt-1 text-ink-2">The file hash matches across the failed and replacement slots. Blocked until a new photo is taken.</p>
              <div className="mt-5 space-y-2 rounded-lg border border-rule bg-paper p-3 text-sm">
                <div className="flex justify-between"><span className="text-ink-3">Failed plate</span><span className="mono">400cd3746b</span></div>
                <div className="flex justify-between"><span className="text-ink-3">Replacement plate</span><span className="mono text-red">400cd3746b</span></div>
              </div>
            </article>
            <article className="flex flex-col rounded-2xl border-2 border-teal bg-paper p-6 shadow-[0_20px_40px_-28px_rgba(20,105,93,0.7)]">
              <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-tint font-semibold text-teal">=</span>
              <h3 className="mt-4 text-lg font-semibold">Matching confirmed serials</h3>
              <p className="mt-1 text-ink-2">The failed and replacement serial numbers match. Check the replacement rating plate.</p>
              <div className="mt-5 space-y-2 rounded-lg border border-rule bg-canvas p-3 text-sm">
                <div className="flex justify-between"><span className="text-ink-3">Failed</span><span className="mono">50681H54116024</span></div>
                <div className="flex justify-between"><span className="text-ink-3">Replacement</span><span className="mono text-red">50681h54116024</span></div>
                <p className="border-t border-rule pt-2 text-xs text-ink-3">Compared after trimming and uppercasing. Leading zeros and dashes are kept.</p>
              </div>
            </article>
            <article className="flex flex-col rounded-2xl border border-rule bg-canvas p-6">
              <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-tint font-semibold text-amber">≈</span>
              <h3 className="mt-4 text-lg font-semibold">One character apart</h3>
              <p className="mt-1 text-ink-2">The letter O and the digit 0 are never treated as the same. A one-character difference goes to review.</p>
              <div className="mt-5 space-y-2 rounded-lg border border-rule bg-paper p-3 text-sm">
                <div className="flex justify-between"><span className="text-ink-3">Failed</span><span className="mono">17A1<b className="text-amber">O</b>34567</span></div>
                <div className="flex justify-between"><span className="text-ink-3">Replacement</span><span className="mono">17A1<b className="text-amber">0</b>34567</span></div>
              </div>
            </article>
          </div>
          <div className="mt-10 text-center"><Link to="/demo" className="btn btn-primary">Try the evidence check</Link></div>
        </div>
      </section>

      <section aria-labelledby="hybrid" className="border-b border-rule">
        <div className="mx-auto max-w-6xl px-4 py-20 md:px-8">
          <SplitHeading id="hybrid" eyebrow="Hybrid inference" title="Work with or without a signal.">
            On supported devices, label reading can run on the device. When local AI is unavailable, approved evidence can use Firebase AI Logic cloud inference. Restricted evidence stays out of cloud inference and sync.
          </SplitHeading>
          <div className="mt-12 grid gap-5 md:grid-cols-2">
            <article className="rounded-2xl border border-rule bg-paper p-6">
              <h3 className="text-lg font-semibold">Where each photo can be read</h3>
              <p className="mt-1 text-ink-2">Permission is per photo and bound to its SHA-256. A retaken photo starts restricted again.</p>
              <table className="mt-5 w-full text-left text-sm">
                <caption className="sr-only">How each evidence item is processed</caption>
                <thead><tr className="border-b border-rule-strong text-ink-3"><th scope="col" className="py-2 pr-3 font-medium">Permission</th><th scope="col" className="py-2 pr-3 font-medium">Local AI ready</th><th scope="col" className="py-2 font-medium">Local AI unavailable</th></tr></thead>
                <tbody>
                  <tr className="border-b border-rule"><th scope="row" className="py-3 pr-3 font-medium">Restricted (default)</th><td className="py-3 pr-3">Read on this device</td><td className="py-3">Not sent anywhere. Enter details manually.</td></tr>
                  <tr><th scope="row" className="py-3 pr-3 font-medium">Cloud allowed for this photo</th><td className="py-3 pr-3">Read on this device</td><td className="py-3">Read in the cloud through Firebase AI Logic</td></tr>
                </tbody>
              </table>
              <Link to="/settings/device" className="link mt-5 inline-block text-sm">Check device support</Link>
            </article>
            <article className="rounded-2xl border border-rule bg-ink p-6 text-canvas">
              <h3 className="text-lg font-semibold">The source comes from the SDK</h3>
              <p className="mt-1 text-canvas/75">The badge shows the SDK's own <span className="mono">inferenceSource</span>, never a guess from the network state.</p>
              <pre className="mono mt-5 overflow-x-auto rounded-lg bg-black/30 p-4 text-[12.5px] leading-relaxed text-canvas/90"><code>{`getGenerativeModel(ai, {
  mode: InferenceMode.ONLY_ON_DEVICE,   // restricted
  onDeviceParams,
});
getGenerativeModel(ai, {
  mode: InferenceMode.PREFER_ON_DEVICE, // allowed photo
  onDeviceParams,
  inCloudParams: { model: 'gemini-3.5-flash-lite' },
});
result.response.inferenceSource // 'on_device' | 'in_cloud'`}</code></pre>
            </article>
          </div>
        </div>
      </section>

      <section aria-labelledby="handoff" className="border-b border-rule bg-paper">
        <div className="mx-auto max-w-6xl px-4 py-20 md:px-8">
          <SplitHeading id="handoff" eyebrow="Field to office" title="Give the office the evidence it needs.">
            Share approved records for review. Export a PDF, field data and original or approved evidence attachments for your existing warranty process.
          </SplitHeading>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              ['Ferguson', 'HVAC compressor replacement', 'Failed and replacement plate photos, Ferguson invoice, valid serial, 30-day filing window.'],
              ['ARRCO', 'Authorized distributor claim', 'Three required installation photos up to 10 MB each, both compressor serials, return reason.'],
              ['Solair', 'Compressor, single part', 'Unit model and serial, failed and replacement part serials, one part per claim, 90-day window.'],
            ].map(([issuer, type, copy]) => (
              <article key={issuer} className="rounded-2xl border border-rule bg-canvas p-6">
                <p className="text-xs font-semibold uppercase tracking-wide text-teal">{type}</p>
                <h3 className="mt-2 text-lg font-semibold">{issuer}</h3>
                <p className="mt-2 text-sm text-ink-2">{copy}</p>
              </article>
            ))}
          </div>
          <div className="mt-5 grid gap-5 md:grid-cols-[1fr_1fr]">
            <Window title="Office review · revision 9" status="Shared through Firestore">
              <p className="text-sm">Confirmed fields, findings and photo fingerprints arrive from the technician's device. The reviewer approves or returns that exact revision.</p>
              <div className="mt-3 flex flex-wrap gap-2"><span className="rounded-md bg-teal px-3 py-1.5 text-xs font-medium text-white">Approve this revision</span><span className="rounded-md border border-rule-strong px-3 py-1.5 text-xs font-medium">Return for correction</span></div>
            </Window>
            <div className="flex flex-col justify-center rounded-2xl border border-rule bg-canvas p-6">
              <p className="text-sm text-ink-2">Restricted customer details never sync. Photos stay on the technician's device in this deployment, and the reviewer matches them by SHA-256.</p>
              <Link to="/demo" className="btn btn-secondary mt-5 self-start">View a sample packet</Link>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="faq" className="border-b border-rule">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 md:grid-cols-[0.8fr_1.2fr] md:px-8">
          <div>
            <Eyebrow>Questions</Eyebrow>
            <h2 id="faq" className="mt-4 text-3xl font-semibold tracking-tight">What PlatePair does and does not decide</h2>
          </div>
          <div className="divide-y divide-rule border-y border-rule">
            {FAQS.map((f) => (
              <details key={f.q} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {f.q}
                  <span aria-hidden className="text-xl text-teal transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-ink-2">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <footer className="bg-ink text-canvas">
        <div className="mx-auto max-w-6xl px-4 py-16 md:px-8">
          <div className="rounded-2xl border border-canvas/15 bg-[linear-gradient(135deg,rgba(20,105,93,0.55),rgba(20,43,43,0.2))] p-8 text-center md:p-12">
            <h2 className="text-3xl font-semibold tracking-tight">Prepare your next warranty claim.</h2>
            <p className="mx-auto mt-3 max-w-xl text-canvas/80">Start with the sample claim, then create a workspace for your own jobs.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link to="/register" className="btn bg-canvas text-ink hover:bg-paper">Create a workspace</Link>
              <Link to="/demo" className="btn border border-canvas/40 text-canvas hover:bg-canvas/10">Open a sample claim</Link>
            </div>
          </div>
          <nav aria-label="Footer" className="mt-10 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <Link to="/sign-in" className="underline-offset-4 hover:underline">Sign in</Link>
            <Link to="/settings/device" className="underline-offset-4 hover:underline">Device requirements</Link>
            <Link to="/help#privacy" className="underline-offset-4 hover:underline">Privacy and data handling</Link>
            <a href={SOURCE_URL} className="underline-offset-4 hover:underline">Source code</a>
            <Link to="/help#sources" className="underline-offset-4 hover:underline">Claim profile sources</Link>
          </nav>
          <p className="mt-6 text-sm text-canvas/70">Independent tool. Does not approve warranties or replace safety procedures.</p>
        </div>
      </footer>
    </PublicShell>
  );
}
