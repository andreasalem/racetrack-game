# Racetrack: decisions

## Interview, 2026-12-08
| Topic | Decision |
|---|---|
| Goal | Play with a friend in Switzerland; ready to share with friends. |
| "Many mods" | Game modes inside the game (not Claude Code terminal mods). |
| Game | Upgrade the existing turn-based grid racer, not a new real-time racer. |
| Platforms | Browser (GitHub Pages) **and** an iPhone app. |
| App distribution | TestFlight first; the public App Store later. |
| App name | Racetrack. |
| Going live | Branch + pull request; the site updates only when the PR is merged. |
| Online play | Keep PeerJS (no accounts, no server of our own); harden it. |

## Made while building (say so to change any)
- One game code for browser and app, so browser and iPhone players can race each other.
- Bundle ID `io.github.andreasalem.racetrack` (permanent once registered in App Store Connect). iPhone only, iOS 17+.
- PeerJS 1.5.5 is vendored in `game/vendor/` (no CDN at run time). Its default config already includes PeerJS's
  free public TURN relays (EU + US), so no TURN sign-up was added.
- A crash costs two turns (the crash and the next one), so crashing is never faster than braking.
- Room codes are 5 characters without look-alikes (no 0/O, 1/I). Protocol version 2; mismatched versions are told to update.
- Start grid: whoever moves last gets the best slot, to balance moving first.

## Open
- Apple Developer account: not signed in to Xcode on this Mac as of 2026-12-08; needed for TestFlight.
- App Store listing (screenshots, privacy-policy page, description) when moving past TestFlight.
- Universal links (tap an invite link on an iPhone with the app → opens the app) need a file on andreasalem.github.io.
