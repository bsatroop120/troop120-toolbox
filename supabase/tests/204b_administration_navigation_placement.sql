begin;
-- Run after the existing layout and button-destination migrations.
do $test$
declare section jsonb:='{"id":"00000000-0000-4000-8000-000000000001","label":"Example","hidden":false,"buttons":[]}'::jsonb;
        button jsonb:='{"id":"00000000-0000-4000-8000-000000000002","label":"Example","hidden":false,"kind":"website","target":"https://example.invalid","icon":"book","roles":["everyone"]}'::jsonb;
        s text[]:=array['id','label','hidden','buttons'];
        b text[]:=array['id','label','hidden','kind','target','icon','roles'];
        v text;
begin
  if not toolbox_private.admin_layout_entry_valid(section,s) then raise exception 'Legacy section rejected';end if;
  foreach v in array array['page','nav','both'] loop
    if not toolbox_private.admin_layout_entry_valid(section||jsonb_build_object('display',v),s)
       or not toolbox_private.admin_layout_entry_valid(button||jsonb_build_object('display',v),b)
    then raise exception 'Valid placement rejected: %',v;end if;
  end loop;
  if toolbox_private.admin_layout_entry_valid(section||'{"display":"unknown"}',s)
     or toolbox_private.admin_layout_entry_valid(button||'{"display":null}',b)
     or toolbox_private.admin_layout_entry_valid(section||'{"unexpected":true}',s)
  then raise exception 'Malformed placement accepted';end if;
end;
$test$;
rollback;
