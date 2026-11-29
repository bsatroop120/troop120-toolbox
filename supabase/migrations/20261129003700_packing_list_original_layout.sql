-- 037: preserve the Google Docs printable layout as a private, bounded PDF snapshot.
-- Existing text-only snapshots remain readable. No Drive sharing changes.
create table toolbox_private.packing_list_pdfs(
  list_id uuid primary key references public.toolbox_packing_lists(id) on delete cascade,
  refreshed_at timestamptz not null,
  pdf_bytes bytea not null check(octet_length(pdf_bytes) between 5 and 2097152
    and substring(pdf_bytes from 1 for 5)=decode('255044462d','hex'))
);
alter table toolbox_private.packing_list_pdfs enable row level security;
revoke all on toolbox_private.packing_list_pdfs from public,anon,authenticated,service_role;

create function public.save_toolbox_packing_document(p_unit_id uuid,p_actor_id uuid,p_folder_id text,p_source_id text,
  p_category text,p_title text,p_body_text text,p_source_modified_at timestamptz,p_expected_version integer,p_pdf_base64 text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_pdf bytea; v_row jsonb; v_id uuid; v_total bigint;
begin
  if p_pdf_base64 is null or char_length(p_pdf_base64)>2796204 then raise exception 'Packing PDF exceeds limit';end if;
  v_pdf:=decode(p_pdf_base64,'base64');
  if octet_length(v_pdf) not between 5 and 2097152 or substring(v_pdf from 1 for 5)<>decode('255044462d','hex')
    then raise exception 'Invalid packing PDF';end if;
  -- The established service-only snapshot routine verifies the admin, source, unit lock and expected version.
  v_row:=public.save_toolbox_packing_snapshot(p_unit_id,p_actor_id,p_folder_id,p_source_id,p_category,
    p_title,p_body_text,p_source_modified_at,p_expected_version);
  v_id:=(v_row->>'id')::uuid;
  select coalesce(sum(octet_length(p.pdf_bytes)),0) into v_total
    from toolbox_private.packing_list_pdfs p join public.toolbox_packing_lists l on l.id=p.list_id
    where l.unit_id=p_unit_id and p.list_id<>v_id;
  if v_total+octet_length(v_pdf)>20971520 then raise exception 'Packing PDF storage limit reached';end if;
  insert into toolbox_private.packing_list_pdfs(list_id,refreshed_at,pdf_bytes)
    values(v_id,(v_row->>'refreshed_at')::timestamptz,v_pdf)
    on conflict(list_id) do update set refreshed_at=excluded.refreshed_at,pdf_bytes=excluded.pdf_bytes;
  return (v_row-'body_text')||jsonb_build_object('formatted',true);
end;
$$;

create function public.get_toolbox_packing_pdf(p_unit_id uuid,p_id uuid,p_refreshed_at timestamptz)
returns text language plpgsql stable security definer set search_path=''
as $$
declare v_pdf bytea;
begin
  if not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
    then raise exception 'Member access required';end if;
  select p.pdf_bytes into v_pdf
    from toolbox_private.packing_list_pdfs p join public.toolbox_packing_lists l on l.id=p.list_id
    where l.unit_id=p_unit_id and l.id=p_id and l.refreshed_at=p_refreshed_at and p.refreshed_at=l.refreshed_at;
  return replace(encode(v_pdf,'base64'),chr(10),'');
end;
$$;

revoke all on function public.save_toolbox_packing_document(uuid,uuid,text,text,text,text,text,timestamptz,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_packing_document(uuid,uuid,text,text,text,text,text,timestamptz,integer,text) to service_role;
revoke all on function public.get_toolbox_packing_pdf(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_packing_pdf(uuid,uuid,timestamptz) to authenticated;
