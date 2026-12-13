-- One independent credit market per private bet. Existing bets keep fixed stakes.
alter table public.sb_bets
  alter column deadline drop not null,
  add column market_kind text not null default 'fixed' check (market_kind in ('fixed', 'lmsr')),
  add column liquidity numeric(12,2),
  add column quantities numeric[],
  add column market_version integer not null default 0 check (market_version >= 0),
  add constraint sb_market_shape check (
    (market_kind = 'fixed' and liquidity is null and quantities is null and market_version = 0)
    or (market_kind = 'lmsr' and liquidity is not null and liquidity between 10 and 1000000
        and quantities is not null and cardinality(quantities) = cardinality(options)
        and array_position(quantities, null) is null
        and 0 <= all(quantities) and 1000000000 >= all(quantities))
  );

create table public.sb_market_accounts (
  bet_id uuid not null,
  user_id uuid not null,
  net_spent numeric(12,2) not null check (abs(net_spent) <= 2000000000),
  primary key (bet_id, user_id),
  foreign key (bet_id, user_id) references public.sb_participants(bet_id, user_id) on delete cascade
);
create table public.sb_market_positions (
  bet_id uuid not null,
  user_id uuid not null,
  option_index integer not null check (option_index between 0 and 7),
  shares numeric(16,6) not null check (shares between 0 and 1000000000),
  primary key (bet_id, user_id, option_index),
  foreign key (bet_id, user_id) references public.sb_market_accounts(bet_id, user_id) on delete cascade
);
create table public.sb_market_trades (
  id uuid not null,
  bet_id uuid not null,
  user_id uuid not null,
  market_version integer not null,
  side text not null check (side in ('buy', 'sell')),
  option_index integer not null,
  budget numeric(12,2),
  shares numeric(16,6) not null check (shares > 0),
  amount numeric(12,2) not null check (amount >= 0),
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  unique (bet_id, market_version),
  foreign key (bet_id, user_id, option_index)
    references public.sb_market_positions(bet_id, user_id, option_index) on delete cascade
);
create index sb_market_trades_position on public.sb_market_trades(bet_id, user_id, option_index);

alter table public.sb_market_accounts enable row level security;
alter table public.sb_market_positions enable row level security;
alter table public.sb_market_trades enable row level security;
revoke all on public.sb_market_accounts, public.sb_market_positions, public.sb_market_trades
  from public, anon, authenticated;
grant select on public.sb_market_accounts, public.sb_market_positions, public.sb_market_trades to authenticated;
create policy sb_accounts_read on public.sb_market_accounts for select to authenticated
  using (public.sb_can_see_bet(bet_id));
create policy sb_positions_read on public.sb_market_positions for select to authenticated
  using (public.sb_can_see_bet(bet_id));
create policy sb_trades_read on public.sb_market_trades for select to authenticated
  using (public.sb_can_see_bet(bet_id));

-- Keep privileged trading and pricing routines outside the exposed API schema.
create schema sb_private;
revoke all on schema sb_private from public, anon, authenticated;
grant usage on schema sb_private to authenticated;

-- LMSR: C(q) = max(q) + b * ln(sum(exp((q_i - max(q)) / b))).
-- Subtract the largest quantity before exponentiating, even for extremely skewed bets.
-- Exponents below -200 have no effect at credit or microshare precision.
create function sb_private.market_cost(q numeric[], b numeric)
returns numeric language sql immutable strict set search_path = '' as $$
  with peak as (select max(x) as high from unnest(q) x)
  select high + b * ln((select sum(case when x - high < -200*b then 0
                                         else exp((x - high) / b) end) from unnest(q) x))
  from peak
$$;
revoke all on function sb_private.market_cost(numeric[], numeric) from public, anon, authenticated;

create or replace function public.sb_snapshot() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.sb_ensure_profile(); result jsonb;
begin
  select jsonb_build_object(
    'profile',(select to_jsonb(p) - 'created_at' from public.sb_profiles p where p.id = uid),
    'profiles',coalesce((select jsonb_agg(to_jsonb(p) - 'invite_code' - 'created_at' order by p.display_name) from public.sb_profiles p where public.sb_can_see_profile(p.id)), '[]'::jsonb),
    'friendships',coalesce((select jsonb_agg(to_jsonb(f) order by f.created_at desc) from public.sb_friendships f where uid in (f.sender_id,f.recipient_id)), '[]'::jsonb),
    'bets',coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc,b.id) from public.sb_bets b where public.sb_can_see_bet(b.id)), '[]'::jsonb),
    'participants',coalesce((select jsonb_agg(to_jsonb(p)) from public.sb_participants p where public.sb_can_see_bet(p.bet_id)), '[]'::jsonb),
    'votes',coalesce((select jsonb_agg(to_jsonb(v)) from public.sb_votes v where public.sb_can_see_bet(v.bet_id)), '[]'::jsonb),
    'obligations',coalesce((select jsonb_agg(to_jsonb(o) order by o.created_at,o.id) from public.sb_obligations o where uid in (o.debtor_id,o.creditor_id)), '[]'::jsonb),
    'settlements',coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc,s.id) from public.sb_settlements s where uid in (s.debtor_id,s.creditor_id)), '[]'::jsonb),
    'market_positions', coalesce((select jsonb_agg(to_jsonb(p)) from public.sb_market_positions p
      join public.sb_participants m on m.bet_id = p.bet_id and m.user_id = uid), '[]'::jsonb),
    'market_accounts', coalesce((select jsonb_agg(to_jsonb(a)) from public.sb_market_accounts a
      join public.sb_participants m on m.bet_id = a.bet_id and m.user_id = uid), '[]'::jsonb),
    'market_trades', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.market_version)
      from public.sb_market_trades t join public.sb_participants m on m.bet_id = t.bet_id and m.user_id = uid), '[]'::jsonb),
    'comments',coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at,c.id) from public.sb_comments c where public.sb_can_see_bet(c.bet_id)), '[]'::jsonb)
  ) into result;
  return result;
end $$;

-- A market row lock serializes this with other trades, cancellation, locking and resolution.
-- Only signed-in invitees can execute this function. All cashflows are derived here.
create function sb_private.execute_trade(payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.sb_require_user();
  target uuid := (payload->>'id')::uuid;
  request uuid := (payload->>'request_id')::uuid;
  direction text := payload->>'side';
  idx integer := (payload->>'option_index')::integer;
  expected integer := (payload->>'expected_version')::integer;
  budget_value numeric := (payload->>'budget')::numeric;
  units numeric := (payload->>'shares')::numeric;
  min_proceeds numeric := (payload->>'min_proceeds')::numeric;
  min_shares numeric := (payload->>'min_shares')::numeric;
  bet public.sb_bets;
  prior public.sb_market_trades;
  q numeric[];
  b numeric;
  original_cost numeric;
  price numeric;
  owned numeric;
  lo bigint := 0;
  hi bigint;
  mid bigint;
  spent numeric;
begin
  select * into bet from public.sb_bets
    where id = target and public.sb_can_see_bet(id) for update;
  if not found then raise exception 'Bet not found.'; end if;
  if bet.market_kind <> 'lmsr' then raise exception 'This bet has a fixed stake.'; end if;
  if request is null then raise exception 'A trade request ID is required.'; end if;
  if direction is null or direction not in ('buy', 'sell') or idx is null
     or idx < 0 or idx >= cardinality(bet.options) then
    raise exception 'Choose a valid trade and outcome.';
  end if;

  -- A retried request returns the current snapshot, even if trading has since closed.
  select * into prior from public.sb_market_trades where user_id = actor and id = request;
  if found then
    if prior.bet_id <> target or prior.side <> direction or prior.option_index <> idx
       or prior.market_version - 1 is distinct from expected
       or (direction = 'buy' and prior.budget is distinct from budget_value)
       or (direction = 'sell' and prior.shares is distinct from units) then
      raise exception 'This request ID was already used for another trade.';
    end if;
    return;
  end if;
  if bet.status <> 'open' or (bet.deadline is not null and bet.deadline <= clock_timestamp()) then
    raise exception 'Trading is locked for this bet.';
  end if;
  if bet.market_version is distinct from expected then
    raise exception 'Prices changed. Review a fresh quote and try again.';
  end if;

  q := bet.quantities;
  b := bet.liquidity::numeric(32,20) / ln(cardinality(q)::numeric(32,20));
  original_cost := sb_private.market_cost(q, b);
  select shares into owned from public.sb_market_positions
    where bet_id = target and user_id = actor and option_index = idx;
  owned := coalesce(owned, 0);
  if direction = 'buy' then
    if budget_value is null or budget_value not between 0.01 and 1000000
       or budget_value <> round(budget_value, 2) then
      raise exception 'Wager must be 0.01–1,000,000 credits with up to two decimals.';
    end if;
    -- Find the largest whole microshare quantity affordable after rounding up.
    -- Include catch-up to the leader when purchasing a deeply discounted option.
    hi := ceil((least(1000000000, (select max(x) from unnest(q) x) + bet.liquidity + budget_value)
             - q[idx+1]) * 1000000)::bigint;
    while lo < hi loop
      mid := lo + (hi - lo + 1) / 2;
      q[idx+1] := bet.quantities[idx+1] + mid * 0.000001;
      if sb_private.market_cost(q, b) - original_cost <= budget_value then
        lo := mid;
      else
        hi := mid - 1;
      end if;
    end loop;
    if lo = 0 then raise exception 'This wager cannot be filled.'; end if;
    units := lo * 0.000001;
    if units < min_shares then raise exception 'The share quote changed. Review and retry.'; end if;
    q[idx+1] := bet.quantities[idx+1] + units;
    price := greatest(0.01, ceil(100 * (sb_private.market_cost(q, b) - original_cost)) / 100);
    if price > budget_value then raise exception 'Wager exceeds budget.'; end if;
    spent := price;
    owned := owned + units;
  else
    if units is null or units <= 0 or units <> round(units, 6) or units > owned then
      raise exception 'Sell only shares you own, using up to six decimals.';
    end if;
    budget_value := null;
    q[idx+1] := q[idx+1] - units;
    price := greatest(0, floor(100 * (original_cost - sb_private.market_cost(q, b))) / 100);
    if price < min_proceeds then raise exception 'The cash-out quote changed. Review and retry.'; end if;
    spent := -price;
    owned := owned - units;
  end if;

  -- Every possible winning payout must fit within net credit spending plus the
  -- accepted backing. This conservative bound also covers cent-rounded payouts.
  if trunc((select max(x) from unnest(q) x), 2) >
     bet.liquidity + spent + (select coalesce(sum(net_spent),0) from public.sb_market_accounts where bet_id = target) then
    raise exception 'This trade would exceed the host backing limit.';
  end if;
  if bet.deadline is not null and bet.deadline <= clock_timestamp() then
    raise exception 'Trading is locked for this bet.';
  end if;
  insert into public.sb_market_accounts as a (bet_id, user_id, net_spent)
    values (target, actor, spent)
    on conflict (bet_id, user_id) do update set net_spent = a.net_spent + excluded.net_spent;
  insert into public.sb_market_positions (bet_id, user_id, option_index, shares)
    values (target, actor, idx, owned)
    on conflict (bet_id, user_id, option_index) do update set shares = excluded.shares;
  insert into public.sb_market_trades (id, bet_id, user_id, market_version, side, option_index, budget, shares, amount)
    values (request, target, actor, expected + 1, direction, idx, budget_value, units, price);
  update public.sb_participants set option = bet.options[idx+1], status = 'joined'
    where bet_id = target and user_id = actor;
  update public.sb_bets set quantities = q, market_version = expected + 1 where id = target;
end $$;
revoke all on function sb_private.execute_trade(jsonb) from public, anon, authenticated;
grant execute on function sb_private.execute_trade(jsonb) to authenticated;

create function public.sb_trade_market(payload jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform sb_private.execute_trade(payload);
  return public.sb_snapshot();
end $$;
revoke all on function public.sb_trade_market(jsonb) from public, anon, authenticated;
grant execute on function public.sb_trade_market(jsonb) to authenticated;

create or replace function public.sb_create_bet(payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.sb_ensure_profile(); bid uuid; title_value text := btrim(payload->>'title'); description_value text := btrim(coalesce(payload->>'description','')); category_value text := btrim(coalesce(payload->>'category','Everyday')); stake_value numeric := (payload->>'stake')::numeric; deadline_value timestamptz := (payload->>'deadline')::timestamptz; choices text[]; peers uuid[]; peer uuid; choice text := payload->>'option';
  kind text := coalesce(payload->>'market_kind', 'fixed');
  backing numeric;
begin
  if kind not in ('fixed', 'lmsr') then raise exception 'Choose a valid bet type.'; end if;
  if kind = 'lmsr' then
    backing := (payload->>'liquidity')::numeric;
    if payload->'accept_backing' is distinct from 'true'::jsonb
       or backing is null or backing not between 10 and 1000000 or backing <> round(backing, 2) then
      raise exception 'Accept a host backing limit of 10–1,000,000 credits with up to two decimals.';
    end if;
  end if;
  if title_value is null or char_length(title_value) not between 3 and 120 then raise exception 'Title must be 3–120 characters.'; end if;
  if char_length(description_value) > 1000 then raise exception 'Description must be at most 1,000 characters.'; end if;
  if char_length(category_value) not between 1 and 40 then raise exception 'Choose a category.'; end if;
  if stake_value is null or stake_value <= 0 or stake_value > 1000000 or stake_value <> round(stake_value,2) then raise exception 'Stake must be 0.01–1,000,000 credits, with at most two decimal places.'; end if;
  if deadline_value is not null and (not isfinite(deadline_value) or deadline_value <= clock_timestamp()
    or deadline_value > clock_timestamp() + interval '1 year') then raise exception 'Choose a future deadline within one year.'; end if;
  if jsonb_typeof(payload->'options') is distinct from 'array' or jsonb_typeof(payload->'friend_ids') is distinct from 'array' then raise exception 'Choose options and invite friends.'; end if;
  select array_agg(btrim(value)) into choices from jsonb_array_elements_text(payload->'options');
  if cardinality(choices) is null or cardinality(choices) not between 2 and 8 or exists(select 1 from unnest(choices) c where c is null or char_length(c) not between 1 and 60) or (select count(distinct lower(c)) from unnest(choices) c) <> cardinality(choices) then raise exception 'Add 2–8 distinct options, each 1–60 characters.'; end if;
  if choice is null or not(choice = any(choices)) then raise exception 'Choose one of the bet options.'; end if;
  select array_agg(distinct value::uuid) into peers from jsonb_array_elements_text(payload->'friend_ids');
  if cardinality(peers) is null or cardinality(peers) not between 1 and 30 then raise exception 'Invite between 1 and 30 friends.'; end if;
  foreach peer in array peers loop
    if peer is null or peer = uid or not exists(select 1 from public.sb_friendships where status = 'accepted' and ((sender_id = uid and recipient_id = peer) or (recipient_id = uid and sender_id = peer))) then raise exception 'You can only invite accepted friends.'; end if;
  end loop;
  insert into public.sb_bets(creator_id,title,description,category,stake,deadline,options,market_kind,liquidity,quantities)
    values(uid,title_value,description_value,category_value,stake_value,deadline_value,choices,kind,backing,
           case when kind = 'lmsr' then array_fill(0::numeric, array[cardinality(choices)]) end)
    returning id into bid;
  insert into public.sb_participants(bet_id,user_id,option,status) values(bid,uid,choice,'joined');
  insert into public.sb_participants(bet_id,user_id) select bid,unnest(peers);
  if kind = 'lmsr' then
    perform sb_private.execute_trade(jsonb_build_object(
      'id', bid, 'request_id', gen_random_uuid(), 'expected_version', 0, 'side', 'buy',
      'option_index', array_position(choices, choice) - 1, 'budget', stake_value));
  end if;
  return public.sb_snapshot();
end $$;

create or replace function public.sb_join_bet(payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.sb_ensure_profile(); bet public.sb_bets; choice text := payload->>'option';
begin
  select * into bet from public.sb_bets where id = (payload->>'id')::uuid for update;
  if not found or not public.sb_can_see_bet(bet.id) then raise exception 'Bet not found.'; end if;
  if bet.status <> 'open' or (bet.deadline is not null and bet.deadline <= clock_timestamp()) then raise exception 'This bet is closed to new picks.'; end if;
  if bet.market_kind = 'lmsr' then raise exception 'Buy shares to join this market.'; end if;
  if choice is null or not(choice = any(bet.options)) then raise exception 'Choose one of the bet options.'; end if;
  update public.sb_participants set option = choice, status = 'joined' where bet_id = bet.id and user_id = uid;
  return public.sb_snapshot();
end $$;

create or replace function public.sb_decline_bet(payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.sb_ensure_profile(); bet public.sb_bets;
begin
  select * into bet from public.sb_bets where id = (payload->>'id')::uuid for update;
  if not found or not public.sb_can_see_bet(bet.id) then raise exception 'Bet not found.'; end if;
  if bet.status <> 'open' or (bet.deadline is not null and bet.deadline <= clock_timestamp()) then raise exception 'This bet is closed to changes.'; end if;
  if bet.creator_id = uid then raise exception 'The host can cancel the open bet instead.'; end if;
  if bet.market_kind = 'lmsr' and exists (
    select 1 from public.sb_market_accounts where bet_id = bet.id and user_id = uid
  ) then raise exception 'Traders must still confirm the result after cashing out.'; end if;
  update public.sb_participants set option = null, status = 'declined' where bet_id = bet.id and user_id = uid;
  return public.sb_snapshot();
end $$;

create or replace function public.sb_cancel_bet(payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.sb_ensure_profile(); bet public.sb_bets;
begin
  select * into bet from public.sb_bets where id = (payload->>'id')::uuid for update;
  if not found or bet.creator_id <> uid then raise exception 'Only the host can cancel this bet.'; end if;
  if bet.status <> 'open' then raise exception 'Only open bets can be cancelled.'; end if;
  if bet.market_kind = 'lmsr' and exists (
    select 1 from public.sb_market_accounts where bet_id = bet.id and user_id <> uid
  ) then raise exception 'You cannot cancel after a guest has traded.'; end if;
  update public.sb_bets set status = 'cancelled' where id = bet.id;
  return public.sb_snapshot();
end $$;

create or replace function public.sb_propose_result(payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.sb_ensure_profile(); bet public.sb_bets; result text := payload->>'outcome'; note_value text := btrim(coalesce(payload->>'note',''));
begin
  select * into bet from public.sb_bets where id = (payload->>'id')::uuid for update;
  if not found or not exists(select 1 from public.sb_participants where bet_id = bet.id and user_id = uid and status = 'joined') then raise exception 'Only joined participants can propose a result.'; end if;
  if not (bet.status = 'locked' or (bet.status = 'open' and bet.deadline is not null and bet.deadline <= clock_timestamp())) then raise exception 'Lock the bet or wait for its deadline before proposing a result.'; end if;
  if (select count(*) from public.sb_participants where bet_id = bet.id and status = 'joined') < 2 then raise exception 'At least two people must join before resolving.'; end if;
  if result is null or not(result = any(bet.options)) then raise exception 'Choose a valid outcome.'; end if;
  if char_length(note_value) > 1000 then raise exception 'Result note must be at most 1,000 characters.'; end if;
  delete from public.sb_votes where bet_id = bet.id;
  update public.sb_bets set status = 'proposed', outcome = result, resolution_note = note_value where id = bet.id;
  insert into public.sb_votes(bet_id,user_id,approved) values(bet.id,uid,true);
  perform public.sb_finalize_result(bet.id);
  return public.sb_snapshot();
end $$;

create or replace function public.sb_finalize_result(bid uuid) returns void language plpgsql security definer set search_path = '' as $$
declare bet public.sb_bets; winner_count bigint; stake_cents bigint;
  winning_idx integer;
  maker numeric;
begin
  select * into bet from public.sb_bets where id = bid for update;
  if bet.status <> 'proposed' then return; end if;
  if exists(select 1 from public.sb_participants p where p.bet_id = bid and p.status = 'joined' and not exists(select 1 from public.sb_votes v where v.bet_id = bid and v.user_id = p.user_id and v.approved)) then return; end if;
  if bet.market_kind = 'lmsr' then
    winning_idx := array_position(bet.options, bet.outcome) - 1;
    select sum(a.net_spent - trunc(coalesce(p.shares, 0), 2)) into maker
    from public.sb_market_accounts a
    left join public.sb_market_positions p on p.bet_id = a.bet_id and p.user_id = a.user_id
                                           and p.option_index = winning_idx
    where a.bet_id = bid;
    if maker < -bet.liquidity then raise exception 'Market would exceed the host backing limit.'; end if;

    -- Each winning share returns one credit. Round per player and merge the
    -- host's trading result with the residual backing profit or loss. Matching
    -- ordered intervals creates exactly balanced pairwise IOUs without self-debt.
    with net as (
      select a.user_id, trunc(coalesce(p.shares, 0), 2) - a.net_spent
                           + case when a.user_id = bet.creator_id then maker else 0 end as profit
      from public.sb_market_accounts a
      left join public.sb_market_positions p on p.bet_id = a.bet_id and p.user_id = a.user_id
                                             and p.option_index = winning_idx
      where a.bet_id = bid
    ), portions as (
      select user_id, profit, sum(abs(profit)) over (partition by sign(profit) order by user_id) as upper_bound
      from net where profit <> 0
    ), payments as (
      select d.user_id as debtor, c.user_id as creditor,
             least(d.upper_bound, c.upper_bound)
             - greatest(d.upper_bound + d.profit, c.upper_bound - c.profit) as value
      from portions d cross join portions c
      where d.profit < 0 and c.profit > 0
    )
    insert into public.sb_obligations (bet_id,debtor_id,creditor_id,amount,remaining)
      select bid,debtor,creditor,value,value from payments where value > 0;
    update public.sb_bets set status = 'resolved' where id = bid;
    return;
  end if;

  -- Fixed stakes use the original equal split with deterministic remainder cents.
  select count(*) into winner_count from public.sb_participants where bet_id = bid and status = 'joined' and option = bet.outcome;
  stake_cents := (bet.stake * 100)::bigint;
  if winner_count > 0 then
    insert into public.sb_obligations(bet_id,debtor_id,creditor_id,amount,remaining)
    select bid,loser.user_id,winner.user_id,
      (stake_cents / winner_count + case when winner.position <= stake_cents % winner_count then 1 else 0 end)::numeric / 100,
      (stake_cents / winner_count + case when winner.position <= stake_cents % winner_count then 1 else 0 end)::numeric / 100
    from public.sb_participants loser
    cross join (select user_id,row_number() over(order by user_id) as position from public.sb_participants where bet_id = bid and status = 'joined' and option = bet.outcome) winner
    where loser.bet_id = bid and loser.status = 'joined' and loser.option <> bet.outcome
      and (stake_cents / winner_count + case when winner.position <= stake_cents % winner_count then 1 else 0 end) > 0;
  end if;
  update public.sb_bets set status = 'resolved' where id = bid;
end $$;
