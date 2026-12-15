import { visibleNavigationFolder,listFolder } from "./drive.ts";
import type { Fetcher } from "./oauth.ts";
const idPattern=/^[A-Za-z0-9_-]{10,200}$/;
const keyPattern=/^[A-Za-z0-9_-]{1,200}$/;
type Ref={id:string;resourceKey:string|null;parent:string|null};
type Button={id:string;kind:string;target:string};
export function visibleButton(layout:unknown,buttonId:string):Button|null{
 if(!layout||typeof layout!=="object")return null;
 const items=(layout as {items?:unknown}).items;
 if(!Array.isArray(items))return null;
 const matches:Button[]=[];
 for(const item of items){
  if(!item||item.hidden===true||!Array.isArray(item.sections))continue;
  for(const s of item.sections){
   if(!s||s.hidden===true||!Array.isArray(s.buttons))continue;
   for(const b of s.buttons)if(b?.id===buttonId&&b.hidden!==true)matches.push(b);
  }
 }
 if(matches.length!==1)return null;
 const b=matches[0];
 return ["google-document","google-folder","website"].includes(b.kind)&&typeof b.target==="string"?b:null;
}
export function fileRef(raw:string):Ref|null{
 try{
  if(typeof raw!=="string"||raw.length>2048||/[\s\\\x00-\x1f\x7f]/.test(raw))return null;
  const u=new URL(raw);
  if(u.username||u.password)return null;
  const keys=u.searchParams.getAll("resourcekey");
  if(keys.length>1||keys.some(k=>!keyPattern.test(k)))return null;
  let id:string|null=null;
  if(u.origin==="https://docs.google.com"){
   // Forms are not PDF documents; they remain on Google's own service.
   id=u.pathname.match(/^\/(?:document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,200})(?:\/(?:edit|view|preview|mobilebasic|htmlview|present))?\/?$/)?.[1]||null;
  }else if(u.origin==="https://drive.google.com"){
   id=u.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,200})(?:\/(?:view|edit|preview))?\/?$/)?.[1]||null;
   if(u.pathname==="/open"&&u.searchParams.getAll("id").length===1)id=u.searchParams.get("id");
  }
  return id&&idPattern.test(id)?{id,resourceKey:keys[0]||null,parent:null}:null;
 }catch{return null;}
}
export async function resolvePreview(layout:unknown,buttonId:string,child:string,token:string,fetcher:Fetcher):Promise<Ref|null>{
 const b=visibleButton(layout,buttonId);
 if(!b)return null;
 if(b.kind!=="google-folder")return child?null:fileRef(b.target);
 if(!idPattern.test(child))return null;
 const folder=visibleNavigationFolder(layout,buttonId);
 if(!folder)return null;
 const file=(await listFolder(folder,token,fetcher)).find(f=>f.id===child);
 if(!file)return null;
 const ref=fileRef(file.url);
 return ref?{...ref,parent:folder.id}:null;
}
function headers(ref:Ref,token:string){
 const h:Record<string,string>={Authorization:"Bearer "+token};
 if(ref.resourceKey)h["X-Goog-Drive-Resource-Keys"]=ref.id+"/"+ref.resourceKey;
 return h;
}
const native=new Set(["application/vnd.google-apps.document","application/vnd.google-apps.spreadsheet","application/vnd.google-apps.presentation"]);
export async function metadata(ref:Ref,token:string,fetcher:Fetcher){
 const r=await fetcher("https://www.googleapis.com/drive/v3/files/"+ref.id+"?fields=id,mimeType,trashed,parents,capabilities(canDownload)&supportsAllDrives=true",{headers:headers(ref,token)});
 if(!r.ok)throw Error("Google file unavailable");
 const m=await r.json();
 if(m.id!==ref.id||m.trashed===true||(ref.parent&&(!Array.isArray(m.parents)||!m.parents.includes(ref.parent))))throw Error("Google file unavailable");
 if(m.capabilities?.canDownload!==true)throw Error("Google download not permitted");
 return m as {mimeType:string};
}
const maxPreview=5_000_000;
export async function readPdf(ref:Ref,token:string,fetcher:Fetcher):Promise<Uint8Array|null>{
 const m=await metadata(ref,token,fetcher);
 if(!native.has(m.mimeType)&&m.mimeType!=="application/pdf")return null;
 const url="https://www.googleapis.com/drive/v3/files/"+ref.id+(native.has(m.mimeType)?"/export?mimeType=application%2Fpdf":"?alt=media&supportsAllDrives=true");
 const r=await fetcher(url,{headers:headers(ref,token)});
 if(!r.ok||!r.body||Number(r.headers.get("Content-Length"))>maxPreview)throw Error("Google preview unavailable");
 if(!r.headers.get("Content-Type")?.toLowerCase().startsWith("application/pdf"))throw Error("Invalid Google preview");
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;
  size+=value.byteLength;if(size>maxPreview)throw Error("Preview exceeds limit");chunks.push(value);
 }}finally{await reader.cancel().catch(()=>{});}
 const data=new Uint8Array(size);let pos=0;
 for(const chunk of chunks){data.set(chunk,pos);pos+=chunk.byteLength;}
 if(new TextDecoder().decode(data.subarray(0,5))!=="%PDF-")throw Error("Invalid PDF");
 // Reject if the file was moved out of the selected folder or download access
 // was removed during the provider request.
 await metadata(ref,token,fetcher);
 return data;
}

/** Approvals bind an exact saved navigation destination to the entire layout
 * revision. In particular a change to page/section/button visibility cannot
 * widen the audience of a previously approved private Google resource. */
export async function approvalSignature(layout:{revision?:unknown},b:Button){
 if(!Number.isInteger(layout?.revision)||Number(layout.revision)<0)throw Error("Invalid layout revision");
 const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([layout.revision,b.id,b.kind,b.target]))));
 return Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("");
}
export async function approvalCandidates(layout:unknown){
 const value=layout as {revision?:unknown;items?:unknown};
 if(!value||!Array.isArray(value.items)||!Number.isInteger(value.revision))throw Error("Invalid layout");
 const result:{id:string;label:string;audience:string;signature:string}[]=[];
 const roles=(r:unknown)=>Array.isArray(r)&&r.length?r.filter(x=>typeof x==="string").join(", "):"Everyone";
 for(const item of value.items){
  if(!item||item.hidden===true||!Array.isArray(item.sections))continue;
  for(const section of item.sections){
   if(!section||section.hidden===true||!Array.isArray(section.buttons))continue;
   for(const entry of section.buttons){
    if(!entry||entry.hidden===true||typeof entry.id!=="string")continue;
    const b=visibleButton(value,entry.id);
    if(!b||!(b.kind==="google-folder"?visibleNavigationFolder(value,b.id):fileRef(b.target)))continue;
    result.push({id:b.id,label:[item.label,section.label,entry.label].map(x=>String(x||"")).join(" / "),
     audience:"Page: "+roles(item.roles)+"; Button: "+roles(entry.roles),signature:await approvalSignature(value,b)});
    if(result.length>500)throw Error("Review capacity exceeded");
   }
  }
 }
 return result;
}
