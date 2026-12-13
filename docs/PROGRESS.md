# SideBet rebuild checkpoint

Working repository: `/Users/gradyhendrix/Documents/GitHub/SideBet`
Latest release branch: `codex/sidebet-night`
The original course-repository copy is unchanged.

Goal: social profiles, friend links/codes/QR, private credit-only group challenges, participant-confirmed results, pairwise IOUs, recipient-approved settlement notes. Existing Supabase project requested by user. Never silently treat local demo data as shared real accounts.

Architecture: React + TypeScript + Vite frontend; existing Supabase Auth + PostgreSQL with RLS and transactional RPCs. Standalone demo for preview. GitHub Pages build workflow.

## Completed October 1, 2026

- Rebuilt the responsive landing page and application: profiles, friend requests and shareable codes/links/QR, group bets, comments, unanimous result confirmation, IOU ledger, settlement approval, and inbox.
- Added signup, login, email recovery, pending invitation preservation, account-scoped data loading, and a separate persistent demo.
- Resumed the existing Supabase project and installed the new schema. All original tables remain intact. Nine new tables have row-level security; authenticated functions enforce mutations.
- Passed a hosted PostgreSQL two-user lifecycle test, with all synthetic test rows rolled back. No real payment or email was sent.
- Saved production and localhost authentication redirect URLs.
- Passed 38 automated tests and the production build. Browser checks covered creating and joining bets, comments, result confirmation, friend acceptance, QR/link display, partial settlement submission, and incoming settlement acceptance.
- Added the locked-dependency GitHub Pages workflow: pull requests validate; main deploys.
- Saved incremental local Git checkpoints through `7cf35be`, with a remote backup branch at `codex/social-sidebet`.
- Opened [pull request #1](https://github.com/SwissCheeseIsHoly/SideBet/pull/1). [GitHub Actions validation](https://github.com/SwissCheeseIsHoly/SideBet/actions/runs/36958267572) passed locked installation, all tests, and the production build. Deployment was correctly skipped for the pull request.

## Authentication verified October 2, 2026

The owner enabled Google 2-Step Verification, generated a Google app password, and saved it directly in Supabase. Signup returned HTTP 200 at 21:17:33 UTC; confirmation returned HTTP 303 with no error at 21:17:57 UTC. The owner received the email, confirmed it, and reported successful login. The authenticated Chrome dashboard showed an empty real account. The earlier Gmail `535` errors are resolved. No credential is stored in this repository.

## Live deployment — October 2, 2026

PR #1 merged as `36608e7564952e5afdb18ddf78fee2cf59836074`. GitHub Actions run `37066705772` passed tests, build, and Pages deployment. Public URL: https://swisscheeseisholy.github.io/SideBet/. Public assets and demo/invite UI verified.

## Signup recovery fix — October 3, 2026

Investigated reported missing confirmation emails. The account in the reported screenshot was already confirmed and had signed in. Repeating signup returns a privacy-preserving response and does not replace the original password or send another confirmation for an already confirmed account. The old frontend incorrectly promised an email for every successful signup response. A separate Gmail 550 5.1.1 bounce identified a misspelled recipient, not an SMTP authentication failure. Recent signup requests returned HTTP 200 without SMTP errors.

- Dedicated confirmation step explains new and existing accounts, preserves the submitted email, clears the password form, offers resend/login/email correction, and throttles repeated resend requests.
- Unconfirmed login directs to confirmation recovery; invalid credentials direct to the original password or password reset. No public account lookup or identity enumeration was added.
- Friend links open signup on the homepage, with the pending friend invitation retained through signup/login in the same browser.
- No database or SMTP setting changes, no bypass of email confirmation, and no credentials stored.
- Local tests/build and browser checks recorded in `docs/VERIFICATION.md`. PR #2 subsequently shipped this fix.

Remaining manual acceptance: fresh-user confirmation delivery, password recovery completion, and a complete two-account browser lifecycle. The shared database lifecycle has already passed the hosted two-user transactional test.

See `docs/VERIFICATION.md` for validation scope and the security advisor review. Never commit credentials, `.env`, `node_modules`, or generated test data. The Supabase publishable key is public by design; database permissions enforce security.

## December 13, 2026

- Redesigned the homepage, dashboard, onboarding and demo in red and black. Added an interactive sample bet and a guide to playing.
- Added private group prices, flexible wagers, partial and full share sales, optional automatic locking and a host-approved backing cap. Existing fixed bets retain their terms.
- Fixed callback handling across tabs and on returning from an email app. Added recovery for expired links, legacy guest sessions and failed first profile loads.
- Applied both December database migrations. Rechecked both hosted test scripts with rollback. No test identities were retained. The account change only affects SideBet tables and functions.
- Local tests cover the Supabase SDK with simulated email redirects, browser state, mobile-friendly inputs, trading math, access controls and IOUs. No new live signup or reset email was sent. See [the owner guide](ADMIN.md) for operational steps.
