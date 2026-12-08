"use strict";
const assert=require("node:assert/strict");
const test=require("node:test");
const model=require("../docs/annual-calendar-model-v1.js");
function testAnnual(model,assert){
  const all={scoutbook:true,google:true,band:true};
  const row=(title,s,e=s,source="scoutbook",extra={})=>({title,starts_at:s,ends_at:e,source,...extra});
  const events=[
    row("Troop Meeting","2026-08-04T23:00:00Z"),
    row("Troop Meeting","2026-08-11T23:00:00Z"),
    row("No Meeting","2026-08-11T04:00:00Z","2026-08-12T04:00:00Z","scoutbook",{all_day:true,event_type:"Troop Meeting"}),
    row("Trip","2026-08-29T04:00:00Z","2026-09-02T04:00:00Z","scoutbook",{all_day:true,categories:["Outing"]}),
    row("Trip","2026-08-29T04:00:00Z","2026-09-02T04:00:00Z","band",{all_day:true}),
    row("Council Day","2026-08-29T12:00:00Z","2026-08-29T15:00:00Z","google",{event_type:"Council Event"}),
    row("Late event","2026-09-01T02:00:00Z"),
    row("Early event","2026-08-06T15:00:00Z"),
    row("Future","2027-08-05T14:00:00Z")
  ];
  const m=model.buildYear(2026,events,all);
  assert(m.length===12&&m[0].key==="2026-08"&&m[11].key==="2027-07","August–July");
  assert(JSON.stringify(m[0].meetings)==="[4]","cancelled meeting excluded");
  assert(m[0].agenda.map(e=>e.title).join("|")==="Early event|No Meeting|Trip|Council Day|Late event","chronology and dedup");
  assert(m[0].agenda.find(e=>e.title==="No Meeting").type==="noMeeting","meeting tag exception");
  assert(m[0].agenda.find(e=>e.title==="Trip").dates==="29–31"&&m[1].agenda[0].dates==="1","cross-month exclusive end");
  assert(m[0].days.find(d=>d?.number===29).types.length===2,"overlapping colors");
  assert(m[0].agenda.at(-1).dates==="31","Eastern time near midnight");
  assert(model.buildYear(2026,events,{...all,google:false})[0].agenda.every(e=>e.source!=="google"),"source filter");
  assert(model.buildYear(2026,events,all,{noMeeting:false})[0].meetings.join(",")==="4","cancellation before filters");
  assert(model.buildYear(2027,events,all)[0].agenda[0].title==="Future","year filter");
  assert(model.currentYear(Date.parse("2027-08-01T02:00:00Z"))===2026,"Eastern year rollover");
  assert(model.currentYear(Date.parse("2027-08-01T05:00:00Z"))===2027,"next scouting year");
  assert(model.normalize([row("Same","2026-08-03T14:00:00Z"),row("Same","2026-08-03T14:00:00Z")],all).length===2,"no same-source collapsing");
  assert(model.classify(row("Other event","2026-08-01",{},{},{override_type:"outing"}))==="outing","explicit override");
}
test("annual calendar dates, cancellation, filters and deduplication",()=>testAnnual(model,assert.ok));

test("Federal holidays honor year boundaries, dates of adoption, and the existing source filter",()=>{
 const source=model.holidaySource,supplemental="supplemental:11111111-1111-4111-8111-111111111111";
 const agenda=(months)=>months.flatMap(m=>m.agenda);
 const holidays=agenda(model.buildYear(2021,[],{[source]:true}));
 assert.equal(holidays.find(e=>e.title==="New Year's Day (observed)").startDay,"2021-12-31");
 assert.equal(holidays.find(e=>e.title==="New Year's Day").startDay,"2022-01-01");
 assert.equal(holidays.find(e=>e.title==="Juneteenth National Independence Day (observed)").startDay,"2022-06-20");
 assert.ok(!model.federalHolidays(2020).some(e=>e.title.includes("Juneteenth")));
 assert.ok(!model.federalHolidays(1985).some(e=>e.title.includes("Luther King")));
 assert.equal(model.federalHolidays(2027).find(e=>e.title==="Independence Day (observed)").starts_at.slice(0,10),"2027-07-05");
 assert.equal(agenda(model.buildYear(2021,[],{[source]:false})).length,0);
 assert.equal(agenda(model.buildYear(2021,[],{[source]:true},{holiday:false,other:false})).length,holidays.length,"old event-type flags cannot hide the holiday source");
 const duplicate={source:supplemental,title:"Presidents' Day",starts_at:"2022-02-21T05:00:00Z",ends_at:"2022-02-22T05:00:00Z",all_day:true};
 const separate={...duplicate,source:"scoutbook",title:"Scout outing"};
 const mixed=agenda(model.buildYear(2021,[duplicate,separate],{[supplemental]:true,scoutbook:true},{},model.types,supplemental));
 assert.equal(mixed.filter(e=>e.startDay==="2022-02-21").length,2);
 assert.ok(mixed.some(e=>e.source===source&&e.title==="Washington's Birthday"));
 assert.ok(mixed.some(e=>e.source==="scoutbook"&&e.title==="Scout outing"));
 assert.equal(agenda(model.buildYear(2021,[duplicate,separate],{[supplemental]:false,scoutbook:true},{},model.types,supplemental)).length,1);
});

test("ICS category defaults and overrides preserve cancellation behavior",()=>{
 assert.equal(model.classify({title:"Training session",categories:["PLC"]}),"leadership");
 assert.equal(model.classify({title:"Tuesday assembly",categories:["Troop Meeting"]}),"meeting");
 assert.equal(model.classify({title:"No Meeting",categories:["Troop Meeting"],override_type:"meeting"}),"noMeeting");
 assert.equal(model.classify({title:"Service trip",categories:["Outing"],override_type:"fundraising"}),"fundraising");
 assert.equal(model.classify({title:"Other",categories:["Unknown provider type"]}),"other");
});

test("grouped meetings retain occurrence identity for individual editing",()=>{
 const base={title:"Troop Meeting",source:"scoutbook",starts_at:"2026-08-04T23:00:00Z",ends_at:"2026-08-05T00:00:00Z",categories:["Troop Meeting"]};
 const a={...base,event_key:"scoutbook:"+"a".repeat(64)},b={...base,event_key:"scoutbook:"+"b".repeat(64)};
 const month=model.buildYear(2026,[a,b],{scoutbook:true})[0];
 assert.deepEqual(month.meetings,[4]);assert.deepEqual(month.meetingEvents.map(e=>e.event_key),[a.event_key,b.event_key]);
 const changed=model.buildYear(2026,[{...a,override_type:"outing"},b],{scoutbook:true})[0];
 assert.deepEqual(changed.meetings,[4]);assert.equal(changed.agenda[0].event_key,a.event_key);assert.equal(changed.agenda[0].type,"outing");
 assert.equal(model.classify({...a,override_type:null}),"meeting");
 assert.equal(model.isCancellationTitle({title:"No Troop Meeting - holiday"}),true);
 assert.equal(model.isCancellationTitle({title:"Troop Meeting"}),false);
});

test("supplemental calendars are independently filtered and never suppress legacy or other sources",()=>{
 const a="supplemental:11111111-1111-4111-8111-111111111111",b="supplemental:22222222-2222-4222-8222-222222222222";
 const sources={scoutbook:true,[a]:true,[b]:true};
 const base={title:"Troop Meeting",starts_at:"2026-08-04T23:00:00Z",ends_at:"2026-08-05T00:00:00Z",source:"scoutbook"};
 const duplicate={...base,source:b,default_type:"meeting"};
 const cancellation={...base,title:"No Meeting",source:a};
 const school={...base,title:"First day of school",source:a,default_type:"school"};
 const privateTrip={...base,title:"Planning trip",source:b,default_type:"other",categories:["Outing"]};
 const events=[base,duplicate,cancellation,school,privateTrip];
 assert.equal(model.classify(school),"school");assert.equal(model.classify(privateTrip),"outing");
 assert.deepEqual(model.buildYear(2026,events,sources)[0].meetings,[4]);
 assert.equal(model.buildYear(2026,events,sources)[0].agenda.length,4);
 assert.equal(model.buildYear(2026,events,{...sources,[a]:false})[0].agenda.length,2);
 assert.equal(model.buildYear(2026,events,{scoutbook:true})[0].agenda.length,0);
 assert.equal(model.normalize([{...school,source:"supplemental:bogus"}],{"supplemental:bogus":true}).length,0);
});

test("supplemental event overrides use the full source-scoped key and permission",()=>{
 const source="supplemental:11111111-1111-4111-8111-111111111111",other="supplemental:22222222-2222-4222-8222-222222222222";
 const event={source,event_key:source+":"+"a".repeat(64),title:"School holiday",default_type:"school",starts_at:"2026-08-05T04:00:00Z",ends_at:"2026-08-06T04:00:00Z",all_day:true,archived:true};
 assert.equal(model.canManageEventType(event,{[source]:{can_manage_types:true}}),true);
 assert.equal(model.canManageEventType(event,{[source]:{can_manage_types:false}}),false);
 assert.equal(model.canManageEventType({...event,event_key:other+":"+"a".repeat(64)},{[source]:{can_manage_types:true}}),false);
 assert.equal(model.canManageEventType({...event,event_key:source+":bad"},{[source]:{can_manage_types:true}}),false);
 assert.equal(model.canManageEventType({source:"band",event_key:"band:"+"a".repeat(64)},{band:{can_manage_types:true}}),false);
 assert.equal(model.classify(event),"school");
 const override={...event,override_type:"holiday"};
 assert.equal(model.buildYear(2026,[override],{[source]:true})[0].agenda[0].type,"other","legacy retired type remains as an event");
 assert.equal(model.classify({...override,starts_at:"2027-08-05T04:00:00Z"}),"other");
 assert.equal(model.classify({...override,override_type:null}),"school");
 assert.equal(model.classify({...override,title:"No Meeting",override_type:"meeting"}),"noMeeting");
});

test("reference colors and paired print layout preserve every dense agenda entry",()=>{
 assert.equal(model.types.meeting.color,"#92cddc");assert.equal(model.types.holiday.color,"#fabf8f");
 assert.equal(model.types.leadership.color,"#d99594");assert.equal(model.types.council.color,"#b2a1c7");assert.equal(model.types.outing.color,"#c2d69b");
 const data=Array.from({length:70},(_,i)=>({source:"scoutbook",title:"Fictional "+i+" "+"long title ".repeat(14),starts_at:"2026-08-05T14:00:00Z",ends_at:"2026-08-05T15:00:00Z"}));
 const months=model.buildYear(2026,data,{scoutbook:true});
 const screen=model.printMonthPairs(months,false),print=model.printMonthPairs(months,true);
 assert.equal(screen.length,6);assert.equal(screen[0][0].key,"2026-08");assert.equal(screen[0][1].key,"2027-02");
 assert.ok(print.length>6);assert.equal(print.flat().filter(Boolean).flatMap(m=>m.agenda).length,70);
 assert.ok(print.some(([m])=>m?.continuation));assert.ok(print.flat().filter(Boolean).every(m=>m.agenda.length<=10));
 assert.deepEqual(print.flat().filter(m=>m?.key==="2026-08").flatMap(m=>m.agenda.map(e=>e.title)),months[0].agenda.map(e=>e.title));
});

test("archive removal control requires archived state and matching source management",()=>{
 const s="supplemental:11111111-1111-4111-8111-111111111111",e={source:s,event_key:s+":"+"a".repeat(64),archived:true};
 assert.equal(model.canRemoveArchivedEvent(e,{[s]:{can_manage_types:true}}),true);
 assert.equal(model.canRemoveArchivedEvent({...e,archived:false},{[s]:{can_manage_types:true}}),false);
 assert.equal(model.canRemoveArchivedEvent(e,{[s]:{can_manage_types:false}}),false);
 assert.equal(model.canRemoveArchivedEvent({source:"google",event_key:"google:"+"a".repeat(64),archived:true},{google:{can_manage_types:true}}),true);
 assert.equal(model.canRemoveArchivedEvent({source:"band",event_key:"band:"+"a".repeat(64),archived:true},{band:{can_manage_types:true}}),false);
 assert.equal(model.canRemoveArchivedEvent({source:"scoutbook",event_key:"scoutbook:"+"a".repeat(64),archived:true},{scoutbook:{can_manage_types:true}}),true);
});

test("untagged real-world calendar titles receive conservative category suggestions",()=>{
 const cases=[
  ["Troop Court of Honor","outing"],["Troop Christmas Party","outing"],["Museum Overnight Adventure","outing"],
  ["First Aid with Example EMS","outing"],["University of Scouting (Adult Training)","leadership"],
  ["District Camporee","district"],["Council Training","council"],["Troop Fundraiser","fundraising"],
  ["School closed","school"],["Christmas Day","other"],["Troop Meeting","meeting"],
  ["No Meeting - school holiday","noMeeting"],["Fictional unclassified activity","other"],["Meeting","other"]
 ];
 for(const [title,expected] of cases)assert.equal(model.classify({source:"scoutbook",title}),expected,title);
 assert.equal(model.classify({title:"Troop Christmas Party",categories:["Council Event"]}),"council");
 assert.equal(model.classify({title:"Museum Overnight Adventure",categories:["unrecognized"]}),"outing");
 assert.equal(model.classify({title:"Museum Overnight Adventure",categories:["Outing"],override_type:"fundraising"}),"fundraising");
 assert.equal(model.classify({title:"Museum Overnight Adventure",override_type:"other"}),"other");
 assert.equal(model.classify({title:"No Meeting",override_type:"outing"}),"noMeeting");
 assert.equal(model.classify({title:"Unknown",categories:["constructor"]}),"other");
 assert.equal(model.classify({title:"Unknown",categories:["__proto__"]}),"other");
 const s="supplemental:11111111-1111-4111-8111-111111111111";
 assert.equal(model.classify({source:s,title:"Christmas Day",default_type:"school"}),"school");
 assert.equal(model.classify({source:s,title:"Museum Overnight Adventure",default_type:"other"}),"outing");
 assert.equal(model.classify({source:s,title:"Troop Meeting",default_type:"school"}),"meeting");
});
test("untagged activities color all dates including multi-day and overlapping events",()=>{
 const base={source:"scoutbook",starts_at:"2026-12-18T15:00:00Z",ends_at:"2026-12-20T15:00:00Z"};
 const rows=[{...base,title:"Museum Overnight Adventure"},{...base,title:"Unidentified activity",starts_at:"2026-12-19T15:00:00Z",ends_at:"2026-12-19T16:00:00Z"}];
 const m=model.buildYear(2026,rows,{scoutbook:true})[4];
 for(const n of [18,19,20])assert.ok(m.days.find(d=>d?.number===n).types.includes("outing"));
 assert.deepEqual(m.days.find(d=>d?.number===19).types,["outing","other"]);
 assert.equal(m.agenda[0].type,"outing");assert.equal(m.agenda[1].type,"other");assert.notEqual(model.types.other.color,"#ffffff");
 assert.deepEqual(model.buildYear(2026,rows,{scoutbook:true},{outing:false})[4].days.find(d=>d?.number===19).types,["other"]);
});

test("Unit-defined types support stable custom IDs, colors, fallback and cancellation",()=>{
 const c=model.defaultCatalog(),key="custom_"+"a".repeat(32);c.version=1;c.types.push({key,label:"Community Service",color:"#123456",filter:true});
 const parsed=model.parseCatalog(c),defs=model.catalogMap(parsed);
 assert.equal(defs[key].label,"Community Service");assert.equal(model.textColor(defs[key].color),"#ffffff");
 assert.equal(model.classify({title:"Trip",override_type:key},defs),key);
 assert.equal(model.classify({title:"No Meeting",override_type:key},defs),"noMeeting");
 assert.equal(model.classify({title:"Trip",override_type:key},model.types),"other");
 const source="supplemental:11111111-1111-4111-8111-111111111111";
 assert.equal(model.classify({title:"Generic event",source,default_type:key},defs),key);
 const date="2026-08-05T15:00:00Z",e={title:"Test custom event",source:"scoutbook",override_type:key,starts_at:date,ends_at:date,all_day:false};
 assert.equal(model.buildYear(2026,[e],{scoutbook:true},{},defs)[0].agenda[0].type,key);
 assert.equal(model.buildYear(2026,[e],{scoutbook:true},{[key]:false},defs)[0].agenda.length,0);
 assert.throws(()=>model.parseCatalog({...c,types:c.types.map(t=>t.key===key?{...t,color:"red"}:t)}));
 assert.throws(()=>model.parseCatalog({...c,types:c.types.filter(t=>t.key!=="other")}));
 assert.throws(()=>model.parseCatalog({...c,types:[...c.types,c.types[0]]}));
});

 test("Holiday is absent from new and legacy catalogs, but source events retain their display style",()=>{
  const catalog=model.defaultCatalog();assert.ok(!catalog.types.some(t=>t.key==="holiday"));
  const custom={key:"custom_"+"a".repeat(32),label:"Special event",color:"#123456",filter:true};
  const saved={version:7,types:[...catalog.types,{key:"holiday",label:"Holiday",color:"#fabf8f",filter:true},custom]};
  const parsed=model.parseCatalog(saved);assert.equal(parsed.version,7);assert.deepEqual(parsed.types,[...catalog.types,custom]);assert.ok(!Object.hasOwn(model.catalogMap(saved),"holiday"));
  const holidayFeed="supplemental:11111111-1111-4111-8111-111111111111",event={title:"Example observance",source:holidayFeed,starts_at:"2026-08-15T12:00:00Z",ends_at:"2026-08-15T12:00:00Z",all_day:true,default_type:"holiday"};
  const agenda=visible=>model.buildYear(2026,[event],{[holidayFeed]:visible},{holiday:false,other:false},model.catalogMap(parsed),holidayFeed).flatMap(m=>m.agenda);
  assert.equal(agenda(true).find(e=>e.title===event.title).type,"holiday");assert.equal(agenda(false).length,0);assert.equal(model.holidayStyle.color,"#fabf8f");
  assert.ok(model.holidayFeedName("US Holiday"));
 });

test("Annual Scoutbook locations join only exact current authorized snapshot rows",()=>{
 const date="2026-12-20T15:00:00Z",stamp="2026-12-08T13:00:00Z",key="scoutbook:"+"a".repeat(64);
 const e={source:"scoutbook",event_key:key,title:"Example",starts_at:date,ends_at:date,override_type:"outing"};
 const annual={refreshed_at:stamp,events:[e,{...e,archived:true},{...e,event_key:"scoutbook:"+"b".repeat(64)}]};
 const live={...e,location:"Example Church",location_url:"https://maps.app.goo.gl/example"};
 const snap={enabled:true,refreshed_at:stamp,events:[live]};
 const result=model.withScoutbookLocations(annual,snap);
 assert.equal(result.events[0].location,live.location);assert.equal(result.events[0].location_url,live.location_url);
 assert.equal(result.events[0].override_type,"outing");assert.equal(result.events[0].event_key,key);
 assert.equal(result.events[1].location,undefined);assert.equal(result.events[2].location,undefined);
 for(const invalid of [{...snap,enabled:false},{...snap,refreshed_at:date},{...snap,events:[live,live]},{...snap,events:[{...live,starts_at:stamp}]}])assert.equal(model.withScoutbookLocations(annual,invalid).events[0].location,undefined);
 assert.equal(e.location,undefined);
});
