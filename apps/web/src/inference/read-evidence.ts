import { PROMPT_VERSION, type ClaimProfileVersion, type Requirement } from '@platepair/domain';
import { blobToBase64 } from '../lib/image';
import { db, newId, nowIso, type LocalEvidence, type RequestedMode } from '../storage/db';
import { getBlob, hasConsent, recordObservation, recordRun, setReadState, StaleUpdateError } from '../storage/repo';
import { InferenceFailure, PROMPT, runExtraction, type FailureCode } from './gateway';

const inFlight = new Map<string, AbortController>();
let localQueue: Promise<unknown> = Promise.resolve();

export function cancelReading(evidenceId: string): void {
  inFlight.get(evidenceId)?.abort();
}

export function isReading(evidenceId: string): boolean {
  return inFlight.has(evidenceId);
}

export type ReadResult =
  | { ok: true; source: string; durationMs: number }
  | { ok: false; code: FailureCode | 'stale' | 'restricted_no_local'; message: string };

export interface ReadOptions {
  /** Explicit user request for a cloud second opinion on approved evidence. */
  cloudOnly?: boolean;
  supportingText?: string;
}

/**
 * Consent is checked at the moment of the call. Without a current cloud grant for this exact derivative,
 * the request is ONLY_ON_DEVICE and cannot fall back to the cloud.
 */
export async function readEvidence(
  ev: LocalEvidence,
  requirement: Requirement,
  profile: ClaimProfileVersion,
  options: ReadOptions = {},
): Promise<ReadResult> {
  if (inFlight.has(ev.id)) return { ok: false, code: 'canceled', message: 'Already reading this evidence.' };
  const controller = new AbortController();
  inFlight.set(ev.id, controller);
  const job = localQueue.then(() => execute(ev, requirement, profile, options, controller));
  localQueue = job.catch(() => undefined);
  try {
    return await job;
  } finally {
    inFlight.delete(ev.id);
  }
}

async function execute(
  ev: LocalEvidence,
  requirement: Requirement,
  profile: ClaimProfileVersion,
  options: ReadOptions,
  controller: AbortController,
): Promise<ReadResult> {
  const cloudAllowed = await hasConsent(ev, 'cloud_inference');
  const mode: RequestedMode = cloudAllowed ? (options.cloudOnly ? 'only_in_cloud' : 'prefer_on_device') : 'only_on_device';
  const requestId = newId();
  const startedAt = nowIso();
  const started = performance.now();
  const derivative = await getBlob(ev.id, 'derivative');
  const baseRun = {
    requestId,
    accountScope: ev.accountScope,
    jobId: ev.jobId,
    evidenceId: ev.id,
    contentHash: ev.derivativeHash,
    platform: 'web' as const,
    appVersion: '1.0.0',
    sdkVersion: PROMPT.sdkVersion,
    requestedMode: mode,
    startedAt,
    inputBytes: derivative?.size ?? 0,
    promptVersion: PROMPT_VERSION,
    retryOf: null,
    consentId: null,
    online: navigator.onLine,
  };
  if (!derivative) {
    return { ok: false, code: 'error', message: 'The saved image could not be loaded.' };
  }
  await setReadState(ev.id, 'reading');
  try {
    // Re-check consent right before sending in case it was revoked while queued.
    if (mode !== 'only_on_device' && !(await hasConsent(ev, 'cloud_inference'))) {
      throw new InferenceFailure('canceled', 'Cloud permission was revoked before reading started.');
    }
    const outcome = await runExtraction(
      {
        evidenceId: ev.id,
        contentHash: ev.derivativeHash,
        image: { mimeType: 'image/jpeg', base64: await blobToBase64(derivative), bytes: derivative.size },
        supportingText: options.supportingText,
        slotLabel: requirement.label,
        mode,
      },
      controller.signal,
    );
    try {
      await recordObservation({
        scope: ev.accountScope,
        evidenceId: ev.id,
        expectedHash: ev.derivativeHash,
        profile,
        extraction: outcome.extraction,
        status: outcome.status,
        source: outcome.source,
        requestId,
        promptVersion: PROMPT_VERSION,
      });
    } catch (error) {
      if (error instanceof StaleUpdateError) {
        await recordRun({ ...baseRun, source: outcome.source, modelIdentifier: outcome.modelIdentifier, completedMs: outcome.durationMs, outcome: 'stale', errorCode: 'stale' });
        return { ok: false, code: 'stale', message: 'This evidence changed while it was being read. The result was discarded.' };
      }
      throw error;
    }
    await recordRun({
      ...baseRun,
      source: outcome.source,
      modelIdentifier: outcome.modelIdentifier,
      completedMs: outcome.durationMs,
      outcome: 'success',
      errorCode: null,
    });
    return { ok: true, source: outcome.source, durationMs: outcome.durationMs };
  } catch (error) {
    const failure = error instanceof InferenceFailure ? error : new InferenceFailure('error', error instanceof Error ? error.message : String(error));
    const code: FailureCode | 'restricted_no_local' = failure.code === 'local_unavailable' && mode === 'only_on_device' ? 'restricted_no_local' : failure.code;
    const current = await db.evidence.get(ev.id);
    if (current?.status === 'active') {
      await setReadState(ev.id, failure.code === 'canceled' ? 'canceled' : failure.code === 'local_unavailable' ? 'manual_needed' : 'read_failed');
    }
    await recordRun({
      ...baseRun,
      source: null,
      modelIdentifier: null,
      completedMs: Math.round(performance.now() - started),
      outcome: failure.code === 'canceled' ? 'canceled' : failure.code === 'timeout' ? 'timeout' : failure.code === 'invalid_output' ? 'invalid_output' : 'error',
      errorCode: failure.code,
    });
    return { ok: false, code, message: failure.message };
  }
}
