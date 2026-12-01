-- 087: Personal packing checklists; published master lists stay read-only.
create table public.toolbox_personal_packing_checks(
 list_id uuid not null references public.toolbox_packing_lists(id) on delete cascade,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 checked text[] not null default '{}' check(
  cardinality(checked)<=500
  and (cardinality(checked)=0 or array_ndims(checked)=1)
  and array_position(checked,null) is null
  and array_to_string(checked,',') ~ '^([0-9a-f]{64}(,[0-9a-f]{64})*)?$'
 ),
 primary key(list_id,profile_id)
);
alter table public.toolbox_personal_packing_checks enable row level security;
revoke all on public.toolbox_personal_packing_checks from public,anon,authenticated;
grant select,insert,update on public.toolbox_personal_packing_checks to authenticated;
create policy personal_packing_checks_own on public.toolbox_personal_packing_checks
 for all to authenticated
 using(profile_id=auth.uid() and exists(select 1 from public.toolbox_packing_lists l where l.id=list_id))
 with check(profile_id=auth.uid() and exists(select 1 from public.toolbox_packing_lists l where l.id=list_id));
