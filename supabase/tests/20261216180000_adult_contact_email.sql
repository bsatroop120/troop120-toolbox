begin;
do $$
declare u uuid; adult uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); m uuid; other uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into auth.users(id,email) values (adult,adult::text||'@example.invalid'),(stranger,stranger::text||'@example.invalid');
 insert into public.profiles(id,display_name) values(adult,'Fictional adult'),(stranger,'Fictional stranger');
 insert into public.user_roles(unit_id,profile_id,role_code) values(u,adult,'parent'),(u,stranger,'parent');
 insert into public.members(unit_id,display_name,active,member_type) values(u,'Adult',true,'adult') returning id into m;
 insert into public.members(unit_id,display_name,active,member_type) values(u,'Other adult',true,'adult') returning id into other;
 insert into public.member_accounts(unit_id,profile_id,member_id) values(u,adult,m),(u,stranger,other);
 perform set_config('test.unit',u::text,true);
 perform set_config('test.member',m::text,true);
 perform set_config('test.other',other::text,true);
 perform set_config('test.adult',adult::text,true);
 perform set_config('test.stranger',stranger::text,true);
end $$;
set local role authenticated;
do $$
declare u uuid:=current_setting('test.unit')::uuid; m uuid:=current_setting('test.member')::uuid; details jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('test.adult'),true);
 details:=public.get_toolbox_adult_trip_details(u,m);
 if (details->>'version')::int<>0 then raise exception 'Unexpected initial version'; end if;
 if details->>'contact_email' is distinct from current_setting('test.adult')||'@example.invalid' then raise exception 'Login email default missing'; end if;
 details:=public.save_toolbox_adult_trip_details(u,m,0,'555-0100',true,'[]',true,3,'contact@example.invalid');
 if details->>'contact_email'<>'contact@example.invalid' then raise exception 'Contact email save failed'; end if;
 if public.get_toolbox_adult_trip_details(u,m)->>'contact_email'<>'contact@example.invalid' then raise exception 'Contact email was not retained'; end if;
 if details->>'phone'<>'555-0100' or details->>'share_phone'<>'true' then raise exception 'Own save failed'; end if;
 begin
  perform public.save_toolbox_adult_trip_details(u,m,0,'',false,'[]',false,0);
  raise exception 'Stale write accepted';
 exception when serialization_failure then null; end;
 begin
  perform public.get_toolbox_adult_trip_details(u,current_setting('test.other')::uuid);
  raise exception 'Other adult details accessible';
 exception when insufficient_privilege then null; end;
 begin
  perform public.get_toolbox_adult_trip_details(gen_random_uuid(),m);
  raise exception 'Other unit accessible';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',current_setting('test.stranger'),true);
 begin
  perform public.save_toolbox_adult_trip_details(u,m,1,'',false,'[]',false,0);
  raise exception 'Other adult write accepted';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
