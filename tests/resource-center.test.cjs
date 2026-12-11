"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=p=>fs.readFileSync(path.join(__dirname,"../docs",p),"utf8");
test("Resource Center routes all remaining resource entries and retires Uniform Guide",()=>{
 const html=read("index.html"),app=read(activeAsset("app-email-auth","js")),resources=read(activeAsset("resources","js")),quick=read(activeAsset("quick-access","js"));
 for(const js of [app,resources,quick,read(activeAsset("whats-new","js"))])new vm.Script(js);
 const nav=html.match(/<aside id="resources-navigation"[\s\S]*?<\/aside>/)[0];
 assert.match(nav,/<nav><button type="button" id="resources-center-nav"/);
 const panel=html.match(/<section id="resource-center-panel"[\s\S]*?<\/section>/)[0];
 const required=["resources-annual-calendar-nav","resources-eagles-nav","resources-bylaws-nav","resources-policy-nav","resources-trip-nav","resources-camping-nav","resources-road-eagle-nav","resources-venmo-nav"];
 for(const target of required){assert.ok(nav.includes('id="'+target+'"'));assert.ok(panel.includes('data-resource-target="'+target+'"'));}
 for(const match of panel.matchAll(/data-resource-target="([^"]+)"/g))assert.ok(nav.includes('id="'+match[1]+'"'),"Missing submenu destination "+match[1]);
 assert.ok(app.includes('allowedPanels.has("resource-center-panel")')&&app.includes('el(card.dataset.resourceTarget).click()'));
 assert.match(panel,/https:\/\/bsatroop120\.github\.io\/scout-certificate\//);
 for(const source of [nav,panel,resources,quick])assert.doesNotMatch(source,/Uniform Guide|uniform-guide/);
 assert.match(app,/allowedPanels\.add\("resource-center-panel"\)/);
 assert.match(app,/openPanel\("resource-center-panel",null,"troop"\)/);
 assert.match(quick,/"key":"resources","title":"Troop Desk","icon":"book","panel":"resource-center-panel"/);
 assert.match(quick,/retiredKeys=new Set\(\["uniform"/);
});

test("Troop Desk retains stable resource keys and routes on desktop and mobile",()=>{
 const html=read("index.html"),app=read(activeAsset("app-email-auth","js")),quick=read(activeAsset("quick-access","js"));
 assert.ok(html.includes('id="resource-center-title">Troop Desk</h2>'));
 assert.ok(app.includes('["resources","Troop Desk",'));
 assert.ok(quick.includes('|Dashboard|Troop Desk|My Scouts|'));
 assert.ok((html.match(/Back to Troop Desk/g)||[]).length>=5,"Existing back links must be preserved");
 assert.doesNotMatch(html,/Back to Resources/);
 for(const file of [activeAsset("app-email-auth","js"),activeAsset("quick-access","js"),activeAsset("resources","js")])assert.ok(html.includes("./"+file));
});

test("Manage Resources exposes supported placements and loads saved Playbook links",()=>{
 const html=read("index.html"),app=read(activeAsset("app-email-auth","js")),resources=read(activeAsset("resources","js")),mobile=read(activeAsset("mobile-section-cards","js"));
 for(const [key,label] of [["advancement-resources","My Advancement - Playbook"],["camping-gear","Troop Desk - Camping Gear"],["eagle-source","Troop Desk - Trail to Eagle"],["troop-services","Troop Desk - Troop Services"]]){
   assert.ok(resources.includes(JSON.stringify([key,label])));
   assert.equal(html.split('<option value="'+key+'">'+label+'</option>').length-1,2);
 }
 assert.match(html,/<nav id="advancement-playbook-links" aria-label="Playbook">/);
 assert.match(app,/if\(id==="advancement-panel"\)void resources.openPlaybook\(\);else resources.closePlaybook\(\)/);
 assert.match(resources,/eq\("unit_id",u\).eq\("category","advancement-resources"\)/);
 assert.match(resources,/link.rel="noopener noreferrer"/);
 assert.match(mobile,/observe\(playbook,\{childList:true,subtree:true\}\)/);
 new vm.Script(mobile);
});

test("Resource Management supports safe custom section placement in both member areas",()=>{
 const html=read("index.html"),app=read(activeAsset("app-email-auth","js")),resources=read(activeAsset("resources","js")),mobile=read(activeAsset("mobile-section-cards","js")),css=read(activeAsset("mobile-section-cards","css"));
 for(const id of ["resource-section-manager","resource-section-form","resource-section-area","resource-section-title","resource-section-list","troop-desk-services-grid"])assert.ok(html.includes('id="'+id+'"'));
 assert.match(resources,/from\("toolbox_resource_sections"\)/);
 assert.match(resources,/rpc\("add_toolbox_resource_section"/);
 assert.match(resources,/rpc\("remove_toolbox_resource_section"/);
 assert.match(resources,/rows.some\(row=>row.category===sectionKey\(section\)\)/);
 assert.match(resources,/placements=custom.filter\(row=>row.area==="advancement"\)/);
 assert.match(resources,/placements=custom.filter\(row=>row.area==="troop-desk"\)/);
 assert.match(resources,/row.category==="troop-services"/);
 assert.match(app,/if\(id==="resource-center-panel"\)void resources.openDesk\(\);else resources.closeDesk\(\)/);
 assert.match(mobile,/data-custom-mobile-group/);
 assert.match(css,/nav\[data-custom-advancement-section\]\[data-mobile-current\]/);
 const sql=fs.readFileSync(path.join(__dirname,"../supabase/migrations/20261211121807_resource_sections.sql"),"utf8");
 assert.match(sql,/enable row level security/);
 assert.match(sql,/foreign key\(unit_id,custom_section_id\)[\s\S]*on delete restrict/);
 assert.match(sql,/lock_unit_permission\(p_unit_id,'resources'\)/);
 assert.match(sql,/revoke all on function public.add_toolbox_resource_section/);
});
