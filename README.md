<div align="center">

<img src="apps/web/public/favicon.svg" width="56" alt="PlatePair logo" />

# PlatePair

**Catch HVAC warranty evidence mistakes before the technician leaves the job site.**

Offline-capable warranty evidence checking for HVAC technicians and warranty administrators, built on Firebase AI Logic hybrid inference.

[![CI](https://github.com/winsznx/platepair/actions/workflows/ci.yml/badge.svg)](https://github.com/winsznx/platepair/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-14695D.svg)](LICENSE)
![Firebase AI Logic](https://img.shields.io/badge/Firebase%20AI%20Logic-hybrid-FFA000.svg)
![Platforms](https://img.shields.io/badge/platforms-Web%20(Chrome)%20%7C%20Android-142B2B.svg)

[**Live app**](https://platepair-dd708.web.app) · [**Demo video**](https://youtu.be/D3USuM_wDzM) · [**Devpost**](https://devpost.com/software/platepair) · [How AI Logic is used](#how-firebase-ai-logic-is-used) · [Run it yourself](#run-it-yourself)

<img src="docs/images/landing.png" alt="PlatePair landing page" width="860" />

</div>

Capture equipment, failed-part and replacement-part evidence. PlatePair uses Firebase AI Logic to read visible identifiers, checks them against a versioned claim profile, and asks for corrections before the technician leaves. Confirm the fields and export a warranty evidence packet for your existing filing process.

Local AI requires a supported, prepared device. Cloud inference and workspace sharing require separate permission. PlatePair assists documentation; it does not approve warranty claims or certify equipment safety.

## For judges: the 2-minute tour

1. Open **https://platepair-dd708.web.app** and click **Open a sample claim**. It creates a private anonymous session with a Ferguson compressor job. No sign-up needed.
2. Click **Capture failed plate**, choose **Use a sample photo**, pick the York plate and save. Click **Read on device**. On a machine without Chrome's Gemini Nano prepared, this fails and says nothing was sent to the cloud.
3. Click **Allow cloud for this evidence**, then **Read label**. The same Firebase AI Logic call falls back to Gemini, and the badge shows the SDK's own source: **Read in the cloud**. The serial arrives as a candidate to confirm.
4. Capture the **replacement** plate with the same York photo, then open **Issues**: "This is the same image already used for failed compressor rating plate", with a one-click retake.
5. Retake with the Bitzer plate, confirm the serial numbers, then **Export, Export draft** to download the PDF, JSON and ZIP packet. **Activity** lists each reading run with its mode and SDK-reported source.

| Cloud fallback with SDK attribution | Duplicate plate caught | Every run recorded with its real source |
|---|---|---|
| <img src="docs/images/cloud-read.png" alt="Evidence card showing Read in the cloud" /> | <img src="docs/images/duplicate-finding.png" alt="Issues tab showing the same image in two slots" /> | <img src="docs/images/inference-runs.png" alt="Label reading runs: only_on_device error, prefer_on_device IN_CLOUD success" /> |

## Verified on the deployed app (2026-11-30)

| Check | Result |
|---|---|
| `ONLY_ON_DEVICE` read of a restricted photo, Chrome model not prepared | Failed with `local_unavailable`; no request sent; user told to enter manually |
| `PREFER_ON_DEVICE` read after per-photo consent | SDK returned `inferenceSource: in_cloud`, `gemini-3.5-flash-lite`, 3.6 s, schema-valid candidate |
| App Check | reCAPTCHA Enterprise provider; AI Logic enforcement on; debug token used only for the recorded run |
| Firestore rules | 13 emulator tests: tenant isolation, invite replay and expiry, revision conflicts, reviewer limits |
| CI on every push | 44 engine, 16 web unit, 13 rules, 4 browser (Chrome) and 34 Android JVM tests |

Not verified yet, and not claimed: an on-device Gemini Nano read (the recording machine lacked the disk space Chrome needs for the model) and the Android app on a physical phone.

## The problem

A compressor warranty claim needs the right photographs and the right identifiers. Ferguson's HVAC warranty guidance asks for photos of both the failed and the replacement compressor rating plates, a Ferguson invoice and a valid serial number, within 30 days of the repair ([S01](https://www.ferguson.com/content/customer-support/warranty-information/hvac-warranty/)). ARRCO's distributor form requires three specific installation photos and both compressor serials ([S02](https://arrcoair.com/warranty-distributor/)). Solair's form states that "invalid or incomplete serial numbers will automatically stop the claim process" ([S03](https://www.solairhvac.com/index.php/warranty-and-returns/warranty?view=form)). Technicians describe capturing photos and notes in the field and transcribing them into paperwork later ([S04](https://www.reddit.com/r/HVAC/comments/1sxnm0e/how_do_you_stay_organized_on_large_service_jobs/)).

The expensive mistakes are found in the office after the technician has left: the failed plate photographed twice, a serial with a misread character, a missing invoice. The equipment is often in a basement or plant room with no signal.

## What it does

1. The technician picks a claim profile (Ferguson, ARRCO or Solair, or a custom profile the owner publishes). Each requirement is labeled **Issuer required**, **Issuer guidance**, **PlatePair required** or **Recommended**, with the source page and the date it was checked.
2. Photos are saved on the device first. A metadata-free reading copy is made, and both are hashed with SHA-256.
3. Firebase AI Logic reads the label and returns a structured candidate: label kind, exact visible characters for model, serial, part and invoice numbers, and photo quality flags. Nothing is confirmed automatically.
4. A deterministic engine (`packages/domain`) checks the job against the profile: the same file in two slots, matching failed and replacement serials, one-character near matches, the model's label kind disagreeing with the slot, invoice values that contradict the plate, missing items, impossible dates and filing windows. Every finding names the exact photo or field and the next action, such as "Retake replacement plate".
5. The technician confirms each identifier character by character, fixes the findings, and sends the revision for review. The reviewer can be on the same device or, in a shared workspace, on another device.
6. A PDF, JSON and ZIP packet is generated on the device, with files named for the issuer portal and a SHA-256 manifest. Unreviewed packets carry a DRAFT watermark.

## How Firebase AI Logic is used

The integration is in [`apps/web/src/inference/gateway.ts`](apps/web/src/inference/gateway.ts) and [`apps/web/src/inference/read-evidence.ts`](apps/web/src/inference/read-evidence.ts).

```ts
const ai = getAI(app, { backend: new GoogleAIBackend() });     // after initializeAppCheck
getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams });                 // restricted evidence
getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, onDeviceParams, inCloudParams }); // cloud allowed for this image
const result = await model.generateContent([{ type: 'text', text: prompt }, { type: 'inlineData', inlineData }], { signal });
result.response.inferenceSource; // 'on_device' | 'in_cloud', shown to the user as the reading source
```

- **Every photo is restricted by default.** It is read with `ONLY_ON_DEVICE`, through a model instance built without cloud parameters. If Chrome's built-in model is not ready, the read fails with "Restricted evidence has not been sent to the cloud" and the technician enters the value manually.
- **Cloud fallback is a per-photo decision.** "Allow cloud for this evidence" records a consent event bound to the SHA-256 of that exact reading copy. Only then does the gateway use `PREFER_ON_DEVICE` with `gemini-3.5-flash-lite` as the cloud model, and the SDK decides where to run. A retaken photo has a new hash and is restricted again.
- **Structured output on both paths.** Chrome receives a JSON Schema `responseConstraint`; the cloud model receives a `responseSchema`. The response is validated again in code (`parseExtraction`): unknown keys reject the response, disallowed fields such as customer names are dropped, and unreadable values become null.
- **The UI shows the SDK's own attribution.** "Read on this device", "Read in the cloud", or "Execution location could not be verified" when the SDK returns no source. It never infers location from the network state.
- **Bounded runtime.** One local read at a time, a 45-second watchdog, user cancellation through `AbortSignal`, one retry on malformed output through the same route, backoff only for network or quota errors on cloud-permitted reads, and late results discarded if the photo was retaken.
- **App Check** (reCAPTCHA Enterprise) is initialized before AI Logic, Auth and Firestore.

Each reading run is recorded on the device with mode, SDK source, outcome and duration, with no image or text content, and can be exported from **Device and local AI**.

## Architecture

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontFamily": "IBM Plex Sans, Helvetica, Arial, sans-serif", "fontSize": "14px", "primaryColor": "#E3EFEC", "primaryBorderColor": "#14695D", "primaryTextColor": "#142B2B", "lineColor": "#5F716F", "clusterBkg": "#F6F7F5", "clusterBorder": "#B9C2BE", "edgeLabelBackground": "#FFFFFF"}}}%%
flowchart TD
  subgraph DEVICE["Technician device: web or Android"]
    CAP["Capture photo, save locally, SHA-256"]
    STORE[("IndexedDB or Room: source of truth")]
    GATE{"Cloud consent for this exact image hash?"}
    LOCAL["ONLY_ON_DEVICE: Gemini Nano"]
    HYBRID["PREFER_ON_DEVICE: Nano first, cloud fallback"]
    ENGINE["Deterministic engine: rules R01 to R16"]
    HUMAN["Technician confirms each identifier"]
    PACKET["PDF, JSON and ZIP packet with SHA-256 manifest"]
    CAP --> STORE --> GATE
    GATE -->|"No: restricted"| LOCAL
    GATE -->|"Yes"| HYBRID
    LOCAL --> ENGINE
    HYBRID --> ENGINE
    ENGINE --> HUMAN --> PACKET
  end
  CLOUD["Firebase AI Logic: gemini-3.5-flash-lite"]
  FIRESTORE[("Cloud Firestore: rules enforced")]
  REVIEWER["Office reviewer approves the exact revision"]
  APPCHECK["Firebase App Check"]
  HYBRID -.->|"approved photo only"| CLOUD
  HUMAN -.->|"consented fields, no photos"| FIRESTORE
  FIRESTORE --> REVIEWER
  APPCHECK -.-> CLOUD
  APPCHECK -.-> FIRESTORE

  classDef device fill:#FFFFFF,stroke:#14695D,stroke-width:1.5px,color:#142B2B
  classDef decision fill:#FBF0DE,stroke:#9A5700,stroke-width:1.5px,color:#142B2B
  classDef firebase fill:#142B2B,stroke:#142B2B,color:#F6F7F5
  classDef output fill:#E3EFEC,stroke:#14695D,stroke-width:1.5px,color:#142B2B
  class CAP,STORE,LOCAL,HYBRID,ENGINE,HUMAN device
  class GATE decision
  class CLOUD,FIRESTORE,APPCHECK firebase
  class PACKET,REVIEWER output
```

## Other Firebase services

- **Authentication**: email and password with verification and reset, plus anonymous sessions for the sample claim.
- **Cloud Firestore**: shared workspaces. An owner invites technicians and reviewers with a one-time link, and only the SHA-256 of the token is stored. A technician shares an explicit projection of a revision: confirmed non-restricted fields, findings and photo fingerprints. The reviewer approves or returns that exact revision, and the decision syncs back. Writes go through a durable IndexedDB outbox, so sharing works after reconnecting. [`firestore.rules`](firestore.rules) enforce membership, roles, base-revision checks, reviewer limits and default deny.
- **Hosting** serves the web app with a strict Content Security Policy.

Photos are not uploaded between devices in this deployment, because Cloud Storage and Cloud Functions need the Firebase Blaze plan. Reviewers match the technician's packet against the shared SHA-256 fingerprints.

## Repository layout

```text
packages/domain/      TypeScript engine: profiles, rules R01–R16, normalization, hashing, output validation
packages/contracts/   Golden fixtures shared by the TypeScript and Kotlin engines
apps/web/             React + Vite client (IndexedDB storage, Firebase AI Logic, sharing, export)
apps/android/         Native Kotlin + Jetpack Compose client
tests/rules/          Firestore security rules tests (emulator)
docs/                 Privacy and testing notes
```

## Run it yourself

Prerequisites: Node 24, pnpm 12, Firebase CLI 15, Java 21 (emulators and Android), current desktop Chrome.

```sh
pnpm install --frozen-lockfile
cp apps/web/.env.example apps/web/.env.local   # fill in your own Firebase web app values
pnpm dev:web
```

Firebase console setup for your own project:

1. Create a Firebase project and register a web app. Copy its config into `apps/web/.env.local`.
2. **AI Logic**: Get started, then choose the Gemini Developer API.
3. **Authentication**: enable Email/Password and Anonymous.
4. **Firestore**: create a database, then `firebase deploy --only firestore` from the repo root.
5. **App Check**: register the web app with reCAPTCHA Enterprise and put the site key in `VITE_FIREBASE_APPCHECK_SITE_KEY`. For local development, set `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` in the browser console before the app loads, then register the printed debug token in the console. Never commit a debug token.

To run every test without a Firebase project, see [docs/testing.md](docs/testing.md). The browser tests use emulator-only demo config and never call a model.

### On-device AI in Chrome

Local reading uses Chrome's built-in Gemini Nano through the Prompt API:

1. Use current desktop Chrome with enough free disk space for the model (Chrome lists its requirements on its built-in AI page).
2. Enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` and restart Chrome if asked.
3. In PlatePair, open **Device and local AI** and choose **Prepare local AI** while online. Check progress at `chrome://on-device-internals`.

Without a prepared model, PlatePair still captures, checks and exports. Readings then come from cloud inference for photos you allow, or from manual entry.

### Android

The native app (`apps/android`, Kotlin and Jetpack Compose, minSdk 26, compileSdk 36) uses `firebase-ai` 18.2.0 with `firebase-ai-ondevice` 16.0.0-beta08 for the same routing: `ONLY_ON_DEVICE` by default, `PREFER_ON_DEVICE` with `gemini-3.5-flash-lite` only for a photo you allow, one Bitmap per request, and the SDK's `inferenceSource` shown on screen. The integration is in [`ExtractionService.kt`](apps/android/app/src/main/java/app/platepair/android/ai/ExtractionService.kt) and [`InferenceRouting.kt`](apps/android/app/src/main/java/app/platepair/android/ai/InferenceRouting.kt). The `:core:domain` module is a Kotlin port of the engine. Its tests check every golden fixture and compare all 280 findings, byte for byte, with output recorded from the TypeScript engine.

```sh
cd apps/android
# local.properties (gitignored): sdk.dir plus firebase.apiKey, firebase.appId, firebase.projectId,
# firebase.storageBucket and firebase.gcmSenderId from your Firebase Android app registration
./gradlew testDebugUnitTest assembleDebug
```

Debug builds use the App Check debug provider (register the token Logcat prints); release builds use Play Integrity. On-device reading needs a phone that supports Gemini Nano through ML Kit GenAI and AICore.

## Limitations

- Local inference needs a supported, prepared device, and Chrome decides whether a device is eligible.
- Model readings can be wrong. Every critical identifier needs human confirmation, and the engine never treats a model value as confirmed.
- Different serial numbers do not prove the right part was installed. Matching serials prompt a check; they are not proof of fraud.
- Claim profiles summarize public pages checked on 2026-11-30. The Ferguson field list came from its guidance page, not the live portal form, and is flagged for reviewer confirmation. Issuer procedures change.
- The sample claim is a constructed scenario that uses openly licensed Wikimedia Commons photos (credited in `apps/web/public/samples/manifest.json`). No real claim was filed.
- PlatePair is independent and not affiliated with Ferguson, ARRCO, Solair or any manufacturer shown in sample photos.

## Licence

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Sample photos keep their own Creative Commons licences.
