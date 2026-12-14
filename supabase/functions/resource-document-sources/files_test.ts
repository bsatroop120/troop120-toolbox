import { validateFile, readBounded, readDocumentUpload, maxBytes, maxMetadataBytes } from "./files.ts";
const assert=(ok:unknown)=>{if(!ok)throw Error("Unexpected file validation result");};
const bytes=(s:string)=>new TextEncoder().encode(s);
Deno.test("file format checks reject forged MIME types, binary text and oversized files",()=>{
 assert(validateFile("plan.pdf","application/pdf",bytes("%PDF-1.7\n%%EOF")));
 assert(!validateFile("plan.pdf","application/pdf",bytes("<html>")));
 assert(!validateFile("plan.pdf","text/plain",bytes("%PDF-1.7\n%%EOF")));
 assert(validateFile("minutes.txt","text/plain",bytes("Meeting minutes\n")));
 assert(!validateFile("bad.txt","text/plain",new Uint8Array([1,0,2])));
 assert(!validateFile("../minutes.txt","text/plain",bytes("Test")));
 assert(!validateFile("huge.txt","text/plain",new Uint8Array(maxBytes+1)));
 assert(!validateFile("plan.docx","application/vnd.openxmlformats-officedocument.wordprocessingml.document",new Uint8Array([80,75,3,4])));
});
Deno.test("request reader enforces an actual byte limit",async()=>{
 assert(await readBounded(new Request("https://fixture.invalid",{method:"POST",body:"ok"}),2)==="ok");
 let rejected=false;
 try{await readBounded(new Request("https://fixture.invalid",{method:"POST",body:"too long"}),2);}catch{rejected=true;}
 assert(rejected);
});

Deno.test("binary document envelope accepts exact limit and rejects malformed or oversized files",async()=>{
 const metadata=JSON.stringify({action:"upload",file_name:"Fictional minutes.txt",mime_type:"text/plain"});
 function frame(meta:string,data:Uint8Array){
  const bytes=new TextEncoder().encode(meta);
  const head=new Uint8Array(4);new DataView(head.buffer).setUint32(0,bytes.length);
  return new Request("https://fixture.invalid",{method:"POST",body:new Blob([head,bytes,data as Uint8Array<ArrayBuffer>],{type:"application/octet-stream"})});
 }
 const exact=new Uint8Array(maxBytes);exact.fill(120);
 const got=await readDocumentUpload(frame(metadata,exact));
 assert(got.data.length===maxBytes&&got.data[0]===120&&got.data[maxBytes-1]===120&&got.fields.file_name==="Fictional minutes.txt");
 for(const request of [frame(metadata,new Uint8Array(maxBytes+1)),frame("x".repeat(maxMetadataBytes+1),new Uint8Array([1])),frame("[]",new Uint8Array([1])),frame(metadata,new Uint8Array(0)),new Request("https://fixture.invalid",{method:"POST",body:new Uint8Array([0,0,0,255,1,2])})]){
  let denied=false;try{await readDocumentUpload(request);}catch{denied=true;}assert(denied);
 }
 const mismatch=new Request("https://fixture.invalid",{method:"POST",headers:{"content-length":"1"},body:"ok"});
 let denied=false;try{await readBounded(mismatch,10);}catch{denied=true;}assert(denied);
});
