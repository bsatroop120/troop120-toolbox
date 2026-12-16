alter table toolbox_private.adult_trip_details add column contact_email text
 check (contact_email is null or char_length(contact_email)<=254);

create or replace function public.get_toolbox_adult_trip_details(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; login_email text;
begin
 perform toolbox_private.require_adult_trip_admin(p_unit_id,p_member_id);
 select coalesce(u.email,'') into login_email from public.member_accounts a
 join auth.users u on u.id=a.profile_id
 where a.unit_id=p_unit_id and a.member_id=p_member_id;
 select to_jsonb(d)-'unit_id'-'member_id' into result from toolbox_private.adult_trip_details d
 where d.unit_id=p_unit_id and d.member_id=p_member_id;
 result:=coalesce(result,'{"phone":"","share_phone":false,"certifications":[],"driver_eligible":false,"passenger_capacity":0,"version":0}'::jsonb);
 return jsonb_set(result,'{contact_email}',to_jsonb(coalesce(result->>'contact_email',login_email,'')));
end
$$;

create function public.save_toolbox_adult_trip_details(
 p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_phone text,p_share_phone boolean,
 p_certifications jsonb,p_driver_eligible boolean,p_passenger_capacity integer,p_contact_email text
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_contact_email is null or char_length(p_contact_email)>254 then raise exception 'Invalid contact email'; end if;
 perform public.save_toolbox_adult_trip_details(p_unit_id,p_member_id,p_expected_version,p_phone,p_share_phone,p_certifications,p_driver_eligible,p_passenger_capacity);
 update toolbox_private.adult_trip_details set contact_email=btrim(p_contact_email)
 where unit_id=p_unit_id and member_id=p_member_id;
 return public.get_toolbox_adult_trip_details(p_unit_id,p_member_id);
end
$$;
revoke all on function public.save_toolbox_adult_trip_details(uuid,uuid,integer,text,boolean,jsonb,boolean,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_adult_trip_details(uuid,uuid,integer,text,boolean,jsonb,boolean,integer,text) to authenticated;
