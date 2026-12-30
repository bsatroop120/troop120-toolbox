begin;
do $test$
declare u uuid;
 layout jsonb:='[{"id":"00000000-0000-4000-8000-000000000001","anchor":"desk","label":"Troop Desk","icon":"book","hidden":false,"roles":["everyone"],"sections":[{"id":"00000000-0000-4000-8000-000000000002","builtin":"information","display":"both","label":"Troop Information","hidden":false,"buttons":[{"id":"00000000-0000-4000-8000-000000000003","label":"Troop Bylaws","kind":"google-document","target":"https://docs.google.com/document/d/fictional-document/edit","structured":true,"icon":"book","roles":["everyone"],"hidden":false},{"id":"00000000-0000-4000-8000-000000000004","label":"Annual Calendar","kind":"tool","native":"annual-calendar","target":"annual-calendar","icon":"calendar","roles":["everyone"],"hidden":false}]}]}]';
 obsolete jsonb;
begin
 if exists(select 1 from toolbox_private.admin_navigation_layout l,
  jsonb_array_elements(l.items) i,jsonb_array_elements(i->'sections') s,
  jsonb_array_elements(s->'buttons') b where b->>'kind'='tool' and b->>'target'='bylaws')
 then raise exception 'Legacy Bylaws button remains'; end if;
 insert into public.units(name,slug) values('Fictional Bylaws layout','fictional-bylaws-layout') returning id into u;
 perform toolbox_private.validate_admin_layout(u,layout);
 obsolete:=jsonb_set(jsonb_set(layout,'{0,sections,0,buttons,0,kind}','"tool"'),'{0,sections,0,buttons,0,target}','"bylaws"');
 obsolete:=obsolete #- '{0,sections,0,buttons,0,structured}';
 begin
  perform toolbox_private.validate_admin_layout(u,obsolete);
  raise exception 'Retired Bylaws destination accepted';
 exception when invalid_parameter_value then null; end;
 obsolete:=jsonb_set(obsolete,'{0,sections,0,buttons,0,native}','"bylaws"');
 begin
  perform toolbox_private.validate_admin_layout(u,obsolete);
  raise exception 'Retired native Bylaws destination accepted';
 exception when invalid_parameter_value then null; end;
 -- Existing archive is still required by the configured Google document reader.
 if to_regclass('public.toolbox_bylaws') is null then raise exception 'Bylaws archive removed'; end if;
end;
$test$;
rollback;
