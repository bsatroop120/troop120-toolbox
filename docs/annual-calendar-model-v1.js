"use strict";
// Pure annual calendar model; inputs are already authorized source snapshots.
const BasecampAnnualModel=(function annualCalendarModel(){
  const types=Object.freeze({
    meeting:{label:"Troop Meeting",color:"#92cddc"},noMeeting:{label:"No Meeting",color:"#f6b9b6"},
    holiday:{label:"Holiday",color:"#fabf8f"},school:{label:"School Event",color:"#fabf8f"},
    leadership:{label:"PLC / Committee",color:"#d99594"},council:{label:"Council Event",color:"#b2a1c7"},
    district:{label:"District Event",color:"#b2a1c7"},outing:{label:"Outing / Camping",color:"#c2d69b"},
    fundraising:{label:"Fundraising",color:"#f5e6ad"},other:{label:"Uncategorized",color:"#e3e7eb"}
  });
  const protectedTypes=Object.freeze(["meeting","noMeeting","other"]);
  // Holiday is a source-controlled display color, not an editable event type.
  const holidayStyle=Object.freeze({label:"US Holidays",color:types.holiday.color});
  const filterDefaults=new Set(["school","leadership","council","district","other"]);
  const validTypeKey=k=>typeof k==="string"&&(Object.hasOwn(types,k)||/^custom_[0-9a-f]{32}$/.test(k));
  function defaultCatalog(){return {version:0,types:Object.entries(types).filter(([key])=>key!=="holiday").map(([key,t])=>({key,label:t.label,color:t.color,filter:filterDefaults.has(key)}))};}
  function parseCatalog(data){
    if(!data||!Number.isInteger(data.version)||data.version<0||!Array.isArray(data.types)||data.types.length<3||data.types.length>30)throw Error("Invalid event type catalog");
    const keys=new Set(),names=new Set(),rows=[];
    for(const t of data.types){
      if(!t||!validTypeKey(t.key)||keys.has(t.key)||typeof t.label!=="string"||t.label!==t.label.trim()||!t.label||Array.from(t.label).length>60||/[\u0000-\u001f\u007f-\u009f]/.test(t.label)||names.has(t.label.toLowerCase())||typeof t.color!=="string"||!/^#[0-9a-f]{6}$/i.test(t.color)||typeof t.filter!=="boolean")throw Error("Invalid event type");
      keys.add(t.key);names.add(t.label.toLowerCase());rows.push({key:t.key,label:t.label,color:t.color.toLowerCase(),filter:t.filter});
    }
    if(!protectedTypes.every(k=>keys.has(k)))throw Error("Missing required event type");
    // Accept existing stored catalogs without requiring a destructive database migration.
    return {version:data.version,types:rows.filter(t=>t.key!=="holiday")};
  }
  const catalogMap=catalog=>Object.fromEntries(catalog.types.filter(t=>t.key!=="holiday").map(t=>[t.key,t]));
  async function readCatalog(client,unit,actor){
    try{const r=await client.rpc("get_toolbox_annual_event_type_catalog",{p_unit_id:unit,p_expected_actor:actor});return r.error?null:parseCatalog(r.data);}catch{return null;}
  }
  function textColor(color){
    const parts=color.slice(1).match(/../g).map(s=>parseInt(s,16)/255).map(c=>c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4));
    return parts[0]*.2126+parts[1]*.7152+parts[2]*.0722>.179?"#000000":"#ffffff";
  }
  const zone="America/New_York",fmt=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});
  const day=ms=>{const p=Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;};
  const dayNumber=s=>Number(s.slice(8,10));
  const dateKey=(y,m,d=1)=>new Date(Date.UTC(y,m,d)).toISOString().slice(0,10);
  const nextDay=d=>new Date(Date.parse(d+"T00:00:00Z")+86400000).toISOString().slice(0,10);
  const clean=s=>String(s??"").trim().replace(/\s+/g," ").toLowerCase();
  const currentYear=(now=Date.now())=>{const d=day(now);return +d.slice(0,4)-(+d.slice(5,7)<8?1:0);};
  const holidaySource="us-holidays";
  const holidayFeedName=name=>["usholiday","usholidays","usfederalholidays","unitedstatesholidays","unitedstatesfederalholidays","holidaysinunitedstates"].includes(String(name).toLowerCase().replace(/[^a-z]/g,""));
  const weekday=(y,m,d)=>new Date(Date.UTC(y,m,d)).getUTCDay();
  const nthWeekday=(y,m,d,n)=>1+(d-weekday(y,m,1)+7)%7+7*(n-1);
  const lastMonday=(y,m)=>31-(weekday(y,m,31)+6)%7;

  function federalHolidays(year){
    const rows=[];
    function add(id,title,month,date,observed=false){
      function row(day,title,suffix){
        const key=dateKey(year,month,day),at=key+"T12:00:00Z";
        rows.push({title,source:holidaySource,event_key:holidaySource+":"+year+":"+id+suffix,
          event_type:"holiday",all_day:true,starts_at:at,ends_at:at});
      }
      row(date,title,"");
      if(observed){
        const weekdayIndex=weekday(year,month,date);
        if(weekdayIndex===0||weekdayIndex===6)row(date+(weekdayIndex===0?1:-1),title+" (observed)",":observed");
      }
    }
    add("new-year","New Year's Day",0,1,true);
    if(year>=1986)add("mlk","Birthday of Martin Luther King, Jr.",0,nthWeekday(year,0,1,3));
    add("washington","Washington's Birthday",1,year>=1971?nthWeekday(year,1,1,3):22,year<1971);
    add("memorial","Memorial Day",4,year>=1971?lastMonday(year,4):30,year<1971);
    if(year>=2021)add("juneteenth","Juneteenth National Independence Day",5,19,true);
    add("independence","Independence Day",6,4,true);
    add("labor","Labor Day",8,nthWeekday(year,8,1,1));
    if(year>=1937)add("columbus","Columbus Day",9,year>=1971?nthWeekday(year,9,1,2):12,year<1971);
    if(year>=1938){
      const october=year>=1971&&year<=1977;
      add("veterans",year<1954?"Armistice Day":"Veterans Day",october?9:10,october?nthWeekday(year,9,1,4):11,!october);
    }
    const thanksgiving=year>=1942?nthWeekday(year,10,4,4):30-(weekday(year,10,30)+3)%7-(year>=1939?7:0);
    add("thanksgiving","Thanksgiving Day",10,thanksgiving);
    add("christmas","Christmas Day",11,25,true);
    return rows;
  }

  function holidayLabel(title){
    const text=String(title).toLowerCase().replace(/\b(?:observed|substitute day)\b/g,"").replace(/[^a-z]/g,"");
    const aliases={newyearsday:"newyearsday",newyear:"newyearsday",
      martinlutherkingjrday:"birthdayofmartinlutherkingjr",martinlutherkingday:"birthdayofmartinlutherkingjr",
      presidentsday:"washingtonsbirthday",presidentday:"washingtonsbirthday",
      juneteenth:"juneteenthnationalindependenceday",thanksgiving:"thanksgivingday",christmas:"christmasday",
      fourthofjuly:"independenceday"};
    return aliases[text]||text;
  }
  const categoryMap={
    "troop meeting":"meeting","troop meetings":"meeting","no meeting":"noMeeting","no troop meeting":"noMeeting",
    "holiday":"holiday","holidays":"holiday","school":"school","school event":"school",
    "plc":"leadership","plc meeting":"leadership","committee meeting":"leadership",
    "council event":"council","council":"council","district event":"district","district":"district",
    "outing":"outing","outings":"outing","camping":"outing","campout":"outing","camping trip":"outing",
    "troop event":"outing","troop activity":"outing","court of honor":"outing","service project":"outing",
    "outings / events":"outing","outing / camping":"outing","leader training":"leadership","adult training":"leadership",
    "plc / committee":"leadership","school activity":"school","fundraising":"fundraising","fundraiser":"fundraising"
  };
  const isCancellationTitle=e=>/^(no (?:troop )?meetings?\b|(?:troop )?meetings?\s*[-:–—]?\s*cancel(?:l)?ed\b)/i.test(String(e.title).trim());
  const isSupplementalSource=s=>typeof s==="string"&&/^supplemental:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
  function canManageEventType(e,coverage){
    return !!e&&coverage?.[e.source]?.can_manage_types===true&&(e.source==="scoutbook"||e.source==="google"||isSupplementalSource(e.source))&&typeof e.event_key==="string"&&e.event_key.startsWith(e.source+":")&&/^[a-f0-9]{64}$/.test(e.event_key.slice(e.source.length+1));
  }
  function canRemoveArchivedEvent(e,coverage){
    return e?.archived===true&&(e.source==="scoutbook"||e.source==="google"||isSupplementalSource(e.source))&&canManageEventType(e,coverage);
  }
  // Conservative title rules for feeds that omit or use unknown categories.
  // These are display suggestions, never written back to the provider.
  // Avoid treating an ordinary activity as a council/district event unless
  // the title actually identifies that organization. Keep ceremony and
  // special-event titles in the agenda rather than grouping them as meetings.
  function inferTitleType(title){
    const t=clean(title);
    if(/^troop meetings?$/.test(t))return "meeting";
    if(/\b(?:fundrais(?:er|ing)|fund rais(?:er|ing)|popcorn sale|pancake (?:breakfast|sale))\b/.test(t))return "fundraising";
    if(/\b(?:district (?:event|camporee|roundtable|training|banquet|dinner|meeting)|district-wide)\b/.test(t))return "district";
    if(/\b(?:council (?:event|camporee|training|banquet|dinner|meeting)|council-wide)\b/.test(t))return "council";
    if(/\b(?:plc|patrol leaders['’]? council|committee meeting|leader training|adult training|university of scouting|scoutmaster meeting)\b/.test(t))return "leadership";
    if(/\b(?:court of honor|campout|camp out|camping|camporee|summer camp|winter camp|overnight|backpacking|hike|hiking|outing|service project|first aid (?:with|training|class|course))\b/.test(t)||/^(?:troop )?(?:christmas|holiday|halloween|end-of-year) party\b/.test(t))return "outing";
    if(/\b(?:school (?:event|break|holiday|closed|closure|starts|ends)|teacher workday|first day of school|last day of school|spring break|fall break|winter break)\b/.test(t))return "school";
    if(/^(?:new year(?:['’]s)?(?: day| eve)?|martin luther king(?: jr\.?)? day|memorial day|independence day|labor day|veterans day|thanksgiving(?: day)?|christmas(?: day| eve)?|easter(?: sunday)?|juneteenth|holiday)$/.test(t))return "holiday";
    return "other";
  }
  function classifyRaw(e,definitions){
    // Cancellation titles take priority over the generic Scoutbook meeting type.
    if(isCancellationTitle(e))return "noMeeting";
    if(validTypeKey(e.override_type))return e.override_type;
    const categories=[e.event_type,...(Array.isArray(e.categories)?e.categories:[e.categories])].filter(Boolean);
    for(const c of categories){
      const key=clean(c);
      if(Object.hasOwn(categoryMap,key))return categoryMap[key];
      if(typeof c==="string"&&(Object.hasOwn(types,c)||Object.hasOwn(definitions,c))&&c!=="other"&&c!=="meeting")return c;
    }
    // Exact regular meeting titles retain the existing grouping behavior.
    if(/^troop meetings?$/.test(clean(e.title)))return "meeting";
    // A deliberately selected supplemental default takes priority over title
    // guesses (e.g. a school calendar's untagged fundraiser).
    if(isSupplementalSource(e.source)&&validTypeKey(e.default_type)&&e.default_type!=="other")return e.default_type;
    return inferTitleType(e.title);
  }
  function classify(e,definitions=types){if(e.source===holidaySource)return "holiday";const key=classifyRaw(e,definitions);return key!=="holiday"&&Object.hasOwn(definitions,key)?key:"other";}
  // Annual summaries omit address/map fields. Rejoin only the same authorized
  // Scoutbook snapshot and exact stable event key; never guess by event title.
  function withScoutbookLocations(annual,upcoming){
    const time=Date.parse(annual?.refreshed_at);
    if(!Array.isArray(annual?.events)||upcoming?.enabled!==true||!Array.isArray(upcoming.events)||!Number.isFinite(time)||time!==Date.parse(upcoming.refreshed_at))return annual;
    const byKey=new Map();
    for(const e of upcoming.events){
      if(e?.source!=="scoutbook"||!/^scoutbook:[a-f0-9]{64}$/.test(e.event_key||""))continue;
      byKey.set(e.event_key,byKey.has(e.event_key)?null:e);
    }
    return {...annual,events:annual.events.map(e=>{
      if(e?.source!=="scoutbook"||e.archived===true)return e;
      const live=byKey.get(e.event_key);
      if(!live||!Number.isFinite(Date.parse(e.starts_at))||!Number.isFinite(Date.parse(e.ends_at))||Date.parse(e.starts_at)!==Date.parse(live.starts_at)||Date.parse(e.ends_at)!==Date.parse(live.ends_at)||!!e.all_day!==!!live.all_day)return e;
      const extra={};
      for(const key of ["location","location_url"])if(typeof live[key]==="string"&&live[key].trim())extra[key]=live[key];
      return {...e,...extra};
    })};
  }
  function normalize(events,sourceVisibility={},typeVisibility={},definitions=types,holidayFeed=null){
    const priorities={scoutbook:0,band:1,google:2,[holidaySource]:3},rows=[];
    const priority=s=>Object.hasOwn(priorities,s)?priorities[s]:3;
    const scope=s=>isSupplementalSource(s)||s===holidaySource?s:"legacy";
    for(const e of Array.isArray(events)?events:[]){
      if(!e||typeof e.title!=="string"||!e.title.trim()||(!Object.hasOwn(priorities,e.source)&&!isSupplementalSource(e.source))||sourceVisibility[e.source]!==true)continue;
      const s=Date.parse(e.starts_at),end=Date.parse(e.ends_at);
      if(!Number.isFinite(s)||!Number.isFinite(end)||end<s)continue;
      const type=e.source===holidayFeed?"holiday":classify(e,definitions),startDay=day(s),endDay=day(end>s?end-1:s);
      rows.push({...e,type,startDay,endDay,_s:s,_end:end});
    }
    rows.sort((a,b)=>priority(a.source)-priority(b.source)||a._s-b._s||a.title.localeCompare(b.title));
    // Deduplicate legacy sources only. A supplemental calendar must never hide
    // a troop event or a separate private/shared calendar with the same title.
    const firstSource=new Map(),deduped=[];
    for(const e of rows){
      const sig=JSON.stringify([scope(e.source),clean(e.title),e._s,e._end,!!e.all_day]);
      if(firstSource.has(sig)&&firstSource.get(sig)!==e.source)continue;
      firstSource.set(sig,e.source);deduped.push(e);
    }
    // A visible cancellation suppresses a routine meeting on that date even if
    // the user subsequently filters the cancellation out of the display.
    const cancelled=new Set(deduped.filter(e=>e.type==="noMeeting").map(e=>scope(e.source)+":"+e.startDay));
    return deduped.filter(e=>!(e.type==="meeting"&&cancelled.has(scope(e.source)+":"+e.startDay))&&(e.type==="holiday"||typeVisibility[e.type]!==false))
      .sort((a,b)=>a._s-b._s||a.title.localeCompare(b.title));
  }
  function buildYear(year,events,sourceVisibility,typeVisibility={},definitions=types,holidayFeed=null){
    if(!Number.isInteger(year)||year<1900||year>2199)throw Error("Invalid scouting year");
    const showHolidays=sourceVisibility[holidayFeed||holidaySource]===true;
    const holidays=showHolidays?[...federalHolidays(year),...federalHolidays(year+1)]:[];
    const holidayKeys=new Set(holidays.map(e=>e.starts_at.slice(0,10)+":"+holidayLabel(e.title)));
    const imported=(Array.isArray(events)?events:[]).filter(e=>{
      if(!holidayFeed||!showHolidays||e?.source!==holidayFeed||!e.all_day)return true;
      const start=Date.parse(e.starts_at);
      return !Number.isFinite(start)||!holidayKeys.has(day(start)+":"+holidayLabel(e.title));
    });
    const rows=normalize([...imported,...holidays],{...sourceVisibility,[holidaySource]:showHolidays},typeVisibility,definitions,holidayFeed),months=[];
    for(let i=0;i<12;i++){
      const first=dateKey(year,7+i),next=dateKey(year,8+i),last=dateKey(year,8+i,0);
      const offset=new Date(first+"T00:00:00Z").getUTCDay(),length=dayNumber(last);
      const days=Array.from({length:42},(_,n)=>n>=offset&&n<offset+length?{number:n-offset+1,key:dateKey(+first.slice(0,4),+first.slice(5,7)-1,n-offset+1),types:[]}:null);
      const meetings=new Set(),meetingEvents=[],agenda=[];
      for(const e of rows){
        if(e.endDay<first||e.startDay>=next)continue;
        const from=e.startDay<first?first:e.startDay,to=e.endDay>last?last:e.endDay;
        for(let d=from;d<=to;d=nextDay(d)){const cell=days[offset+dayNumber(d)-1];if(cell&&!cell.types.includes(e.type))cell.types.push(e.type);}
        if(e.type==="meeting"&&!isSupplementalSource(e.source)&&e.startDay===e.endDay){meetings.add(dayNumber(from));meetingEvents.push({...e,date:dayNumber(from)});continue;}
        const dates=from===to?String(dayNumber(from)):`${dayNumber(from)}–${dayNumber(to)}`;
        agenda.push({...e,dates,continuesBefore:e.startDay<first,continuesAfter:e.endDay>last});
      }
      months.push({key:first.slice(0,7),heading:new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"long",year:"numeric"}).format(new Date(first+"T00:00:00Z")),days,meetings:[...meetings].sort((a,b)=>a-b),meetingEvents,agenda});
    }
    return months;
  }
  // Keep each printed pair compact. Extra entries continue in the same
  // column on subsequent blocks rather than truncating a crowded month.
  function printMonthPairs(months,printing=false){
    function blocks(m){
      if(!printing)return [m];
      const chunks=[[]];let weight=0;
      for(const e of m.agenda){
        // Portrait agenda columns are narrower; budget for extra wrapping.
        const lines=Math.max(1,Math.ceil((e.title.length+20)/24));
        if(chunks.at(-1).length&&(weight+lines>24||chunks.at(-1).length>=10)){chunks.push([]);weight=0;}
        chunks.at(-1).push(e);weight+=lines;
      }
      return chunks.map((agenda,i)=>({...m,agenda,continuation:i>0,meetings:i?[]:m.meetings,meetingEvents:i?[]:m.meetingEvents}));
    }
    const result=[];
    for(let i=0;i<6;i++){
      const a=blocks(months[i]),b=blocks(months[i+6]);
      for(let j=0;j<Math.max(a.length,b.length);j++)result.push([a[j]||null,b[j]||null]);
    }
    return result;
  }
  return {types,holidayStyle,protectedTypes,validTypeKey,defaultCatalog,parseCatalog,catalogMap,readCatalog,textColor,currentYear,classify,isCancellationTitle,isSupplementalSource,canManageEventType,canRemoveArchivedEvent,withScoutbookLocations,normalize,buildYear,printMonthPairs,holidaySource,holidayFeedName,federalHolidays};
})();
if(typeof module!=="undefined"&&module.exports)module.exports=BasecampAnnualModel;
if(typeof window!=="undefined")window.BasecampAnnualModel=BasecampAnnualModel;
