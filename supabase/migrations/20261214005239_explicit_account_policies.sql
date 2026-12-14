-- Express both checks directly in the restrictive policy so that the grants
-- are inspectable even without reading the private active_account() helper.
do $migrate$
declare target text;
begin
  foreach target in array array['sb_profiles','sb_friendships','sb_bets','sb_participants','sb_votes',
    'sb_obligations','sb_settlements','sb_comments','sb_market_accounts','sb_market_positions','sb_market_trades']
  loop
    execute format($policy$alter policy account_required on public.%I
      using (not coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)
             and (select sb_private.active_account()))$policy$,target);
  end loop;
end $migrate$;
