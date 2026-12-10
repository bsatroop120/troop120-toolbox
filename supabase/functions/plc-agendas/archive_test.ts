import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { agendaYearMonth, archiveYears } from "./archive.ts";
Deno.test("direct documents add years alongside existing year folders",()=>{
 const files=[{id:"one",name:"11 PLC Agenda 2026"},{id:"two",name:"10 PLC Agenda 2026"},{id:"other",name:"Minutes"}];
 assertEquals(archiveYears(["2025","2026"],files),["2026","2025"]);
 assertEquals(agendaYearMonth(files[0].name),{year:"2026",month:11});
 assertEquals(agendaYearMonth("13 PLC Agenda 2026"),null);
});
