import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { reconcileAgenda, type AgendaItem } from "./reconcile.ts";
Deno.test("reorders matching notes, retains manual items and exposes removals",()=>{
 const existing: AgendaItem[]=[{id:"a",text:"A",notes:"note A",source:"agenda"},{id:"b",text:"B",notes:"note B",source:"agenda"},{id:"m",text:"Manual",notes:"mine",source:"manual"}];
 const result=reconcileAgenda(existing,[{text:"B"},{text:"New"}],()=>"new");
 assertEquals(result.items.map(x=>[x.id,x.notes]),[["b","note B"],["new",""],["m","mine"]]);
 assertEquals(result.removed.map(x=>x.id),["a"]);
});
Deno.test("duplicate content is explicitly ambiguous",()=>{
 const result=reconcileAgenda([{id:"a",text:"same",notes:"important",source:"agenda"}],[{text:"same"},{text:"same"}],()=>crypto.randomUUID());
 assertEquals(result.ambiguous,["same"]);
 assertEquals(result.removed[0].notes,"important");
});
