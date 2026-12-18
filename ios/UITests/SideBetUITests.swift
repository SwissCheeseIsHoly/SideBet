import XCTest

final class SideBetUITests: XCTestCase {
    @MainActor
    func testRejectedLoginKeepsForm() throws {
        #if !targetEnvironment(simulator)
        throw XCTSkip("Offline fixtures only run on the simulator.")
        #else
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments += ["-offlineUITests", "-rejectFirstPassword", "-AppleLanguages", "(en)"]
        app.launch()
        XCTAssertTrue(app.buttons["welcomeLogin"].waitForExistence(timeout: 15))
        app.buttons["welcomeLogin"].tap()
        let email = app.textFields["accountEmail"]
        email.tap()
        email.typeText("alex@example.org")
        let password = app.secureTextFields["accountPassword"]
        password.tap()
        password.typeText("Wrong1")
        app.buttons["accountSubmit"].tap()
        let error = app.staticTexts["Check your email and password, or reset your password."]
        XCTAssertTrue(error.waitForExistence(timeout: 5))
        XCTAssertTrue(email.isHittable)
        XCTAssertTrue(app.buttons["accountSubmit"].isHittable)
        XCTAssertEqual(email.value as? String, "alex@example.org")
        XCTAssertFalse(app.buttons["welcomeLogin"].exists)
        password.tap()
        password.typeText("Example1\n")
        XCTAssertTrue(app.buttons["bet-rematch"].waitForExistence(timeout: 10))
        app.terminate()
        app.launchArguments = ["-offlineUITests", "-keepTestSession", "-AppleLanguages", "(en)"]
        app.launch()
        XCTAssertTrue(app.buttons["bet-rematch"].waitForExistence(timeout: 10))
        app.buttons["My account"].tap()
        app.buttons["Log out"].tap()
        XCTAssertTrue(app.buttons["welcomeLogin"].waitForExistence(timeout: 10))
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["welcomeLogin"].waitForExistence(timeout: 10))
        #endif
    }

    @MainActor
    func testPlayerJourney() throws {
        #if !targetEnvironment(simulator)
        throw XCTSkip("Offline fixtures only run on the simulator.")
        #else
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments += ["-offlineUITests", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        func capture(_ name: String) {
            let attachment = XCTAttachment(screenshot: app.screenshot())
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        func tap(_ name: String) {
            let item = app.buttons[name].firstMatch
            XCTAssertTrue(item.waitForExistence(timeout: 10), "Missing button \(name)")
            if !item.isHittable { app.swipeUp() }
            item.tap()
        }
        XCTAssertTrue(app.buttons["welcomeLogin"].waitForExistence(timeout: 15))
        capture("Welcome")
        tap("welcomeLogin")
        tap("Forgot password?")
        XCTAssertTrue(app.staticTexts["Reset password"].firstMatch.waitForExistence(timeout: 5) || app.navigationBars["Reset password"].waitForExistence(timeout: 5))
        tap("Back to log in")
        let email = app.textFields["accountEmail"]
        email.tap()
        email.typeText("alex@example.org")
        let password = app.secureTextFields["accountPassword"]
        password.tap()
        password.typeText("Example1")
        tap("accountSubmit")
        XCTAssertTrue(app.buttons["bet-rematch"].waitForExistence(timeout: 10))
        capture("Bets")
        tap("bet-rematch")
        XCTAssertTrue(app.staticTexts["Pick a side"].waitForExistence(timeout: 5))
        capture("Bet details")
        tap("reviewBuy")
        XCTAssertTrue(app.buttons["Confirm wager"].waitForExistence(timeout: 5))
        capture("Wager review")
        tap("Go back")
        tap("Close")
        tap("Past")
        XCTAssertTrue(app.staticTexts["NO HISTORY YET"].waitForExistence(timeout: 5))
        tap("Active")
        tap("New bet")
        let question = app.descendants(matching: .any)["question"].firstMatch
        XCTAssertTrue(question.waitForExistence(timeout: 5))
        question.tap()
        question.typeText("Will it snow?")
        tap("pick-mia")
        tap("Choose my side")
        XCTAssertTrue(app.staticTexts["Host backing"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Create bet & invite friends"].isEnabled)
        tap("open-Yes")
        let backing = app.switches["acceptBacking"].firstMatch
        XCTAssertTrue(backing.waitForExistence(timeout: 5))
        if !backing.isHittable { app.swipeUp() }
        backing.coordinate(withNormalizedOffset: CGVector(dx: 0.91, dy: 0.5)).tap()
        XCTAssertTrue(app.buttons["Create bet & invite friends"].isEnabled)
        capture("New bet")
        tap("Create bet & invite friends")
        XCTAssertTrue(app.buttons["bet-rematch"].waitForExistence(timeout: 5))
        tap("Friends")
        XCTAssertTrue(app.buttons["Settle up"].waitForExistence(timeout: 5))
        capture("Friends")
        tap("Settle up")
        XCTAssertTrue(app.staticTexts["Credits settled"].waitForExistence(timeout: 5))
        tap("Cancel")
        tap("Add a friend")
        XCTAssertTrue(app.buttons["Copy code"].waitForExistence(timeout: 5))
        tap("Show QR code")
        XCTAssertTrue(app.images["friendCodeImage"].waitForExistence(timeout: 10))
        capture("Invite QR")
        tap("Done")
        tap("Close")
        tap("My account")
        XCTAssertTrue(app.buttons["Delete account"].waitForExistence(timeout: 5))
        tap("Log out")
        XCTAssertTrue(app.buttons["welcomeLogin"].waitForExistence(timeout: 10))
        #endif
    }
}
