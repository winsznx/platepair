# Testing

| Layer | Command (from repo root) | What it proves |
|---|---|---|
| Domain engine | `pnpm --filter @platepair/domain test` | 44 tests: all R01–R16 rules, 20 golden fixtures in `packages/contracts/fixtures/reconcile.json`, SHA-256 vectors, canonical JSON, identifier normalization (leading zeros, O vs 0, punctuation), leap-day deadlines, model-output validation and prompt-injection handling, custom profile validation. |
| Web unit | `pnpm --filter @platepair/web test` | Inference routing (local-only model has no cloud parameters, no escalation on failure, one bounded retry on malformed output, cancellation, SDK source attribution) and the IndexedDB repository (atomic persistence, stale result rejection after a retake, consent bound to the exact image hash, review invalidation). |
| Firestore rules | `firebase emulators:exec --only firestore --project demo-platepair "pnpm --filter @platepair/rules-tests test"` | 13 tests: tenant isolation, ownership takeover, anonymous sessions, role changes, invite expiry, replay and role tampering, revision conflicts, image smuggling, reviewer limits, default deny. |
| Browser | `firebase emulators:exec --only auth,firestore --project demo-platepair "pnpm --filter @platepair/web exec playwright test"` | Landing page sections and copy, sample claim, duplicate photo finding and its correction with a distinct plate, matching confirmed serials, local draft packet export. Uses installed Google Chrome. |
| Android | `cd apps/android && ./gradlew testDebugUnitTest assembleDebug` | 23 JVM tests: inference routing, image format checks, snapshot hashing, every golden fixture, and byte-level parity of all 280 findings with output recorded from the TypeScript engine. Plus a debug build. |

The emulator tests need Java 21 on `PATH` and Firebase CLI 15.

## What CI cannot prove

Gemini Nano does not run in CI or emulators. On-device and cloud fallback inference are verified by hand on real hardware and recorded in [`evidence/results`](../evidence/results) with the device, browser, SDK version and the SDK-reported source. Browser tests use emulator-only demo config (`apps/web/.env.e2e`) and never call a model.
