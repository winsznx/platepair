export interface WebConfig {
  firebase: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
  };
  appCheckSiteKey: string;
  functionsRegion: string;
  cloudModel: string;
  useEmulators: boolean;
  sourceUrl: string;
}

export type ConfigResult = { ok: true; config: WebConfig } | { ok: false; missing: string[] };

const REQUIRED = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_FIREBASE_APPCHECK_SITE_KEY',
] as const;

function read(name: string): string {
  const value = (import.meta.env as Record<string, string | undefined>)[name];
  return typeof value === 'string' ? value.trim() : '';
}

export function loadConfig(): ConfigResult {
  const missing = REQUIRED.filter((name) => read(name) === '');
  if (missing.length > 0) return { ok: false, missing: [...missing] };
  return {
    ok: true,
    config: {
      firebase: {
        apiKey: read('VITE_FIREBASE_API_KEY'),
        authDomain: read('VITE_FIREBASE_AUTH_DOMAIN'),
        projectId: read('VITE_FIREBASE_PROJECT_ID'),
        storageBucket: read('VITE_FIREBASE_STORAGE_BUCKET'),
        messagingSenderId: read('VITE_FIREBASE_MESSAGING_SENDER_ID'),
        appId: read('VITE_FIREBASE_APP_ID'),
      },
      appCheckSiteKey: read('VITE_FIREBASE_APPCHECK_SITE_KEY'),
      functionsRegion: read('VITE_FIREBASE_FUNCTIONS_REGION') || 'us-central1',
      cloudModel: read('VITE_FIREBASE_CLOUD_MODEL') || 'gemini-3.5-flash-lite',
      useEmulators: read('VITE_USE_EMULATORS') === 'true',
      sourceUrl: read('VITE_SOURCE_URL') || 'https://github.com/winsznx/platepair',
    },
  };
}

export const SOURCE_URL = read('VITE_SOURCE_URL') || 'https://github.com/winsznx/platepair';
