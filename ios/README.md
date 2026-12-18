# SideBet for iPhone

Native SwiftUI app for iOS 17 and later. The two tabs are Bets and Friends. New bets use Yes and No. The app can also manage existing multi-option and fixed bets. The website still handles admin tools, detailed setup and email callbacks. Edit your display name, username and bio from the account button. Share an invite link or show your QR code in Friends. The app checks for changes every 20 seconds while active. Pull down for an immediate update.

## Development checkpoint

- Open `ios/SideBet.xcodeproj` in Xcode and select the shared SideBet scheme. Keep the website's `public/sports` directory in place for the seven covers.
- The app uses the same public Supabase endpoint, profiles, private bet prices and credit balances as the website. **Actions with a real account affect live data**. Use dedicated test profiles. The tests below use isolated profiles and simulated authentication. They never submit to the hosted project.
- Run `swift test --package-path ios` from the repository root. Check iOS compilation with the command below on a Mac with full Xcode.
- The deployment team is unset. The bundle ID `com.swisscheeseisholy.sidebet` is provisional. Device signing, a native iPhone test and TestFlight upload are still pending.

```sh
xcodebuild -project ios/SideBet.xcodeproj -scheme SideBet -configuration Debug \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

## Test both sides of a bet

With Node 24, Swift and the project's locked dependencies installed, run the following commands from the repository root.

```sh
pnpm install --frozen-lockfile
node ios/Integration/run.mjs
```

The test runs two native clients against a temporary in-memory PostgreSQL database with the repository's migrations. It checks profile editing, friend requests, a decimal wager, a partial cash-out and manual lock. Retrying a trade must leave positions unchanged. Stale prices and late orders must be rejected. A dispute must leave both balances untouched until both players agree on a result.

The settlement test checks that a pending note reserves the amount, only its recipient can approve it, and declining leaves the debt intact. The sender can try again. Accepting the new note clears the debt for both players exactly once. Sign-in is simulated and requests travel over local pipes. No Supabase login or signing identity is required.

## Try it on the simulator

Choose an iPhone simulator in Xcode, then Product → Test. The shared scheme runs a UI test with a fake account and in-memory responses. This path is compiled only for debug simulator builds and requires the test launch argument. Normal Run uses your real SideBet account. The GitHub pull request checks include this test, a core test suite and a separate unsigned iPhone release compilation. The UI test saves screenshots to the workflow's SideBet-iPhone-previews artifact.

## Try it on your own phone

1. Install [a compatible Xcode version](https://developer.apple.com/xcode/system-requirements) and its iOS platform support. Open Xcode → Settings → Accounts and sign in with your Apple Account.
2. Choose the SideBet app target → Signing & Capabilities. Select your [Personal Team](https://developer.apple.com/help/account/basics/about-your-developer-account) and keep automatic signing on. If the proposed ID is unavailable, choose a unique identifier and keep that value consistent for distribution.
3. Connect and unlock your iPhone, trust this Mac, and follow the developer-mode prompts if shown. Select that iPhone in the Xcode toolbar and press Run. Personal Team signing periodically expires.

## TestFlight for the first group

1. Have the account holder [enroll in the Apple Developer Program](https://developer.apple.com/programs/enroll/) and choose that team for release signing. Keep signing keys and credentials out of the repository.
2. Register the final bundle ID under the paid team and [create an iOS app in App Store Connect](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/). Use the same identifier as the Xcode target. The proposed version is 0.1.0, build 1. Increase the build number before uploading a replacement.
3. Use [Xcode and an SDK accepted for uploads](https://developer.apple.com/support/upcoming-requirements/requirement-20260428a). Select Any iOS Device, then Product → Archive. In Organizer, validate and distribute through App Store Connect. Review and answer export compliance questions accurately.
4. In [TestFlight](https://developer.apple.com/testflight/), add a feedback address, beta description and what to test. Start with internal testers. Before external testing, supply reviewer access, check the privacy disclosures, support links, reporting and blocking tools, and review Apple's [guidelines](https://developer.apple.com/app-store/review/guidelines/) for user content and games. Describe exactly how the credit and IOU features work. The first external build needs beta review.

### Suggested beta description

SideBet is a private scorekeeper for friends. Ask a yes or no question, invite your crew and see how the group’s picks change the odds. Lock picks, agree on a result and track credit IOUs. SideBet does not process payments.

### What to test

- Sign up with two test profiles. Confirm by email, return to the app, log in, then check recovery and session restoration. Account links finish on the website.
- Share a friend invite and paste the code or link into Friends. Accept from the second profile and pull down to refresh.
- Create a bet, review the opening wager and host backing, then invite the second profile. Buy on both sides from separate accounts and verify that other groups stay unchanged.
- Add to a pick and cash out half before lock. Check a stale quote, manual lock and timed lock. After lock, dispute one result, propose another and confirm. Compare both accounts with the website.
- Send a partial credit note. Decline once, then accept a new note and check both balances. Verify sign-out and the account deletion safeguards using disposable profiles only.
