# Trip Split

A web app for splitting trip expenses with friends. It works offline, handles LKR, USD, CAD, GBP and KWD, and needs no accounts.

# Setup

You do this once. Your friends only need the link.

## 1. Put the app online (GitHub Pages)

1. On GitHub, open this repository, then **Settings > Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Pick the **main** branch and the **/ (root)** folder, and save.
4. After a minute or so the app is at `https://jameel3334.github.io/trip-split/`.

At this point it works on one phone only.

## 2. Share trips between phones (Firebase)

1. Go to https://console.firebase.google.com and create a project. Stay on the free Spark plan.
2. Create a **Firestore Database** in **production mode**. Choose a location near the trip, such as Mumbai or Singapore.
3. Open the database's **Rules** tab, replace everything with the contents of `firestore.rules`, and publish.
4. In **Project settings > Your apps**, add a **Web app**. Firebase shows a `firebaseConfig` block.
5. Copy its `apiKey`, `authDomain`, `projectId` and `appId` into `config.js` and commit:

   ```js
   firebase: { apiKey: '...', authDomain: '...', projectId: '...', appId: '...' },
   ```

These four values are meant to be public. The rules are what protect the data: a trip can only be opened with its link.
Anyone who has the link can see and edit that trip, so only send it to your group.

Start your trip after this step. Trips started before it stay on the phone they were made on.

## 3. Receipt scanning (optional)

1. In the Firebase console, open **AI Logic**, get started, and choose the **Gemini Developer API**. It has a free tier.
2. Check that `geminiModel` in `config.js` is a current model at https://firebase.google.com/docs/ai-logic/models
3. Set `scanReceipts: true` in `config.js` and commit.
4. Scan one receipt to check it.

Receipt photos are sent to Google, and on the free tier Google may use them to improve its products.
Firebase App Check stops other sites and scripts using up your free scans. Register the web app there with reCAPTCHA for the domain
`jameel3334.github.io`, then put the public **site key** in `recaptchaSiteKey` in `config.js`. Never put the secret key there.

## Exchange rates

Rates update daily from the free [currency-api](https://github.com/fawazahmed0/exchange-api), with no key needed. Each expense keeps the rate for its own day.
To use rates you agreed on instead, open **Group > Set your own rates**.

## After changing a file

Phones open the app from a saved copy, so a change shows up the second time someone opens it.

## Tests

`node --test tests/split.test.mjs`
