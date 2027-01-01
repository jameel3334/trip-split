# Putting Trip Split on the App Store

The iPhone app is the web app in this repository, packed with [Capacitor](https://capacitorjs.com). Change the web files as usual, then run `npm run ios` to copy them in.

## Before the first upload

1. **Publish the database rules.** In Firebase, open Firestore Database > Rules, paste `firestore.rules` and publish. Until then, only LKR, USD, CAD, GBP and KWD can be saved, and trips can't be deleted.
2. **Settle the name and bundle ID.** The name shown is in `ios/App/App/Info.plist` and `capacitor.config.json`. The bundle ID is `io.github.jameel3334.tripsplit`. Apple never lets it change after the first upload.
3. **Turn on receipt scanning in the iPhone app** (optional, it is hidden until then):
   1. In Firebase > Project settings, add an **Apple app** with the bundle ID.
   2. Put its App ID in `iosAppId` in `config.js`.
   3. Add the `GoogleService-Info.plist` it gives you to the App target in Xcode.
   4. In Firebase > App Check, register that app with **App Attest** and your Apple Team ID.
   5. In Xcode, add the **App Attest** capability, with its environment set to production.
   6. Scan a receipt on a real iPhone. App Attest doesn't work in the simulator.

## Build and upload

Needs a Mac with Xcode 27 and Node 24.

1. `npm ci --legacy-peer-deps && npm run ios`
2. Open `ios/App/App.xcodeproj`. Under Signing & Capabilities, choose your team.
3. Pick **Any iOS Device**, then Product > Archive, then Distribute App.
4. Try it through TestFlight on a real iPhone before sending it for review.

## Store listing (draft)

- **Subtitle:** Shared travel costs, any currency
- **Category:** Travel. Second: Finance.
- **Description:** Share the costs of a trip without the awkward maths. Add what you paid, in any currency, and see who owes whom in everyone's own money. Send friends a link and they join without an account, on any phone. It works with no signal and syncs later. Keep track of cash, loans and paybacks, and settle up in the fewest payments.
- **Keywords:** split,expenses,group,travel,bill,currency,holiday,friends,settle,cash,budget
- **Support URL:** https://github.com/jameel3334/trip-split/issues
- **Privacy policy URL:** https://jameel3334.github.io/trip-split/privacy.html
- **Screenshots:** required for the 6.9 inch iPhone. The app is iPhone only, so none are needed for iPad.
- **Notes for the reviewer:** No login. Start a trip, or paste a demo trip link here. To try sharing, open the same link in Safari.

## Privacy answers

Not used for tracking, and not linked to an identity. All for app functionality: **Name**, **Other financial info** (expenses) and, once scanning is on, **Photos or videos**.

## Known limits

- Trip links open the website. To make them open the app directly, the site needs its own domain, because Apple looks for a file at the root of the address. `tripsplit://open?t=...` already works.
- `package.json` installs `@capacitor-firebase/app-check` under the name `capacitor-firebase-app-check`. Under its own name, Xcode confuses its folder with a Google package that is also called `app-check`.
