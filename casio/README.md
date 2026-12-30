# CASIO (incomplete)
Messages are end-to-end encrypted: only group members get a key. Whoever controls the Firebase project could still substitute public keys.

Included: web and Android app source, workflow-generated Android platform scaffold, Android and Pages workflows,
envelope encryption, Firestore rules, and Firebase functions.
Missing or incomplete: logout, parts of the admin dashboard, account deletion/admin revocation, rate limiting,
and full SECURITY/ARCHITECTURE documentation.

## Web setup
Needs a browser with X25519 and Ed25519. The web app has not been run in a browser or against Firebase.

The web client uses Firebase Email/Password and direct Firestore access; Android uses callable Functions with
anonymous-auth bootstrap and custom-token login. Their login credentials are not interchangeable, but group,
message, and image data use the shared Firestore schema and encryption format.

## Repository layout
The repository root contains GitHub Actions workflows. The web app, Android app, Firebase configuration,
Firestore rules, and functions are in this directory.

## Protocol
Per message: random AES-256-GCM key; wrapped per recipient with ephemeral X25519 + HKDF-SHA256;
sender signs with Ed25519. Header (ids, expiry) is authenticated. In Firestore, store `expiresAt` as a Timestamp
and convert it to milliseconds before `open`; seal with whole milliseconds.

## Limits
- Rules and functions have not been run against an emulator or live project.
- Public keys are served by Firebase: whoever controls the project could substitute them.
- Rules do not verify signatures or envelope contents; clients must.
- Screenshots and downloaded copies cannot be deleted.
- Query messages with `expiresAt > now + 1 minute`, or rules may reject it.

## Run
    node --test crypto/envelope.test.mjs web/calc.test.mjs web/image.test.mjs functions/policy.test.js functions/auth.test.js functions/admin-policy.test.js functions/group-proof.test.js functions/integration-contract.test.js functions/firestore-rules.test.js
    npm install --prefix functions

The Android workflow generates the native project and resolves its Flutter dependencies before analyzing and building.
## Login
Username + 9-digit code; 5 failures lock the account for 15 minutes (someone who knows a username can trigger this).
The Android callable backend requires deploying `functions/` and setting the required Firebase Functions secrets.
Deployment may require a paid Firebase plan.
Logging in creates new keys, so earlier messages become unreadable.
Live signup, login, recovery, and browser behavior must be validated against the configured Firebase project.

## Images
Images are resized, converted to 1-bit dithered PNG, encrypted, then chunked by the web and Android clients.

## Web/Android encryption check
Passed with Dart 3.14.5 and cryptography 2.9.0: see tools/interop/run.mjs. Android chat UI is not yet compiled.

## Free plan
The web app uses `free.mjs` and Firestore rules directly. The Android app uses callable Cloud Functions.
Composite indexes and TTL overrides for messages and image chunks are declared in `firestore.indexes.json`.
