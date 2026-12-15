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


test("Google Drive File recognizes full Google file URLs and rejects unsafe or folder links",()=>{
 const {fileUrlLinks,docLinks,fileLinks}=require("../docs/google-destination-viewer-v1.js");
 const id="fictional-file-id-123";
 const host="https://docs.google.com/";
 const doc=fileUrlLinks(host+"document/u/0/d/"+id+"/edit?tab=t.abc");
 assert.equal(doc.type,"document");
 assert.equal(doc.preview,host+"document/d/"+id+"/preview?tab=t.abc");
 assert.equal(docLinks(host+"document/d/"+id+"/edit").print,host+"document/d/"+id+"/export?format=pdf");
 const sheet=fileUrlLinks(host+"spreadsheets/d/"+id+"/edit?resourcekey=abc#gid=321");
 assert.equal(sheet.preview,host+"spreadsheets/d/"+id+"/preview?resourcekey=abc&gid=321#gid=321");
 assert.equal(sheet.print,host+"spreadsheets/d/"+id+"/export?resourcekey=abc&gid=321&format=pdf");
 assert.equal(docLinks(sheet.original),null);
 const slides=fileUrlLinks(host+"presentation/d/"+id+"/edit#slide=id.test");
 assert.equal(slides.preview,host+"presentation/d/"+id+"/preview#slide=id.test");
 assert.equal(slides.print,host+"presentation/d/"+id+"/export/pdf");
 const form=fileUrlLinks(host+"forms/d/e/"+id+"/viewform?entry.1=hello");
 assert.equal(form.preview,host+"forms/d/e/"+id+"/viewform?entry.1=hello&embedded=true");
 assert.equal(form.print,undefined);
 const drive=fileUrlLinks("https://drive.google.com/file/d/"+id+"/view?resourcekey=abc");
 assert.equal(drive.preview,"https://drive.google.com/file/d/"+id+"/preview?resourcekey=abc");
 assert.equal(fileUrlLinks("https://drive.google.com/open?id="+id).type,"drive");
 assert.equal(fileLinks({id,name:"Fixture sheet",url:"https://drive.google.com/open?id="+id,mime_type:"application/vnd.google-apps.spreadsheet"}).type,"spreadsheets");
 for(const bad of ["https://drive.google.com/drive/folders/"+id,"http://docs.google.com/document/d/"+id,"https://docs.google.com.invalid/document/d/"+id,"https://user@docs.google.com/document/d/"+id,"https://docs.google.com/spreadsheets/d/"+id+"/edit?gid=1#gid=2","https://drive.google.com/open?id="+id+"&id=another-file-id","https://docs.google.com/document/d/"+id+"/edit?resourcekey=a&resourcekey=b"])assert.equal(fileUrlLinks(bad),null,bad);
});
