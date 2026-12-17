"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {compatible}=require("../docs/dashboard-resource-assignments-v1.js");
const read=file=>fs.readFileSync(path.join(__dirname,"../",file),"utf8");
test("only supported existing resource records can be assigned to document cards",()=>{
 const id="11111111-1111-1111-1111-111111111111";
 for(const card_type of ["written","native-upload","connected-folder","google-doc"])assert.equal(compatible({id,title:"Fixture",card_type}),true,card_type);
 assert.equal(compatible({id,title:"Google file",card_type:"link",url:"https://docs.google.com/document/d/example"}),true);
 assert.equal(compatible({id,title:"Checklist",card_type:"checklist"}),false);
 assert.equal(compatible({id,title:"Website",card_type:"link",url:"https://example.invalid"}),false);
 assert.equal(compatible({id,title:"Plain",card_type:null,body:"Stored text"}),true);
});
test("Dashboard assignments preserve legacy cards unless an authorized compatible resource is selected",()=>{
 const dashboard=read("docs/dashboard-v17.js"),admin=read("docs/dashboard-resource-assignments-v1.js"),sql=read("supabase/migrations/20261216210000_dashboard_resource_assignments.sql"),html=read("docs/index.html");
 assert.match(dashboard,/if\(assignedResources\.has\("meeting-plans"\)\)return/);
 assert.match(dashboard,/if\(assignedResources\.has\("plc-agenda"\)\)return/);
 assert.match(dashboard,/if\(assignedResources\.has\("plc-minutes"\)\)return/);
 assert.match(dashboard,/const slot=\{meetings:"meeting-plans",plc:"plc-agenda",minutes:"plc-minutes"\}/);
 assert.match(admin,/Use current archive/);
 assert.match(sql,/on delete set null/);
 assert.match(sql,/admin_layout_resource_visible/);
 assert.match(sql,/lock_unit_permission\(p_unit_id,'resources'\)/);
 assert.match(html,/dashboard-resource-assignments-v1/);
});
