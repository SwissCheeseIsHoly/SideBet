-- Run as database owner. All fixtures and the synthetic role grant roll back.
begin;
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid();
begin
  perform set_config('sidebet.test_a',a::text,true);
  perform set_config('sidebet.test_b',b::text,true);
  perform set_config('sidebet.test_session',sess::text,true);
  insert into auth.users(id,aud,role,email,email_confirmed_at,raw_user_meta_data)
    values (a,'authenticated','authenticated',a::text||'@example.test',now(),jsonb_build_object('display_name','Owner '||left(a::text,8))),
           (b,'authenticated','authenticated',b::text||'@example.test',now(),jsonb_build_object('display_name','Player '||left(b::text,8)));
  insert into auth.sessions(id,user_id,created_at,updated_at) values (sess,a,now(),now()),(b,b,now(),now());
  insert into sb_private.owners(user_id) values(a);
end $$;
set local role authenticated;
do $$
declare a uuid:=current_setting('sidebet.test_a')::uuid; b uuid:=current_setting('sidebet.test_b')::uuid;
  sess uuid:=current_setting('sidebet.test_session')::uuid; data jsonb;
  claims jsonb:=jsonb_build_object('role','authenticated','is_anonymous',false,
    'amr',jsonb_build_array(jsonb_build_object('method','password','timestamp',floor(extract(epoch from now())))));
begin
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform set_config('request.jwt.claims',(claims||jsonb_build_object('sub',b,'session_id',b))::text,true);
  data:=public.sb_snapshot();
  if (data->>'is_admin')::boolean or public.sb_name_available(upper(data#>>'{profile,display_name}')) then
    raise exception 'Unexpected player access or available name';
  end if;
  begin
    perform public.sb_admin_dashboard();
    raise exception 'Player accessed owner data';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('request.jwt.claims',(claims||jsonb_build_object('sub',a,'session_id',sess))::text,true);
  data:=public.sb_snapshot();
  if not (data->>'is_admin')::boolean then raise exception 'Missing owner menu'; end if;
  data:=public.sb_admin_action(jsonb_build_object('id',b,'action','suspend','reason','Temporary verification'));
  if not exists(select 1 from jsonb_array_elements(data->'users') u where u->>'id'=b::text and (u->>'suspended')::boolean)
    then raise exception 'Suspension failed'; end if;
  perform public.sb_admin_action(jsonb_build_object('id',b,'action','restore','reason','Temporary verification'));
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform set_config('request.jwt.claims',(claims||jsonb_build_object('sub',b,'session_id',b))::text,true);
  if not public.sb_delete_account(jsonb_build_object('id',b,'confirmation','DELETE')) then raise exception 'Deletion failed'; end if;
  begin
    perform public.sb_snapshot();
    raise exception 'Deleted identity still active';
  exception when sqlstate '28000' then null;
  end;
end $$;
reset role;
do $$
begin
  if exists(select 1 from auth.users where id=current_setting('sidebet.test_b')::uuid)
     or exists(select 1 from auth.sessions where user_id=current_setting('sidebet.test_b')::uuid)
    then raise exception 'Login or session left over'; end if;
end $$;
rollback;
select 'PASS: permissions, duplicate name, owner moderation, deletion and expired access. Fixtures rolled back.' as verification;
