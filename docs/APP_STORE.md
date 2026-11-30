# Launching TrackMyPet on the Apple App Store

> The iPhone project, native features and automated TestFlight upload are already set up. See **docs/TESTFLIGHT.md** for the remaining owner steps.

TrackMyPet is a web app (PWA). Users can already install it from Safari (Share → Add to Home Screen). To get a **listing on the App Store**, wrap the same `public/` code in a native shell with Capacitor and add real iPhone features.

## 0. Before you start
- **Deploy the Node server on your own domain** (docs/DEPLOY.md). The App Store build loads from it. The Claude-hosted preview isn't suitable because visitors must be signed in to Claude.
- Publish a **privacy policy** and **support page** on that domain (App Store Connect requires both URLs).
- Add **account deletion** in the app (Profile → Delete account). Apple requires it for apps that let people create accounts.

## 1. Apple Developer Program ($99/year)
- Enroll at developer.apple.com/programs/enroll.
- **Individual:** quickest, often approved the same day; your personal name shows as the seller.
- **Organization:** recommended for a business. You need a registered legal entity (LLC/corp), a free **D-U-N-S number** (allow about a week), a website on your domain, and a work email on that domain.

## 2. Wrap the app with Capacitor (Mac with Xcode)
```bash
npm i @capacitor/core @capacitor/cli @capacitor/ios
npx cap init TrackMyPet app.trackmypet --web-dir public
npx cap add ios
# capacitor.config.json → "server": { "url": "https://YOUR-DOMAIN" } if you load live, or ship public/ inside the app
npx cap open ios
```
In Xcode, set the team, bundle ID `app.trackmypet`, the app icon (`brand/app-icon.svg` → 1024×1024 PNG) and the launch screen.

## 3. Add native features (needed to pass review guideline 4.2)
Apple rejects apps that are only a website in a frame, so give the iPhone build things a browser can't do:
- **Push notifications** (`@capacitor/push-notifications` + APNs key): sighting, photo-match and tag-scan alerts.
- **Camera** (`@capacitor/camera`): snap a found pet and run matching straight away.
- **NFC tag reading** (Core NFC plugin): tap a TrackMyPet ID tag to open the pet's page. This is a strong native fit.
- **Location** (`@capacitor/geolocation`, "while using" only): auto-fill "where I found this pet" and centre the live-tag map.
- **Share sheet** (`@capacitor/share`) for lost-pet alerts, and **Sign in with Apple** if you offer Google/Facebook login.

Add a usage string for each permission in `Info.plist` (camera, location, NFC, photo library).

## 4. Payments
- **The Live Tag and ID tag are physical goods.** They can be sold with Stripe; Apple's in-app purchase doesn't apply.
- **The Premium subscription is a digital service.** Offer it through In-App Purchase (StoreKit) in the iPhone app. On the US storefront you may also link to your web checkout; Apple changed its US rules in May 2025 after the Epic ruling. Check the current guideline 3.1 text before submitting.

## 5. App Store Connect
1. Create the app record: name, bundle ID, SKU, primary category **Lifestyle** (secondary: Utilities).
2. Upload screenshots for 6.9" and 6.5" iPhones (`docs/screenshots/` shows the screens to capture), plus a description, keywords ("lost pet, pet tracker, found dog, lost cat, QR pet tag"), and support and privacy URLs.
3. Complete the **App Privacy** labels: contact info, photos, precise location (for tags) and user content, all linked to the user and none used for tracking.
4. Set the **age rating**, pricing (free download), and any subscriptions with a free trial if you want one.

## 6. Test, then submit
1. In Xcode, Product → Archive → upload to App Store Connect.
2. Use **TestFlight**: invite 10–20 neighbours and test the found-pet flow, scanning a real tag, and push alerts.
3. Submit for review. Include a demo account and notes, e.g. "Use the sample neighbourhood; the tag simulator is under Live tags." Reviews usually take 1–3 days; the most common first rejection for this kind of app is guideline 4.2, which step 3 addresses.
4. Release manually or automatically, then watch crash reports and reviews.

## 7. Android (for comparison)
`npx cap add android` → Android Studio → Play Console ($25 one-time fee). New personal developer accounts must run a closed test with testers for 14 days before going to production.
