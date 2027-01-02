# Putting PayMeow on the App Store

The iPhone app is the web app in this repository, packed with [Capacitor](https://capacitorjs.com). Change the web files as usual, then run `npm run ios` to copy them in.

## Before the first upload

1. **Publish the database rules.** In Firebase, open Firestore Database > Rules, paste `firestore.rules` and publish. Until then, only LKR, USD, CAD, GBP and KWD can be saved, and trips can't be deleted.
2. **Check the bundle ID.** The name PayMeow is in `ios/App/App/Info.plist` and `capacitor.config.json`. The bundle ID is `io.github.jameel3334.paymeow`. Apple never lets it change after the first upload.
3. **Turn on receipt scanning in the iPhone app** (optional, it is hidden until then):
   1. In Firebase > Project settings, add an **Apple app** with the bundle ID.
   2. Put its App ID in `iosAppId` in `config.js`.
   3. Add the `GoogleService-Info.plist` it gives you to the App target.
   4. In Firebase > App Check, register that app with **App Attest** and your Apple Team ID.
   5. Give the app the **App Attest** capability, with its environment set to production.
   6. Steps 3 and 5 change the Xcode project. Claude can do them without a Mac.
   7. Scan a receipt on a real iPhone. App Attest doesn't work in the simulator.

## Build and upload without a Mac

GitHub builds, signs and uploads the app. Set this up once:

1. At [developer.apple.com](https://developer.apple.com/account/resources/identifiers/list), register an App ID with the bundle ID above.
2. In [App Store Connect](https://appstoreconnect.apple.com), go to Apps > + > New App. This is where Apple says whether the name is free.
3. In App Store Connect > Users and Access > Integrations > App Store Connect API, make a **Team key** with the **Admin** role, which automatic signing needs. Download its `.p8` file. Apple only lets you download it once.
4. In this repository on GitHub, open Settings > Secrets and variables > Actions, and add four secrets. Don't put any of them in a file or a chat.

   | Secret | Value |
   | --- | --- |
   | `APPLE_TEAM_ID` | the 10 characters under Membership details at developer.apple.com |
   | `ASC_KEY_ID` | the Key ID next to the key |
   | `ASC_ISSUER_ID` | the Issuer ID above the list of keys |
   | `ASC_KEY_P8` | everything in the `.p8` file |

5. On GitHub, open Actions > Upload to TestFlight > Run workflow. It is listed there once it is on `main`.

The app then appears in TestFlight, usually within an hour. Try it on a real iPhone before sending it for review.

With a Mac instead: run `npm ci --legacy-peer-deps && npm run ios`, open `ios/App/App.xcodeproj` in Xcode 27, choose your team, then Product > Archive > Distribute App.

## Store listing (draft)

- **Name:** PayMeow: Pay Me Now
- **Subtitle:** Split trip costs with friends
- **Category:** Travel. Second: Finance.
- **Description:** PayMeow keeps track of who owes what. It doesn't move money itself. Share the costs of a trip without the awkward maths. Add what you paid, in any currency, and see who owes whom in everyone's own money. Send friends a link and they join without an account, on any phone. It works with no signal and syncs later. Keep track of cash, loans and paybacks, and settle up in the fewest payments.
- **Keywords:** split,expenses,group,travel,bill,currency,holiday,friends,settle,cash,budget
- **Support URL:** https://github.com/jameel3334/trip-split/issues
- **Privacy policy URL:** https://jameel3334.github.io/trip-split/privacy.html
- **Screenshots:** required for the 6.9 inch iPhone. The app is iPhone only, so none are needed for iPad.
- **Notes for the reviewer:** No login. Start a trip, or paste a demo trip link here. To try sharing, open the same link in Safari.

## Privacy answers

Not used for tracking, and not linked to an identity. All for app functionality: **Name**, **Other financial info** (expenses) and, once scanning is on, **Photos or videos**.

## Known limits

- Trip links open the website. To make them open the app directly, the site needs its own domain, because Apple looks for a file at the root of the address. `paymeow://open?t=...` already works.
- `package.json` installs `@capacitor-firebase/app-check` under the name `capacitor-firebase-app-check`. Under its own name, Xcode confuses its folder with a Google package that is also called `app-check`.
