begin;
do $$
declare u uuid; admin_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid(); m uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into auth.users(id,email) values
  (admin_id,admin_id::text||'@example.invalid'),(other_id,other_id::text||'@example.invalid');
 insert into public.profiles(id,display_name) values(admin_id,'Trip test admin'),(other_id,'Trip test parent');
 insert into public.user_roles(unit_id,profile_id,role_code) values(u,admin_id,'admin'),(u,other_id,'parent');
 insert into public.members(unit_id,display_name,active,member_type)
 values(u,'Fictional driver',true,'adult') returning id into m;
 insert into public.member_accounts(unit_id,profile_id,member_id) values(u,admin_id,m);
 perform set_config('adult_trip.unit',u::text,true);
 perform set_config('adult_trip.member',m::text,true);
 perform set_config('adult_trip.admin',admin_id::text,true);
 perform set_config('adult_trip.parent',other_id::text,true);
end
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('adult_trip.unit')::uuid; m uuid:=current_setting('adult_trip.member')::uuid;
 details jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('adult_trip.admin'),true);
 details:=public.save_toolbox_adult_trip_details(u,m,0,'555-0100',false,
 jsonb_build_array(
  jsonb_build_object('name','Shareable first aid','issuer','Fictional','completed_on',current_date-10,'expires_on',current_date+30,'share_with_troop',true),
  jsonb_build_object('name','Private course','issuer','Fictional','completed_on',current_date-10,'share_with_troop',false),
  jsonb_build_object('name','Expired course','issuer','Fictional','completed_on',current_date-20,'expires_on',current_date-1,'share_with_troop',true),
  jsonb_build_object('name','Future course','issuer','Fictional','completed_on',current_date+1,'share_with_troop',true)
 ),true,4);
 if details->>'phone' is distinct from '555-0100' then raise exception 'Admin cannot retrieve private details'; end if;
 begin
  perform public.save_toolbox_adult_trip_details(u,m,0,'',false,'[]',false,0);
  raise exception 'Stale adult write accepted';
 exception when serialization_failure then null;
 end;
 perform set_config('request.jwt.claim.sub',current_setting('adult_trip.parent'),true);
 begin
  perform public.get_toolbox_adult_trip_details(u,m);
  raise exception 'Parent accessed private details';
 exception when insufficient_privilege then null;
 end;
 begin
  perform toolbox_private.trip_adult_projection(u,m,current_date);
  raise exception 'Private projection directly executable';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claim.sub',current_setting('adult_trip.admin'),true);
 begin
  perform public.get_toolbox_adult_trip_details(gen_random_uuid(),m);
  raise exception 'Out-of-unit adult resolved';
 exception when insufficient_privilege then null;
 end;
end
$$;
reset role;
do $$
declare u uuid:=current_setting('adult_trip.unit')::uuid; m uuid:=current_setting('adult_trip.member')::uuid;
 details jsonb;
begin
 details:=toolbox_private.trip_adult_projection(u,m,current_date+7);
 if details ? 'phone' or details->'certifications' is distinct from '[{"name":"Shareable first aid"}]'::jsonb
  or details->>'passenger_capacity' is distinct from '4' then raise exception 'Shared projection failed privacy or validity rules'; end if;
 if toolbox_private.trip_adult_projection(u,m,current_date+31) ? 'certifications' then
  raise exception 'Certification expires before trip ends';
 end if;
end
$$;
rollback;
