"use strict";
// Eastern calendar dates; do not advance actual timestamps by 24 hours across DST.
(function(){
 const zone="America/New_York",dayMs=86400000,limit=40;
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
 const dayLabel=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"long",month:"short",day:"numeric",year:"numeric"});
 const shortLabel=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"short",day:"numeric",year:"numeric"});
 const windows=[["Breakfast",6,10],["Lunch",11,14],["Supper",16,20]];
 function local(ms){
  const p=Object.fromEntries(parts.formatToParts(new Date(ms)).filter(x=>x.type!=="literal").map(x=>[x.type,Number(x.value)]));
  return {day:Date.UTC(p.year,p.month-1,p.day),time:p.hour*3600000+p.minute*60000+p.second*1000+((ms%1000)+1000)%1000};
 }
 function range(event){
  const start=Date.parse(event.event_start||event.starts_at),end=Date.parse(event.event_end||event.ends_at);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)throw Error("Invalid event dates");
  // End is exclusive, especially midnight DTEND on all-day calendar events.
  const first=local(start),last=local(end>start?end-1:start);
  return {start,end,first,last,allDay:event.all_day===true,dayCount:Math.round((last.day-first.day)/dayMs)+1};
 }
 function describe(event){
  const r=range(event);
  return shortLabel.format(r.first.day)+(r.dayCount>1?" – "+shortLabel.format(r.last.day):"");
 }
 function build(event){
  const r=range(event),days=[],meals=[],firstDay=dayLabel.format(r.first.day);
  if(r.dayCount>limit)return {days:[firstDay],meals:[{day:firstDay,kind:"Meal"}],mode:"manual",dayCount:r.dayCount,reason:"This event exceeds the current 40-day plan limit. Start a custom plan for the days your patrol needs."};
  for(let i=0;i<r.dayCount;i++){
   const label=dayLabel.format(r.first.day+i*dayMs);
   days.push(label);
   const from=i===0?r.first.time:0,to=i===r.dayCount-1?r.last.time+1:dayMs;
   for(const [kind,a,z] of windows){
    if(r.allDay||(r.end>r.start&&Math.max(from,a*3600000)<Math.min(to,z*3600000)))meals.push({day:label,kind});
   }
  }
  if(meals.length>limit)return {days,meals:[{day:firstDay,kind:"Meal"}],mode:"manual",dayCount:r.dayCount,reason:"This event requires more than 40 suggested meals. Start a custom menu and add only the meals your patrol needs."};
  if(!meals.length)return {days,meals:[{day:firstDay,kind:"Meal"}],mode:"manual",dayCount:r.dayCount,reason:"The event does not overlap a standard meal window. Review the editable meal placeholder and plan food only if needed."};
  return {days,meals,mode:"auto",dayCount:r.dayCount,reason:"Suggested meals use breakfast (6–10 AM), lunch (11 AM–2 PM) and supper (4–8 PM). Review arrival and departure plans; add or remove meals as needed."};
 }
 function dayOrdinal(label){
  const m=/^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})$/.exec(label);
  if(!m)return null;
  const month=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"].indexOf(m[1]),t=Date.UTC(Number(m[3]),month,Number(m[2]));
  return dayLabel.format(t)===label?t:null;
 }
 window.basecampMealEventSchedule=Object.freeze({build,describe,dayOrdinal});
})();
