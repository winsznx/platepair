import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { params: Record<string, unknown>; parts: unknown[] }[] = [];
let responder: () => Promise<{ response: { text: () => string; inferenceSource?: string } }>;

vi.mock('firebase/app', () => ({ SDK_VERSION: 'test' }));
vi.mock('../../src/firebase/client', () => ({ getFirebase: () => ({ ai: {}, config: { cloudModel: 'gemini-3.5-flash-lite' } }) }));
vi.mock('firebase/ai', () => {
  class AIError extends Error {
    constructor(public code: string, message: string) { super(message); }
  }
  const passthrough = (x: unknown) => x;
  return {
    AIError,
    InferenceMode: { PREFER_ON_DEVICE: 'prefer_on_device', ONLY_ON_DEVICE: 'only_on_device', ONLY_IN_CLOUD: 'only_in_cloud', PREFER_IN_CLOUD: 'prefer_in_cloud' },
    InferenceSource: { ON_DEVICE: 'on_device', IN_CLOUD: 'in_cloud' },
    Schema: { object: passthrough, array: passthrough, string: passthrough, enumString: passthrough },
    getGenerativeModel: (_ai: unknown, params: Record<string, unknown>) => ({
      generateContent: (parts: unknown[]) => {
        calls.push({ params, parts });
        return responder();
      },
    }),
  };
});

const { runExtraction, InferenceFailure } = await import('../../src/inference/gateway');

const VALID = JSON.stringify({ kind: 'compressor_plate', fields: [{ key: 'serial_number', raw: '0017A12', state: 'visible' }], qualityFlags: [] });
const input = (mode: 'only_on_device' | 'prefer_on_device' | 'only_in_cloud') => ({
  evidenceId: 'e1',
  contentHash: 'h',
  image: { mimeType: 'image/jpeg' as const, base64: 'AAAA', bytes: 3 },
  slotLabel: 'Failed compressor rating plate',
  mode,
});

describe('inference gateway routing', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it('builds the local-only model without any cloud parameters', async () => {
    responder = async () => ({ response: { text: () => VALID, inferenceSource: 'on_device' } });
    const out = await runExtraction(input('only_on_device'));
    expect(out.source).toBe('ON_DEVICE');
    expect(calls[0]!.params.mode).toBe('only_on_device');
    expect(calls[0]!.params).not.toHaveProperty('inCloudParams');
  });

  it('uses PREFER_ON_DEVICE with an explicit cloud model only when asked and reports the SDK source', async () => {
    responder = async () => ({ response: { text: () => VALID, inferenceSource: 'in_cloud' } });
    const out = await runExtraction(input('prefer_on_device'));
    expect(out.source).toBe('IN_CLOUD');
    expect(calls[0]!.params.mode).toBe('prefer_on_device');
    expect((calls[0]!.params.inCloudParams as { model: string }).model).toBe('gemini-3.5-flash-lite');
  });

  it('reports UNKNOWN when the SDK does not attribute the source', async () => {
    responder = async () => ({ response: { text: () => VALID } });
    expect((await runExtraction(input('prefer_on_device'))).source).toBe('UNKNOWN');
  });

  it('sends the instructions, then the image, as typed parts', async () => {
    responder = async () => ({ response: { text: () => VALID, inferenceSource: 'on_device' } });
    await runExtraction(input('only_on_device'));
    const parts = calls[0]!.parts as { type: string }[];
    expect(parts.map((p) => p.type)).toEqual(['text', 'inlineData']);
  });

  it('retries malformed output exactly once through the same route', async () => {
    let n = 0;
    responder = async () => ({ response: { text: () => (n++ === 0 ? 'not json' : VALID), inferenceSource: 'on_device' } });
    const out = await runExtraction(input('only_on_device'));
    expect(out.attempts).toBe(2);
    expect(calls.every((c) => c.params.mode === 'only_on_device')).toBe(true);
  });

  it('fails after a second malformed response without escalating', async () => {
    responder = async () => ({ response: { text: () => '{"kind":"approved"}' } });
    await expect(runExtraction(input('only_on_device'))).rejects.toMatchObject({ code: 'invalid_output' });
    expect(calls).toHaveLength(2);
  });

  it('does not retry or fall back when local inference is unavailable for restricted evidence', async () => {
    responder = async () => { throw new Error('Local LanguageModel API not available in this environment.'); };
    await expect(runExtraction(input('only_on_device'))).rejects.toBeInstanceOf(InferenceFailure);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.params).not.toHaveProperty('inCloudParams');
  });

  it('aborts when the caller cancels', async () => {
    responder = () => new Promise(() => undefined);
    const controller = new AbortController();
    const pending = runExtraction(input('only_on_device'), controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'canceled' });
  });
});
