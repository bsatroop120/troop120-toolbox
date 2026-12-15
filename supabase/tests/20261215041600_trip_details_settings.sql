begin;
do $$
declare u uuid; profile uuid:=gen_random_uuid(); m uuid; settings jsonb; edited jsonb;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into auth.users(id,email) values(profile,profile::text||'@example.invalid');
 insert into public.profiles(id,display_name) values(profile,'Fictional trip settings admin');
 insert into public.members(unit_id,display_name,active,member_type)
 values(u,'Fictional trip settings admin',true,'adult') returning id into m;
 insert into public.member_accounts(unit_id,profile_id,member_id) values(u,profile,m);
 insert into public.user_roles(unit_id,profile_id,role_code) values(u,profile,'admin');
 perform set_config('request.jwt.claim.sub',profile::text,true);
 settings:=public.get_toolbox_trip_details_settings(u);
 if settings->>'version' is distinct from '0' then raise exception 'Unexpected default layout version'; end if;
 edited:=jsonb_set(settings->'layout','{sections,0,label}','"Trip overview"');
 settings:=public.publish_toolbox_trip_details_settings(u,0,edited,'{"departure_time":"08:30","pickup_location":"Fictional Scout Hut"}');
 if settings->'layout' is distinct from edited or settings#>>'{travel_defaults,departure_time}' is distinct from '08:30' then
  raise exception 'Published layout or defaults unavailable';
 end if;
 begin
  perform public.publish_toolbox_trip_details_settings(u,0,edited,'{}');
  raise exception 'Stale publish accepted';
 exception when serialization_failure then null;
 end;
 begin
  perform public.publish_toolbox_trip_details_settings(u,1,edited,'{"departure_time":"25:00"}');
  raise exception 'Invalid travel default accepted';
 exception when raise_exception then
  if sqlerrm<>'Invalid travel default' then raise; end if;
 end;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 begin
  perform public.publish_toolbox_trip_details_settings(u,1,edited,'{}');
  raise exception 'Unauthorized publish accepted';
 exception when insufficient_privilege then null;
 end;
end
$$;
rollback;
