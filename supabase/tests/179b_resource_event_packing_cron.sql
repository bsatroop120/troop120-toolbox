-- Disposable PostgreSQL + real pg_cron worker only. Do not execute on hosted data.
-- These fictional fixtures commit solely so a separate worker can see them.
select toolbox_private.install_resource_event_packing_cron();
do $$
declare u uuid; m uuid; ev uuid; l uuid; item_id uuid:=gen_random_uuid(); expired boolean;
begin
  insert into public.units(name,slug) values('Fictional cron test unit','fictional-packing-cron') returning id into u;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional cron test member','adult',true) returning id into m;
  foreach expired in array array[true,false] loop
    insert into toolbox_private.event_information(unit_id) values(u) returning id into ev;
    insert into toolbox_private.resource_event_packing_sessions(unit_id,information_id,expires_at) values(u,ev,clock_timestamp()+case when expired then interval '-1 second' else interval '1 day' end);
    insert into toolbox_private.resource_event_packing_lists(unit_id,information_id,source_card_id,title,checklist_items,visible_roles,section_roles)
      values(u,ev,gen_random_uuid(),'Fictional scheduled packing list',jsonb_build_array(jsonb_build_object('id',item_id,'label','Fictional item')),array['everyone'],array['everyone']) returning id into l;
    insert into toolbox_private.resource_event_packing_checks(list_id,member_id,item_id) values(l,m,item_id);
  end loop;
end;$$;
