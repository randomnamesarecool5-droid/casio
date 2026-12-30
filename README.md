# CASIO (incomplete)
Builds: the workflows are in `.github/workflows/` at the repository root. `android` builds a debug APK on every push;
`pages` tests the web app on every push and deploys it from the default branch.
Messages are end-to-end encrypted: only group members get a key. Whoever controls the Firebase project could still substitute public keys.

Included: web app (calculator, access code, anonymous sign-in, PIN lock, create/join, encrypted text chat,
blackout), recovery codes, leave/remove member, Pages workflow, envelope encryption, Firestore rules, functions.
Missing: Android user/admin apps and their workflow, logout, admin 3-factor login and dashboard,
Android images, account deletion/admin revocation, rate limiting, full SECURITY/ARCHITECTURE docs.

## Web setup
Needs a browser with X25519 and Ed25519. The web app has not been run in a browser or against Firebase.

## Push
    git init -b main && git add . && git commit -m "CASIO" && git remote add origin <repo-url> && git push -u origin main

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
From `casio/`:

    node --test crypto/envelope.test.mjs web/calc.test.mjs web/image.test.mjs functions/policy.test.js functions/auth.test.js functions/admin-policy.test.js functions/group-proof.test.js functions/integration-contract.test.js functions/firestore-rules.test.js
    cd functions && npm install

The Android Flutter project is `casio/android_app/`; its workflow generates the Android platform and resolves all app dependencies before analysis and build.
Firebase CLI configuration is in `casio/firebase.json` and `casio/.firebaserc`.
## Login
Username + 9-digit code; 5 failures lock the account for 15 minutes (someone who knows a username can trigger this).
Cloud Functions deployment is not part of this change or its workflows and may require a paid Firebase plan.
Logging in creates new keys, so earlier messages become unreadable.
Never run against Firebase or in a browser yet.

## Images
Web only: resized to 480 px, 1-bit dithered PNG, encrypted, then chunked. Not yet tried in a browser.

## Web/Android encryption check
Passed with Dart 3.14.5 and cryptography 2.9.0: see tools/interop/run.mjs. Android chat UI is not yet compiled.

## Free plan
The web app uses free.mjs and firestore.rules only. The Android APK still expects Cloud Functions and cannot sign in.
Create two composite indexes (messages, imageChunks): groupId ascending, expiresAt ascending.
