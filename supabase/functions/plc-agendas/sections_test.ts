import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { groupAgendaSections } from "./sections.ts";
import type { AgendaBlock } from "./document_parser.ts";
Deno.test("section grouping retains the exact source order and content",()=>{
 const b=(text:string,level?:number):AgendaBlock=>({kind:"paragraph",text,path:text,nestingLevel:level});
 const input=[b("Title\n"),b("Opening (SPL)\u000bPledge\n",0),b("Event Planning (SPL)\n",0),b("Trip\u000bDetails\n",1),b("Unrecognized heading\n",0),b("SPL Report:\n",0)];
 const result=groupAgendaSections(input);
 assertEquals(result.sections.map(s=>s.key),["unclassified","opening","events","spl"]);
 assertEquals(result.sections.flatMap(s=>s.blocks),input);
 assertEquals(result.sections[2].blocks.length,3);
});
Deno.test("repeated headings are retained and flagged",()=>{
 const result=groupAgendaSections([{kind:"paragraph",text:"New Business\n",path:"one",nestingLevel:0},{kind:"paragraph",text:"New Business\n",path:"two",nestingLevel:0}]);
 assertEquals(result.sections.length,2);
 assertEquals(result.warnings.some(w=>w.includes("Repeated")),true);
});
