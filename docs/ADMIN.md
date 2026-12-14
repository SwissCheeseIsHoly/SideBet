# Running SideBet

Bookmark [the live site](https://swisscheeseisholy.github.io/SideBet/), [Supabase](https://supabase.com/dashboard/project/rrfiyvflpzegpzrcpdhd) and [GitHub Actions](https://github.com/SwissCheeseIsHoly/SideBet/actions). Use your project owner accounts for the dashboards. Signing up on SideBet gives you an ordinary player profile.

## Admin dashboard

Open [Admin](https://swisscheeseisholy.github.io/SideBet/#admin) from the sidebar or **Profile → Admin dashboard**. Log in with the designated owner account and enter its SideBet password to unlock the controls. Use **Lock dashboard** when done. The page also clears after ten minutes. Never share your login.

- **Users** lets you search by name, username or email. Look for the confirmation status and last sign-in. Suspending a player prevents new wagers, bets, friend requests and comments. They can still sell existing shares before lock, finalize results and settle balances. Restore access from the same list.
- **Bets** lets you cancel an open bet before a guest joins or lock one that has players. You cannot change the winner or edit balances.
- **Needs review** shows disputed proposals and player reports received since the dashboard went live. Record your review and leave the actual result to the players.
- **Recent events** shows the latest 150 events, including moderation actions. Use **Refresh** for the latest data.

Ownership is tied to a user ID in the private database. Profile fields and public signup cannot confer access. For a new installation, a trusted project administrator must verify the intended account in Authentication and add its confirmed ID to `sb_private.owners` in the SQL editor. Never grant access automatically by name, email or signup order. Transfer the role before deleting an owner account.

## Help someone sign in

1. Open **Admin → Users** or [Authentication → Users](https://supabase.com/dashboard/project/rrfiyvflpzegpzrcpdhd/auth/users) and search for their full email. Check the spelling together. Never ask for a password or a copy of the confirmation link.
2. **No matching account?** Have them open the homepage or their friend’s link, choose **Sign up**, and use an inbox they can open.
3. **Unconfirmed?** Have them choose **Log in → Resend confirmation email** on SideBet. Open the newest message once. Old or previously used links can fail.
4. **Already confirmed?** Have them log in with their original password or use **Forgot password?**. Signing up again won’t replace their password. If they opened the email in another browser, they may need to log in in their original browser and open the invite again.
5. **Still stuck?** Ask for the time, device, browser and exact error. Keep the full link and address bar out of screenshots. Check Auth logs in the Supabase dashboard around that time. If several people are affected, check project status, email delivery, redirect settings and the latest deployment before changing settings.

Supabase documents the [user fields](https://supabase.com/docs/guides/auth/users) and [account management tools](https://supabase.com/docs/guides/auth/managing-user-data). A user can exist in Authentication before their first successful profile load.

## Inspect a reported issue

Use [Table Editor](https://supabase.com/dashboard/project/rrfiyvflpzegpzrcpdhd/editor) only when needed. The player ID matches the Auth user ID. Treat the following tables as read-only when helping players.

| Question | Where to look |
| --- | --- |
| Has a player opened their account? | `sb_profiles` |
| Was the connection accepted? | `sb_friendships` |
| Who joined and is trading still open? | `sb_bets`, `sb_participants`, the deadline and status |
| Which trades went through? | `sb_market_trades`, `sb_market_accounts`, `sb_market_positions` |
| Who still needs to confirm the result? | `sb_votes` and the joined participants |
| What is outstanding? | `sb_obligations.remaining` and `sb_settlements.status` |

Players should propose, dispute and confirm outcomes in SideBet. Payment notes change balances only when accepted. Editing individual rows or deleting users can damage linked history. Protect the project owner login with two-factor authentication and keep project secrets out of the website.

## Check a release

Open [Actions](https://github.com/SwissCheeseIsHoly/SideBet/actions) and select the latest **Validate and deploy SideBet** run on `main`. Look for successful **build** and **deploy** jobs. Check the public site in a private window. Pull requests run the build only. See [Setup](SETUP.md) for database migrations and a two-account walkthrough.
