// Fill this in once, from your Firebase project (README.md shows where to find it).
// These values are meant to be public. Access is controlled by firestore.rules, not by hiding them.
// Never put a Gemini API key here: receipt scanning goes through Firebase and doesn't need one.
export default {
  firebase: {
    apiKey: 'AIzaSyAYa_R8m07Wihwv3f8yWFxpAxdom2nJkVs',
    authDomain: 'trip-split-b4904.firebaseapp.com',
    projectId: 'trip-split-b4904',
    appId: '1:806395428238:web:3b6ea22bb10247df79f8df',
  },
  site: 'https://jameel3334.github.io/trip-split/', // where the web version lives; links sent from the iPhone app point here
  support: 'https://github.com/jameel3334/trip-split/issues', // opened by Get help, and given to Apple as the support page
  // The iPhone app's own App ID from Firebase, like '1:806395428238:ios:...'. Scanning stays off in the iPhone app until it is set.
  iosAppId: '',
  scanReceipts: true, // needs AI Logic turned on in Firebase
  // App Check shows Google that scans come from this site. Both values come from Firebase > App Check. The site key is public;
  // the secret key that goes with it must never be put here.
  recaptchaSiteKey: '6Lf-wVQuAAAAAOrZ7DfFARnzVLHmrv6k_1MAad-D',
  recaptchaKind: 'enterprise', // or 'v3', whichever the web app is registered with
  geminiModel: 'gemini-3.5-flash-lite', // if scanning stops working, put a current Flash model name here
};
