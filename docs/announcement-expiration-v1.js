"use strict";
(function(root){
  const tz="America/New_York";
  const formatter=new Intl.DateTimeFormat("en-US",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  function isActive(row,now=Date.now()){return row.expires_at==null||Date.parse(row.expires_at)>now;}
  function active(rows,now=Date.now()){return rows.filter(row=>isActive(row,now));}
  function nextExpiry(rows,now=Date.now()){let next=Infinity;for(const row of rows){const t=Date.parse(row.expires_at);if(t>now&&t<next)next=t;}return Number.isFinite(next)?next:null;}
  function localValue(instant){if(!instant||!Number.isFinite(Date.parse(instant)))return "";const p=Object.fromEntries(formatter.formatToParts(new Date(instant)).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute;}
  function display(instant){return new Date(instant).toLocaleString("en-US",{timeZone:tz,month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});}
  root.BasecampAnnouncementRules={isActive,active,nextExpiry,localValue,display};
})(typeof window==="undefined"?globalThis:window);
