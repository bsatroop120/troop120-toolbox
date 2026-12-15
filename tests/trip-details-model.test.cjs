"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const m=require("../docs/trip-details-model-v1.js");
test("Manual values persist across source changes, including deliberate blanks",()=>{
 let overrides=m.setOverride({},"pickup_location","");
 assert.deepEqual(m.resolveField("pickup_location",{pickup_location:"Original"},overrides),{source:"manual",value:""});
 assert.deepEqual(m.resolveField("pickup_location",{pickup_location:"Updated"},overrides),{source:"manual",value:""});
 overrides=m.resetOverride(overrides,"pickup_location");
 assert.deepEqual(m.resolveField("pickup_location",{pickup_location:"Updated"},overrides),{source:"automatic",value:"Updated"});
});
test("One standard layout accepts custom sections and fields with stable IDs",()=>{
 const layout=m.defaultLayout();
 layout.sections.push({id:"extras",label:"Extras",fields:[{id:"custom_reminder",label:"Reminder",type:"textarea",width:8,rows:4}]});
 layout.sections[0].fields.reverse();
 assert.deepEqual(m.validateLayout(layout),layout);
 layout.sections[1].fields.push({...layout.sections[0].fields[0]});
 assert.throws(()=>m.validateLayout(layout));
 assert.throws(()=>m.setOverride({},"constructor","unsafe"));
});
test("Attendance lists only Going members and does not disclose unshared adult contact information",()=>{
 const rows=[
  {id:"a",name:"Scout A",type:"youth",status:"going",phone:"private"},
  {id:"b",name:"Adult B",type:"adult",status:"going",phone:"private",share_phone:false,certifications:[{name:"CPR",current:true,share_with_troop:true},{name:"First Aid",current:false,share_with_troop:true},{name:"Private certification",current:true}]},
  {id:"c",name:"Adult C",type:"adult",status:"going",phone:"shared",share_phone:true,passenger_capacity:3},
  {id:"d",name:"Scout D",type:"youth",status:"not_going"},
  {id:"e",name:"System",type:"adult",status:"going",system_account:true},
  {id:"a",name:"Scout A",type:"youth",status:"going"}];
 assert.deepEqual(m.attending(rows),{scouts:[{id:"a",name:"Scout A"}],adults:[{id:"b",name:"Adult B",certifications:[{name:"CPR"}]},{id:"c",name:"Adult C",phone:"shared",passenger_capacity:3}]});
 const attendance=m.attendanceFields(rows);
 assert.deepEqual(attendance,{...m.attending(rows),scout_count:1,adult_count:2,attendee_count:3});
 assert.equal(m.attendanceFields([]).attendee_count,0);
});
test("A historical snapshot preserves values and layout independently of future updates",()=>{
 const layout=m.defaultLayout(),automatic={title:"Campout",adults:[{id:"a",name:"Adult A"}]},overrides={notes:"Bring water"};
 const saved=m.snapshot({layout,automatic,overrides,capturedAt:"2026-12-20T16:00:00Z"});
 layout.sections[0].label="Renamed";automatic.adults[0].name="Changed";overrides.notes="Changed";
 assert.equal(saved.layout.sections[0].label,"Event");
 assert.equal(saved.values.adults.value[0].name,"Adult A");
 assert.equal(saved.values.notes.value,"Bring water");
});
