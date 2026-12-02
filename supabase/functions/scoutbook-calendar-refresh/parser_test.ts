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
