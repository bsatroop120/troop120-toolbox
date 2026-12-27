"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),m=require("../docs/historian-model-v1.js");
const now=Date.parse("2026-12-27T12:00:00Z"),when=d=>"2026-12-"+String(d).padStart(2,"0")+"T12:00:00Z";
const ev=(id,day,more={})=>({id,title:"Event "+id,starts_at:when(day),ends_at:when(day),...more});
test("Seven most recent eligible past events; drafts and published associations block duplication",()=>{
 const events=Array.from({length:12},(_,i)=>ev("e"+i,10+i)).concat(ev("future",28),ev("ongoing",26,{ends_at:when(28)}),ev("cancel",25,{status:"cancelled"}));
 const records=[{calendar_event_key:"e9",status:"draft"},{calendar_event_key:"e10",status:"published"}];
 const rules={getKey:e=>e.id,isCancelled:e=>e.status==="cancelled",now};
 const {events:recent,hasOlder}=m.eligibleCalendarEvents(events,records,rules);
 assert.deepEqual(recent.map(e=>e.id),["e11","e8","e7","e6","e5","e4","e3"]);assert.equal(hasOlder,true);
 assert.equal(m.eligibleCalendarEvents(events,records,{...rules,showOlder:true}).events.length,10);
});
test("Attendance is a corrected historical snapshot, not a live roster",()=>{
 const a={member_id:"a",display_name:"Fictional Scout",member_type:"youth",status:"present"},b={member_id:"b",display_name:"Fictional Adult",member_type:"adult",status:"present"};
 const prior=m.attendanceSnapshot([a,b]);
 assert.deepEqual([prior.scouts,prior.adults,prior.total],[1,1,2]);
 const corrected=m.attendanceSnapshot([{...a,display_name:null,member_type:null},{...b,status:"absent"}],prior.attendees);
 assert.deepEqual(corrected.attendees,[{member_id:"a",display_name:"Fictional Scout",member_type:"youth"}]);
 assert.throws(()=>m.attendanceSnapshot([a,a]));
});
test("Publishing requires dates, category and exactly one attendance state; photo URLs are restricted",()=>{
 const r={title:"Camp",category:"outing",starts_at:when(10),ends_at:when(11),album_links:["https://photos.app.goo.gl/abc"]};
 assert.equal(m.publishErrors(r).length,1);assert.deepEqual(m.publishErrors({...r,attendance_unavailable:true}),[]);
 assert.deepEqual(m.publishErrors({...r,attendance_id:"id"}),[]);
 assert.equal(m.publishErrors({...r,attendance_id:"id",attendance_unavailable:true}).length,1);
 assert.equal(m.duration(r.starts_at,r.ends_at),1440);
 assert.equal(m.fileName(r),"2026-12-10 - Camp");
 assert.equal(m.fileName({...r,starts_at:"2026-12-11T02:00:00Z"}),"2026-12-10 - Camp");
 assert.equal(m.photoLink("https://photos.google.com.evil.invalid/share/abc"),null);
 assert.equal(m.photoLink("javascript:alert(1)"),null);
});
test("Default is newest first, with combined filters and attendee/narrative/title/location search",()=>{
 const a={id:"1",title:"Paddle trip",starts_at:when(4),category:"outing",tags:["Water"],location:"Lake",narrative_text:"A calm day",attendees:[{display_name:"Fictional Scout"}],status:"published"};
 const b={...a,id:"2",title:"Camp",starts_at:when(6),tags:["Camping"],status:"draft"};
 assert.deepEqual(m.filterRecords([a,b]).map(r=>r.id),["2","1"]);
 assert.deepEqual(m.filterRecords([a,b],{search:"lake calm fictional scout paddle",year:"2026",tags:["water"],categories:["outing"],status:"published"}),[a]);
 assert.deepEqual(m.filterRecords([a,b],{year:"2025"}),[]);
});
