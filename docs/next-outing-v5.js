"use strict";
// BAND provides event titles, dates and locations, but no reliable outing category.
// Only recognizable outing titles qualify; never relabel ordinary meetings as outings.
(function(){
 function isOuting(title){
  if(typeof title!=="string")return false;
  const text=title.toLowerCase().replace(/[\u2010-\u2015]/g,"-");
  if(/\b(?:payment|deposit|registration|sign[ -]?up|rsvp|deadline|due|planning|preparation|prep|fundraiser|meeting|committee|cancel(?:led|ed))\b/i.test(text))return false;
  return /\b(?:campouts?|camp[ -]?out|camporee|camping|camp|jamboree|overnights?|outings?|hikes?|hiking|backpack(?:ing)?|field[ -]?trips?|road[ -]?trips?|trips?|uss\s+yorktown|canoe(?:ing)?|kayak(?:ing)?|rafting|paddl(?:e|ing)|climb(?:ing)?|caving|cycling|biking|klondike|winterfest|high[ -]adventure)\b/i.test(text);
 }
 function selectOuting(rows,now){
  return (Array.isArray(rows)?rows:[]).filter(e=>e&&isOuting(e.title)&&Number.isFinite(Date.parse(e.starts_at))&&Number.isFinite(Date.parse(e.ends_at)))
    .filter(e=>{const start=Date.parse(e.starts_at),end=Date.parse(e.ends_at);return end>start?end>now:start>=now;})
    .sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)||a.title.localeCompare(b.title))[0]||null;
 }
 function countdown(e,now,dateKey){
  const start=Date.parse(e.starts_at);
  if(start<now&&!e.all_day)return "In progress";
  const days=Math.round((Date.parse(dateKey(start)+"T00:00:00Z")-Date.parse(dateKey(now)+"T00:00:00Z"))/86400000);
  return days<0?"In progress":days===0?"Today":days===1?"Tomorrow":"In "+days+" days";
 }
 window.createBasecampNextOuting=function({el,getUnit,dateKey,eventWhen,eventLink,rsvpButton,eventOpen}){
  let unit=null,rows=null,state="loading",timer=null,activeEvent=null;
  const ids={banner:"next-outing-banner",title:"next-outing-title",date:"next-outing-date",actions:"next-outing-actions",count:"next-outing-countdown",link:"next-outing-link"};
  function render(){
   if(!unit||unit!==getUnit())return;
   const now=Date.now(),event=selectOuting(rows,now);activeEvent=event;
   const title=el(ids.title),date=el(ids.date),actions=el(ids.actions),count=el(ids.count),link=el(ids.link),rsvp=el("next-outing-rsvp");rsvp.replaceChildren();
   if(eventOpen){for(const a of [title,date]){if(event)a.href="#";else a.removeAttribute("href");}}
   if(!event){
    title.textContent=state==="loading"?"Loading calendar…":state==="unavailable"?"Calendar unavailable":state==="unsynced"?"Event calendars not synced":"No upcoming outings found";
    date.textContent="";date.hidden=true;actions.hidden=true;count.textContent="";link.removeAttribute("href");return;
   }
   title.textContent=event.title;title.title=event.title;
   const details=eventWhen(event,true)+(typeof event.location==="string"&&event.location.trim()?" · "+event.location.trim():"")+(window.BasecampEventSources.label(event)?" · "+window.BasecampEventSources.label(event):"");
   date.textContent=details;date.title=details;date.hidden=false;
   count.textContent=countdown(event,now,dateKey);
   const direct=eventLink(event.event_url);
   link.hidden=!!window.BasecampEventSources.label(event);
   if(link.hidden){link.removeAttribute("href");link.removeAttribute("aria-label");link.title=window.BasecampEventSources.label(event);}
   else{link.href=direct||"https://band.us/band/89924015";link.title="Open BAND";link.setAttribute("aria-label",direct?"Open "+event.title+" in BAND (new tab)":"Open troop BAND to find "+event.title+" (new tab)");}
   if(rsvpButton)rsvp.append(rsvpButton(event));actions.hidden=false;
  }
  function reset(){
   if(timer!==null){clearInterval(timer);timer=null;}
   unit=null;rows=null;activeEvent=null;state="loading";el(ids.banner).hidden=true;el(ids.title).removeAttribute("href");el(ids.date).removeAttribute("href");
   el(ids.title).textContent="Loading calendar…";el(ids.title).removeAttribute("title");
   el(ids.date).textContent="";el(ids.date).removeAttribute("title");el(ids.date).hidden=true;
   el(ids.actions).hidden=true;el("next-outing-rsvp").replaceChildren();el(ids.count).textContent="";el(ids.link).removeAttribute("href");el(ids.link).removeAttribute("aria-label");
  }
  function open(){
   reset();unit=getUnit();if(!unit)return;
   el(ids.banner).hidden=false;render();
   timer=setInterval(()=>{if(!document.hidden)render();},60000);
  }
  function setEvents(events){
   if(!unit||unit!==getUnit())return;
   if(events===null){rows=null;state="unsynced";}
   else if(Array.isArray(events)){rows=events.slice();state="ready";}
   else{unavailable();return;}
   render();
  }
  function unavailable(){if(!unit||unit!==getUnit())return;if(rows===null)state="unavailable";render();}
  if(eventOpen)for(const id of [ids.title,ids.date])el(id).addEventListener("click",ev=>{ev.preventDefault();if(activeEvent)eventOpen(activeEvent);});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)render();});
  return {open,reset,setEvents,unavailable};
 };
 // Pure helpers are also exercised by the fixture tests.
 window.basecampNextOutingRules={isOuting,selectOuting,countdown};
})();
