-- 072: Support the native Scouts BSA Individual Advancement Record (BIAR)
-- export as well as ordinary rectangular advancement CSV files.
-- BIAR has a generated-date line, title, repeated Scout metadata sections,
-- and three-column advancement rows. Preserve the original CSV verbatim.
create or replace function toolbox_private.validate_scoutbook_csv(p_csv text)
returns integer[] language plpgsql immutable security definer set search_path='' as $$
declare
 b bytea; n integer; i integer:=0; c integer; state integer:=0;
 field_start integer; field_value text; f1 text:=''; f3 text:=''; f5 text:=''; f7 text:='';
 fields integer:=1; cols integer:=0; records integer:=0; seen boolean:=false;
 biar boolean:=false; stage integer:=0; section_rows integer:=0; data_rows integer:=0;
begin
 if p_csv is null or octet_length(p_csv)<1 then raise exception 'Select a CSV file';end if;
 if octet_length(p_csv)>2097152 then raise exception 'CSV exceeds the 2 MB limit';end if;
 -- One synthetic newline simplifies processing the final record; no stored
 -- content is modified. A quoted field still open at EOF is rejected.
 b:=convert_to(p_csv,'UTF8')||decode('0a','hex');n:=length(b);
 if n>=4 and get_byte(b,0)=239 and get_byte(b,1)=187 and get_byte(b,2)=191 then i:=3;end if;
 field_start:=i;
 while i<n loop
  c:=get_byte(b,i);
  if (c<32 and c not in (9,10,13)) or c=127 then raise exception 'CSV contains invalid characters or quotes';end if;
  if state=2 then
   if c=34 then state:=3;end if;
  elsif state=3 and c=34 then
   state:=2;
  elsif c in (44,10,13) then
   -- Only the structural labels are needed. Never interpret report values.
   if (records=0 or biar) and fields in (1,3,5,7) then
    field_value:=convert_from(substring(b from field_start+1 for i-field_start),'UTF8');
    if left(field_value,1)='"' then
     field_value:=replace(substring(field_value from 2 for greatest(char_length(field_value)-2,0)),'""','"');
    end if;
    case fields
     when 1 then f1:=field_value;
     when 3 then f3:=field_value;
     when 5 then f5:=field_value;
     when 7 then f7:=field_value;
    end case;
   end if;
   if c=44 then
    fields:=fields+1;seen:=true;state:=0;
    if fields>512 then raise exception 'CSV has too many columns';end if;
   else
    if seen then
     if records=0 then
      if fields=1 and f1 like 'Generated:%' then
       biar:=true;stage:=1;cols:=3;
      else
       if fields<2 then raise exception 'CSV must contain a header with at least two columns';end if;
       cols:=fields;
      end if;
     elsif biar then
      if stage=1 then
       if fields<>1 or f1<>'Scouts BSA Individual Advancement Record' then raise exception 'Invalid Scoutbook individual advancement report structure';end if;
       stage:=2;
      elsif stage=2 or (stage=5 and fields=1) then
       if fields<>1 or btrim(f1)='' or (stage=5 and section_rows=0) then raise exception 'Invalid Scoutbook individual advancement report structure';end if;
       stage:=3;section_rows:=0;
      elsif stage=3 then
       if fields not in (6,7) or f1<>'Birthdate:' or f3<>'Date Joined Scouts BSA:' or f5<>'Current rank (highest rank earned):' or (fields=7 and f7<>'') then
        raise exception 'Invalid Scoutbook individual advancement report structure';
       end if;
       stage:=4;
      elsif stage=4 then
       if fields not in (4,5) or f1<>'BSA ID:' or f3<>'Current leadership position' or (fields=5 and f5<>'') then
        raise exception 'Invalid Scoutbook individual advancement report structure';
       end if;
       stage:=5;
      elsif stage=5 then
       if fields<>3 then raise exception 'Invalid Scoutbook individual advancement report structure';end if;
       section_rows:=section_rows+1;data_rows:=data_rows+1;
      else raise exception 'Invalid Scoutbook individual advancement report structure';
      end if;
     elsif fields<>cols then
      raise exception 'CSV rows must contain the same number of columns';
     end if;
     records:=records+1;
    end if;
    fields:=1;seen:=false;state:=0;f1:='';f3:='';f5:='';f7:='';
    if c=13 and i+1<n then
     if get_byte(b,i+1)=10 then i:=i+1;end if;
    end if;
   end if;
   field_start:=i+1;
  elsif c=34 then
   if state<>0 then raise exception 'CSV contains invalid characters or quotes';end if;
   state:=2;seen:=true;
  else
   if state=3 then raise exception 'CSV contains invalid characters or quotes';end if;
   state:=1;seen:=true;
  end if;
  i:=i+1;
 end loop;
 if state=2 then raise exception 'CSV contains invalid characters or quotes';end if;
 if biar then
  if stage<>5 or section_rows=0 then raise exception 'Invalid Scoutbook individual advancement report structure';end if;
  return array[data_rows,3];
 end if;
 if records=0 then raise exception 'CSV must contain a header with at least two columns';end if;
 return array[records-1,cols];
end;
$$;
