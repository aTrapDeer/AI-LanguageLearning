# Flucent for iPhone

Native SwiftUI app (iOS 17+) on the same backend as the web app. The Xcode project is generated
from `project.yml` with [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`).

```bash
cd ios
xcodegen generate     # after adding or removing Swift files
open Flucent.xcodeproj
```

## Which server it talks to

- **Debug builds** (run from Xcode) use the Mac's dev server: `http://localhost:3000` in the
  simulator, `http://<Mac name>.local:3000` on a real iPhone on the same Wi-Fi (`FLUCENT_DEV_SERVER`
  in `project.yml`). Start it from the repo root with `npm run dev:lan`.
- **Release builds** (TestFlight, App Store) use `https://www.flucent.app`.
- Debug builds can switch server under Me → Server, or by long-pressing the logo on the sign-in screen.

## Sign-in

The app sends `Authorization: Bearer <token>` on every API call (`requireUser()` in
`src/lib/api-auth.ts` accepts it). Tokens come from:

- `POST /api/mobile/auth/login` — email and password.
- Google: the app opens `/login` in a secure browser sheet with a callback to
  `/api/mobile/auth/complete`, which returns `flucent://auth/callback?code=…`; the app trades the code
  and its PKCE verifier at `POST /api/mobile/auth/exchange`.
- `POST /api/mobile/auth/refresh` — a fresh token on launch.

The token is a NextAuth session JWT, so screens that are still web pages (`WebScreen`) are signed in
by setting it as the session cookie.

## What is native

Sign-in, onboarding, home, lessons, review, tutor chat, audio playback, microphone input, settings
and practice reminders (local notifications). Missions, stories, Smart practice, the level test, voice
conversation and travel mode open the website inside the app for now.

## Installing on an iPhone

1. Sign in to Xcode with your Apple ID (Xcode → Settings → Accounts) and set your team in
   `project.yml` (`DEVELOPMENT_TEAM`), then `xcodegen generate`.
2. Connect the iPhone, turn on Developer Mode (Settings → Privacy & Security), and run the Flucent
   scheme on it.

TestFlight needs a paid Apple Developer Program membership and an app record in App Store Connect
with bundle ID `app.flucent.ios`; then Product → Archive → Distribute App → TestFlight.
