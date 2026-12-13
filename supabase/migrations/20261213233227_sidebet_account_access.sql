-- A legacy Supabase anonymous session has the authenticated role, but it
-- must not create an account, trade, or load a private SideBet dashboard.
-- The isolated demo uses no database role. Leave the original app alone.
create or replace function public.sb_require_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
    raise exception 'Sign in to your SideBet account to continue.' using errcode = '28000';
  end if;
  return uid;
end $$;

alter policy sb_profiles_read on public.sb_profiles
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and public.sb_can_see_profile(id));
alter policy sb_friendships_read on public.sb_friendships
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and (select auth.uid()) in (sender_id,recipient_id));
alter policy sb_bets_read on public.sb_bets
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and public.sb_can_see_bet(id));
alter policy sb_participants_read on public.sb_participants
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and public.sb_can_see_bet(bet_id));
alter policy sb_votes_read on public.sb_votes
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and public.sb_can_see_bet(bet_id));
alter policy sb_comments_read on public.sb_comments
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and public.sb_can_see_bet(bet_id));
alter policy sb_obligations_read on public.sb_obligations
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and (select auth.uid()) in (debtor_id,creditor_id));
alter policy sb_settlements_read on public.sb_settlements
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and (select auth.uid()) in (debtor_id,creditor_id));
alter policy sb_accounts_read on public.sb_market_accounts
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and public.sb_can_see_bet(bet_id));
alter policy sb_positions_read on public.sb_market_positions
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and public.sb_can_see_bet(bet_id));
alter policy sb_trades_read on public.sb_market_trades
  using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
         and public.sb_can_see_bet(bet_id));
