# CASIO setup

## 1. Firebase console (project casio-a2116)
1. Authentication > Sign-in method: enable Anonymous (Flutter user signup/login/recovery) and Email/Password (admin).
2. Create the Firestore database if it does not exist. Publish `firestore.rules` and `firestore.indexes.json` from this directory.
3. App Check > Apps > Android app (`com.casio.privatechat`): register the debug token printed by debug builds. Release builds use Play Integrity; configure the provider in Firebase Console before enforcing App Check for those builds. Callable Functions enforce App Check.
4. For the website, register a web App Check provider and put its site key in `web/config.js` if Firestore App Check enforcement is enabled.
5. Add your admin user under Authentication > Users. Grant the Functions service account Service Account Token Creator and enable the IAM Service Account Credentials API if custom-token creation requires it.

## 2. Deploy Cloud Functions
The Android app calls Functions in `us-central1`. Deploying Functions and the scheduled cleanup can require a Firebase plan with billing enabled and may incur costs. They are not deployed automatically by GitHub Actions.

From this directory, install Functions dependencies and set secrets without adding them to the repository:

    npm ci --prefix functions
    firebase functions:secrets:set CASIO_PEPPER
    firebase functions:secrets:set ADMIN_DELETE_CODE
    firebase functions:secrets:set ADMIN_MAIL_PASSWORD
    firebase deploy --only functions

During deployment, provide `ADMIN_EMAIL` when prompted. `CASIO_PEPPER` is required for signup, login, recovery, and group operations; `ADMIN_MAIL_PASSWORD` is used to email admin codes; `ADMIN_DELETE_CODE` protects account deletion. Keep all values private.

## 3. GitHub
1. Push the repository to GitHub. The workflows are checked in under `.github/workflows/`.
2. Settings > Pages > Source: GitHub Actions.
3. The Android workflow builds a debug APK without signing credentials or an injected App Check token. The checked-in `android_app/google-services.json` contains Firebase Android client configuration for `com.casio.privatechat`; it is not a service-account credential. Register the debug token generated at runtime in Firebase App Check if the app must access protected Firebase resources.

## 4. Website
Actions > pages > wait for green. Address: `https://YOURNAME.github.io/REPO/`

## 5. APK
Actions > android > open the green run > Artifacts > casio-user-debug. Unzip, copy app-debug.apk to the phone, open it, allow installing from that app.

## 6. First admin login
Calculator: `789+789=`. Tap the logo 6 times. Enter admin email > Set password by email > follow the email. Log in, enter the emailed code, confirm fingerprint. That phone is now bound.

## Warnings
- Each new debug APK is signed differently: uninstall the old one first. This erases the phone's account keys; for the admin phone also delete `adminAuth/phone` in Firestore.
- Debug App Check tokens are credentials: do not publish or share them. The workflow does not embed an App Check token in the APK.
