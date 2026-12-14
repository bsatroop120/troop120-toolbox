const types:Record<string,string>={
 pdf:"application/pdf",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
 xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation",
 jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",txt:"text/plain"
};
export const maxBytes=5000000;
// Check the decoded length, including padding, BEFORE decoding. MAX and
// MAX+1 can have the same encoded length. Avoid Uint8Array.from(string,...):
// its iterable conversion creates a large intermediate JS array.
export function decodeDocumentBase64(value:unknown):Uint8Array|null{
 if(typeof value!=="string"||value.length<4||value.length%4!==0||value.length>Math.ceil(maxBytes/3)*4)return null;
 const padding=value.endsWith("==")?2:value.endsWith("=")?1:0;
 const length=value.length/4*3-padding;
 if(length<1||length>maxBytes||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))return null;
 try{
  const binary=atob(value);
  if(binary.length!==length)return null;
  const result=new Uint8Array(length);
  for(let i=0;i<length;i++)result[i]=binary.charCodeAt(i);
  return result;
 }catch{return null;}
}
export const allowedMimes=[...new Set(Object.values(types))].sort();
const prefix=(b:Uint8Array,p:number[])=>p.every((x,i)=>b[i]===x);
const decoder=new TextDecoder("utf-8",{fatal:true});
// This is format screening, not malware scanning. Native files are served as
// attachments only. Inspect the Office ZIP central directory without expanding
// entries; reject macro projects, encrypted archives and traversal paths.
function officeZip(data:Uint8Array,extension:string){
 if(!prefix(data,[80,75,3,4])||data.length<22)return false;
 const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
 let end=-1;
 for(let i=data.length-22;i>=Math.max(0,data.length-65557);i--){
  if(view.getUint32(i,true)===0x06054b50&&i+22+view.getUint16(i+20,true)===data.length){end=i;break;}
 }
 if(end<0||view.getUint16(end+4,true)!==0||view.getUint16(end+6,true)!==0)return false;
 const count=view.getUint16(end+10,true),length=view.getUint32(end+12,true),start=view.getUint32(end+16,true);
 if(count!==view.getUint16(end+8,true)||count<1||count>5000||start+length!==end)return false;
 let cursor=start,total=0;const names=new Set<string>();
 for(let i=0;i<count;i++){
  if(cursor+46>end||view.getUint32(cursor,true)!==0x02014b50)return false;
  const flags=view.getUint16(cursor+8,true),size=view.getUint32(cursor+24,true),nameLen=view.getUint16(cursor+28,true),
  extraLen=view.getUint16(cursor+30,true),commentLen=view.getUint16(cursor+32,true);
  const next=cursor+46+nameLen+extraLen+commentLen;
  if(next>end||!nameLen||flags&1)return false;
  const name=decoder.decode(data.subarray(cursor+46,cursor+46+nameLen));
  if(name.startsWith("/")||name.includes("\\")||name.includes(":")||name.split("/").includes("..")||
     /[\u0000-\u001f\u007f]/.test(name)||/vbaProject\.bin$/i.test(name)||names.has(name))return false;
  names.add(name);total+=size;
  if(total>50000000)return false;
  cursor=next;
 }
 const main=extension==="docx"?"word/document.xml":extension==="xlsx"?"xl/workbook.xml":"ppt/presentation.xml";
 return cursor===end&&names.has("[Content_Types].xml")&&names.has(main);
}
export function validateFile(name:unknown,mime:unknown,data:Uint8Array){
 if(typeof name!=="string"||name!==name.trim()||!name||name.length>160||/[\u0000-\u001f\u007f/\\]/.test(name)||data.length<1||data.length>maxBytes)return false;
 const ext=name.toLowerCase().split(".").pop()||"";
 if(!Object.hasOwn(types,ext)||mime!==types[ext])return false;
 try{
  if(ext==="pdf")return prefix(data,[37,80,68,70,45])&&new TextDecoder().decode(data.subarray(Math.max(0,data.length-1024))).includes("%%EOF");
  if(ext==="jpg"||ext==="jpeg")return prefix(data,[255,216,255])&&data[data.length-2]===255&&data[data.length-1]===217;
  if(ext==="png")return prefix(data,[137,80,78,71,13,10,26,10]);
  if(ext==="txt")return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(decoder.decode(data));
  return officeZip(data,ext);
 }catch{return false;}
}
export async function readBounded(req:Request,max:number){
 const declared=req.headers.get("content-length");
 if(declared&&(!/^\d+$/.test(declared)||Number(declared)>max))throw Error("Request too large");
 const reader=req.body?.getReader();if(!reader)throw Error("Empty request");
 const chunks:Uint8Array[]=[];let count=0;
 try{
  while(true){const {value,done}=await reader.read();if(done)break;if(!value)continue;count+=value.length;
   if(count>max){await reader.cancel();throw Error("Request too large");}chunks.push(value);}
 }finally{reader.releaseLock();}
 const body=new Uint8Array(count);let offset=0;
 for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.length;}
 return decoder.decode(body);
}
