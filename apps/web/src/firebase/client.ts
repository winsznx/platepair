import { initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, initializeFirestore, memoryLocalCache, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, type Functions } from 'firebase/functions';
import { getAI, GoogleAIBackend, type AI } from 'firebase/ai';
import { loadConfig, type WebConfig } from './config';

export interface FirebaseClients {
  config: WebConfig;
  app: FirebaseApp;
  appCheck: AppCheck;
  auth: Auth;
  db: Firestore;
  functions: Functions;
  ai: AI;
}

let clients: FirebaseClients | null = null;
let failure: string[] | null = null;

/**
 * App Check is initialized before Firebase AI Logic so every AI and data request carries an attestation token.
 * Firestore uses a memory cache: private evidence lives only in the explicit IndexedDB store, never in a second
 * uncontrolled persistent cache.
 */
export function getFirebase(): FirebaseClients | null {
  if (clients) return clients;
  if (failure) return null;
  const result = loadConfig();
  if (!result.ok) {
    failure = result.missing;
    return null;
  }
  const { config } = result;
  const app = initializeApp(config.firebase);
  const appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(config.appCheckSiteKey),
    isTokenAutoRefreshEnabled: true,
  });
  const auth = getAuth(app);
  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  const functions = getFunctions(app, config.functionsRegion);
  if (config.useEmulators) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  }
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  clients = { config, app, appCheck, auth, db, functions, ai };
  return clients;
}

export function missingConfig(): string[] {
  if (!clients && !failure) getFirebase();
  return failure ?? [];
}
