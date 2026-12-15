# SideBet for iPhone

Work in progress on `codex/sidebet-ios`. This native SwiftUI client shares the existing website's Supabase backend and credit rules. Keep real bets and balances untouched during testing.

## Checkpoint

- The service, data models, pricing, bet management, friends, credit notes and shared styling are in this folder.
- Run `swift test --package-path ios` from the repository root.
- Next up are the app entry point, sign-in flow, home board, Xcode project and a build check.
- A physical iPhone is available through iPhone Mirroring for the website demo. Native testing needs Xcode and signing. Physical Android testing and TestFlight distribution are still pending.
