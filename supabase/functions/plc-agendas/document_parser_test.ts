import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseAgendaDocument } from "./document_parser.ts";

Deno.test("preserves soft breaks, text runs and list nesting", () => {
  const result=parseAgendaDocument({tabs:[{documentTab:{body:{content:[
    {paragraph:{bullet:{listId:"list",nestingLevel:1},elements:[
      {textRun:{content:"Event heading\u000b"}},{textRun:{content:"Details\u000b\n"}}
    ]}}
  ]}}}]});
  assertEquals(result.blocks[0].text,"Event heading\u000bDetails\u000b\n");
  assertEquals(result.blocks[0].nestingLevel,1);
  assertEquals(result.warnings,[]);
});
Deno.test("flags unsupported elements and retains table text", () => {
  const result=parseAgendaDocument({body:{content:[{table:{tableRows:[{tableCells:[{content:[
    {paragraph:{elements:[{textRun:{content:"Cell\n"}},{inlineObjectElement:{}}]}}
  ]}]}]}},{unknown:{}}]}});
  assert(result.warnings.length>=3);
  assert(result.blocks.some(b=>b.text==="Cell\n"));
});
Deno.test("includes nested document tabs",()=>{
 const p=(text:string)=>({paragraph:{elements:[{textRun:{content:text}}]}});
 const result=parseAgendaDocument({tabs:[{documentTab:{body:{content:[p("parent")]}},childTabs:[{documentTab:{body:{content:[p("child")]}}}]}]});
 assertEquals(result.blocks.map(b=>b.text),["parent","child"]);
});
