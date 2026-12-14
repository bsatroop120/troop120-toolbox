import { validateFile, readBounded, decodeDocumentBase64, maxBytes } from "./files.ts";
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

Deno.test("document decoding checks exact byte count without large iterable conversion",()=>{
 const exact="eHh4".repeat(Math.floor(maxBytes/3))+"eHg=";
 const oversized="eHh4".repeat(Math.ceil(maxBytes/3));
 assert(exact.length===oversized.length);
 assert(decodeDocumentBase64(oversized)===null);
 const valid=decodeDocumentBase64(exact);
 assert(valid?.length===maxBytes&&valid[0]===120&&valid[maxBytes-1]===120);
 for(const value of ["","YQ","YQ===","Y Q=","Y=Q=","!!!!",null])assert(decodeDocumentBase64(value)===null);
 assert(decodeDocumentBase64("YQ==")?.[0]===97);
});
