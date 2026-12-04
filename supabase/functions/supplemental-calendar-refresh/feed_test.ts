import {validateSupplementalAddress,readSupplementalFeed} from "./feed.ts";
const check=(value:unknown,message:string)=>{if(!value)throw Error(message);};
const publicURL="https://calendar.google.com/calendar/ical/fictional%40example.invalid/public/basic.ics";
const privateURL="https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics";
Deno.test("Only canonical Google iCal destinations are permitted",async()=>{
 check(validateSupplementalAddress(publicURL).token==="","public feed");
 check(validateSupplementalAddress(privateURL).token==="abcdefghijklmnop","private feed");
 for(const bad of ["http://calendar.google.com/calendar/ical/x/public/basic.ics",
 "https://127.0.0.1/calendar/ical/x/public/basic.ics","https://calendar.google.com.evil.invalid/calendar/ical/x/public/basic.ics",
 "https://calendar.google.com@evil.invalid/calendar/ical/x/public/basic.ics","https://calendar.google.com:443/calendar/ical/x/public/basic.ics",
 publicURL+"?redirect=1",publicURL+"#secret",publicURL.replace("/fictional%40example.invalid/","/%2e%2e/"),"webcal://calendar.google.com/calendar/ical/x/public/basic.ics"]){
   let rejected=false,called=false;
   try{await readSupplementalFeed(bad,async()=>{called=true;return "";});}catch{rejected=true;}
   check(rejected&&!called,"Invalid address reached reader");
 }
});
Deno.test("Supplemental parser preserves stable event IDs, categories and dates without private details",async()=>{
 const now=Date.parse("2026-12-04T14:00:00Z");
 const fixture=(date:string,title:string)=>["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Test//EN",
 "BEGIN:VEVENT","UID:school-1","DTSTART;VALUE=DATE:"+date,"SUMMARY:"+title,"CATEGORIES:School Event","DESCRIPTION:Hidden notes","END:VEVENT",
 "BEGIN:VEVENT","UID:secret","DTSTART;VALUE=DATE:20261208","SUMMARY:%61bcdefghijklmnop","CATEGORIES:abcdefghijklmnop","END:VEVENT",
 "BEGIN:VEVENT","UID:private","DTSTART;VALUE=DATE:20261209","SUMMARY:Provider-private entry","CLASS:PRIVATE","END:VEVENT","END:VCALENDAR"].join("\r\n");
 const read=await readSupplementalFeed(privateURL,async u=>{check(u.origin==="https://calendar.google.com","host");return fixture("20261206","School holiday");},now);
 const moved=await readSupplementalFeed(privateURL,async()=>fixture("20270102","Renamed holiday"),now);
 check(read.events.length===2,"private entry excluded");
 check(read.events[0].event_key===moved.events.find(e=>e.title==="Renamed holiday")?.event_key,"stable occurrence key");
 check(read.events[0].categories?.[0]==="School Event","categories");
 check(read.events[1].title==="Untitled event"&&!read.events[1].categories,"redacted encoded credential");
 check(!JSON.stringify(read).includes("abcdefghijklmnop")&&!JSON.stringify(read).includes("Hidden notes"),"no credentials or descriptions");
});
