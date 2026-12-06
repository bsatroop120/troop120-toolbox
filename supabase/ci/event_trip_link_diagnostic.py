"""Read-only diagnosis of one reported event/plan association.

Logs contain only reviewed booleans, capped counts and reference-kind labels.
Never print titles, identifiers, calendar URLs, plan contents, SQL errors or
connection data. The target is the normalized title supplied in the bug report.
"""
import json

from migrations import connection, query, fail

TARGET_TITLE_SHA256 = "77b72e520ad8c4d00afdb194e6aa80a49bc3197b62014b4952f22e46b61dfc29"

SCHEMA_SQL = """
begin read only;
select json_build_object(
 'read_only',current_setting('transaction_read_only')='on',
 'linked_plan_rpc_present',to_regprocedure('public.get_toolbox_event_trip_plan(uuid,text,boolean,integer)') is not null,
 'legacy_mapping_present',to_regclass('toolbox_private.trip_legacy_event_links') is not null,
 'authenticated_execute',coalesce(has_function_privilege('authenticated',to_regprocedure('public.get_toolbox_event_trip_plan(uuid,text,boolean,integer)'),'EXECUTE'),false)
)::text;
rollback;
"""

ASSOCIATION_SQL = """
begin read only;
with target_unit as (
 select id from public.units where slug='troop-120'
), target_plan as (
 select p.id,p.unit_id,p.start_date,p.end_date,nullif(p.general->>'band_event','') as reference
 from toolbox_private.trip_plans p join target_unit u on u.id=p.unit_id
 where encode(sha256(convert_to(lower(btrim(regexp_replace(p.title,'[[:space:]]+',' ','g'))),'UTF8')),'hex')='__TITLE_HASH__'
), catalog as materialized (
 select u.id as unit_id,c.* from target_unit u cross join lateral toolbox_private.rsvp_catalog(u.id) c
), target_events as (
 select c.* from catalog c
 where encode(sha256(convert_to(lower(btrim(regexp_replace(c.title,'[[:space:]]+',' ','g'))),'UTF8')),'hex')='__TITLE_HASH__'
), visible_events as (
 select * from target_events e where toolbox_private.rsvp_setup_visible(e.unit_id,e.source)
), candidate_links as (
 select p.id,p.unit_id,e.event_key,e.source,p.reference,g.keys as all_keys,
  array(select k from unnest(g.keys) k where toolbox_private.rsvp_setup_visible(e.unit_id,split_part(k,':',1))) as visible_keys
 from target_plan p join visible_events e on e.unit_id=p.unit_id
 join lateral toolbox_private.rsvp_groups(p.unit_id) g on g.event_key=e.event_key
), matches as (
 select c.*,
  (c.reference=any(c.visible_keys) or ('band:'||c.reference)=any(c.visible_keys)) as direct_match,
  exists(select 1 from toolbox_private.trip_legacy_event_links l where l.trip_id=c.id and l.legacy_reference=c.reference and l.event_key=any(c.visible_keys)) as legacy_match,
  exists(select 1 from toolbox_private.trip_legacy_event_links l where l.trip_id=c.id and l.legacy_reference=c.reference and l.event_key=any(c.all_keys)) as unfiltered_legacy_match,
  exists(select 1 from toolbox_private.rsvp_aliases a join toolbox_private.rsvp_aliases b on b.unit_id=a.unit_id and b.event_id=a.event_id
   where a.unit_id=c.unit_id and a.event_key=c.event_key and (
    b.event_key=c.reference or b.event_key='band:'||c.reference or exists(select 1 from toolbox_private.trip_legacy_event_links l where l.trip_id=c.id and l.legacy_reference=c.reference and l.event_key=b.event_key)
   )) as stored_alias_match
 from candidate_links c
)
select json_build_object(
 'unit_found',exists(select 1 from target_unit),
 'target_plan_count',least(2,(select count(*) from target_plan)),
 'reference_kind',case when (select count(*) from target_plan)<>1 then 'not_unique'
  when (select reference from target_plan) is null then 'none'
  when (select reference from target_plan) like 'band:%' then 'band'
  when (select reference from target_plan) like 'scoutbook:%' then 'scoutbook'
  when (select reference from target_plan) like 'google:%' then 'google'
  when (select reference from target_plan) like 'https://band.us/%' then 'band_url'
  when (select reference from target_plan) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}.*[|]' then 'legacy_date_title'
  else 'other' end,
 'band_visible',coalesce((select toolbox_private.rsvp_setup_visible(id,'band') from target_unit),false),
 'google_visible',coalesce((select toolbox_private.rsvp_setup_visible(id,'google') from target_unit),false),
 'scoutbook_visible',coalesce((select toolbox_private.rsvp_setup_visible(id,'scoutbook') from target_unit),false),
 'target_band_event_count',least(2,(select count(*) from target_events where source='band')),
 'target_google_event_count',least(2,(select count(*) from target_events where source='google')),
 'target_scoutbook_event_count',least(2,(select count(*) from target_events where source='scoutbook')),
 'target_dates_match',exists(select 1 from target_plan p join target_events e on e.unit_id=p.unit_id where (e.starts_at at time zone 'America/New_York')::date=p.start_date and (e.ends_at at time zone 'America/New_York')::date=p.end_date),
 'reference_matches_current_catalog',exists(select 1 from target_plan p join catalog c on c.unit_id=p.unit_id and (c.event_key=p.reference or c.event_key='band:'||p.reference)),
 'legacy_mapping_for_reference',exists(select 1 from target_plan p join toolbox_private.trip_legacy_event_links l on l.trip_id=p.id and l.legacy_reference=p.reference),
 'visible_event_direct_match',exists(select 1 from matches where direct_match),
 'visible_event_legacy_match',exists(select 1 from matches where legacy_match),
 'visible_scoutbook_match',exists(select 1 from matches where source='scoutbook' and (direct_match or legacy_match)),
 'unfiltered_scoutbook_legacy_match',exists(select 1 from matches where source='scoutbook' and unfiltered_legacy_match),
 'stored_scoutbook_alias_match',exists(select 1 from matches where source='scoutbook' and stored_alias_match)
)::text;
rollback;
""".replace("__TITLE_HASH__", TARGET_TITLE_SHA256)

SCHEMA_FIELDS = {
    "read_only", "linked_plan_rpc_present", "legacy_mapping_present",
    "authenticated_execute",
}
COUNT_FIELDS = {
    "target_plan_count", "target_band_event_count", "target_google_event_count",
    "target_scoutbook_event_count",
}
BOOL_FIELDS = {
    "unit_found", "band_visible", "google_visible", "scoutbook_visible",
    "target_dates_match", "reference_matches_current_catalog",
    "legacy_mapping_for_reference", "visible_event_direct_match",
    "visible_event_legacy_match", "visible_scoutbook_match",
    "unfiltered_scoutbook_legacy_match", "stored_scoutbook_alias_match",
}
KINDS = {"not_unique", "none", "band", "scoutbook", "google", "band_url", "legacy_date_title", "other"}


def emit_safe(label, raw, schema=False):
    try:
        data = json.loads(raw)
        expected = SCHEMA_FIELDS if schema else COUNT_FIELDS | BOOL_FIELDS | {"reference_kind"}
        if not isinstance(data, dict) or set(data) != expected:
            raise ValueError()
        for key, value in data.items():
            if key in (SCHEMA_FIELDS if schema else BOOL_FIELDS):
                valid = type(value) is bool
            elif key in COUNT_FIELDS:
                valid = type(value) is int and 0 <= value <= 2
            else:
                valid = value in KINDS
            if not valid:
                raise ValueError()
    except (ValueError, TypeError):
        fail("Diagnostic output was not in its approved non-record format.")
    print(label + ": " + json.dumps(data, sort_keys=True), flush=True)
    return data


def main():
    _, env = connection()
    schema = emit_safe("Schema", query(SCHEMA_SQL, env), schema=True)
    if not all(schema.values()):
        print("Linked-plan lookup prerequisites are incomplete.", flush=True)
        return
    emit_safe("Association", query(ASSOCIATION_SQL, env))
    print("Completed read-only inspection; no records or permissions changed.", flush=True)


if __name__ == "__main__":
    main()
