export type LocalReadiness = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'no_api' | 'unknown';

interface LanguageModelStatic {
  availability(options?: unknown): Promise<string>;
  create(options?: unknown): Promise<{ destroy(): void }>;
}

interface DownloadMonitor {
  addEventListener(type: 'downloadprogress', listener: (event: { loaded: number }) => void): void;
}

const EXPECTATIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

function languageModel(): LanguageModelStatic | null {
  const candidate = (globalThis as { LanguageModel?: LanguageModelStatic }).LanguageModel;
  return candidate && typeof candidate.availability === 'function' ? candidate : null;
}

/** Readiness of Chrome's built-in model for text and image input. Used for status only, never for inference. */
export async function checkLocalReadiness(): Promise<LocalReadiness> {
  const lm = languageModel();
  if (!lm) return 'no_api';
  try {
    const value = await lm.availability(EXPECTATIONS);
    if (value === 'available' || value === 'downloadable' || value === 'downloading' || value === 'unavailable') return value;
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Start or resume the model download. Chrome requires a user gesture. Progress values are exactly what the
 * browser reports; the readiness session is destroyed immediately after creation.
 */
export async function prepareLocalModel(onProgress: (fraction: number) => void): Promise<LocalReadiness> {
  const lm = languageModel();
  if (!lm) return 'no_api';
  const session = await lm.create({
    ...EXPECTATIONS,
    monitor(monitor: DownloadMonitor) {
      monitor.addEventListener('downloadprogress', (event) => onProgress(event.loaded));
    },
  });
  session.destroy();
  return checkLocalReadiness();
}

export function browserSummary(): string {
  const ua = navigator.userAgent;
  const chrome = /Chrome\/(\d+)/.exec(ua);
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform;
  return chrome ? `Chrome ${chrome[1]} on ${platform}` : `${platform} browser`;
}
