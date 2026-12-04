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
  const zone="America/New_York",fmt=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});
  const day=ms=>{const p=Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;};
  const dayNumber=s=>Number(s.slice(8,10));
  const dateKey=(y,m,d=1)=>new Date(Date.UTC(y,m,d)).toISOString().slice(0,10);
  const nextDay=d=>new Date(Date.parse(d+"T00:00:00Z")+86400000).toISOString().slice(0,10);
  const clean=s=>String(s??"").trim().replace(/\s+/g," ").toLowerCase();
  const currentYear=(now=Date.now())=>{const d=day(now);return +d.slice(0,4)-(+d.slice(5,7)<8?1:0);};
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
  function classify(e){
    // Cancellation titles take priority over the generic Scoutbook meeting type.
    if(isCancellationTitle(e))return "noMeeting";
    if(Object.hasOwn(types,e.override_type))return e.override_type;
    const categories=[e.event_type,...(Array.isArray(e.categories)?e.categories:[e.categories])].filter(Boolean);
    for(const c of categories){
      const key=clean(c);
      if(Object.hasOwn(categoryMap,key))return categoryMap[key];
      if(typeof c==="string"&&Object.hasOwn(types,c)&&c!=="other"&&c!=="meeting")return c;
    }
    // Exact regular meeting titles retain the existing grouping behavior.
    if(/^troop meetings?$/.test(clean(e.title)))return "meeting";
    // A deliberately selected supplemental default takes priority over title
    // guesses (e.g. a school calendar's untagged fundraiser).
    if(isSupplementalSource(e.source)&&Object.hasOwn(types,e.default_type)&&e.default_type!=="other")return e.default_type;
    return inferTitleType(e.title);
  }
  function normalize(events,sourceVisibility={},typeVisibility={}){
    const priorities={scoutbook:0,band:1,google:2},rows=[];
    const priority=s=>Object.hasOwn(priorities,s)?priorities[s]:3;
    const scope=s=>isSupplementalSource(s)?s:"legacy";
    for(const e of Array.isArray(events)?events:[]){
      if(!e||typeof e.title!=="string"||!e.title.trim()||(!Object.hasOwn(priorities,e.source)&&!isSupplementalSource(e.source))||sourceVisibility[e.source]!==true)continue;
      const s=Date.parse(e.starts_at),end=Date.parse(e.ends_at);
      if(!Number.isFinite(s)||!Number.isFinite(end)||end<s)continue;
      const type=classify(e),startDay=day(s),endDay=day(end>s?end-1:s);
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
    return deduped.filter(e=>!(e.type==="meeting"&&cancelled.has(scope(e.source)+":"+e.startDay))&&typeVisibility[e.type]!==false)
      .sort((a,b)=>a._s-b._s||a.title.localeCompare(b.title));
  }
  function buildYear(year,events,sourceVisibility,typeVisibility={}){
    if(!Number.isInteger(year)||year<1900||year>2199)throw Error("Invalid scouting year");
    const rows=normalize(events,sourceVisibility,typeVisibility),months=[];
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
  return {types,currentYear,classify,isCancellationTitle,isSupplementalSource,canManageEventType,canRemoveArchivedEvent,normalize,buildYear,printMonthPairs};
})();
if(typeof module!=="undefined"&&module.exports)module.exports=BasecampAnnualModel;
if(typeof window!=="undefined")window.BasecampAnnualModel=BasecampAnnualModel;
