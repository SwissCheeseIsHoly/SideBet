-- Private account controls. No user-editable profile field grants site access.
create table sb_private.owners (
  user_id uuid primary key references auth.users(id) on delete restrict
);
create table sb_private.suspensions (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table sb_private.disputes (
  id uuid primary key default gen_random_uuid(),
  bet_id uuid not null references public.sb_bets(id) on delete cascade,
  reporter_id uuid not null references public.sb_profiles(id),
  outcome text not null, note text not null,
  created_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz, review_note text
);
create index sb_disputes_bet on sb_private.disputes(bet_id);
create index sb_disputes_reporter on sb_private.disputes(reporter_id);
create table sb_private.moderation_log (
  id uuid primary key default gen_random_uuid(),
  actor uuid not null, action text not null, target uuid not null, reason text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index sb_modlog_latest on sb_private.moderation_log(created_at desc);

-- Keep a nameless participant record only when needed for shared history.
-- A live account and its profile always have the same UUID.
alter table public.sb_profiles add column account_id uuid;
update public.sb_profiles set account_id=id;
alter table public.sb_profiles
  drop constraint sb_profiles_id_fkey,
  add constraint sb_active_account foreign key (account_id) references auth.users(id) on delete restrict,
  add constraint sb_account_matches check (account_id is null or id=account_id);
create unique index sb_profiles_account on public.sb_profiles(account_id);

-- One atomic namespace across usernames and display names. A person may use
-- the same name for both, but nobody else can claim either spelling.
create table sb_private.names (
  name_key text primary key,
  user_id uuid not null references public.sb_profiles(id) on delete cascade
);
create index sb_names_user on sb_private.names(user_id);
alter table sb_private.owners enable row level security;
alter table sb_private.suspensions enable row level security;
alter table sb_private.disputes enable row level security;
alter table sb_private.moderation_log enable row level security;
alter table sb_private.names enable row level security;
revoke all on sb_private.owners,sb_private.suspensions,sb_private.disputes,
  sb_private.moderation_log,sb_private.names from public,anon,authenticated;

create function sb_private.clean_name(val text) returns text
language sql immutable strict set search_path = '' as $$
  select btrim(regexp_replace(val,'[[:space:]]+',' ','g'))
$$;
insert into sb_private.names(name_key,user_id)
  select lower(sb_private.clean_name(display_name)),id from public.sb_profiles
  union select handle,id from public.sb_profiles;

create function sb_private.link_account() returns trigger language plpgsql set search_path = '' as $$
begin
  new.account_id := new.id;
  return new;
end $$;
create trigger sb_link_account before insert on public.sb_profiles
  for each row execute function sb_private.link_account();

create function sb_private.claim_names() returns trigger
language plpgsql security definer set search_path = '' as $$
declare display_key text := lower(sb_private.clean_name(new.display_name));
begin
  if display_key='' then raise exception 'Enter a display name.'; end if;
  delete from sb_private.names where user_id=new.id;
  insert into sb_private.names(name_key,user_id) values(display_key,new.id);
  if display_key<>new.handle then
    insert into sb_private.names(name_key,user_id) values(new.handle,new.id);
  end if;
  return new;
end $$;
create trigger sb_claim_names after insert or update of display_name,handle on public.sb_profiles
  for each row execute function sb_private.claim_names();
revoke all on function sb_private.clean_name(text),sb_private.claim_names(),sb_private.link_account() from public,anon,authenticated;

-- Preflight returns one boolean. No account lookup, emails or profile data.
create function sb_private.name_available(candidate text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(char_length(sb_private.clean_name(candidate)) between 1 and 60
    and not exists(select 1 from sb_private.names where name_key=lower(sb_private.clean_name(candidate))),false)
$$;
create function public.sb_name_available(candidate text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select sb_private.name_available(candidate)
$$;
grant usage on schema sb_private to anon;
revoke all on function sb_private.name_available(text),public.sb_name_available(text) from public;
grant execute on function sb_private.name_available(text),public.sb_name_available(text) to anon,authenticated;

-- A deleted identity cannot keep using an unexpired token or loading history.
create function sb_private.active_account() returns boolean language sql stable
security definer set search_path = '' as $$
  select auth.uid() is not null and exists(select 1 from auth.users where id=auth.uid())
    and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
$$;
revoke all on function sb_private.active_account() from public,anon;
grant execute on function sb_private.active_account() to authenticated;
do $$
declare target text;
begin
  foreach target in array array['sb_profiles','sb_friendships','sb_bets','sb_participants','sb_votes',
    'sb_obligations','sb_settlements','sb_comments','sb_market_accounts','sb_market_positions','sb_market_trades']
  loop
    execute format('create policy account_required on public.%I as restrictive for select to authenticated using ((select sb_private.active_account()))',target);
  end loop;
end $$;
create or replace function public.sb_require_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not sb_private.active_account() then
    raise exception 'Sign in to your SideBet account to continue.' using errcode='28000';
  end if;
  return auth.uid();
end $$;

-- First confirmation wins a contested name. A race during email confirmation
-- should never lock the second person out. Give them a distinct editable suffix.
create or replace function public.sb_ensure_profile() returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid:=public.sb_require_user(); meta jsonb; display text; suffix text:='';
  generated_handle text:=replace(uid::text,'-',''); tries int:=0;
begin
  if not exists(select 1 from public.sb_profiles where id=uid) then
    select raw_user_meta_data into meta from auth.users where id=uid;
    display:=left(coalesce(nullif(sb_private.clean_name(meta->>'display_name'),''),
        nullif(sb_private.clean_name(meta->>'name'),''),'New friend'),60);
    loop
      begin
        insert into public.sb_profiles(id,display_name,handle)
          values(uid,left(display,60-length(suffix))||suffix,generated_handle) on conflict(id) do nothing;
        exit;
      exception when unique_violation then
        tries:=tries+1;
        if tries>=5 then raise exception 'Please retry loading your profile.'; end if;
        generated_handle:=replace(gen_random_uuid()::text,'-','');
        if not sb_private.name_available(display) then suffix:=' '||left(generated_handle,6); end if;
      end;
    end loop;
  end if;
  return uid;
end $$;

create or replace function public.sb_update_profile(payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.sb_ensure_profile(); display text := sb_private.clean_name(payload->>'display_name'); handle_value text := lower(btrim(payload->>'handle')); bio_value text := btrim(coalesce(payload->>'bio','')); color_value text := coalesce(payload->>'avatar_color','#a3e635');
begin
  if display is null or char_length(display) not between 1 and 60 then raise exception 'Name must be 1–60 characters.'; end if;
  if handle_value is null or handle_value !~ '^[a-z0-9_]{3,32}$' then raise exception 'Handle must be 3–32 letters, numbers, or underscores.'; end if;
  if char_length(bio_value) > 240 then raise exception 'Bio must be at most 240 characters.'; end if;
  if color_value !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Choose a valid avatar color.'; end if;
  update public.sb_profiles set display_name = display, handle = handle_value, bio = bio_value, avatar_color = color_value where id = uid;
  return public.sb_snapshot();
exception when unique_violation then raise exception 'That display name or username is already taken.';
end $$;

create or replace function public.sb_snapshot() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.sb_ensure_profile(); result jsonb;
begin
  select jsonb_build_object(
    'is_admin',exists(select 1 from sb_private.owners where user_id=uid),
    'suspended',exists(select 1 from sb_private.suspensions where user_id=uid),
    'profile',(select to_jsonb(p) - 'account_id' - 'created_at' from public.sb_profiles p where p.id = uid),
    'profiles',coalesce((select jsonb_agg(to_jsonb(p) - 'account_id' - 'invite_code' - 'created_at' order by p.display_name) from public.sb_profiles p where public.sb_can_see_profile(p.id)), '[]'::jsonb),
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

create or replace function public.sb_vote_result(payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.sb_ensure_profile(); bet public.sb_bets; approve_value boolean := (payload->>'approve')::boolean;
begin
  if approve_value is null then raise exception 'Choose confirm or dispute.'; end if;
  select * into bet from public.sb_bets where id = (payload->>'id')::uuid for update;
  if not found or not exists(select 1 from public.sb_participants where bet_id = bet.id and user_id = uid and status = 'joined') then raise exception 'Only joined participants can confirm a result.'; end if;
  if bet.status <> 'proposed' then raise exception 'There is no result awaiting confirmation.'; end if;
  if not approve_value then
    insert into sb_private.disputes(bet_id,reporter_id,outcome,note)
      values (bet.id,uid,bet.outcome,left(btrim(coalesce(payload->>'note','')),500));
    update public.sb_bets set status = 'locked', outcome = null, resolution_note = '' where id = bet.id;
    delete from public.sb_votes where bet_id = bet.id;
  else
    insert into public.sb_votes(bet_id,user_id,approved) values(bet.id,uid,true) on conflict(bet_id,user_id) do update set approved = true;
    perform public.sb_finalize_result(bet.id);
  end if;
  return public.sb_snapshot();
end $$;

-- Suspended accounts can finish existing obligations and sell their existing
-- shares. All new trading, betting, contact and comment writes are restricted.
create function sb_private.guard_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=auth.uid();
begin
  if tg_table_name='sb_friendships' then
    if new.status='declined' then return new; end if;
    if (select count(*) from public.sb_profiles where id in (new.sender_id,new.recipient_id) and account_id is not null)<>2 then
      raise exception 'That account is no longer available.';
    end if;
    if exists(select 1 from sb_private.suspensions where user_id in (new.sender_id,new.recipient_id)) then
      raise exception 'Friend requests are suspended for this account.';
    end if;
  elsif tg_table_name='sb_participants' then
    if new.status<>'joined' or tg_op='INSERT' then return new; end if;
    if exists(select 1 from public.sb_bets where id=new.bet_id and market_kind='lmsr') then return new; end if;
  elsif tg_table_name='sb_market_trades' then
    if new.side='sell' then return new; end if;
  end if;
  if exists(select 1 from sb_private.suspensions where user_id=actor) then
    raise exception 'New activity is suspended. You can still finish existing commitments.';
  end if;
  return new;
end $$;
revoke all on function sb_private.guard_activity() from public,anon,authenticated;
create trigger sb_check_friends before insert or update on public.sb_friendships
  for each row execute function sb_private.guard_activity();
create trigger sb_check_host before insert on public.sb_bets
  for each row execute function sb_private.guard_activity();
create trigger sb_check_player before update on public.sb_participants
  for each row execute function sb_private.guard_activity();
create trigger sb_check_trade before insert on public.sb_market_trades
  for each row execute function sb_private.guard_activity();
create trigger sb_check_comment before insert on public.sb_comments
  for each row execute function sb_private.guard_activity();

-- Verify a current Supabase session AND a recent password authentication.
-- A refreshed access token, recovery email or profile metadata alone cannot unlock.
create function sb_private.fresh_login(owner_only boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid:=public.sb_require_user(); claims jsonb:=auth.jwt();
begin
  if owner_only and not exists(select 1 from sb_private.owners where user_id=uid) then
    raise exception 'Owner access required.' using errcode='42501';
  end if;
  if not exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id
                where s.id=(claims->>'session_id')::uuid and s.user_id=uid
                  and u.email_confirmed_at is not null and (s.not_after is null or s.not_after>clock_timestamp()))
     or not exists(select 1 from jsonb_array_elements(claims->'amr') a
                   where a->>'method'='password' and to_timestamp((a->>'timestamp')::double precision)
                   between clock_timestamp()-interval '10 minutes' and clock_timestamp()+interval '15 seconds') then
    raise exception 'Enter your SideBet password again to continue.' using errcode='28000';
  end if;
  return uid;
end $$;
revoke all on function sb_private.fresh_login(boolean) from public,anon,authenticated;

create function sb_private.dashboard() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform sb_private.fresh_login(true);
  return jsonb_build_object(
    'users', coalesce((select jsonb_agg(jsonb_build_object(
      'id',u.id,'display_name',coalesce(p.display_name,'Awaiting profile'),'handle',coalesce(p.handle,''),
      'email',u.email,'confirmed',u.email_confirmed_at is not null,'created_at',u.created_at,
      'last_sign_in_at',u.last_sign_in_at,'suspended',s.user_id is not null
    ) order by u.created_at desc) from auth.users u
      left join public.sb_profiles p on p.account_id=u.id
      left join sb_private.suspensions s on s.user_id=u.id
      where not coalesce(u.is_anonymous,false) and u.email is not null),'[]'::jsonb),
    'bets',coalesce((select jsonb_agg(jsonb_build_object(
      'id',b.id,'title',b.title,'creator_id',b.creator_id,'created_at',b.created_at,
      'deadline',b.deadline,'status',b.status,
      'participants',(select count(*) from public.sb_participants p where p.bet_id=b.id and p.status='joined')
    ) order by b.created_at desc) from public.sb_bets b),'[]'::jsonb),
    'disputes',coalesce((select jsonb_agg(to_jsonb(d)||jsonb_build_object('title',b.title)
      order by d.created_at desc) from sb_private.disputes d join public.sb_bets b on b.id=d.bet_id),'[]'::jsonb),
    'activity',coalesce((select jsonb_agg(to_jsonb(events) order by events.created_at desc) from (
      select 'Account' as kind,display_name||' joined SideBet' as detail,created_at from public.sb_profiles where account_id is not null
      union all select 'New bet',title,created_at from public.sb_bets
      union all select 'Trade',case when t.side='buy' then 'Wager on ' else 'Sale on ' end||b.title,t.created_at
        from public.sb_market_trades t join public.sb_bets b on b.id=t.bet_id
      union all select 'Dispute',b.title,d.created_at from sb_private.disputes d join public.sb_bets b on b.id=d.bet_id
      union all select 'Moderation',initcap(m.action)||' · '||coalesce(p.display_name,b.title,disputed.title,'Closed account')||' · '||m.reason,m.created_at
        from sb_private.moderation_log m
        left join public.sb_profiles p on p.id=m.target
        left join public.sb_bets b on b.id=m.target
        left join sb_private.disputes d on d.id=m.target left join public.sb_bets disputed on disputed.id=d.bet_id
      order by created_at desc limit 150
    ) events),'[]'::jsonb)
  );
end $$;

create function sb_private.moderate(payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=sb_private.fresh_login(true); target uuid:=(payload->>'id')::uuid;
  op text:=payload->>'action'; explanation text:=btrim(coalesce(payload->>'reason','')); joined_count integer;
begin
  if char_length(explanation) not between 3 and 300 then raise exception 'Give a reason in 3–300 characters.'; end if;
  if op in ('suspend','restore') then
    perform 1 from public.sb_profiles where account_id=target for update;
    if not found or exists(select 1 from sb_private.owners where user_id=target) then
      raise exception 'This account cannot be moderated.';
    end if;
    if op='suspend' then
      insert into sb_private.suspensions(user_id) values(target) on conflict do nothing;
    else
      delete from sb_private.suspensions where user_id=target;
    end if;
    if not found then raise exception 'Account status changed. Refresh and try again.'; end if;
  elsif op in ('lock','cancel') then
    perform 1 from public.sb_bets where id=target and status='open' for update;
    if not found then raise exception 'Only open bets can be moderated.'; end if;
    select count(*) into joined_count from public.sb_participants where bet_id=target and status='joined';
    if op='lock' and joined_count<2 then raise exception 'At least two players must join before locking.'; end if;
    if op='cancel' and joined_count>1 then raise exception 'A guest has already joined this bet.'; end if;
    update public.sb_bets set status=case when op='lock' then 'locked' else 'cancelled' end where id=target;
  elsif op='review' then
    update sb_private.disputes set reviewed_at=clock_timestamp(),review_note=explanation
      where id=target and reviewed_at is null;
    if not found then raise exception 'This dispute is no longer awaiting review.'; end if;
  else
    raise exception 'Choose a moderation action.';
  end if;
  insert into sb_private.moderation_log(actor,action,target,reason) values(actor,op,target,explanation);
  return sb_private.dashboard();
end $$;

-- Remove only the freshly authenticated caller. Keep settled shared history
-- intact. All related changes including the login deletion roll back on failure.
create function sb_private.remove_self(payload jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid:=sb_private.fresh_login(false); tag text:=replace(gen_random_uuid()::text,'-','');
begin
  if (payload->>'id')::uuid is distinct from uid or payload->>'confirmation' is distinct from 'DELETE' then
    raise exception 'Type DELETE to confirm your own account.';
  end if;
  if exists(select 1 from sb_private.owners where user_id=uid) then
    raise exception 'Transfer site ownership before deleting this account.';
  end if;
  perform 1 from auth.users where id=uid for update;
  perform 1 from public.sb_profiles where account_id=uid for update;
  if not found then raise exception 'Account not found.'; end if;
  perform 1 from public.sb_bets b join public.sb_participants p on p.bet_id=b.id
    where p.user_id=uid order by b.id for update of b;
  if exists(select 1 from public.sb_participants p join public.sb_bets b on b.id=p.bet_id
      where p.user_id=uid and p.status='joined' and b.status not in ('resolved','cancelled')) then
    raise exception 'Finish or cancel your active bets before deleting your account.';
  end if;
  if exists(select 1 from public.sb_obligations where uid in (debtor_id,creditor_id) and remaining>0)
    or exists(select 1 from public.sb_settlements where uid in (debtor_id,creditor_id) and status='pending') then
    raise exception 'Settle outstanding credits and payment notes before deleting your account.';
  end if;
  delete from public.sb_friendships where uid in (sender_id,recipient_id);
  delete from public.sb_comments where user_id=uid;
  delete from public.sb_participants where user_id=uid and status<>'joined';
  update public.sb_settlements set note='',method='Other' where debtor_id=uid;
  update sb_private.disputes set note='' where reporter_id=uid;
  if exists(select 1 from public.sb_participants where user_id=uid)
    or exists(select 1 from public.sb_settlements where uid in (debtor_id,creditor_id)) then
    update public.sb_profiles set account_id=null, display_name='Deleted player '||left(tag,12),
      handle=tag, bio='',avatar_color='#65656a',invite_code='REMOVED-'||tag where id=uid;
  else
    delete from public.sb_profiles where id=uid;
  end if;
  delete from auth.users where id=uid;
  if not found then raise exception 'Account removal failed.'; end if;
  return true;
end $$;

create function public.sb_admin_dashboard() returns jsonb
language sql security invoker set search_path = '' as $$ select sb_private.dashboard() $$;
create function public.sb_admin_action(payload jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select sb_private.moderate(payload) $$;
create function public.sb_delete_account(payload jsonb) returns boolean
language sql security invoker set search_path = '' as $$ select sb_private.remove_self(payload) $$;
revoke all on function sb_private.dashboard(),sb_private.moderate(jsonb),sb_private.remove_self(jsonb),
  public.sb_admin_dashboard(),public.sb_admin_action(jsonb),public.sb_delete_account(jsonb)
  from public,anon,authenticated;
grant execute on function sb_private.dashboard(),sb_private.moderate(jsonb),sb_private.remove_self(jsonb),
  public.sb_admin_dashboard(),public.sb_admin_action(jsonb),public.sb_delete_account(jsonb) to authenticated;
