import {parseFeed,scoutbookURL} from "./parser.ts";
const equal=(a: unknown,b: unknown)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error("Unexpected parser result: "+JSON.stringify(a));};
const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Fixture//EN","BEGIN:VEVENT","UID:camp@example.invalid","DTSTART:20270108T230000Z","DTEND:20270110T160000Z","SUMMARY:Winter Campout","END:VEVENT","BEGIN:VEVENT","UID:weekly@example.invalid","DTSTART:20270104T230000Z","DTEND:20270105T000000Z","RRULE:FREQ=WEEKLY;COUNT=3","EXDATE:20270111T230000Z","SUMMARY:Troop Meeting","END:VEVENT","BEGIN:VEVENT","UID:private@example.invalid","DTSTART;VALUE=DATE:20270112","DTEND;VALUE=DATE:20270113","CLASS:PRIVATE","SUMMARY:Private","END:VEVENT","BEGIN:VEVENT","UID:day@example.invalid","DTSTART;VALUE=DATE:20270123","DTEND;VALUE=DATE:20270125","SUMMARY:All-day outing","END:VEVENT","END:VCALENDAR"];
Deno.test("Scoutbook ICS: recurrence, exceptions, all-day boundaries, private exclusion, stable opaque keys",async()=>{
 const feed=lines.join("\r\n"),now=Date.parse("2027-01-01T00:00:00Z");
 const events=await parseFeed(feed,"fictional-token-1234567890",now);
 equal(events.length,4);
 equal(events.filter(x=>x.title==="Troop Meeting").length,2);
 equal(events.find(x=>x.title==="All-day outing").starts_at,"2027-01-23T05:00:00.000Z");
 if(events.some(e=>!/^scoutbook:[a-f0-9]{64}$/.test(e.event_key)||e.source!=="scoutbook"||e.event_url!==null))throw Error("Bad source identity");
 const moved=await parseFeed(feed.replace("20270108T230000Z","20270108T220000Z"),"fictional-token-1234567890",now);
 equal(events.find(x=>x.title==="Winter Campout").event_key,moved.find(x=>x.title==="Winter Campout").event_key);
});

Deno.test("Scoutbook feed address is restricted to the official subscription endpoint",()=>{
 equal(scoutbookURL("https://api.scouting.org/advancements/events/calendar/9876543210123456789").hostname,"api.scouting.org");
 for(const url of ["https://evil.example/advancements/events/calendar/123","https://api.scouting.org/advancements/events/calendar/123?token=x","https://api.scouting.org/advancements/events/calendar/abc","http://api.scouting.org/advancements/events/calendar/123","https://user@api.scouting.org/advancements/events/calendar/123"]){
  let rejected=false;try{scoutbookURL(url);}catch{rejected=true;}if(!rejected)throw Error("Invalid URL accepted");
 }
});

Deno.test("Scoutbook descriptions preserve ICS escapes, folding, and blank or private-field exclusions",async()=>{
 const feed=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Fixture//EN",
 "BEGIN:VEVENT","UID:described","DTSTART:20270109T130000Z","DTEND:20270109T210000Z","SUMMARY:Training","DESCRIPTION:Bring lunch\\, water\\nTraining starts at 8.","END:VEVENT",
 "BEGIN:VEVENT","UID:html","DTSTART:20270110T130000Z","DTEND:20270110T210000Z","SUMMARY:HTML note","DESCRIPTION:<p>Meeting <strong>details</strong></p>","END:VEVENT",
 "BEGIN:VEVENT","UID:secret","DTSTART:20270111T130000Z","DTEND:20270111T210000Z","SUMMARY:Secret link","DESCRIPTION:https://api.scouting.org/advancements/events/calendar/123456789","END:VEVENT",
 "BEGIN:VEVENT","UID:blank","DTSTART:20270112T130000Z","DTEND:20270112T210000Z","SUMMARY:Blank","END:VEVENT","END:VCALENDAR"].join("\r\n");
 const events=await parseFeed(feed,"fictional-token",Date.parse("2027-01-01T00:00:00Z"));
 equal(events.find(e=>e.title==="Training").description,"Bring lunch, water\nTraining starts at 8.");
 equal(events.find(e=>e.title==="HTML note").description,"<p>Meeting <strong>details</strong></p>");
 equal(events.find(e=>e.title==="Secret link").description,undefined);equal(events.find(e=>e.title==="Blank").description,undefined);
});
Deno.test("Long Scoutbook notes remain within the existing snapshot budget without dropping events",async()=>{
 const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Fixture//EN"];
 for(let i=0;i<100;i++)lines.push("BEGIN:VEVENT","UID:long-"+i,"DTSTART:20270109T130000Z","DTEND:20270109T210000Z","SUMMARY:Event "+i,"DESCRIPTION:"+"é".repeat(5000),"END:VEVENT");
 lines.push("END:VCALENDAR");
 const events=await parseFeed(lines.join("\r\n"),"fixture-token",Date.parse("2027-01-01T00:00:00Z"));
 equal(events.length,100);
 if(events.some(e=>!e.description)||new TextEncoder().encode(JSON.stringify(events)).length>=490000)throw Error("Description budget exceeded or notes lost");
});

Deno.test("Scoutbook location links are separate, safe, and optional",async()=>{
 const make=(id: string,fields: string[])=>["BEGIN:VEVENT","UID:"+id,"DTSTART:20270109T130000Z","DTEND:20270109T210000Z","SUMMARY:"+id,...fields,"END:VEVENT"];
 const feed=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Fixture//EN",
 ...make("explicit",["LOCATION:Example venue","X-LOCATION-URL:https://maps.app.goo.gl/example"]),
 ...make("standard",["URL:https://www.google.com/maps?q=Example"]),
 ...make("altrep",['LOCATION;ALTREP="https://maps.apple.com/?q=Example":Example venue']),
 ...make("embedded",["LOCATION:Example venue https://maps.app.goo.gl/other"]),
 ...make("eventpage",["URL:https://example.invalid/event"]),
 ...make("bad",["X-LOCATION-URL:javascript:alert(1)"]),
 ...make("private",["X-LOCATION-URL:https://api.scouting.org/advancements/events/calendar/123"]),
 ...make("blank",[]),"END:VCALENDAR"].join("\r\n");
 const events=await parseFeed(feed,"fictional-token",Date.parse("2027-01-01T00:00:00Z"));
 const get=(id: string)=>events.find(e=>e.title===id);
 equal(get("explicit").location_url,"https://maps.app.goo.gl/example");
 equal(get("explicit").location,"Example venue");equal(get("explicit").event_url,null);
 equal(get("standard").location_url,"https://www.google.com/maps?q=Example");
 equal(get("altrep").location_url,"https://maps.apple.com/?q=Example");
 equal(get("embedded").location_url,"https://maps.app.goo.gl/other");
 for(const id of ["eventpage","bad","private","blank"])equal(get(id).location_url,undefined);
});
