// Google Docs document template. User narrative is a validated, restricted rich text tree.
type Rich=string|{tag:string;children:Rich[];href?:string};
type Run={text:string;style:Record<string,unknown>};
type Line={runs:Run[];heading?:string;bullet?:string};
type Attendee={display_name:string;member_type:"adult"|"youth"|"guest"};
export type HistoryContent={title:string;starts_at:string;ends_at:string;duration_minutes:number;location:string;category:string;status:"draft"|"published";attendance_unavailable:boolean;adult_attendance_recorded?:boolean;guest_attendance_recorded?:boolean;attendance_recorded?:boolean;prepared_by?:string;updated_at?:string;attendees:Attendee[];tags:string[];album_links:string[];narrative:Rich[]};
const safe=(s:unknown,max=2000)=>typeof s==="string"&&s.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);
function url(s:unknown,photo=false){
 if(typeof s!=="string"||s.length>2048)return null;
 try{const u=new URL(s);if(u.protocol!=="https:"||u.username||u.password||u.port)return null;
  if(photo&&!((u.hostname==="photos.app.goo.gl"&&/^\/[\w-]+\/?$/.test(u.pathname))||(u.hostname==="photos.google.com"&&/^\/(?:share|album)\/[\w-]+\/?$/.test(u.pathname))))return null;return u.href;
 }catch{return null;}
}
function validateRich(input:unknown):Rich[]{
 let count=0;const visit=(nodes:unknown,depth:number):Rich[]=>{
  if(!Array.isArray(nodes)||depth>20)throw Error("Invalid formatted narrative");
  return nodes.map(n=>{
   if(++count>1000)throw Error("Narrative formatting too complex");
   if(typeof n==="string"){if(!safe(n,16000))throw Error("Invalid narrative text");return n;}
   if(!n||typeof n!=="object"||!["p","br","h3","ul","ol","li","strong","em","u","s","a"].includes(n.tag))throw Error("Unsupported formatting");
   const out:{tag:string;children:Rich[];href?:string}={tag:n.tag,children:visit(n.children,depth+1)};
   if(n.tag==="a"){const href=url(n.href);if(!href)throw Error("Invalid narrative link");out.href=href;}
   return out;
  });
 };
 if(JSON.stringify(input).length>24000)throw Error("Narrative too long");
 return visit(input,0);
}
export function validateHistoryContent(raw:unknown):HistoryContent{
 const r=raw as HistoryContent;
 if(!r||!safe(r.title,200)||!r.title.trim()||!safe(r.starts_at,40)||!safe(r.ends_at,40)||!Number.isFinite(Date.parse(r.starts_at))||!Number.isFinite(Date.parse(r.ends_at))||Date.parse(r.ends_at)<Date.parse(r.starts_at)||!safe(r.location,300)||!safe(r.category,100)||!["draft","published"].includes(r.status)||typeof r.attendance_unavailable!=="boolean"||!Array.isArray(r.tags)||r.tags.length>40||!r.tags.every(t=>safe(t,80))||!Array.isArray(r.album_links)||r.album_links.length>20||!r.album_links.every(a=>url(a,true))||!Array.isArray(r.attendees)||r.attendees.length>1100||!r.attendees.every(a=>a&&safe(a.display_name,200)&&["adult","youth","guest"].includes(a.member_type)))throw Error("Invalid history event details");

 return {title:r.title.trim(),starts_at:r.starts_at,ends_at:r.ends_at,location:r.location,category:r.category,status:r.status,attendance_unavailable:r.attendance_unavailable,adult_attendance_recorded:r.adult_attendance_recorded===true,guest_attendance_recorded:r.guest_attendance_recorded===true||r.attendees.some(a=>a.member_type==="guest"),attendance_recorded:r.attendance_recorded===true||(r.attendance_recorded===undefined&&r.attendees.length>0),prepared_by:safe(r.prepared_by,200)?r.prepared_by:"",updated_at:safe(r.updated_at,40)?r.updated_at:"",attendees:r.attendees,tags:r.tags,album_links:r.album_links,duration_minutes:Math.round((Date.parse(r.ends_at)-Date.parse(r.starts_at))/60000),narrative:validateRich(r.narrative)};
}
// For a pre-existing document append a managed template after its original content.
// Later saves replace only that template's named range.
export function templateRequests(raw:HistoryContent,endIndex:number,namedRanges:any={},operationMarker?:string,initial=false){
 const managed=namedRanges?.basecamp_historian_document?.namedRanges;
 let startIndex=1,replaceEnd=endIndex-1,prefix="";
 if(initial){if(Object.keys(namedRanges||{}).some(k=>k.startsWith("basecamp_historian_")))throw Error("Existing history template requires administrator review");startIndex=endIndex-1;replaceEnd=startIndex;if(startIndex>1)prefix="\n";}
 else if(managed){if(managed.length!==1||managed[0].ranges?.length!==1)throw Error("History template range is ambiguous");
  const range=managed[0].ranges[0];startIndex=range.startIndex;replaceEnd=range.endIndex;
  if(!Number.isInteger(startIndex)||!Number.isInteger(replaceEnd)||startIndex<1||replaceEnd<=startIndex||replaceEnd>endIndex-1)throw Error("Invalid history template range");
 }

 const r=validateHistoryContent(raw);if(!Number.isInteger(endIndex)||endIndex<2)throw Error("Invalid document body");
 const lines:Line[]=[];const plain=(text:string,heading?:string)=>lines.push({runs:[{text:text.replace(/[\r\n]+/g," "),style:{}}],heading});
 const label=(key:string,value:string)=>lines.push({runs:[{text:key+": ",style:{bold:true}},{text:value.replace(/[\r\n]+/g," "),style:{}}]});
 const date=(v:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(v));const start=date(r.starts_at),end=date(r.ends_at),days=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
 plain(r.title,"TITLE");label("Start Date",start);label("End Date",end);
 label("Duration",days+" day"+(days===1?"":"s"));label("Location",r.location||"Not specified");label("Category",r.category||"Uncategorized");if(r.status==="draft")label("Status","Draft");
 const attendanceStartLine=lines.length;plain("Attendance","HEADING_2");
 const attendanceLines=attendanceSummary(r.attendees,r.adult_attendance_recorded===true,r.guest_attendance_recorded===true,r.attendance_recorded===true);
 for(const [key,value] of attendanceLines)if(value===null)plain(key);else label(key,value);
 const attendanceEndLine=lines.length;label("Tags",r.tags.join(", ")||"None");if(r.album_links.length){plain("Google Photos albums","HEADING_2");for(const a of r.album_links)lines.push({runs:[{text:a,style:{link:{url:a}}}]});}
 if(r.prepared_by)label("Prepared by",r.prepared_by);if(r.updated_at)label("Last updated",r.updated_at);
 plain("Historical Narrative","HEADING_2");
 const narrativeStartLine=lines.length;
 let line:Line={runs:[]};const flush=()=>{if(line.runs.length||line.heading||line.bullet)lines.push(line);line={runs:[]};};
 const walk=(nodes:Rich[],style:Record<string,unknown>={},bullet?:string)=>{
  for(const n of nodes){
   if(typeof n==="string"){const parts=n.replace(/\r\n?/g,"\n").split("\n");parts.forEach((p,i)=>{if(i){const b=line.bullet;flush();line.bullet=b;}if(p)line.runs.push({text:p,style});});continue;}
   const tag=n.tag;
   if(tag==="br"){flush();continue;}
   if(tag==="ul"||tag==="ol"){flush();walk(n.children,style,tag==="ul"?"BULLET_DISC_CIRCLE_SQUARE":"NUMBERED_DECIMAL_ALPHA_ROMAN");flush();continue;}
   if(["p","h3","li"].includes(tag)){flush();if(tag==="h3")line.heading="HEADING_3";if(tag==="li")line.bullet=bullet;walk(n.children,style,bullet);flush();continue;}
   const extra=tag==="strong"?{bold:true}:tag==="em"?{italic:true}:tag==="u"?{underline:true}:tag==="s"?{strikethrough:true}:tag==="a"?{link:{url:n.href}}:{};
   walk(n.children,{...style,...extra},bullet);
  }
 };
 walk(r.narrative);flush();if(lines.length===narrativeStartLine)plain("");
 let body=prefix,index=startIndex+prefix.length;const templateStart=index;const format:unknown[]=[],bullets:unknown[]=[];let narrativeStart=1,narrativeEnd=1,attendanceStart=1,attendanceEnd=1;
 for(const [i,l] of lines.entries()){
  const start=index;if(i===narrativeStartLine)narrativeStart=start;if(i===attendanceStartLine)attendanceStart=start;if(i===attendanceEndLine)attendanceEnd=start;
  for(const run of l.runs){body+=run.text;const end=index+run.text.length;
   if(end>index&&Object.keys(run.style).length)format.push({updateTextStyle:{range:{startIndex:index,endIndex:end},textStyle:run.style,fields:Object.keys(run.style).join(",")}});
   index=end;
  }
  body+="\n";index++;
  if(l.heading)format.push({updateParagraphStyle:{range:{startIndex:start,endIndex:index},paragraphStyle:{namedStyleType:l.heading},fields:"namedStyleType"}});
  if(l.bullet)bullets.push({createParagraphBullets:{range:{startIndex:start,endIndex:index},bulletPreset:l.bullet}});
  narrativeEnd=index;
 }
 const requests:unknown[]=[];
 for(const [name,entry] of Object.entries(namedRanges||{})){if(name.startsWith("basecamp_historian_"))for(const item of (entry as any).namedRanges||[]){if(typeof item.namedRangeId==="string")requests.push({deleteNamedRange:{namedRangeId:item.namedRangeId}});}}
 if(replaceEnd>startIndex)requests.push({deleteContentRange:{range:{startIndex,endIndex:replaceEnd}}});
 requests.push({insertText:{location:{index:startIndex},text:body}},...format,...bullets);
 // Keep a named range over the actual editable narrative for read/edit round trips.
 requests.push({createNamedRange:{name:"basecamp_historian_document",range:{startIndex:templateStart,endIndex:index}}},{createNamedRange:{name:"basecamp_historian_narrative",range:{startIndex:narrativeStart,endIndex:narrativeEnd}}},{createNamedRange:{name:"basecamp_historian_attendance",range:{startIndex:attendanceStart,endIndex:attendanceEnd}}});
 if(operationMarker)requests.push({createNamedRange:{name:operationMarker,range:{startIndex:templateStart,endIndex:templateStart+1}}});
 return requests;
}
export function readNarrative(doc:any):Rich[]{
 const ranges=doc?.namedRanges?.basecamp_historian_narrative?.namedRanges;
 if(!Array.isArray(ranges)||ranges.length!==1||ranges[0].ranges?.length!==1)throw Error("History document template has changed; open the viewer instead");
 const {startIndex,endIndex}=ranges[0].ranges[0];const results:Rich[]=[];
 for(const el of doc.body?.content||[]){
  if(el.endIndex<=startIndex||el.startIndex>=endIndex)continue;
  if(!el.paragraph)throw Error("Unsupported narrative content");
  const children:Rich[]=[];
  for(const run of el.paragraph.elements||[]){
   let s=run.textRun?.content;if(typeof s!=="string")throw Error("Unsupported narrative content");
   const a=Math.max(0,startIndex-run.startIndex),b=Math.min(s.length,endIndex-run.startIndex);s=s.slice(a,b).replace(/\n$/,"");if(!s)continue;
   const st=run.textRun.textStyle||{};let node:Rich=s;
   for(const [k,t] of [["bold","strong"],["italic","em"],["underline","u"],["strikethrough","s"]])if(st[k]===true)node={tag:t,children:[node]};
   if(st.link?.url&&url(st.link.url))node={tag:"a",href:st.link.url,children:[node]};
   children.push(node);
  }
  const listId=el.paragraph.bullet?.listId;if(listId){const glyph=doc.lists?.[listId]?.listProperties?.nestingLevels?.[0]?.glyphType,tag=glyph&&glyph!=="GLYPH_TYPE_UNSPECIFIED"?"ol":"ul";const prev=results.at(-1);if(typeof prev==="object"&&prev.tag===tag)prev.children.push({tag:"li",children});else results.push({tag,children:[{tag:"li",children}]});}else results.push({tag:el.paragraph.paragraphStyle?.namedStyleType==="HEADING_3"?"h3":"p",children});
 }
 return validateRich(results);
}

export function attendanceSummary(attendees:Attendee[],adultsRecorded:boolean,guestsRecorded:boolean,recorded:boolean):[string,string|null][]{
 if(!recorded)return [["Attendance not recorded",null]];
 const names=(type:string)=>attendees.filter(x=>x.member_type===type).map(x=>x.display_name);
 const scouts=names("youth"),adults=names("adult"),guests=names("guest");
 const lines:[string,string|null][]=[["Scouts ("+scouts.length+")",scouts.join(", ")||"None"]];
 if(adultsRecorded)lines.push(["Adults",adults.length+" — "+(adults.join(", ")||"None")]);
 if(guestsRecorded)lines.push(["Guests ("+guests.length+")",guests.join(", ")||"None"]);
 if(adultsRecorded||guestsRecorded)lines.push([adultsRecorded&&guestsRecorded?"Total":"Total recorded",String(scouts.length+(adultsRecorded?adults.length:0)+(guestsRecorded?guests.length:0))]);
 return lines;
}
export function attendanceRequests(doc:any,attendees:Attendee[],adultsRecorded:boolean,operationMarker:string,guestsRecorded=attendees.some(x=>x.member_type==="guest")){
 const name="basecamp_historian_attendance",list=doc?.namedRanges?.[name]?.namedRanges;
 if(!Array.isArray(list)||list.length!==1||list[0].ranges?.length!==1)throw Error("Attendance section cannot be located safely");
 const {startIndex,endIndex}=list[0].ranges[0];
 const narrative=doc?.namedRanges?.basecamp_historian_narrative?.namedRanges;
 if(!Array.isArray(narrative)||narrative.length!==1||narrative[0].ranges?.length!==1||!Number.isInteger(narrative[0].ranges[0].startIndex)||endIndex>narrative[0].ranges[0].startIndex)throw Error("Attendance and narrative ranges cannot be distinguished safely");
 if(!Number.isInteger(startIndex)||!Number.isInteger(endIndex)||startIndex<1||endIndex<=startIndex||endIndex>=doc.body.content.at(-1).endIndex)throw Error("Attendance range is invalid");
 const lines=["Attendance",...attendanceSummary(attendees,adultsRecorded,guestsRecorded,true).map(([k,v])=>v===null?k:k+": "+v)];
 const text=lines.map(x=>x.replace(/[\r\n]+/g," ")).join("\n")+"\n";
 const requests:unknown[]=[{deleteNamedRange:{namedRangeId:list[0].namedRangeId}}];
 for(const [key,entry] of Object.entries(doc.namedRanges||{})){if(key.startsWith("basecamp_historian_operation_"))for(const r of (entry as any).namedRanges||[])requests.push({deleteNamedRange:{namedRangeId:r.namedRangeId}});}
 requests.push({deleteContentRange:{range:{startIndex,endIndex}}},{insertText:{location:{index:startIndex},text}},
 {updateParagraphStyle:{range:{startIndex,endIndex:startIndex+lines[0].length+1},paragraphStyle:{namedStyleType:"HEADING_2"},fields:"namedStyleType"}},
 {updateParagraphStyle:{range:{startIndex:startIndex+lines[0].length+1,endIndex:startIndex+text.length},paragraphStyle:{namedStyleType:"NORMAL_TEXT"},fields:"namedStyleType"}},
 {createNamedRange:{name,range:{startIndex,endIndex:startIndex+text.length}}},
 {createNamedRange:{name:operationMarker,range:{startIndex:1,endIndex:2}}});
 return requests;
}
