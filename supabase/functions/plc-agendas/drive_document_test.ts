import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AgendaReadError, parseDriveHtml, readAgendaDocument } from "./drive_document.ts";
import { groupAgendaSections } from "./sections.ts";
const docId="fictional_document_123",headers={Authorization:"Bearer fictional"};
const sample='<html><head><style>.ignore{color:red}</style></head><body><ol class="lst-kix_fixture-0"><li><span>Opening</span><br>Welcome</li><li>Attendance</li></ol><ol class="lst-kix_fixture-1"><li>Fictional attendance</li></ol><ol class="lst-kix_fixture-0"><li>Event Planning</li><li>Old Business<ol><li>Review &amp; discuss</li></ol></li></ol><table><tr><td><p>Table note</p></td></tr></table><p><img alt="Fictional picture" src="https://example.invalid/image">Text</p><script>DO NOT IMPORT</script></body></html>';
Deno.test("Drive export preserves top-level sections, nested lists, breaks and escaped text",()=>{
 const parsed=parseDriveHtml(sample);
 assertEquals(parsed.blocks.filter(b=>b.kind==="paragraph").slice(0,6).map(b=>[b.text,b.nestingLevel]),[
  ["Opening\u000bWelcome\n",0],["Attendance\n",0],["Fictional attendance\n",1],["Event Planning\n",0],["Old Business\n",0],["Review & discuss\n",1]
 ]);
 assert(parsed.blocks.some(b=>b.text==="Table note\n"));
 assert(parsed.warnings.some(x=>x.includes("Table requires review")));
 assert(parsed.warnings.some(x=>x.includes("Unsupported img")));
 assert(!parsed.blocks.some(b=>b.text.includes("DO NOT IMPORT")));
 const grouped=groupAgendaSections(parsed.blocks);
 assertEquals(grouped.sections.map(s=>s.key),["opening","attendance","events","old"]);
 assertEquals(grouped.sections[1].blocks[1].text,"Fictional attendance\n");
});
Deno.test("primary Docs API succeeds without Drive export",async()=>{
 const calls:string[]=[];
 const result=await readAgendaDocument(docId,headers,async(url,opts)=>{
  calls.push(url);assertEquals(opts?.headers,headers);
  return Response.json({body:{content:[{paragraph:{bullet:{nestingLevel:0},elements:[{textRun:{content:"Opening\n"}}]}}]}});
 });
 assertEquals(calls.length,1);assert(calls[0].startsWith("https://docs.googleapis.com/"));
 assertEquals(result.blocks[0].text,"Opening\n");assertEquals(result.warnings,[]);
});
Deno.test("disabled Docs API uses authorized Drive export with the same headers",async()=>{
 const calls:string[]=[];
 const result=await readAgendaDocument(docId,headers,async(url,opts)=>{
  calls.push(url);assertEquals(opts?.headers,headers);
  return calls.length===1?Response.json({error:{details:[{reason:"SERVICE_DISABLED"}]}},{status:403}):new Response(sample);
 });
 assertEquals(calls.length,2);assert(calls[1].startsWith("https://www.googleapis.com/drive/v3/files/"+docId+"/export?"));
 assertEquals(new URL(calls[1]).searchParams.get("mimeType"),"text/html");
 assertEquals(result.blocks[0].nestingLevel,0);assert(result.warnings[0].includes("review")||result.warnings[0].includes("Review"));
});
Deno.test("access denials never try an alternative read API",async()=>{
 for(const status of [401,403,404]){
  let count=0;
  const error=await assertRejects(()=>readAgendaDocument(docId,headers,async()=>{
   count++;return Response.json({error:{errors:[{reason:"forbidden"}]}},{status});
  }),AgendaReadError);
  assertEquals(error.code,"AGENDA_DOCUMENT_ACCESS");assertEquals(count,1);
 }
});
Deno.test("upstream outages can fall back, but Drive export failures remain explicit",async()=>{
 let count=0;
 const error=await assertRejects(()=>readAgendaDocument(docId,headers,async()=>{
  count++;return count===1?new Response("",{status:503}):new Response("",{status:403});
 }),AgendaReadError);
 assertEquals(count,2);assertEquals(error.code,"AGENDA_DOCUMENT_ACCESS");
});
Deno.test("empty and oversized imports are rejected",async()=>{
 for(const body of ["<p></p>","<p>"+"x".repeat(1_000_001)+"</p>"]){
  let count=0;
  const e=await assertRejects(()=>readAgendaDocument(docId,headers,async()=>++count===1?new Response("",{status:503}):new Response(body)),AgendaReadError);
  assert(["AGENDA_TOO_LARGE","AGENDA_EMPTY"].includes(e.code));
 }
});
