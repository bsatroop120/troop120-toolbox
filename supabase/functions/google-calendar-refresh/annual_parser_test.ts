import {parseAnnualFeed,parseFeed,annualWindow} from "./parser.ts";
const equal=(a:unknown,b:unknown)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({actual:a,expected:b}));};
Deno.test("Annual range includes prior/current/next scouting years in Eastern time",()=>{
 equal(annualWindow(Date.parse("2026-12-04T14:00:00Z")),{window_start:"2025-08-01",window_end:"2028-08-01"});
 equal(annualWindow(Date.parse("2027-08-01T03:59:59Z")),{window_start:"2025-08-01",window_end:"2028-08-01"});
 equal(annualWindow(Date.parse("2027-08-01T04:00:00Z")),{window_start:"2026-08-01",window_end:"2029-08-01"});
});
Deno.test("Annual snapshot includes past and next-July events without altering upcoming feed or IDs",async()=>{
 const ev=(id:string,date:string,title:string,fields:string[]=[])=>["BEGIN:VEVENT","UID:"+id,"DTSTART;VALUE=DATE:"+date,"SUMMARY:"+title,...fields,"END:VEVENT"];
 const feed=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Fixture//EN",
 ...ev("past","20260901","Past meeting",["CATEGORIES:Troop Meeting"]),
 ...ev("future","20270101","No Meeting",["CATEGORIES:Troop Meeting"]),
 ...ev("july","20280731","Next July outing",["CATEGORIES:Outing,Camping","DESCRIPTION:Do not include notes"]),
 ...ev("outside","20280801","Outside range"),
 ...ev("private","20270102","Private",["CLASS:PRIVATE"]),
 ...ev("secret","20270103","Secret category",["CATEGORIES:fictional-token"]),
 "END:VCALENDAR"].join("\r\n");
 const now=Date.parse("2026-12-04T14:00:00Z"),annual=await parseAnnualFeed(feed,"fictional-token",now,"scoutbook"),upcoming=await parseFeed(feed,"fictional-token",now,"scoutbook");
 equal(annual.events.map(e=>e.title),["Past meeting","No Meeting","Secret category","Next July outing"]);
 equal(upcoming.map(e=>e.title),["No Meeting","Secret category"]);
 equal(annual.events[1].event_key,upcoming[0].event_key);
 equal(annual.events[0].categories,["Troop Meeting"]);
 equal(annual.events[3].categories,["Outing","Camping"]);
 if(annual.events[3].description||annual.events[2].categories||annual.events.some(e=>e.event_url||e.location))throw Error("Unexpected annual metadata");
});
