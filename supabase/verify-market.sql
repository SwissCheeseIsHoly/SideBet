-- Transactional live smoke test. Creates only temporary test identities and
-- rolls back every row at the end. No passwords, emails, or messages are sent.
begin;
select set_config('sidebet.test_a',gen_random_uuid()::text,true);
select set_config('sidebet.test_b',gen_random_uuid()::text,true);
insert into auth.users(id,aud,role,raw_user_meta_data)
values (current_setting('sidebet.test_a')::uuid,'authenticated','authenticated','{"display_name":"SideBet verification A"}'),
       (current_setting('sidebet.test_b')::uuid,'authenticated','authenticated','{"display_name":"SideBet verification B"}');
set local role authenticated;
do $$
declare a uuid:=current_setting('sidebet.test_a')::uuid; b uuid:=current_setting('sidebet.test_b')::uuid;
  s jsonb; code text; fid uuid; bid uuid; net numeric; owned numeric;
begin
  perform set_config('request.jwt.claim.sub',b::text,true);
  s:=public.sb_snapshot(); code:=s#>>'{profile,invite_code}';
  perform set_config('request.jwt.claim.sub',a::text,true);
  s:=public.sb_connect_friend(jsonb_build_object('code',code));
  fid:=(s#>>'{friendships,0,id}')::uuid;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.sb_respond_friend(jsonb_build_object('id',fid,'accept',true));
  perform set_config('request.jwt.claim.sub',a::text,true);
  s:=public.sb_create_bet(jsonb_build_object(
    'title','Temporary private market','stake',20,'deadline',null,'market_kind','lmsr',
    'liquidity',100,'accept_backing',true,'options',jsonb_build_array('Yes','No'),'option','Yes',
    'friend_ids',jsonb_build_array(b)));
  bid:=(s#>>'{bets,0,id}')::uuid;
  perform set_config('request.jwt.claim.sub',b::text,true);
  s:=public.sb_trade_market(jsonb_build_object('id',bid,'request_id',gen_random_uuid(),
    'side','buy','option_index',1,'budget',35,'expected_version',1));
  if (s#>>'{bets,0,market_version}')::int is distinct from 2 then raise exception 'Buy failed'; end if;
  s:=public.sb_trade_market(jsonb_build_object('id',bid,'request_id',gen_random_uuid(),
    'side','sell','option_index',1,'shares',10,'expected_version',2));
  select net_spent into strict net from public.sb_market_accounts where bet_id=bid and user_id=b;
  select shares into strict owned from public.sb_market_positions where bet_id=bid and user_id=b and option_index=1;
  if net>=35 or owned<=10 or jsonb_array_length(s->'market_trades') is distinct from 3 then
    raise exception 'Partial sale failed';
  end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.sb_lock_bet(jsonb_build_object('id',bid));
  s:=public.sb_propose_result(jsonb_build_object('id',bid,'outcome','No'));
  if jsonb_array_length(s->'obligations') is distinct from 0 then raise exception 'Premature IOU'; end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  s:=public.sb_vote_result(jsonb_build_object('id',bid,'approve',true));
  if (s#>>'{bets,0,status}') is distinct from 'resolved'
     or jsonb_array_length(s->'obligations') is distinct from 1
     or (s#>>'{obligations,0,creditor_id}')::uuid is distinct from b
     or (s#>>'{obligations,0,debtor_id}')::uuid is distinct from a
     or (s#>>'{obligations,0,remaining}')::numeric is distinct from trunc(owned,2)-net then
    raise exception 'Unexpected payout';
  end if;
end $$;
rollback;
select 'PASS: invite, private market, buy, partial sale, manual lock, consensus and correct IOU. Test rows rolled back.' as verification;
