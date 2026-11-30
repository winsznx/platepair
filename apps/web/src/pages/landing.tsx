import { Link } from 'react-router';
import { PublicShell } from '../app/layout';
import { SOURCE_URL } from '../firebase/config';

function PlateSketch({ label, serial, tone }: { label: string; serial: string; tone: 'ok' | 'conflict' }) {
  return (
    <figure className="rounded-md border border-rule bg-paper p-3">
      <figcaption className="text-xs font-medium uppercase tracking-wide text-ink-3">{label}</figcaption>
      <div className="mt-2 rounded border border-ink/20 bg-canvas px-3 py-2 font-mono text-sm leading-relaxed text-ink">
        <div>MODEL <span className="text-ink-2">ZP31K5E-PFV</span></div>
        <div className={tone === 'conflict' ? 'rounded bg-red-tint px-1 text-red' : ''}>
          SERIAL <span>{serial}</span>
        </div>
      </div>
    </figure>
  );
}

export function LandingPage() {
  return (
    <PublicShell>
      <section className="border-b border-rule">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 md:grid-cols-[1.15fr_1fr] md:px-8 md:py-20">
          <div>
            <p className="eyebrow">Warranty evidence for HVAC contractors</p>
            <h1 className="mt-3 text-4xl font-semibold leading-tight tracking-tight md:text-5xl">
              Catch warranty evidence mistakes before you leave the job site.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-ink-2">
              Photograph the failed part, replacement part and equipment rating plates. PlatePair reads visible identifiers, checks your claim requirements and shows what still needs a photograph or confirmation.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/demo" className="btn btn-primary">Open a sample claim</Link>
              <Link to="/register" className="btn btn-secondary">Create a workspace</Link>
            </div>
            <p className="mt-4 text-sm text-ink-3">Local AI works on supported, prepared devices. Cloud processing is optional per evidence item.</p>
          </div>
          <div className="panel self-center p-5">
            <div className="flex items-center justify-between border-b border-rule pb-3">
              <p className="font-medium">Ferguson HVAC compressor replacement</p>
              <span className="tag text-amber">▲ Needs correction</span>
            </div>
            <ul className="mt-3 space-y-2 text-sm">
              <li className="flex items-center justify-between"><span>Failed compressor rating plate</span><span className="tag text-teal">✓ Captured</span></li>
              <li className="flex items-center justify-between"><span>Replacement compressor rating plate</span><span className="tag text-red">■ Same serial</span></li>
              <li className="flex items-center justify-between"><span>Ferguson invoice</span><span className="tag text-ink-2">● Missing</span></li>
              <li className="flex items-center justify-between"><span>Repair date</span><span className="tag text-teal">✓ Confirmed</span></li>
            </ul>
            <p className="mt-4 text-xs text-ink-3">Illustration of the job checklist layout.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="workflow" className="border-b border-rule bg-paper">
        <div className="mx-auto max-w-6xl px-4 py-14 md:px-8">
          <h2 id="workflow" className="text-2xl font-semibold tracking-tight">From the plant room to the warranty office</h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3">
            {[
              ['1', 'Capture the right evidence', 'Choose a claim profile, photograph the required items and review the model and serial numbers.'],
              ['2', 'Correct it on site', 'See repeated identifiers, missing items and unreadable labels before you pack up.'],
              ['3', 'Prepare the claim packet', 'Confirm the fields, share approved evidence with the office and export the filing packet.'],
            ].map(([n, title, body]) => (
              <li key={n} className="border-t-2 border-teal pt-4">
                <p className="mono text-sm text-teal">Step {n}</p>
                <h3 className="mt-1 text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-ink-2">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="example" className="border-b border-rule">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 md:grid-cols-2 md:px-8">
          <div>
            <h2 id="example" className="text-2xl font-semibold tracking-tight">Two photographs. One serial number.</h2>
            <p className="mt-3 text-ink-2">If a replacement plate appears to match the failed part, PlatePair flags the conflict and asks you to check the replacement plate.</p>
            <p className="mt-3 text-ink-2">Model numbers can legitimately match. Serial numbers are compared character by character, so <span className="mono">0O17</span> and <span className="mono">0017</span> are never treated as the same.</p>
            <Link to="/demo" className="btn btn-primary mt-6">Try the evidence check</Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <PlateSketch label="Failed compressor" serial="17A1234567" tone="ok" />
            <PlateSketch label="Replacement compressor" serial="17A1234567" tone="conflict" />
            <p role="note" className="rounded-md border border-red/40 bg-red-tint px-3 py-2 text-sm text-red sm:col-span-2">
              The failed and replacement serial numbers match. Check the replacement rating plate.
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="hybrid" className="border-b border-rule bg-paper">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 md:grid-cols-[1fr_1.1fr] md:px-8">
          <div>
            <h2 id="hybrid" className="text-2xl font-semibold tracking-tight">Work with or without a signal.</h2>
            <p className="mt-3 text-ink-2">On supported devices, label reading can run on the device. When local AI is unavailable, approved evidence can use Firebase AI Logic cloud inference. Restricted evidence stays out of cloud inference and sync.</p>
            <Link to="/settings/device" className="link mt-4 inline-block">Check device support</Link>
          </div>
          <table className="w-full text-left text-sm">
            <caption className="sr-only">How each evidence item is processed</caption>
            <thead>
              <tr className="border-b border-rule-strong text-ink-3">
                <th scope="col" className="py-2 pr-4 font-medium">Evidence permission</th>
                <th scope="col" className="py-2 pr-4 font-medium">Local AI ready</th>
                <th scope="col" className="py-2 font-medium">Local AI unavailable</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-rule">
                <th scope="row" className="py-3 pr-4 font-medium">Restricted (default)</th>
                <td className="py-3 pr-4">Read on this device</td>
                <td className="py-3">Not sent anywhere. Enter details manually.</td>
              </tr>
              <tr>
                <th scope="row" className="py-3 pr-4 font-medium">Cloud allowed for this item</th>
                <td className="py-3 pr-4">Read on this device</td>
                <td className="py-3">Read in the cloud through Firebase AI Logic</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="handoff" className="border-b border-rule">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 md:grid-cols-2 md:px-8">
          <div>
            <h2 id="handoff" className="text-2xl font-semibold tracking-tight">Give the office the evidence it needs.</h2>
            <p className="mt-3 text-ink-2">Share approved records for review. Export a PDF, field data and original or approved evidence attachments for your existing warranty process.</p>
            <Link to="/demo" className="btn btn-secondary mt-6">View a sample packet</Link>
          </div>
          <ul className="panel divide-y divide-rule text-sm">
            {[
              ['claim.pdf', 'Cover, field sheet, requirement checklist, photo appendix'],
              ['claim.json', 'Versioned field data with sources and findings'],
              ['attachments/required/', 'Files named for the issuer portal'],
              ['manifest.json', 'SHA-256 for every file in the packet'],
            ].map(([name, desc]) => (
              <li key={name} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
                <span className="mono">{name}</span>
                <span className="text-ink-3">{desc}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <footer className="bg-ink text-canvas">
        <div className="mx-auto max-w-6xl px-4 py-14 md:px-8">
          <h2 className="text-2xl font-semibold tracking-tight">Prepare your next warranty claim.</h2>
          <Link to="/register" className="btn mt-6 bg-canvas text-ink hover:bg-paper">Create a workspace</Link>
          <nav aria-label="Footer" className="mt-10 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <Link to="/sign-in" className="underline-offset-4 hover:underline">Sign in</Link>
            <Link to="/settings/device" className="underline-offset-4 hover:underline">Device requirements</Link>
            <Link to="/help#privacy" className="underline-offset-4 hover:underline">Privacy and data handling</Link>
            <a href={SOURCE_URL} className="underline-offset-4 hover:underline">Source code</a>
            <Link to="/help#sources" className="underline-offset-4 hover:underline">Claim profile sources</Link>
          </nav>
          <p className="mt-8 text-sm text-canvas/70">Independent tool. Does not approve warranties or replace safety procedures.</p>
        </div>
      </footer>
    </PublicShell>
  );
}
