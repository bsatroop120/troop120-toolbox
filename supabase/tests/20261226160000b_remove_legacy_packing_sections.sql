begin;
do $$ declare n text; begin
 foreach n in array array['Backpacking','Truck Camping','Day Hikes','Summer Camp','USS Yorktown','Chuck Box'] loop
  perform toolbox_private.validate_resource_section_title('packing-lists',n);
 end loop;
 if exists(select 1 from toolbox_private.resource_builtin_catalog() where area='packing-lists') then raise exception 'retired section remains in catalog'; end if;
 if toolbox_private.resource_builtin_key('builtin-backpacking') is not null then raise exception 'retired mapping remains'; end if;
 if exists(select 1 from toolbox_private.admin_navigation_layout l, jsonb_array_elements(l.items) i, jsonb_array_elements(i->'sections') s where i->>'anchor'='packing' and s->>'builtin'=any(array['packing-backpacking','packing-truck-camping','packing-day-hikes','packing-summer-camp','packing-uss-yorktown','packing-chuck-box'])) then raise exception 'retired protected section remains'; end if;
end $$;
rollback;
