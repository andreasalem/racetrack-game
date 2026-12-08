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
- A crash (velocity reset) costs two turns: the crash and the next one, so crashing is never faster than braking.
  The crash spot is marked on the track. (2026-12-08: asked for "a penalty if I use velocity reset".)
- Hints on/off is a race rule, chosen in setup like laps and hazards; time-trial bests are kept apart for each.
  Off: an off-road pick is a crash (as on paper), rather than being refused.
- Start: one straight vertical line across the road (every track starts on a left-right straight); all cars start
  side by side on it, middle of the road first. The finish is crossing that line after a full lap.
- Look: dark, iOS-style grouped lists, SF system font, line icons (no emoji in the interface).
- Room codes are 5 characters without look-alikes (no 0/O, 1/I). Protocol version 3; mismatched versions are told to update.

## Open
- Apple Developer account: not signed in to Xcode on this Mac as of 2026-12-08; needed for TestFlight.
- App Store listing (screenshots, privacy-policy page, description) when moving past TestFlight.
- Universal links (tap an invite link on an iPhone with the app → opens the app) need a file on andreasalem.github.io.
