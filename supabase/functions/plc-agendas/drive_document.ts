import { parse } from "npm:parse5@7.3.0";
import { parseAgendaDocument, type AgendaBlock, type ParsedAgenda } from "./document_parser.ts";

// Use the same read-only service account and already-validated document ID.
// Only fall back when the Docs API is unavailable, never when it denies access.
export class AgendaReadError extends Error {
 constructor(public readonly code: string, public readonly upstreamStatus?: number) { super(code); }
}
type Fetcher=(url:string,options?:RequestInit)=>Promise<Response>;
const limit=1_000_000;
const unavailable=new Set([429,500,502,503,504]);
async function docsUnavailable(response:Response):Promise<boolean>{
 if(unavailable.has(response.status))return true;
 if(response.status!==403)return false;
 try{
  const e=(await response.json())?.error;
  return e?.errors?.some((x:{reason?:string})=>x.reason==="accessNotConfigured")===true||
   e?.details?.some((x:{reason?:string})=>x.reason==="SERVICE_DISABLED")===true;
 }catch{return false;}
}
async function boundedText(response:Response):Promise<string>{
 if(Number(response.headers.get("content-length")||0)>limit)throw new AgendaReadError("AGENDA_TOO_LARGE");
 const reader=response.body?.getReader();if(!reader)throw new AgendaReadError("AGENDA_EMPTY");
 const decoder=new TextDecoder("utf-8",{fatal:true});let size=0,out="";
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw new AgendaReadError("AGENDA_TOO_LARGE");out+=decoder.decode(value,{stream:true});}return out+decoder.decode();}
 finally{try{await reader.cancel();}catch{/* no additional action */}reader.releaseLock();}
}
// parse5 is inert: no scripts, styles, URLs or HTML are returned to the browser.
// Google exports list levels either as nested lists or lst-kix_*-[0-8] classes.
type HtmlNode={nodeName:string;tagName?:string;value?:string;attrs?:{name:string;value:string}[];childNodes?:HtmlNode[]};
const attrs=(node:HtmlNode,key:string)=>node.attrs?.find(a=>a.name===key)?.value||"";
const list=(node:HtmlNode)=>node.tagName==="ol"||node.tagName==="ul";
const ignored=new Set(["head","style","script","noscript","template"]);
const paragraphs=new Set(["p","h1","h2","h3","h4","h5","h6"]);
const nonText=new Set(["img","svg","object","embed","iframe","video","audio","canvas","math"]);
function listLevel(node:HtmlNode,fallback:number){
 const match=attrs(node,"class").match(/(?:^|\s)lst-kix_\S+-(\d+)(?:\s|$)/);
 if(match){const n=Number(match[1]);if(Number.isInteger(n)&&n>=0&&n<=8)return n;}
 return fallback;
}
export function parseDriveHtml(html:string):ParsedAgenda{
 if(html.length>limit)throw new AgendaReadError("AGENDA_TOO_LARGE");
 const tree=parse(html) as unknown as HtmlNode;
 const blocks:AgendaBlock[]=[],warnings=["Google Docs API unavailable; imported through the read-only Drive HTML export. Review the agenda formatting, tables and any unsupported elements before approval."];
 let visited=0;
 function visitGuard(depth:number){if(++visited>25000||depth>100)throw new AgendaReadError("AGENDA_TOO_LARGE");}
 function unsupported(path:string,tag:string){warnings.push(path+": Unsupported "+tag+" requires review");blocks.push({kind:"unsupported",text:"",path});}
 function inline(node:HtmlNode,path:string,depth:number):string{
  visitGuard(depth);
  if(node.nodeName==="#text")return node.value||"";
  const tag=node.tagName||"";
  if(ignored.has(tag)||list(node))return "";
  if(nonText.has(tag)){unsupported(path,tag);return attrs(node,"alt");}
  if(tag==="br")return "\u000b";
  return (node.childNodes||[]).map((c,i)=>inline(c,path+"/"+i,depth+1)).join("");
 }
 function add(text:string,path:string,nestingLevel?:number,listId?:string){
  // Docs API paragraphs end in a newline; preserve the equivalent here for
  // exact-text reconciliation on later refreshes.
  if(text.trim())blocks.push({kind:"paragraph",text:text+"\n",path,nestingLevel,listId});
 }
 function walk(node:HtmlNode,path:string,depth:number,level:number|undefined=undefined,id?:string){
  visitGuard(depth);
  const tag=node.tagName||"";
  if(ignored.has(tag))return;
  if(nonText.has(tag)){unsupported(path,tag);return;}
  if(list(node)){
   const next=listLevel(node,level===undefined?0:level+1);
   const listId=attrs(node,"class").match(/(?:^|\s)(lst-kix_\S+)-\d+(?:\s|$)/)?.[1]||id;
   for(const [i,child] of (node.childNodes||[]).entries())walk(child,path+"/"+i,depth+1,next,listId);
   return;
  }
  if(tag==="li"){
   const nest=listLevel(node,level??0);let buffer="";
   function flush(at:string){add(buffer,at,nest,id);buffer="";}
   for(const [i,child] of (node.childNodes||[]).entries()){
    const at=path+"/"+i;
    if(list(child)){flush(at+"/before");walk(child,at,depth+1,nest,id);}
    else if(paragraphs.has(child.tagName||"")){flush(at+"/before");walk(child,at,depth+1,nest,id);}
    else buffer+=inline(child,at,depth+1);
   }
   flush(path+"/text");return;
  }
  if(paragraphs.has(tag)){add(inline(node,path,depth+1),path,level,id);return;}
  if(tag==="table")warnings.push(path+": Table requires review");
  if(node.nodeName==="#text"){if(node.value?.trim())add(node.value,path,level,id);return;}
  for(const [i,child] of (node.childNodes||[]).entries())walk(child,path+"/"+i,depth+1,level,id);
 }
 walk(tree,"html",0);
 if(!blocks.some(b=>b.kind==="paragraph"&&b.text.trim()))throw new AgendaReadError("AGENDA_EMPTY");
 return {blocks,warnings};
}
export async function readAgendaDocument(id:string,headers:Record<string,string>,fetcher:Fetcher):Promise<ParsedAgenda>{
 let response:Response|undefined;
 try{response=await fetcher("https://docs.googleapis.com/v1/documents/"+encodeURIComponent(id)+"?includeTabsContent=true",{headers});}
 catch{/* a transport failure may use the existing Drive read API */}
 if(response?.ok){
  const raw=await boundedText(response);
  try{
   const parsed=parseAgendaDocument(JSON.parse(raw));
   if(!parsed.blocks.some(b=>b.kind==="paragraph"&&b.text.trim()))throw new AgendaReadError("AGENDA_EMPTY");
   return parsed;
  }catch(e){if(e instanceof AgendaReadError)throw e;throw new AgendaReadError("AGENDA_FORMAT_INVALID");}
 }
 if(response&&!await docsUnavailable(response)){
  const code=response.status===401||response.status===403||response.status===404?"AGENDA_DOCUMENT_ACCESS":"AGENDA_DOCUMENT_UNAVAILABLE";
  throw new AgendaReadError(code,response.status);
 }
 console.warn("PLC agenda Docs API unavailable; attempting authorized Drive export",response?.status||"transport");
 let exported:Response;
 try{exported=await fetcher("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id)+"/export?"+new URLSearchParams({mimeType:"text/html"}),{headers});}
 catch{throw new AgendaReadError("AGENDA_EXPORT_UNAVAILABLE");}
 if(!exported.ok)throw new AgendaReadError([401,403,404].includes(exported.status)?"AGENDA_DOCUMENT_ACCESS":"AGENDA_EXPORT_UNAVAILABLE",exported.status);
 return parseDriveHtml(await boundedText(exported));
}
