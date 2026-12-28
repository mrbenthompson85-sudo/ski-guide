# Pistachio Outdoor for iPhone and Android
The friends' site (https://pds-ski-guide.lovable.app) inside an app, made with Capacitor 8. All 16 resorts travel inside the app, so nothing has to be downloaded on the mountain.

- `scripts/www.mjs` fills `www/` from the live site and checks each file against the site's own list. Nothing of the site is stored in this repository.
- `src/native.js` is the only code of its own: Strava sign-in through the phone's browser, a second copy of the ticks, and Android's back button.
- App id: `com.pistachiooutdoor.app`. It can never change after the first upload to a store.
- "Phone apps" (Actions) builds and starts both apps after each change here. "Release phone apps" makes the versions for the stores.

## Secrets for a release (Settings, Secrets and variables, Actions)
| Name | Where it comes from |
|---|---|
| `APPLE_TEAM_ID` | developer.apple.com, Membership details |
| `APPLE_KEY_ID`, `APPLE_ISSUER_ID`, `APPLE_KEY_P8` | App Store Connect, Users and Access, Integrations: a team key with the Admin role. `APPLE_KEY_P8` is the whole text of the downloaded file |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` | an upload key with the alias `upload`, made with Java's keytool |

No Mac is needed: GitHub builds the iPhone app on one of its own.

## Order of a release
Publish the friends' site first, then build here: the apps carry the site as it is at that moment. People get later changes to the site only with a new version of the app.
