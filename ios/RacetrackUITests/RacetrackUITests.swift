import XCTest

/// End-to-end tests of the app: the bundled game loads, races work, and online play
/// reaches PeerJS from inside the app. Screenshots of each step are attached to the results.
final class RacetrackUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func snap(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name; shot.lifetime = .keepAlways
        add(shot)
    }

    private func button(_ web: XCUIElement, containing text: String) -> XCUIElement {
        web.buttons.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    private func text(_ web: XCUIElement, containing text: String) -> XCUIElement {
        web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    private func setName(_ app: XCUIApplication, _ web: XCUIElement, _ name: String) {
        let field = web.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()                              // the game selects the old name, so typing replaces it
        field.typeText(name + "\n")           // Return closes the keyboard
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 3), "keyboard stayed open")
    }

    func testRaceTheComputer() {
        let app = XCUIApplication()
        app.launch()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 15), "game page did not load")
        let race = button(web, containing: "Race the computer")
        XCTAssertTrue(race.waitForExistence(timeout: 15), "home screen not shown")
        snap(app, "1 home")
        setName(app, web, "Andrea")

        race.tap()
        let start = button(web, containing: "Start race")
        XCTAssertTrue(start.waitForExistence(timeout: 5))
        snap(app, "2 setup")
        start.tap()

        // the Oval starts heading right, so accelerating right is always legal on move 1
        let right = web.buttons["accelerate 1, 0"]
        XCTAssertTrue(right.waitForExistence(timeout: 10), "control pad missing")
        XCTAssertTrue(text(web, containing: "Your move").waitForExistence(timeout: 10))
        right.tap()
        // the computer drives, then the turn comes back: speed and moves both read 1
        XCTAssertTrue(web.staticTexts["1"].waitForExistence(timeout: 10), "move did not register")
        XCTAssertTrue(text(web, containing: "Your move").waitForExistence(timeout: 10), "turn did not come back")
        XCTAssertTrue(web.buttons["accelerate 1, 0"].isEnabled)
        web.buttons["accelerate 1, 0"].tap()
        XCTAssertTrue(web.staticTexts["2"].waitForExistence(timeout: 10), "second move did not register")
        XCTAssertTrue(text(web, containing: "Your move").waitForExistence(timeout: 10), "turn did not come back twice")
        snap(app, "3 racing")
        app.terminate()
    }

    /// Proves PeerJS and WebRTC load inside the app: joining a room that does not exist
    /// must reach the matchmaking server and come back with "No race found".
    func testOnlineServerReachable() {
        let app = XCUIApplication()
        app.launch()
        let web = app.webViews.firstMatch
        XCTAssertTrue(button(web, containing: "Join with a code").waitForExistence(timeout: 15))
        setName(app, web, "Andrea")
        button(web, containing: "Join with a code").tap()
        let code = web.textFields.firstMatch
        XCTAssertTrue(code.waitForExistence(timeout: 5))
        code.tap()
        code.typeText("ZZZZQ")
        button(web, containing: "Join").tap()
        XCTAssertTrue(text(web, containing: "No race found").waitForExistence(timeout: 40), "matchmaking server not reached from the app")
        snap(app, "online: no such room")
    }

    /// Cross-play with a browser: run only when RACETRACK_ROOM names an open room whose host
    /// starts the race and makes the first move (see tools/crossplay-host.js).
    func testJoinBrowserRoom() throws {
        guard let room = ProcessInfo.processInfo.environment["RACETRACK_ROOM"], !room.isEmpty else {
            throw XCTSkip("set RACETRACK_ROOM to run the cross-play test")
        }
        let app = XCUIApplication()
        app.launchArguments += ["-join", room]
        app.launch()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 15))
        // a fresh install has no name yet: the game asks for one before joining
        if text(web, containing: "Type your name").waitForExistence(timeout: 3) {
            button(web, containing: "OK").tap()
            setName(app, web, "iPhone")
            button(web, containing: "Join with a code").tap()
            button(web, containing: "Join").tap()
        }
        // in the room: either waiting for the host, or the race has started and it is our move
        let joined = NSPredicate(format: "label CONTAINS 'Waiting for' OR label CONTAINS 'Your move'")
        XCTAssertTrue(web.staticTexts.matching(joined).firstMatch.waitForExistence(timeout: 60), "did not join the browser's room")
        snap(app, "cross-play lobby")
        for move in 1...3 {
            XCTAssertTrue(text(web, containing: "Your move").waitForExistence(timeout: 60), "turn \(move) never came")
            let pick = web.buttons["accelerate 1, 0"].isEnabled ? web.buttons["accelerate 1, 0"] : web.buttons["accelerate 0, 0"]
            pick.tap()
            // the browser referees the move and sends the race back: the app's move counter goes up
            XCTAssertTrue(web.staticTexts["\(move)"].waitForExistence(timeout: 20), "move \(move) was not accepted")
        }
        snap(app, "cross-play racing")
    }
}
