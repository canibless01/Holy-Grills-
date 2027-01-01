# The install ask, per device

Captured from the real build at phone width (390 × 844 @2x) with an Android, an
iPhone and a desktop user agent, by `scripts/install-targeting-evidence.mjs`. The
API is stubbed, so no account is touched.

| Shot | What it shows |
| --- | --- |
| `01-android-chip.png` | Android: the profile row offers **Get the app**, not a bare "Install". |
| `02-android-sidebar.png` | The account sidebar renders the same component, so it says the same thing. |
| `03-android-download-page.png` | Tapping it lands on `/android`, the page with the APK and the version. |
| `04-android-help-sheet.png` | The Android sheet (opened from the streak "How to install" path) recommends the download page, with the browser-menu route as the alternative. |
| `05-ios-chip.png` | iPhone: the same component offers **Install**. |
| `06-ios-home-screen-sheet.png` | Tapping it opens the Add to Home Screen steps: Share, Add to Home Screen, open from the home screen. |
| `07-desktop-help-sheet.png` | Desktop: the browser-menu help, and no mention of an APK. |

## What was wrong

`InstallChip` tried the browser prompt, and when there was none it opened one
generic sheet that talked about the browser menu. On Android that meant the app we
actually publish was unreachable from the install button, and on iOS the sheet
guessed at the platform from the user agent in a second place.

## How it decides now

One import-free module, `src/native/installTarget.ts`:

| Device | Route |
| --- | --- |
| Android (Chrome, Samsung Internet, any UA with "Android") | `/android`, the app download |
| iPhone, iPad, and iPadOS 13+ (which reports a Mac UA) | Add to Home Screen steps |
| Desktop and unknown | the browser prompt when available, then the browser-menu help |

`InstallChip` (profile row and sidebar) and the install sheets both read that
rule, so they cannot disagree.

Guard: `npm run test:install-targeting` (20 checks, part of `npm run build`),
including the iPadOS-desktop-UA case and the "a real Mac is not an iPad" case.
