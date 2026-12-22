do $$
declare b jsonb:='{"id":"11111111-1111-4111-8111-111111111111","kind":"tool","target":"annual-calendar","native":"annual-calendar","label":"Calendar","icon":"calendar","hidden":false}'::jsonb;
  allowed text[]:=array['id','label','icon','roles','hidden','kind','target','dashboard','dashboardOrder'];
begin
  if not toolbox_private.admin_layout_entry_valid(b,allowed) then raise exception 'Native tool rejected'; end if;
  if toolbox_private.admin_layout_entry_valid(b||'{"target":"eagles-nest"}'::jsonb,allowed) then raise exception 'Protected native destination can be replaced'; end if;
  if toolbox_private.admin_layout_entry_valid(b||'{"native":"unknown","target":"unknown"}'::jsonb,allowed) then raise exception 'Unknown native tool accepted'; end if;
end $$;
