# TestFlight: getting TrackMyPet onto testers' iPhones

## What's already done in this repo
- **iPhone app project** (`ios/`, Capacitor 9, Swift Package Manager). Bundle ID `app.trackmypet`, iPhone only, portrait, iOS 16+.
- **App icon** (1024 px, no transparency) and a branded launch screen.
- **Native features** for review guideline 4.2:
  - camera and photo library for pet and found-pet photos
  - push notifications (APNs) for matches, sightings, tag scans and safe-zone alerts
  - "Use my location" when reporting a found pet
  - the native share sheet for alerts
  - flyers and QR tag PDFs open in the share sheet to Print or Save to Files
- **Info.plist** permission texts, the push entitlement (`App.entitlements`), and `ITSAppUsesNonExemptEncryption = false`, so TestFlight doesn't ask about export compliance on every build.
- **Server:**
  - lets the app call the API (CORS for `capacitor://localhost`)
  - sends Apple push notifications (`APNS_*` variables)
  - deletes an account and all its data (`DELETE /api/account`)
- **In-app account deletion** (Profile & settings → Delete my account), which Apple requires.
- **Privacy policy** (`/privacy.html`) and **support page** (`/support.html`).
- **Automated build:** `.github/workflows/ios-testflight.yml` plus `ios/App/fastlane/Fastfile`. It builds on a GitHub Mac runner, signs automatically with an App Store Connect API key, and uploads to TestFlight. You don't need a Mac.

## What only you can do (about 1 hour, plus Apple's approval wait)

### 1. Deploy the server on a public HTTPS address
The app loads its data from your server. Easiest: Render → New → Blueprint → this repo (see `docs/DEPLOY.md` §2). The address and `TAG_SECRET` are set automatically; add `SUPPORT_EMAIL` and `ANTHROPIC_API_KEY`. Check that `https://YOUR-SERVER/privacy.html` opens.

### 2. Apple Developer Program
Enroll at <https://developer.apple.com/programs/enroll/> ($99/year). Note your **Team ID** (Membership details page).

### 3. Create the app in App Store Connect
<https://appstoreconnect.apple.com> → Apps → **+** → New App:
- Platform iOS, Name **TrackMyPet** (pick a variant if the name is taken), language English (U.S.)
- Bundle ID: register **app.trackmypet** first under Certificates, IDs & Profiles → Identifiers → **+** → App IDs. Tick **Push Notifications**.
- SKU: `trackmypet-ios`

### 4. Create two keys
- **App Store Connect API key**: Users and Access → Integrations → App Store Connect API → **+**, role **Admin**. Admin is needed so the build can create the signing certificate. Download `AuthKey_XXXXXX.p8` (you can download it only once), and note the **Key ID** and **Issuer ID**.
- **APNs key** for push: Certificates, IDs & Profiles → Keys → **+** → tick **Apple Push Notifications service**. Download the `.p8` and note its **Key ID**. Then add to your server's environment:
  `APNS_KEY` (the file contents), `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID=app.trackmypet`.

### 5. Add the secrets to GitHub
github.com/adt8384/trackmypet → Settings → Secrets and variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Secret | `ASC_KEY_ID` | API key ID |
| Secret | `ASC_ISSUER_ID` | Issuer ID |
| Secret | `ASC_KEY_P8_BASE64` | output of `base64 -i AuthKey_XXXXXX.p8` (Mac) or `base64 -w0 AuthKey_XXXXXX.p8` (Linux) |
| Secret | `APPLE_TEAM_ID` | Team ID |
| Variable (optional) | `TMP_SERVER_URL` | already defaults to `https://trackmypet.onrender.com`; set it only if you move to a custom domain |
| Variable | `SUPPORT_EMAIL` | your support address (optional) |

### 6. Build and upload
GitHub → **Actions** → **iOS TestFlight** → **Run workflow**. It takes about 15–25 minutes. Apple then processes the build for another 10–30 minutes, and you'll get an e-mail when it appears in App Store Connect → TestFlight.

### 7. Invite testers
- **Internal testers** (up to 100 people on your App Store Connect team): TestFlight → Internal Testing → **+** group → add testers. They can install straight away, with no review.
- **External testers** (anyone, by e-mail or a public link): TestFlight → External Testing → new group → add the build → fill in "What to Test" plus a demo account and notes. The first build gets a short **Beta App Review**; after that, testers install via the TestFlight app.

### Suggested "What to Test" text
> Create a profile and add a pet with a photo. Report it lost and print the flyer (share sheet → Print). Use "I found a pet" with a photo of a registered pet and check that the owner gets a push alert. Scan a pet's QR code with the iPhone camera. Turn notifications on and off. Delete your account under Profile & settings.

## If the build fails
- **"No profiles for 'app.trackmypet' were found"** → the API key isn't Admin, or the bundle ID from step 3 is missing.
- **"Missing push notification entitlement"** e-mail → tick Push Notifications on the App ID (step 3).
- **4.2 Minimum Functionality** at beta review → point the reviewer to the camera, push, location and share features plus the QR tag scan flow in the review notes.
- Logs are attached to each workflow run as **ios-build-logs**.

## Building on a Mac instead
```bash
npm ci
TMP_SERVER_URL=https://YOUR-SERVER npm run ios:sync
npm run ios:open            # Xcode: pick your team under Signing & Capabilities → Product → Archive → Distribute → TestFlight
```
