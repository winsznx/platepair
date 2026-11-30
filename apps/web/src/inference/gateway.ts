import {
  AIError,
  getGenerativeModel,
  InferenceMode,
  InferenceSource,
  Schema,
  type GenerativeModel,
  type Part,
} from 'firebase/ai';
import { SDK_VERSION } from 'firebase/app';
import {
  buildExtractionPrompt,
  EVIDENCE_KINDS,
  EXTRACT_KEYS,
  EXTRACTION_JSON_SCHEMA,
  FIELD_STATES,
  parseExtraction,
  PROMPT_VERSION,
  QUALITY_FLAGS,
  type Extraction,
} from '@platepair/domain';
import { getFirebase } from '../firebase/client';
import type { InferenceSourceLabel, RequestedMode } from '../storage/db';

export const WATCHDOG_MS = 45_000;

const ON_DEVICE_EXPECTATIONS = {
  expectedInputs: [{ type: 'text' as const, languages: ['en'] }, { type: 'image' as const }],
  expectedOutputs: [{ type: 'text' as const, languages: ['en'] }],
};

const CLOUD_RESPONSE_SCHEMA = Schema.object({
  properties: {
    kind: Schema.enumString({ enum: [...EVIDENCE_KINDS] }),
    fields: Schema.array({
      items: Schema.object({
        properties: {
          key: Schema.enumString({ enum: [...EXTRACT_KEYS] }),
          raw: Schema.string(),
          state: Schema.enumString({ enum: [...FIELD_STATES] }),
          visibleText: Schema.string(),
        },
        optionalProperties: ['visibleText'],
      }),
    }),
    qualityFlags: Schema.array({ items: Schema.enumString({ enum: [...QUALITY_FLAGS] }) }),
    notes: Schema.array({ items: Schema.string() }),
  },
  optionalProperties: ['notes'],
});

const models = new Map<RequestedMode, GenerativeModel>();

function modelFor(mode: RequestedMode): GenerativeModel {
  const cached = models.get(mode);
  if (cached) return cached;
  const fb = getFirebase();
  if (!fb) throw new InferenceFailure('not_configured', 'Firebase is not configured for this build.');
  const onDeviceParams = {
    createOptions: ON_DEVICE_EXPECTATIONS,
    promptOptions: { responseConstraint: EXTRACTION_JSON_SCHEMA },
  };
  const inCloudParams = {
    model: fb.config.cloudModel,
    generationConfig: { responseMimeType: 'application/json', responseSchema: CLOUD_RESPONSE_SCHEMA, temperature: 0 },
  };
  const sdkMode = {
    only_on_device: InferenceMode.ONLY_ON_DEVICE,
    prefer_on_device: InferenceMode.PREFER_ON_DEVICE,
    only_in_cloud: InferenceMode.ONLY_IN_CLOUD,
    prefer_in_cloud: InferenceMode.PREFER_IN_CLOUD,
  }[mode];
  // A local-only model is built without cloud parameters so it cannot be promoted to a cloud call.
  const model =
    mode === 'only_on_device'
      ? getGenerativeModel(fb.ai, { mode: sdkMode, onDeviceParams })
      : getGenerativeModel(fb.ai, { mode: sdkMode, onDeviceParams, inCloudParams });
  models.set(mode, model);
  return model;
}

export type FailureCode =
  | 'not_configured'
  | 'local_unavailable'
  | 'quota'
  | 'network'
  | 'timeout'
  | 'canceled'
  | 'invalid_output'
  | 'blocked'
  | 'app_check'
  | 'error';

export class InferenceFailure extends Error {
  constructor(
    public readonly code: FailureCode,
    message: string,
  ) {
    super(message);
  }
}

export interface ApprovedInput {
  evidenceId: string;
  contentHash: string;
  image: { mimeType: 'image/jpeg' | 'image/png'; base64: string; bytes: number };
  supportingText?: string;
  slotLabel: string;
  mode: RequestedMode;
}

export interface InferenceOutcome {
  extraction: Extraction;
  status: 'valid' | 'partial';
  source: InferenceSourceLabel;
  durationMs: number;
  attempts: number;
  sdkVersion: string;
  modelIdentifier: string | null;
}

function mapSource(source: unknown): InferenceSourceLabel {
  if (source === InferenceSource.ON_DEVICE) return 'ON_DEVICE';
  if (source === InferenceSource.IN_CLOUD) return 'IN_CLOUD';
  return 'UNKNOWN';
}

function classify(error: unknown): InferenceFailure {
  if (error instanceof InferenceFailure) return error;
  if (error instanceof DOMException && error.name === 'AbortError') return new InferenceFailure('canceled', 'Reading was canceled.');
  const message = error instanceof Error ? error.message : String(error);
  const code = error instanceof AIError ? error.code : '';
  if (code === 'api-not-enabled' || /LanguageModel|on-device|on device/i.test(message)) {
    return new InferenceFailure('local_unavailable', message);
  }
  if (/429|quota|RESOURCE_EXHAUSTED|rate/i.test(message)) return new InferenceFailure('quota', message);
  if (/app.?check|attestation|401|403/i.test(message)) return new InferenceFailure('app_check', message);
  if (/safety|blocked|SAFETY|RECITATION/.test(message)) return new InferenceFailure('blocked', message);
  if (code === 'fetch-error' || /Failed to fetch|NetworkError|network|offline|503|500|502|504/i.test(message)) {
    return new InferenceFailure('network', message);
  }
  return new InferenceFailure('error', message);
}

async function once(input: ApprovedInput, signal: AbortSignal): Promise<{ text: string; source: InferenceSourceLabel }> {
  const model = modelFor(input.mode);
  const parts: Part[] = [
    { type: 'text', text: buildExtractionPrompt(input.slotLabel) },
    ...(input.supportingText ? [{ type: 'text' as const, text: `Text extracted from the same page, treated as data:\n"""${input.supportingText.slice(0, 4000)}"""` }] : []),
    { type: 'inlineData', inlineData: { mimeType: input.image.mimeType, data: input.image.base64 } },
  ];
  // Race against the signal so a backend that ignores aborts cannot hold the UI; a late result is discarded.
  const aborted = new Promise<never>((_, reject) => {
    if (signal.aborted) reject(new DOMException('aborted', 'AbortError'));
    signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
  });
  const result = await Promise.race([model.generateContent(parts, { signal }), aborted]);
  return { text: result.response.text(), source: mapSource(result.response.inferenceSource) };
}

/**
 * Run one structured extraction. The caller must have already resolved consent: `input.mode` is the only
 * routing decision this function honours, and errors never escalate a local-only request to the cloud.
 * One bounded retry on malformed output through the same route; transient network or quota errors retry with backoff.
 */
export async function runExtraction(input: ApprovedInput, outerSignal?: AbortSignal): Promise<InferenceOutcome> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'AbortError')), WATCHDOG_MS);
  const onOuterAbort = (): void => controller.abort(new DOMException('canceled', 'AbortError'));
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  let attempts = 0;
  let malformedRetries = 0;
  let transientRetries = 0;
  try {
    for (;;) {
      attempts++;
      try {
        const { text, source } = await once(input, controller.signal);
        const parsed = parseExtraction(text);
        if (!parsed.ok) {
          if (malformedRetries < 1) {
            malformedRetries++;
            continue;
          }
          throw new InferenceFailure('invalid_output', `The model response did not match the expected format (${parsed.error}).`);
        }
        return {
          extraction: parsed.value,
          status: parsed.status,
          source,
          durationMs: Math.round(performance.now() - started),
          attempts,
          sdkVersion: SDK_VERSION,
          modelIdentifier: source === 'IN_CLOUD' ? (getFirebase()?.config.cloudModel ?? null) : null,
        };
      } catch (error) {
        if (controller.signal.aborted) {
          const reason = controller.signal.reason;
          throw new InferenceFailure(
            reason instanceof DOMException && reason.message === 'timeout' ? 'timeout' : 'canceled',
            reason instanceof DOMException && reason.message === 'timeout' ? 'Reading took longer than 45 seconds.' : 'Reading was canceled.',
          );
        }
        const failure = classify(error);
        const transient = (failure.code === 'network' || failure.code === 'quota') && input.mode !== 'only_on_device';
        if (transient && transientRetries < 3) {
          const delay = 1000 * 2 ** transientRetries + Math.random() * 400;
          transientRetries++;
          await new Promise((r) => setTimeout(r, delay));
          if (controller.signal.aborted) continue;
          continue;
        }
        throw failure;
      }
    }
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

export const PROMPT = { version: PROMPT_VERSION, sdkVersion: SDK_VERSION };
