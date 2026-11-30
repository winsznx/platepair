# Privacy and data handling

PlatePair treats every photo and customer detail as **restricted** until the user grants a specific permission for a specific item.

## Where data lives

| Data | Web | Android | Leaves the device when |
|---|---|---|---|
| Original photos and PDFs | IndexedDB, scoped to the signed-in Firebase UID | App-private files, excluded from backup | Never uploaded. Only included in a packet the user exports. |
| Reading copy (EXIF and GPS removed, max 2048 px) | IndexedDB | App-private files | Sent to Firebase AI Logic cloud inference only after the user allows cloud reading for that exact copy (bound to its SHA-256). |
| Candidate values from the model | IndexedDB | Room | Never, unless confirmed and shared. |
| Confirmed fields marked restricted (homeowner, shipping and contact details) | IndexedDB | Room | Never shared. Included in a local export only after an explicit checkbox. |
| Other confirmed fields, findings and photo SHA-256 fingerprints | IndexedDB | Room | Written to Firestore only when the user confirms a share dialog that lists every item. |

## Routing rules for inference

Implemented in `apps/web/src/inference/read-evidence.ts` and `apps/web/src/inference/gateway.ts`.

- No cloud grant for the exact reading copy: `InferenceMode.ONLY_ON_DEVICE`, using a model instance built **without** `inCloudParams`. If Chrome's model is unavailable the call fails and the user is told: "Local AI is unavailable. Restricted evidence has not been sent to the cloud."
- Cloud grant present: `InferenceMode.PREFER_ON_DEVICE` with an explicit cloud model. The SDK decides whether to run locally or fall back.
- Explicit "Second opinion in the cloud": `InferenceMode.ONLY_IN_CLOUD`, available only for granted items.
- The grant is re-checked immediately before the request, after queueing, so a revocation that lands while a read is queued stops the send.
- Error handling never changes the mode. A local-only failure is never retried in the cloud.
- The source shown to the user is the SDK's `response.inferenceSource`. When it is absent the UI says "Execution location could not be verified".

## Sharing rules

Firestore security rules (`firestore.rules`) deny every path by default. Members can read their workspace; only owners and technicians publish projections; reviewers can only set a decision on the exact submitted revision and snapshot hash. Projections reject unknown keys, so images or arbitrary blobs cannot be written. Invitation tokens are never stored: the document ID is the SHA-256 of a random 192-bit token that travels only in the URL fragment.

## Limits we disclose

- A request already sent to cloud inference cannot be recalled. Google's handling of Firebase AI Logic requests is governed by the Firebase and Gemini API terms; PlatePair does not claim zero retention.
- Browser storage is protected by origin isolation and account scoping, not device encryption. Use an encrypted, trusted device.
- PlatePair cannot wipe a disconnected device. Removing a member stops their access to shared records the next time they connect.
- Photos themselves are not shared between devices in this deployment, because Cloud Storage requires the Firebase Blaze plan. Reviewers match the technician's packet using the SHA-256 fingerprints.
