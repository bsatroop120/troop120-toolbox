import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { participation, type RecordedActivity } from "./participation.ts";
const activities: RecordedActivity[]=[
 {date:"2026-11-01",kind:"meeting",cancelled:false,recorded:true,roster:[{memberId:"a",patrolId:"p",status:"present"},{memberId:"b",patrolId:"p",status:"excused"}]},
 {date:"2026-11-08",kind:"meeting",cancelled:false,recorded:true,roster:[{memberId:"a",patrolId:"p",status:"absent"},{memberId:"b",patrolId:"p",status:"unmarked"}]},
 {date:"2026-11-09",kind:"event",cancelled:true,recorded:true,roster:[{memberId:"a",patrolId:"p",status:"present"}]},
 {date:"2026-11-10",kind:"meeting",cancelled:false,recorded:false,roster:[{memberId:"a",patrolId:"p",status:"present"}]}
];
Deno.test("counts only recorded roster entries and treats excused as absent",()=>{
 assertEquals(participation(activities,{start:"2026-11-01",end:"2026-11-30",kind:"meeting",patrolId:"p"}),{present:1,eligible:3,percent:33.3});
 assertEquals(participation(activities,{start:"2026-11-01",end:"2026-11-30",kind:"meeting",memberId:"a"}),{present:1,eligible:2,percent:50});
});
Deno.test("distinguishes no eligible records from zero participation",()=>{
 assertEquals(participation(activities,{start:"2026-11-01",end:"2026-11-30",kind:"event"}),{present:0,eligible:0,percent:null});
});
