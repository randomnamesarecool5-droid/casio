# CASIO setup

## 1. Firebase console (project casio-a2116)
1. Upgrade to the Blaze plan.
2. Authentication > Sign-in method: enable Anonymous and Email/Password. Users > Add user: your admin email, any temporary password.
3. Firestore Database > Create database (production mode).
4. App Check > Apps > web app: register reCAPTCHA v3 (create the key in the reCAPTCHA admin console, domain `YOURNAME.github.io`). Paste the SITE key into `web/config.js`.
5. App Check > Android app (com.casio.privatechat) > Manage debug tokens: add one and copy it.
6. Google Cloud console > IAM: give `866517786578-compute@developer.gserviceaccount.com` the role Service Account Token Creator. If missing, do this after step 2 below. Also enable the "IAM Service Account Credentials API".

## 2. Deploy the backend (computer with Node 22, in this folder)
    npm install -g firebase-tools
    firebase login
    firebase functions:secrets:set CASIO_PEPPER
    firebase functions:secrets:set ADMIN_DELETE_CODE
    firebase functions:secrets:set ADMIN_MAIL_PASSWORD
    cd functions && npm install && cd ..
    firebase deploy
CASIO_PEPPER: a long random text; never change it. ADMIN_MAIL_PASSWORD: a Gmail app password. When asked for ADMIN_EMAIL, type your admin Gmail.

## 3. GitHub
1. Create a repository. Settings > Secrets and variables > Actions > New repository secret: `APPCHECK_DEBUG_TOKEN`.
2. Settings > Pages > Source: GitHub Actions.
3. In this folder:

        git init -b main
        git add .
        git commit -m "CASIO"
        git remote add origin https://github.com/YOURNAME/REPO.git
        git push -u origin main

Website uploading instead of git: hidden folders are often skipped. After uploading, use Add file > Create new file, name it `.github/workflows/android-build.yml`, paste the text from VISIBLE-COPIES. Repeat for `github-pages.yml`.

## 4. Website
Actions > pages > wait for green. Address: `https://YOURNAME.github.io/REPO/`

## 5. APK
Actions > android > open the green run > Artifacts > casio-user-debug. Unzip, copy app-debug.apk to the phone, open it, allow installing from that app.

## 6. First admin login
Calculator: `789+789=`. Tap the logo 6 times. Enter admin email > Set password by email > follow the email. Log in, enter the emailed code, confirm fingerprint. That phone is now bound.

## Warnings
- Each new debug APK is signed differently: uninstall the old one first. This erases the phone's account keys; for the admin phone also delete `adminAuth/phone` in Firestore.
- The APK contains the debug token. In a public repository, other signed-in GitHub users can download it. Use a private repository for APK builds (free Pages needs a public one).
