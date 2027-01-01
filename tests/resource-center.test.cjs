"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=p=>fs.readFileSync(path.join(__dirname,"../docs",p),"utf8");
test("Resource Center routes all remaining resource entries and retires Uniform Guide and legacy Bylaws",()=>{
 const html=read("index.html"),app=read(activeAsset("app-email-auth","js")),resources=read(activeAsset("resources","js")),quick=read(activeAsset("quick-access","js"));
 for(const js of [app,resources,quick,read(activeAsset("whats-new","js"))])new vm.Script(js);
 const nav=html.match(/<aside id="resources-navigation"[\s\S]*?<\/aside>/)[0];
 assert.match(nav,/<nav><button type="button" id="resources-center-nav"/);
 const panel=html.match(/<section id="resource-center-panel"[\s\S]*?<\/section>/)[0];
 const required=["resources-annual-calendar-nav","resources-eagles-nav","resources-road-eagle-nav","resources-venmo-nav"];
 for(const target of required){assert.ok(nav.includes('id="'+target+'"'));assert.ok(panel.includes('data-resource-target="'+target+'"'));}
 assert.ok(nav.includes('id="resources-trip-nav"')&&!panel.includes('data-resource-target="resources-trip-nav"'),"Trip Planner route remains but card moves to PLC & Leadership");
 for(const target of ["resources-policy-nav","resources-camping-nav"]){assert.ok(nav.includes('id="'+target+'"'),"Preserve underlying destination");assert.ok(!panel.includes('data-resource-target="'+target+'"'),"Retired native card cannot reappear");}
 for(const match of panel.matchAll(/data-resource-target="([^"]+)"/g))assert.ok(nav.includes('id="'+match[1]+'"'),"Missing submenu destination "+match[1]);
 assert.ok(app.includes('allowedPanels.has("resource-center-panel")')&&app.includes('el(card.dataset.resourceTarget).click()'));
 assert.match(panel,/https:\/\/bsatroop120\.github\.io\/scout-certificate\//);
 for(const source of [nav,panel,resources,quick])assert.doesNotMatch(source,/Uniform Guide|uniform-guide/);
 for(const source of [html,app,resources,quick,read(activeAsset("administration-layout","js")),read(activeAsset("admin-navigation","js")),read(activeAsset("administration-workspace","js"))])assert.doesNotMatch(source,/resources-bylaws-nav|resource-admin-bylaws-nav|bylaws-panel|bylaws-refresh|\["desk","information","bylaws"/);
 assert.match(app,/tool\[0\]==="resources"\?"resource-center-panel"/);
 assert.match(quick,/retiredKeys=new Set\(\["uniform","bylaws"/);
 assert.ok(html.includes('id="policy-reader"')&&html.includes('id="handbook-reader"'),"Shared document readers remain");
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

test("Sites & Resources is rendered only from Navigation & Resources assignments",()=>{
 const html=read("index.html"),app=read(activeAsset("app-email-auth","js")),resources=read(activeAsset("resources","js")),mobile=read(activeAsset("mobile-section-cards","js"));
 for(const [key,label] of [["advancement-resources","My Advancement - Sites & Resources"],["camping-gear","Troop Desk - Camping Gear"],["eagle-source","Troop Desk - Trail to Eagle"],["troop-services","Troop Desk - Troop Services"]]){
   assert.ok(resources.includes(JSON.stringify([key,label])));
   assert.equal(html.split('<option value="'+key+'">'+label.replace('&','&amp;')+'</option>').length-1,2);
 }
 assert.match(html,/<nav id="advancement-resource-links" aria-label="Sites &amp; Resources">/);
 assert.doesNotMatch(app,/openAdvancementResources|closeAdvancementResources/);
 assert.doesNotMatch(resources,/openAdvancementResources|closeAdvancementResources|savedAdvancementResource|function navResource\(/);
 assert.match(resources,/link.rel="noopener noreferrer"/);
 assert.match(read(activeAsset("administration-layout","js")),/section\.buttons\.filter/);
 new vm.Script(mobile);
});

test("Resource Management retains saved content and custom Troop Desk placement",()=>{
 const html=read("index.html"),app=read(activeAsset("app-email-auth","js")),resources=read(activeAsset("resources","js")),mobile=read(activeAsset("mobile-section-cards","js")),css=read(activeAsset("mobile-section-cards","css"));
 for(const id of ["resource-section-manager","resource-section-form","resource-section-area","resource-section-title","resource-section-list","troop-desk-services-grid"])assert.ok(html.includes('id="'+id+'"'));
 assert.match(resources,/from\("toolbox_resource_sections"\)/);
 assert.match(resources,/rpc\("add_toolbox_resource_section"/);
 assert.match(resources,/rpc\("remove_toolbox_resource_section"/);
 assert.match(resources,/rows.some\(row=>row.category===sectionKey\(section\)\)/);
 assert.match(resources,/placements=custom.filter\(row=>row.area==="troop-desk"\)/);
 assert.match(resources,/row.category==="troop-services"/);
 assert.match(app,/if\(id==="resource-center-panel"\)void resources.openDesk\(\);else resources.closeDesk\(\)/);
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

test("Packing Lists legacy Google folder viewer navigates nested paths, previews documents and ignores stale responses",async()=>{
 class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.textContent="";this.attrs={};this.hidden=false;this.isConnected=true;this.classList={add(){},remove(){}};}
  append(...nodes){this.children.push(...nodes);}
  prepend(...nodes){this.children.unshift(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(k,f){this[k]=f;}
  getClientRects(){return [1];}
  matches(){return true;}
  contains(){return true;}
  querySelectorAll(){return [];}
  focus(){}
  remove(){this.isConnected=false;}
 }
 const source=new Element("section"),workspace=new Element("main"),container=new Element("div"),dialog=new Element("dialog");
 source.id="packing-panel"; // The original navigation is deliberately retained here.
 workspace.append(source);
 const document={activeElement:new Element("button"),createElement:t=>new Element(t),createTextNode:t=>t,querySelector:()=>workspace,addEventListener(){}};
 container.ownerDocument=document;
 const context={document,URL,URLSearchParams,MutationObserver:class{observe(){}}};
 vm.runInNewContext(read("google-destination-viewer-v1.js"),context);
 const year="year_folder_12345",month="month_folder_12345",file="document_12345";
 const f=(id,name,mime_type)=>({id,name,mime_type,url:"https://drive.google.com/open?id="+id});
 const folder=(id,name)=>f(id,name,"application/vnd.google-apps.folder");
 const pdf=f(file,"Agenda.pdf","application/pdf");
 const calls=[],pending=[];
 const client={functions:{invoke:(_name,{body})=>{calls.push(JSON.parse(JSON.stringify(body.folder_path)));return new Promise(resolve=>pending.push(resolve));}}};
 const viewer=context.createBasecampGoogleDestinationViewer({dialog,container,client,getUnit:()=>"unit",getGeneration:()=>1});
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const reply=async files=>{pending.shift()({data:{files}});await tick();};
 const find=(node,fn)=>node&&typeof node==="object"&&(fn(node)?node:node.children?.map(c=>find(c,fn)).find(Boolean));
 const button=label=>find(source,n=>n.tagName==="button"&&(n.attrs["aria-label"]===label||n.textContent===label));
 const click=label=>{const b=button(label);assert.ok(b,label);b.click();};
 assert.ok(viewer.open({kind:"google-folder",id:"button",label:"PLC Agenda #2"},()=>true));
 await reply([folder(year,"2026")]);
 click("Open folder 2026");await reply([folder(month,"December"),pdf]);
 click("Open folder December");await reply([pdf]);
 click("Agenda.pdf");
 const frame=find(source,n=>n.tagName==="iframe");
 assert.equal(frame.src,"https://drive.google.com/file/d/"+file+"/preview");
 click("Back to folder");await reply([pdf]);
 click("Back to parent folder");await reply([folder(month,"December"),pdf]);
 click("Open folder December");
 // A parent click while the child request is unresolved must win.
 click("Back to parent folder");
 await reply([pdf]);await reply([folder(month,"December"),pdf]);
 assert.ok(button("Open folder December"));
 click("Back to parent folder");await reply([folder(year,"2026")]);
 assert.ok(button("Open folder 2026"));
 assert.deepEqual(calls,[[],[year],[year,month],[year,month],[year],[year,month],[year],[]]);
 click("Open folder 2026");
 pending.shift()({error:{context:{json:async()=>({code:"drive_folder_inaccessible"})}}});
 await tick();
 assert.ok(button("Back to parent folder"));assert.ok(button("Retry"));
 click("Back to parent folder");await reply([]);assert.ok(find(source,n=>n.textContent==="No supported documents or subfolders in this folder."));
});


test("Retired native shortcuts are not seeded; shared destinations and Dashboard-only assignments remain",()=>{
 const html=read("index.html"),app=read(activeAsset("app-email-auth","js")),resources=read(activeAsset("resources","js")),layout=read(activeAsset("administration-layout","js"));
 const catalog=layout.slice(layout.indexOf("const nativeCatalog="),layout.indexOf("const onboardingSections"));
 for(const key of ["meeting-plans","committee-minutes","camping-gear","electronic-use-policy"]){
  assert.ok(!catalog.includes('"'+key+'"'),"Retired native key: "+key);
  assert.ok(app.includes('"'+key+'":'),"Shared tool destination remains: "+key);
 }
 for(const selector of ['data-leadership-card="meetings"','data-leadership-card="committee-minutes"','data-resource-target="resources-camping-nav"','data-resource-target="resources-policy-nav"'])assert.ok(!html.includes(selector),"No retired static card: "+selector);
 assert.match(catalog,/"plc-minutes"/);assert.match(catalog,/"annual-calendar"/);
 assert.ok(!resources.includes('builtins:["Meeting Plans"'));
 const context={window:{}};vm.createContext(context);vm.runInContext(layout,context);
 const api=context.window.BasecampNavigationPlacement;
 const dashboard={id:"existing-dashboard",label:"Meeting Plans",kind:"tool",target:"meeting-plans",dashboard:true,dashboardOrder:1,display:"dashboard",hidden:false};
 const replacement={...dashboard,id:"custom-button",display:"page",dashboard:false};
 const section={id:"section",display:"both",buttons:[dashboard,replacement]},item={sections:[section]};
 assert.deepEqual(Array.from(api.visibleGroups(item,"page")[0].buttons,b=>b.id),["custom-button"]);
 assert.equal(api.visibleGroups(item,"nav").length,0);
 assert.equal(api.fits({display:"nav"},dashboard),true);
 assert.equal(api.locationOf(dashboard),"dashboard");
});


test("Troop History and Trip Planner preserve destination keys and default placement",()=>{
 const html=read("index.html"),app=read(activeAsset("app-email-auth","js")),layout=read(activeAsset("administration-layout","js"));
 const desk=html.match(/<section id="resource-center-panel"[\s\S]*?<\/section>/)[0];
 const program=html.match(/data-resource-builtin-section="program-planning"[\s\S]*?<\/div><\/div>/)[0];
 assert.match(desk,/id="trip-archive-open"[^>]*><span[^>]*>Troop History<\/span>/);
 assert.match(html,/id="trip-archive-heading">Troop History<\/h2>/);
 assert.match(program,/id="leadership-trip-planner"[^>]*>[\s\S]*?Trip Planner/);
 assert.equal((html.match(/id="leadership-trip-planner"/g)||[]).length,1);
 assert.match(layout,/\["desk","information","trip-archive","Troop History"/);
 assert.match(layout,/\["leadership","planning","trip-planner","Trip Planner"/);
 assert.match(app,/el\("leadership-trip-planner"\)\.hidden=!tripAllowed/);
 assert.match(app,/el\("leadership-trip-planner"\)\.addEventListener\("click",\(\)=>el\("resources-trip-nav"\)\.click\(\)\)/);
});
