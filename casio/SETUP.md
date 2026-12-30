# CASIO setup

## 1. Firebase console (project casio-a2116)
1. Do not upgrade the Firebase plan as part of this setup.
2. Authentication > Sign-in method: enable Anonymous and Email/Password. Users > Add user: your admin email, any temporary password.
3. Firestore Database > Create database (production mode).
4. App Check > Apps > web app: register reCAPTCHA v3 (create the key in the reCAPTCHA admin console, domain `YOURNAME.github.io`). Paste the SITE key into `web/config.js`.
5. App Check > Android app (com.casio.privatechat) > Manage debug tokens: register the debug token printed when running a debug build.
6. Google Cloud console > IAM: give `866517786578-compute@developer.gserviceaccount.com` the role Service Account Token Creator. If missing, do this after step 2 below. Also enable the "IAM Service Account Credentials API".

## 2. Backend deployment
Cloud Functions are not deployed by these workflows. Deploying them may require a paid Firebase plan; it is not part of this setup.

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
