import {readCalendarBody,parseAnnualFeed} from "../google-calendar-refresh/parser.ts";

// Independently validate every request at the fetch boundary. Only the exact
// Google HTTPS origin and canonical iCal path are accepted; no redirects.
// The shared reader rejects redirects, has a 15-second timeout and 2 MiB cap.
export function validateSupplementalAddress(raw:unknown){
 if(typeof raw!=="string"||raw.length>1500||
 !/^https:\/\/calendar\.google\.com\/calendar\/ical\/[A-Za-z0-9_@.+%~-]+\/(?:public|private-[A-Za-z0-9_-]{16,128})\/basic\.ics$/.test(raw))throw Error("Invalid calendar subscription");
 const url=new URL(raw);
 if(url.origin!=="https://calendar.google.com"||url.username||url.password||url.search||url.hash||
 !/^\/calendar\/ical\/[A-Za-z0-9_@.+%~-]+\/(?:public|private-[A-Za-z0-9_-]{16,128})\/basic\.ics$/.test(url.pathname))throw Error("Invalid calendar subscription");
 const token=url.pathname.match(/\/private-([A-Za-z0-9_-]+)\//)?.[1]??"";
 return {url,token};
}
export async function readSupplementalFeed(raw:unknown,reader=readCalendarBody,now=Date.now()){
 const {url,token}=validateSupplementalAddress(raw);
 const body=await reader(url);
 const annual=await parseAnnualFeed(body,token,now,"google");
 // Do not publish a credential even if it was URL-encoded in event metadata.
 const sensitive=(value:string)=>{
   let decoded=value;try{decoded=decodeURIComponent(value);}catch{/* malformed escapes */}
   return [value,decoded].some(v=>(token&&v.includes(token))||/calendar\.google\.com\/calendar\/ical\/|\/private-[A-Za-z0-9_-]+\/basic\.ics|api\.scouting\.org\/advancements\/events\/calendar\//i.test(v));
 };
 annual.events=annual.events.map(e=>{
   const safe={...e};
   if(sensitive(safe.title))safe.title="Untitled event";
   if(Array.isArray(safe.categories)){safe.categories=safe.categories.filter((v:unknown)=>typeof v==='string'&&!sensitive(v));if(!safe.categories.length)delete safe.categories;}
   return safe;
 });
 return annual;
}
