# SideBet for iPhone

Native SwiftUI app for iOS 17 and later. The two tabs are Bets and Friends. New bets use Yes and No. The app can also manage existing multi-option and fixed bets. The website still handles admin tools, detailed setup and email callbacks.

## Development checkpoint

- Open `ios/SideBet.xcodeproj` in Xcode and select the shared SideBet scheme. Keep the website's `public/sports` directory in place for the seven covers.
- The app uses the same public Supabase endpoint, profiles, private bet prices and credit balances as the website. **Actions with a real account affect live data**. Use dedicated test profiles. The tests below use mock responses only.
- Run `swift test --package-path ios` from the repository root. Check iOS compilation with the command below on a Mac with full Xcode.
- The deployment team is unset. The bundle ID `com.swisscheeseisholy.sidebet` is provisional. Device signing, a native iPhone test and TestFlight upload are still pending.

```sh
xcodebuild -project ios/SideBet.xcodeproj -scheme SideBet -configuration Debug \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```
