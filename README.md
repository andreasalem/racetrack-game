# Racetrack

The paper-and-pencil racing game on a grid, for the browser and the iPhone.
Every turn you change your speed by at most one square in each direction; your car keeps its momentum,
so brake before the bends or crash.

**Play:** https://andreasalem.github.io/racetrack-game/ (an invite link is `…/?join=CODE`)

## Modes
| Mode | What it is |
|---|---|
| 🌐 Race a friend online | Open a room, send the invite link or the 5-letter code. 2–4 drivers, computer drivers can fill seats. Browser and iPhone app can race each other. |
| 🔑 Join with a code | The other side of the above. |
| 🤖 Race the computer | 1–3 computer drivers: easy, medium or hard. |
| ⏱️ Time trial | Alone against your best time on each track; your best run races with you as a ghost. |
| 👥 Pass & play | 2–4 players (and computer drivers) on one device. |

Every mode: 6 tracks (Oval, Kidney Bean, Lac Léman, City Blocks, Grand Prix, Alpine Pass), 1–3 laps,
hints on or off (on: the points that stay on the road are marked and only those can be picked; off: all 9 points
look the same and you judge the road yourself), hazards on or off (🛢️ oil: no steering next move; ⚡ boost pad: change speed by up to 2 next move).
In online races there are emoji reactions, and the host can let a computer drive for a friend whose connection dropped.

## Rules (as the engine applies them)
- Everyone starts side by side on the start line, a straight vertical line across the road, like on paper.
- A move is a straight line that must stay on the road; you cannot stop on another car.
- Crash = your speed is reset: you stop dead where you are, the spot is marked, and you miss your next turn too
  (so a crash is never a cheap brake). With hints on you crash only when no point is left; with hints off,
  picking a point off the road (or on a car) is a crash as well.
- A lap counts when you cross the start line going the way of the arrows, after driving the whole lap. When someone finishes, the round is completed so everyone has had
  the same number of turns; finish times are fractional (how far into the last move you crossed the line).

## How online play works
The host's browser (or app) is the referee. Friends connect to it through [PeerJS](https://peerjs.com/)'s free public
servers, which do the matchmaking and relay traffic (TURN) when a direct connection is blocked. Nothing is stored on
a server. A friend who reloads or drops out can rejoin the same seat for about two minutes.

## Layout
- `index.html`, `game/`: the whole game (no build step). `game/js/engine.js` rules and tracks (pure, tested),
  `tracks.js` track shapes, `ai.js` computer drivers, `net.js` online rooms, `render.js` drawing, `app.js` screens.
- `ios/`: the iPhone app, a SwiftUI shell that bundles the same `index.html` + `game/` (see below).
- `tests/`: engine tests. `tools/`: track viewer, icon generator, cross-play check.

## Run and test
```sh
python3 -m http.server 8791        # then open http://127.0.0.1:8791/
node --test tests/*.test.js        # 46 tests: rules, every track, every computer level finishes every track
node tools/track-ascii.js alps     # see a track as text while designing it
```

## iPhone app
```sh
cd ios && xcodegen generate        # the .xcodeproj is generated, not committed
open Racetrack.xcodeproj           # pick an iPhone simulator, ⌘R
xcodebuild -project Racetrack.xcodeproj -scheme Racetrack \
  -destination 'platform=iOS Simulator,name=iPhone 18 Pro' test
```
UI tests: race the computer; reach the online server from inside the app; and (when `RACETRACK_ROOM` is set)
join a browser's room and race it, see `tools/crossplay-host.js`.

Bundle ID `io.github.andreasalem.racetrack`, iPhone only, iOS 17+. The app adds haptics, the iOS share sheet for
invites, and keeps the screen on during a race. To change the icon: `swift tools/make_icon.swift tools/icon-1024.png`,
then regenerate the sizes in `game/icons/` and the opaque copy in `ios/Racetrack/Assets.xcassets/AppIcon.appiconset/`
(App Store icons must have no alpha channel).

### TestFlight (to send the app to friends)
1. Xcode → Settings → Accounts: sign in with the Apple ID that has the paid Apple Developer Program membership.
2. In `ios/project.yml` set `DEVELOPMENT_TEAM` to the team ID, `xcodegen generate`.
3. App Store Connect → Apps → + → New App: name "Racetrack", bundle ID `io.github.andreasalem.racetrack`.
4. Xcode → Product → Archive → Distribute App → App Store Connect → Upload.
5. App Store Connect → TestFlight: add the build to an external group, fill the test information, submit for beta
   review, then send the public link to friends (they install Apple's TestFlight app first).
