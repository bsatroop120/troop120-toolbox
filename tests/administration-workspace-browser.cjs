"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
const {activeAsset,linkedAssets}=require("./active-assets.cjs");

const files=["system-health","administration-workspace","administration-visibility","administration-layout"];
const html=fs.readFileSync("docs/index.html","utf8");

const photos=html.match(/<section id="photos-panel" hidden>[\s\S]*?<\/section>/)?.[0];
assert.ok(photos,"Use the real Pictures & Albums panel markup");
const leadership=html.slice(html.indexOf('<div id="leadership-center"'),html.indexOf('<button type="button" id="leadership-center-back"'));
assert.ok(leadership.includes('data-leadership-card="reports"'),"Use actual leadership grid markup");
const styles=linkedAssets(html)
  .filter(file=>file.endsWith(".css")).map(file=>fs.readFileSync("docs/"+file,"utf8"));
const body=`<html data-basecamp-theme="denim-linen"><body><main id="main" class="workspace"><div class="panel">
  <nav id="admin-navigation">
    <button data-panel="admin-panel" aria-current="page">Accounts &amp; Members</button>
    <button data-panel="resource-admin-panel">Manage Resources</button>
    <button data-panel="photos-panel">Pictures &amp; Albums</button>
    <button data-panel="attendance-admin-panel" hidden>Attendance</button>
    <button data-panel="leadership-reports-panel" data-tool="plc">PLC Settings</button>
    <button data-panel="quartermaster-admin-panel">Quartermaster</button>
    <button data-panel="roles-permissions-panel">Roles &amp; Permissions</button>
    <button data-panel="system-accounts-panel">System Accounts</button>
    <button data-panel="announcements-admin-panel">Announcements</button>
    <button data-panel="chat-admin-panel">Posts &amp; Chats</button>
    <button data-panel="system-health-panel">System Health</button>
    <button data-panel="calendar-sources-admin-panel" data-tool="sources">Calendar Sources</button>
    <button data-panel="calendar-sources-admin-panel">Annual Calendar</button>
    <button data-panel="google-calendar-admin-panel">Google Calendar</button>
  </nav>
  <section id="leadership-reports-panel" hidden>${leadership}</section>
  <section id="dashboard-panel" hidden><h2>Dashboard</h2><div class="dashboard-card-grid"><article class="dashboard-card"><h3>Announcements</h3><div id="dashboard-announcements"></div></article></div></section>
  <nav id="navigation"><button data-panel="dashboard-panel">Dashboard</button><button data-panel="photos-panel">Pictures &amp; Albums</button><button data-panel="welcome-panel">New Scouts &amp; Parents</button></nav>
  <span id="system-health-badge" hidden></span>
  <nav id="account-navigation"><button data-panel="system-health-panel">System Health</button><button data-panel="admin-panel" data-tool="administration-home">Administration</button></nav>
  <section id="administration-workspace" hidden><div id="administration-layout" hidden></div><div id="administration-visibility" hidden></div></section>
  <section id="custom-navigation-panel" hidden></section>
  <dialog id="administration-resource-dialog" aria-label="Resource"><div id="administration-resource-content"></div><form method="dialog"><button type="submit">Close</button></form></dialog>
  <section id="packing-panel" hidden><div id="packing-center"><h2>Packing Lists</h2></div><div id="packing-reader" hidden></div></section>
  <section id="admin-panel">Member directory</section>
  ${photos}
  <section id="calendar-sources-admin-panel" hidden><h2 id="calendar-sources-title">Annual Calendar</h2><div id="annual-type-management">Event types</div><div id="calendar-source-management" hidden><section class="calendar-source-card"><h3>Connected calendars</h3><div class="calendar-source-actions"><button data-calendar-integration="google-calendar-admin-panel">Google Calendar</button></div></section></div></section>
  <section id="google-calendar-admin-panel" hidden><div class="directory-header"><div><h2>Google Calendar</h2><p>Read-only synchronization.</p></div><button>Sync Now</button></div><div class="rsvp-source-settings">Show Calendar</div></section>
</div></main></body></html>`;

// Exercise the real Pages editor with only fictional data and no navigation to
// an external origin. The existing workspace/browser fixture still runs below.
async function runPagesEditor(){
  const browser=await chromium.launch({headless:true});
  try{
    for(const settings of [
      {viewport:{width:1440,height:900}},
      {viewport:{width:390,height:844},hasTouch:true,isMobile:true},
      {viewport:{width:320,height:700},hasTouch:true,isMobile:true},
      {viewport:{width:1024,height:768},hasTouch:true}
    ]){
      const page=await browser.newPage(settings);
      try{
        await page.setContent(`<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main id="main" class="workspace"><div class="panel"><nav id="navigation"></nav><section id="administration-workspace"><div class="administration-heading-actions"></div><div id="administration-layout" hidden></div></section><section id="custom-navigation-panel" hidden></section></div></main></body></html>`);
        for(const content of styles)await page.addStyleTag({content});
        await page.addScriptTag({content:fs.readFileSync("docs/"+activeAsset("administration-layout"),"utf8")});
        await page.evaluate(async()=>{
          const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
          let next=1000;
          // about:blank is an opaque origin in some browser runners. Only
          // substitute deterministic fictional IDs when randomUUID is absent.
          if(!crypto.randomUUID)Object.defineProperty(crypto,"randomUUID",{value:()=>id(next++)});
          const button=(n,label,role="everyone")=>({id:id(n),label,hidden:false,kind:"website",target:"https://example.invalid/"+n,icon:"file",roles:[role],display:"page"});
          const section=(n,label,buttons=[],roles=["everyone"])=>({id:id(n),label,hidden:false,display:"page",buttons,roles});
          const navItem=(n,label,sections)=>({id:id(n),label,hidden:false,icon:"book",roles:["everyone"],sections});
          let layout={revision:3,items:[navItem(1,"Training",[section(2,"First section",[button(3,"First button","parent"),button(4,"Second button")],["leader"]),section(5,"Second section")]),navItem(6,"Resources",[])]};
          let authorized=true;
          window.__layoutWrites=[];
          window.__failMemberRefresh=false;
          const client={async rpc(name,args){
            if(name==="get_toolbox_admin_navigation_layout"){
              if(!args.p_edit && window.__failMemberRefresh){window.__failMemberRefresh=false;throw Error("Fictional read interruption");}
              return {data:structuredClone(layout)};
            }
            if(name==="save_toolbox_admin_navigation_layout"){
              window.__layoutWrites.push(structuredClone(args));
              layout={revision:layout.revision+1,items:structuredClone(args.p_items)};
              return {data:structuredClone(layout)};
            }
          }};
          const el=id=>document.getElementById(id);
          const layoutEditor=window.createBasecampAdministrationLayout({client,getUnit:()=>"fictional",getAdminUnit:()=>authorized?"fictional":null,getGeneration:()=>1,getActor:()=>"fixture-admin",tools:{},icon:()=>document.createElementNS("http://www.w3.org/2000/svg","svg"),editor:el("administration-layout"),nav:el("navigation"),panel:el("custom-navigation-panel"),enter:()=>true,listResources:async()=>[],openResource:()=>false});
          window.__revokePageEditor=async()=>{authorized=false;await layoutEditor.load();};
          await layoutEditor.load();
        });
        const editor=page.locator("#administration-layout");
        await editor.waitFor({state:"visible"});
        const picker=editor.locator(".administration-layout-list");
        const filter=editor.getByRole("searchbox",{name:"Find a navigation item"});
        const detail=editor.locator(".administration-layout-detail");
        const selected=detail.locator(".administration-detail-header h3");
        const searchStatus=editor.locator(".administration-picker-feedback");
        const state=editor.locator(".administration-layout-save-state");
        assert.equal(await detail.isVisible(),false,"Initial workspace has no detail card");
        assert.equal(await picker.locator("button[aria-pressed=true]").count(),0);
        await picker.getByRole("button",{name:"Dashboard",exact:true}).click();
        assert.equal(await selected.textContent(),"Dashboard");
        assert.equal(await detail.getByText("Built-in sections",{exact:true}).isVisible(),false);
        assert.ok(await detail.getByRole("region",{name:"Section: Announcements"}).isVisible(),"Built-in sections remain in the unified editor");
        await detail.getByRole("region",{name:"Section: Announcements"}).getByRole("button",{name:"Announcements",exact:true}).click();
        assert.equal(await editor.getByRole("button",{name:"Remove Section",exact:true}).count(),0,"Built-in section cannot be deleted");
        await editor.getByRole("button",{name:"Cancel",exact:true}).click();
        await filter.fill("TrAiN");
        assert.equal(await picker.locator("[data-page-label]:visible").count(),1);
        assert.equal(await searchStatus.textContent(),"1 match");
        await filter.fill("nothing-matches");
        assert.equal(await searchStatus.textContent(),"No matching pages.");
        assert.equal(await picker.locator("[data-page-label]:visible").count(),0);
        assert.equal(await selected.textContent(),"Dashboard","Filtering does not change the active page");
        await filter.fill("upcoming");
        await picker.getByRole("button",{name:/Upcoming Events/}).click();
        assert.equal(await detail.locator(".administration-page-type").textContent(),"Protected page");
        assert.equal(await detail.getByRole("button",{name:"Add Section",exact:true}).count(),0);
        await filter.fill("training");
        await picker.getByRole("button",{name:/^Training/}).click();
        assert.equal(await selected.textContent(),"Training");
        assert.equal(await picker.locator('[aria-pressed="true"]').count(),1);
        assert.equal(await detail.locator(".administration-page-type").textContent(),"Custom page");
        assert.match(await detail.locator(".administration-selected-summary").textContent(),/2 custom sections · 2 configured buttons/);
        const first=detail.getByRole("region",{name:"Section: First section",exact:true});
        assert.equal(await first.locator(".administration-section-row .administration-audience-badge").textContent(),"Adult Leaders");
        assert.equal(await first.locator(".administration-button-row .administration-audience-badge").first().textContent(),"Parents / Guardians");
        assert.equal(await state.textContent(),"Layout saved");
        await filter.fill("");
        assert.equal(await picker.locator("[data-page-label]:visible").count(),15);
        assert.equal(await picker.locator(".administration-custom-nav-heading").isVisible(),true);
        const sectionLabels=()=>detail.locator(".administration-section-row .administration-entry-title").allTextContents();
        const buttonLabels=()=>first.locator(".administration-button-row .administration-entry-title").allTextContents();
        await first.getByRole("button",{name:"Move down First section",exact:true}).press("Enter");
        assert.deepEqual(await sectionLabels(),["Second section","First section"]);
        assert.equal(await page.evaluate(()=>document.activeElement.getAttribute("aria-label")),"First section","Focus remains on the moved entry when its down action becomes disabled");
        await first.getByRole("button",{name:"Move down First button",exact:true}).press("Enter");
        assert.deepEqual(await buttonLabels(),["Second button","First button"]);
        assert.equal(await state.textContent(),"Unsaved layout changes");
        assert.equal(await page.evaluate(()=>window.__layoutWrites.length),0,"Reordering only edits the draft");
        const customRows=()=>picker.locator('[data-custom-page="true"] .administration-nav-label strong').allTextContents();
        assert.equal(await picker.getByRole("button",{name:"Move down Training",exact:true}).count(),0,"No fallback layout ordering arrows");
        assert.deepEqual(await customRows(),["Training","Resources"]);
        await editor.getByRole("button",{name:"Discard layout changes",exact:true}).click();
        assert.deepEqual(await sectionLabels(),["First section","Second section"]);
        assert.deepEqual(await buttonLabels(),["First button","Second button"]);
        assert.deepEqual(await customRows(),["Training","Resources"]);
        assert.equal(await state.textContent(),"Layout saved");
        await first.getByRole("button",{name:"First section",exact:true}).click();
        assert.equal(await editor.getByRole("button",{name:"Remove Section",exact:true}).count(),0,"Nonempty custom section cannot be deleted");
        await editor.getByLabel("Section name").fill("Not applied");
        await editor.getByRole("button",{name:"Cancel",exact:true}).click();
        assert.deepEqual(await sectionLabels(),["First section","Second section"]);
        await detail.getByRole("region",{name:"Section: Second section"}).getByRole("button",{name:"Second section",exact:true}).click();
        const remove=editor.getByRole("button",{name:"Remove Section",exact:true});
        assert.equal(await remove.evaluate(node=>node.classList.contains("danger")),true);
        page.once("dialog",dialog=>dialog.dismiss());
        await remove.click();
        assert.equal(await editor.getByRole("dialog",{name:"Edit Section",exact:true}).isVisible(),true);
        await editor.getByRole("button",{name:"Cancel",exact:true}).click();
        assert.equal(await state.textContent(),"Layout saved");
        // Test presentation with the real saved-entry fixture, not just synthetic CSS.
        const themeChecks=await page.evaluate(()=>{
          const root=document.documentElement,search=document.querySelector(".administration-picker-filter input"),detail=document.querySelector(".administration-layout-detail"),section=detail.querySelector(".administration-section-row"),meta=section.querySelector(".administration-audience-badge");
          const themes=["forest","blue-ridge","riverstone","mountain-slate","olive-trail","cedar","burgundy","heather","denim-linen"];
          const palettes=["green-gold","gold-green","navy-cream","sage-forest","slate-white","burgundy-cream","teal-white","sand-brown","plum-lavender","ice-navy","denim-linen"];
          const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d",{willReadFrequently:true});canvas.width=canvas.height=1;
          const lum=value=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);};
          const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
          const touch=matchMedia("(max-width:700px), (pointer:coarse)").matches;
          const checks=[];
          for(const theme of themes)for(const mode of ["light","dark"])for(const palette of palettes){
            if(theme==="forest")delete root.dataset.basecampTheme;else root.dataset.basecampTheme=theme;
            root.dataset.basecampAppearance=mode;root.dataset.basecampButtonColors=palette;
            const cs=getComputedStyle(search),ms=getComputedStyle(meta),ss=getComputedStyle(section);
            checks.push({theme,mode,palette,contrast:contrast(cs.color,cs.backgroundColor),audience:contrast(ms.color,ss.backgroundColor),fit:document.documentElement.scrollWidth<=innerWidth+1&&detail.scrollWidth<=detail.clientWidth+1,fieldHeight:search.getBoundingClientRect().height,touch});
          }
          return checks;
        });
        assert.equal(themeChecks.length,198);
        for(const check of themeChecks){
          assert.ok(check.fit&&check.contrast>=4.5&&check.audience>=4.5&&check.fieldHeight>=(check.touch?44:36)-.5,"Pages editor responsive contrast: "+JSON.stringify(check));
        }
        // Apply an edit and verify that save preserves the existing audience and target.
        await first.getByRole("button",{name:"Move down First button",exact:true}).press("Enter");
        await page.locator(".administration-layout-actions").getByRole("button",{name:"Save layout",exact:true}).click();
        await editor.locator('p[role="status"]').filter({hasText:"Navigation layout saved."}).waitFor();
        const writes=await page.evaluate(()=>window.__layoutWrites);
        assert.equal(writes.length,1);
        assert.equal(writes[0].p_expected_revision,3);
        const saved=writes[0].p_items.find(item=>item.label==="Training").sections[0];
        assert.deepEqual(saved.roles,["leader"]);
        assert.deepEqual(saved.buttons.map(b=>b.label),["Second button","First button"]);
        assert.deepEqual(saved.buttons[1].roles,["parent"]);
        assert.equal(saved.buttons[1].target,"https://example.invalid/3");
        assert.equal(await state.textContent(),"Layout saved");
        // Save Button click must persist the edited button through the mocked RPC.
        await first.getByRole("button",{name:"First button",exact:true}).click();
        const buttonDialog=editor.getByRole("dialog",{name:"Edit Button",exact:true});
        await buttonDialog.getByLabel("Button label").fill("First button edited");
        await buttonDialog.getByRole("button",{name:"Save Button",exact:true}).click();
        await buttonDialog.waitFor({state:"hidden"});
        assert.equal(await page.evaluate(()=>window.__layoutWrites.length),2,"Save Button click must persist one layout write");
        const buttonSave=await page.evaluate(()=>window.__layoutWrites[1]);
        assert.equal(buttonSave.p_items.find(item=>item.label==="Training").sections[0].buttons[1].label,"First button edited");
        // A confirmed commit followed by a rejected member read is not a failed save.
        await first.getByRole("button",{name:"Move up First button edited",exact:true}).press("Enter");
        await page.evaluate(()=>window.__failMemberRefresh=true);
        await page.locator(".administration-layout-actions").getByRole("button",{name:"Save layout",exact:true}).click();
        await editor.locator('p[role="status"]').filter({hasText:"Layout saved. Member navigation could not refresh"}).waitFor();
        assert.equal(await state.textContent(),"Layout saved");
        assert.equal(await page.locator(".administration-layout-actions").getByRole("button",{name:"Save layout",exact:true}).isDisabled(),true);
        assert.equal(await page.evaluate(()=>window.__layoutWrites.length),3,"Confirmed save must not be retried");
        // A confirmed page deletion is persisted independently and returns to the unselected workspace.
        await detail.getByRole("button",{name:"Edit Nav Item",exact:true}).click();
        page.once("dialog",dialog=>dialog.accept());
        await editor.getByRole("button",{name:"Remove Nav Item",exact:true}).click();
        assert.equal(await detail.isVisible(),false);
        assert.equal(await picker.locator("button[aria-pressed=true]").count(),0);
        assert.equal(await state.textContent(),"Layout saved");
        assert.deepEqual(await customRows(),["Resources"]);
        await page.evaluate(()=>window.__revokePageEditor());
        assert.equal(await editor.isVisible(),false,"Existing server-authorized editor remains inaccessible after permission loss");
        console.log(`PASS: Pages editor ${settings.viewport.width}px, filtering, protected sections, ordering, draft/cancel/remove/save, 198 theme combinations and permission loss.`);
      }finally{await page.close();}
    }
  }finally{await browser.close();}
}

async function run(){
  await require("./google-folder-browser.cjs")();
  await runPagesEditor();
  const browser=await chromium.launch({headless:true});
  try{
    for(const viewport of [{width:1440,height:900},{width:1024,height:768},{width:390,height:844},{width:320,height:700}]){
      const page=await browser.newPage({viewport});
      page.on("pageerror", error=>{throw error;});
      await page.route("https://fixture.example.invalid/",route=>route.fulfill({contentType:"text/html",body}));
      await page.route("https://docs.google.com/**",route=>route.fulfill({contentType:"text/html",body:"<p>Fictional read-only preview</p>"}));
      await page.route("https://drive.google.com/**",route=>route.fulfill({contentType:"text/html",body:"<p>Fictional Drive preview</p>"}));
      await page.goto("https://fixture.example.invalid/");
      for(const content of styles)await page.addStyleTag({content});
      // This compatibility fixture exercises the legacy v2 protected-tool editor; active v3 has its own coverage.
      for(const file of files){const version=file==="administration-layout"?"v2":"v1";await page.addScriptTag({content:fs.readFileSync("docs/"+file+"-"+version+".js","utf8")});}
      await page.addScriptTag({content:fs.readFileSync("docs/resources-v15.js","utf8")});
      await page.addScriptTag({content:fs.readFileSync("docs/google-docs-html-v1.js","utf8")});
      await page.addScriptTag({content:fs.readFileSync("docs/google-destination-viewer-v1.js","utf8")});
      await page.evaluate(async()=>{
        const el=id=>document.getElementById(id);
        let visibility={revision:0,hidden:[]},layout={revision:0,items:[]};
        const nativeId="00000000-0000-4000-8000-000000000101",importedId="00000000-0000-4000-8000-000000000102";
        const resources=[
          {id:nativeId,title:"Native backpack checklist",card_type:"checklist",category:"builtin-backpacking",hidden:false,url:null},
          {id:"00000000-0000-4000-8000-000000000103",title:"Fictional written resource",card_type:"written",category:"builtin-backpacking",hidden:false,url:null},
          {id:"00000000-0000-4000-8000-000000000104",title:"Fictional document resource",card_type:"native-upload",category:"builtin-backpacking",hidden:false,url:null}
        ];
        const pack=[{id:importedId,title:"Google source",display_title:"Imported backpack list",category:"backpacking"}];
        window.__cleanupCalls=[];window.__draftWrites=[];window.__draftAttempts=[];window.__draftFailure=null;window.__openedDestinations=[];window.__openedTools=[];
        window.__folderRequests=[];window.__pdfRequests=[];window.__uploads=[];window.__externalOpens=[];window.open=(...args)=>window.__externalOpens.push(args);
        window.fetch=async(url,options)=>{const body=JSON.parse(options.body);window.__pdfRequests.push({url,body});return new Response(new Uint8Array([37,80,68,70,45,49,46,55]),{status:200,headers:{"Content-Type":"application/pdf","Cache-Control":"private, no-store"}});};
        const client={supabaseKey:"fictional-public-key",auth:{getSession:async()=>({data:{session:{access_token:"fictional-access-token"}}})},functions:{url:"https://fixture.example.invalid/functions/v1",async invoke(name,args){if(args.body instanceof Blob){window.__uploads.push(args.body.size);return {data:{uploaded:true}};}window.__folderRequests.push({name,body:args.body});const files=[{id:"fictional-folder-document",name:"Folder document",mime_type:"application/vnd.google-apps.document",url:"https://drive.google.com/open?id=fictional-folder-document"}];if(!args.body.folder_path?.length)files.push({id:"fictional-year-folder",name:"2026",mime_type:"application/vnd.google-apps.folder",url:"https://drive.google.com/drive/folders/fictional-year-folder"});return {data:{files}};}},async rpc(name,args){
          if(name==="cleanup_toolbox_button_resource"){
            window.__cleanupCalls.push(args);
            const resource=resources.find(r=>r.id===args.p_resource_id);
            if(!resource)return {data:{eligible:false,reason:"unavailable"}};
            if(layout.items.some(i=>i.sections.some(s=>s.buttons.some(b=>b.target===resource.id))))return {data:{eligible:false,reason:"shared"}};
            if(args.p_operation==="inspect")return {data:{eligible:true,title:resource.title,version:resource.version}};
            if(args.p_operation==="begin"){resources.splice(resources.indexOf(resource),1);return {data:{eligible:true,removed:true}};}
            return {error:{message:"Unexpected cleanup operation"}};
          }
          if(name==="save_toolbox_resource_card"){const id=args.p_resource_id||crypto.randomUUID();const record={id,title:args.p_title,card_type:args.p_card_type,category:args.p_category,body:args.p_body,hidden:args.p_hidden,visible_roles:args.p_visible_roles,description:args.p_description,card_icon:args.p_card_icon,version:args.p_expected_version+1};const i=resources.findIndex(r=>r.id===id);if(i<0)resources.push(record);else resources[i]=record;return {data:record};}
          if(name.includes("save_")&&name.endsWith("visibility"))visibility={revision:1,hidden:args.p_hidden};
          if(name==="save_toolbox_admin_navigation_layout_with_resources"){
            window.__draftAttempts.push(structuredClone(args));
            const failure=window.__draftFailure;window.__draftFailure=null;
            if(failure==="network")throw Error("Fictional connection interrupted");
            if(failure==="server")return {error:{code:"XX000",message:"Fictional server error"}};
            if(args.p_expected_revision!==layout.revision)return {error:{code:"40001",message:"Fictional stale revision"}};
            window.__draftWrites.push(structuredClone(args.p_resources));
            const items=structuredClone(args.p_items),mapping=new Map();
            for(const resource of args.p_resources){
              const id=crypto.randomUUID();mapping.set(resource.id,id);resources.push({...resource,id,version:1});
            }
            for(const item of items)for(const section of item.sections)for(const button of section.buttons)if(mapping.has(button.target))button.target=mapping.get(button.target);
            layout={revision:layout.revision+1,items};
            if(failure==="lost-response")throw Error("Fictional response lost after commit");
          }else if(name.includes("save_")&&name.endsWith("layout"))layout={revision:layout.revision+1,items:args.p_items};
          return {data:name.endsWith("visibility")?visibility:layout};
        }};
        let actor="fictional-admin-a";
        const common={client,getUnit:()=>"fictional",getAdminUnit:()=>"fictional",getGeneration:()=>1,getActor:()=>actor,nav:el("navigation")};
        let unitInitialized=false;
        const visibilityEditor=window.createBasecampAdministrationVisibility({...common,getUnit:()=>{
          if(!unitInitialized)throw new Error("Unit state accessed before application initialization");
          return common.getUnit();
        },editor:el("administration-visibility")});
        unitInitialized=true;
        const viewer=window.createBasecampGoogleDestinationViewer({...common,dialog:el("administration-resource-dialog"),container:el("administration-resource-content")});
        const layoutEditor=window.createBasecampAdministrationLayout({...common,openGoogle:viewer.open,tools:{"packing-lists":{label:"Packing Lists",allowed:()=>true,open(){window.__openedTools.push("packing-lists");}}},icon:()=>document.createElement("span"),
          editor:el("administration-layout"),panel:el("custom-navigation-panel"),enter:()=>{
            el("admin-navigation").hidden=true;
            el("admin-panel").hidden=true;
            return true;
          },listResources:async()=>resources,listPacking:async()=>pack,listPlacements:async()=>[{key:"builtin-backpacking",area:"packing-lists",title:"Packing Lists — Backpacking"}],
          openResource:id=>window.__openedDestinations.push(["resource",id]),openPacking:id=>window.__openedDestinations.push(["packing",id])});
        window.__reloadLayout=async id=>{actor=id;await layoutEditor.load();};
        window.__seedLegacyButtons=()=>{
          const section=layout.items.find(i=>i.label==="Training").sections.find(s=>s.label==="Sources");
          for(const [label,kind,target] of [
            ["Existing tool","tool","packing-lists"],
            ["Saved resource","resource","00000000-0000-4000-8000-000000000103"],
            ["Saved written content","written","00000000-0000-4000-8000-000000000103"],
            ["Saved documents","uploaded-documents","00000000-0000-4000-8000-000000000104"],
            ["Fictional video","video","https://example.invalid/video"]
          ])section.buttons.push({id:crypto.randomUUID(),label,kind,target,icon:"book",hidden:false,roles:["everyone"],display:"page"});
          layout.revision++;
        };
        window.__openLeadershipFixture=()=>{
          el("administration-workspace").dispatchEvent(new CustomEvent("administration-route-changing"));
          el("admin-navigation").hidden=true;el("admin-panel").hidden=true;
          layoutEditor.closeMember();el("dashboard-panel").hidden=true;
          el("leadership-reports-panel").hidden=false;el("leadership-center").hidden=false;
          layoutEditor.renderExtension("leadership-reports-panel","home");
        };
        window.__openDashboardFixture=()=>{
          el("administration-workspace").dispatchEvent(new CustomEvent("administration-route-changing"));
          el("admin-navigation").hidden=true;el("admin-panel").hidden=true;
          layoutEditor.closeMember();el("dashboard-panel").hidden=false;layoutEditor.renderExtension("dashboard-panel",null);
        };
        window.__openPackingFixture=()=>{
          // Match openPanel's actual transition from Administration to troop tools.
          el("administration-workspace").dispatchEvent(new CustomEvent("administration-route-changing"));
          el("admin-navigation").hidden=true;
          el("admin-panel").hidden=true;
          el("packing-panel").hidden=false;el("packing-center").hidden=false;el("packing-reader").hidden=true;
          layoutEditor.closeMember();layoutEditor.renderExtension("packing-panel",null);
        };
        window.__photoLoads=0;
        window.__toolOpens=[];
        for(const b of el("admin-navigation").querySelectorAll('[data-panel="leadership-reports-panel"],[data-panel="attendance-admin-panel"],[data-panel="quartermaster-admin-panel"]')){
          b.addEventListener("click",()=>window.__toolOpens.push(b.dataset.panel+":"+(b.dataset.tool||"")));
        }
        const showCalendar=(id,tool=null)=>{
          el("administration-workspace").dispatchEvent(new CustomEvent("administration-route-changing"));
          for(const b of el("admin-navigation").querySelectorAll("button[data-panel]")){
            if(b.dataset.panel===id&&(b.dataset.tool||null)===tool)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
          }
          for(const name of ["dashboard-panel","admin-panel","calendar-sources-admin-panel","google-calendar-admin-panel","photos-panel"])el(name).hidden=name!==id;
          if(id==="photos-panel"){
            window.__photoLoads++;
            for(const name of ["photos-categories","photos-add","photos-upload-settings"])el(name).hidden=el("admin-navigation").hidden;
          }
          if(id==="calendar-sources-admin-panel"){
            el("calendar-sources-title").textContent=tool==="sources"?"Calendar Sources":"Annual Calendar";
            el("calendar-source-management").hidden=tool!=="sources";el("annual-type-management").hidden=tool==="sources";
          }
        };
        for(const b of el("admin-navigation").querySelectorAll('[data-panel="admin-panel"],[data-panel="calendar-sources-admin-panel"],[data-panel="google-calendar-admin-panel"],[data-panel="photos-panel"]'))b.addEventListener("click",()=>showCalendar(b.dataset.panel,b.dataset.tool||null));
        window.__openAdminHome=()=>{
          el("admin-navigation").hidden=false;
          showCalendar("administration-home");
          el("administration-workspace").dispatchEvent(new CustomEvent("administration-home"));
        };
        // Exercise an existing control listener and normal member navigation
        // without loading real albums or modifying live data.
        el("photos-categories").addEventListener("click",()=>el("photos-dialog").showModal());
        el("photos-close").addEventListener("click",()=>el("photos-dialog").close());
        window.__openMemberPhotos=()=>{
          el("administration-workspace").dispatchEvent(new CustomEvent("administration-route-changing"));
          el("admin-navigation").hidden=true;
          showCalendar("photos-panel");
        };
        window.__openAdmin=()=>{
          el("admin-navigation").hidden=false;
          showCalendar("admin-panel");
        };
        el("calendar-sources-admin-panel").querySelector("[data-calendar-integration]").addEventListener("click",()=>showCalendar("google-calendar-admin-panel"));
        await Promise.all([visibilityEditor.load(),layoutEditor.load()]);
      });
      assert.equal(await page.locator(".administration-tabs button").count(),7);
      await page.evaluate(()=>window.__openAdminHome());
      const directory=page.locator(".administration-directory");
      await directory.waitFor({state:"visible"});
      assert.equal(await directory.locator("h2").textContent(),"Unit & Members");
      assert.equal(await page.locator("#admin-panel").isVisible(),false,"Home does not automatically open member accounts");
      await directory.getByRole("button",{name:/Accounts & Members/}).click();
      await page.locator("#admin-panel").waitFor({state:"visible"});
      assert.equal(await directory.isVisible(),false,"Accounts & Members remains an explicit route");
      await page.evaluate(()=>window.__openAdminHome());
      assert.equal(await directory.locator("h2").textContent(),"Unit & Members");
      assert.equal(await directory.isVisible(),true);
      // Exercise every Administration directory with keyboard navigation, actual
      // authorized fixture routes, responsive geometry, and personal themes.
      for(const name of ["Unit & Members","Navigation & Resources","Roles & Permissions","Events & Calendars","Communications","Google Integrations","System Health"]){
        const tab=page.locator(".administration-tabs").getByRole("button",{name,exact:true});
        await tab.focus();
        await tab.press("Enter");
        assert.equal(await directory.locator("h2").first().textContent(),name);
        assert.equal(await tab.getAttribute("aria-pressed"),"true");
        assert.equal(await tab.evaluate(node=>node===document.activeElement),true,"Keyboard focus is retained on "+name);
        assert.ok(await directory.locator(".administration-groups .administration-module").count()>0,"Authorized directory for "+name);
        const checks=await page.evaluate(()=>{
          const root=document.documentElement,rows=[...document.querySelectorAll(".administration-groups .administration-module")];
          const active=document.querySelector('.administration-tabs [aria-pressed="true"]');
          const themes=["forest","denim-linen","heather"],palettes=["green-gold","navy-cream","plum-lavender"];
          const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d",{willReadFrequently:true});canvas.width=canvas.height=1;
          const lum=value=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);};
          const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
          const checks=[];
          for(const theme of themes)for(const mode of ["light","dark"])for(const palette of palettes){
            if(theme==="forest")delete root.dataset.basecampTheme;else root.dataset.basecampTheme=theme;
            root.dataset.basecampAppearance=mode;root.dataset.basecampButtonColors=palette;
            const cs=getComputedStyle(active);
            checks.push({theme,mode,palette,contrast:contrast(cs.color,cs.backgroundColor),
              fits:root.scrollWidth<=innerWidth+1&&rows.every(row=>row.scrollWidth<=row.clientWidth+1),
              targets:rows.every(row=>row.getBoundingClientRect().height>=(innerWidth<=700?44:36)-.5)});
          }
          root.dataset.basecampTheme="denim-linen";root.dataset.basecampAppearance="light";delete root.dataset.basecampButtonColors;
          return checks;
        });
        for(const check of checks)assert.ok(check.fits&&check.targets&&check.contrast>=4.5,name+" directory: "+JSON.stringify(check));
      }
      await page.evaluate(()=>window.__openAdminHome());
      await page.getByRole("button",{name:"Navigation & Resources",exact:true}).click();
      const quickLinks=page.locator(".administration-directory .administration-groups");
      assert.deepEqual(await quickLinks.locator(".administration-module strong").allTextContents(),[
        "Quartermaster Settings","Reports & PLC Settings","Photo & Album Settings"
      ]);
      assert.equal(await page.locator('#admin-navigation [data-panel="attendance-admin-panel"]').isHidden(),true,"Hidden attendance shortcut is not exposed");
      assert.ok(await quickLinks.evaluate(node=>node.getBoundingClientRect().width<=351),"Quick Links retains the 350px maximum");
      await quickLinks.getByRole("button",{name:"Photo & Album Settings",exact:true}).click();
      const quickPhoto=page.locator(".administration-inline-photos #photos-panel");
      await quickPhoto.waitFor({state:"visible"});
      assert.equal(await page.locator("#photos-panel").count(),1,"Quick Link reuses the existing photo panel");
      assert.equal(await page.locator(".administration-detail-header > div:first-child > h3").textContent(),"Pictures & Albums");
      await page.getByRole("button",{name:"Unit & Members",exact:true}).click();
      await page.evaluate(()=>window.__photoLoads=0);
      await page.evaluate(()=>window.__openAdminHome());
      const integrationTab=page.locator(".administration-tabs").getByRole("button",{name:"Google Integrations",exact:true});
      assert.equal(await integrationTab.count(),1);
      await integrationTab.click();
      const googleModule=page.locator(".administration-groups").getByRole("button",{name:/Google Calendar/});
      assert.equal(await googleModule.count(),1);
      await page.evaluate(()=>document.querySelector('#admin-navigation button[data-panel="google-calendar-admin-panel"]').disabled=true);
      await googleModule.waitFor({state:"detached"});
      assert.match(await page.locator(".administration-groups").textContent(),/No tools are available/);
      await page.evaluate(()=>document.querySelector('#admin-navigation button[data-panel="google-calendar-admin-panel"]').disabled=false);
      await googleModule.waitFor({state:"visible"});
      await googleModule.click();
      await page.locator(".administration-google-detail #google-calendar-admin-panel").waitFor({state:"visible"});
      assert.equal(await googleModule.getAttribute("aria-pressed"),"true");
      assert.equal(await directory.isVisible(),true);
      assert.equal(await integrationTab.getAttribute("aria-pressed"),"true");
      await page.locator(".administration-tabs").getByRole("button",{name:"Events & Calendars",exact:true}).click();
      assert.equal(await page.locator(".administration-groups").getByRole("button",{name:/Google Calendar/}).count(),0);
      const eventTools=page.locator(".administration-groups .administration-module");
      assert.match(await eventTools.first().textContent(),/Calendar Sources/);
      await page.locator(".administration-groups").getByRole("button",{name:/Annual Calendar/}).click();
      assert.equal(await page.locator("#annual-type-management").isVisible(),true);
      assert.equal(await page.locator("#calendar-source-management").isVisible(),false);
      await page.locator(".administration-tabs").getByRole("button",{name:"Events & Calendars",exact:true}).click();
      await page.locator(".administration-groups").getByRole("button",{name:/Calendar Sources/}).click();
      assert.equal(await page.locator("#annual-type-management").isVisible(),false);
      assert.equal(await page.locator("#calendar-source-management").isVisible(),true);
      await page.locator("#calendar-sources-admin-panel").getByRole("button",{name:"Google Calendar",exact:true}).click();
      await page.locator("#google-calendar-admin-panel").waitFor({state:"visible"});
      assert.equal(await integrationTab.getAttribute("aria-pressed"),"true");
      for(const mode of ["light","dark"]){
        const surface=await page.evaluate(mode=>{
          document.documentElement.dataset.basecampAppearance=mode;
          const panel=document.querySelector("#google-calendar-admin-panel"), canvas=panel.parentElement;
          const bg=element=>getComputedStyle(element).backgroundColor;
          return {card:bg(panel),canvas:bg(canvas),settings:bg(panel.querySelector(".rsvp-source-settings")),
            fits:panel.getBoundingClientRect().right<=innerWidth+1};
        },mode);
        assert.notEqual(surface.card,surface.canvas,"Admin tool card and canvas should differ");
        assert.notEqual(surface.settings,surface.card,"Calendar visibility block has a distinct surface");
        assert.ok(surface.fits,"Calendar admin page fits the viewport");
      }
      await page.evaluate(()=>{document.documentElement.dataset.basecampAppearance="light";});
      await page.locator(".administration-tabs").getByRole("button",{name:"Roles & Permissions",exact:true}).click();
      const shortcuts=await page.locator(".administration-groups .administration-module").evaluateAll(buttons=>
        buttons.map(button=>({height:button.offsetHeight,groupWidth:button.parentElement.clientWidth,
          description:button.querySelector("small")?.textContent,top:button.offsetTop})));
      assert.equal(shortcuts.length,2);
      for(const shortcut of shortcuts){
        assert.ok(shortcut.description,"Each tool row explains what it opens");
        assert.ok(shortcut.height >= (viewport.width > 700 ? 36 : 44),"Tool rows retain appropriate desktop and mobile targets");
        if(viewport.width>700)assert.ok(shortcut.height<=45,"Desktop tool rows stay compact");
        assert.ok(shortcut.groupWidth<=608,"Tool cards stay compact at wide viewport sizes");
      }
      assert.equal(new Set(shortcuts.map(button=>button.top)).size,2,"Tools appear as rows within the group");
      await page.getByRole("button",{name:"Navigation & Resources",exact:true}).click();
      assert.equal(await page.locator(".administration-layout-detail").isVisible(),false,"No initial detail card");
      assert.equal(await page.locator(".administration-layout-list button[aria-pressed=true]").count(),0);
      await page.locator(".administration-layout-list").getByRole("button",{name:"Dashboard",exact:true}).click();
      const panes=await page.locator(".administration-layout-workspace").evaluate(workspace=>{
        const [picker, detail]=workspace.children;
        return {picker:picker.getBoundingClientRect().right,detail:detail.getBoundingClientRect().left,
          columns:getComputedStyle(workspace).gridTemplateColumns.split(" ").length};
      });
      assert.equal(panes.columns,viewport.width>700?2:1);
      if(viewport.width>700)assert.ok(panes.detail>panes.picker,"Selected item appears beside the Nav Items card");
      assert.equal(await page.locator(".administration-detail-header > div:first-child > h3").textContent(),"Dashboard","Dashboard appears after selection");
      assert.equal(await page.locator(".administration-layout-list button[aria-pressed=true]").count(),1);
      assert.match(await page.locator(".administration-layout-list button[aria-pressed=true]").textContent(),/Dashboard/);
      for(const mode of ["light","dark"]){
        const layout=await page.evaluate(mode=>{
          document.documentElement.dataset.basecampAppearance=mode;
          const tabs=document.querySelector(".administration-tabs");
          const first=tabs.querySelector("button");
          const current=tabs.querySelector('[aria-pressed="true"]');
          const rows=new Set([...tabs.querySelectorAll("button")].map(button=>button.offsetTop));
          const actions=document.querySelector(".administration-layout-actions");
          const [preview,save]=actions.querySelectorAll("button");
          return {rows:rows.size,overflow:getComputedStyle(tabs).overflowX,
            tabWidth:first.offsetWidth,tabStrip:tabs.clientWidth,
            currentUnderline:getComputedStyle(current).borderBottomColor,
            otherUnderline:getComputedStyle(first).borderBottomColor,
            currentBackground:getComputedStyle(current).backgroundColor,
            otherBackground:getComputedStyle(first).backgroundColor,
            headerBackground:getComputedStyle(document.querySelector(".administration-picker-header")).backgroundColor,
            cardBackground:getComputedStyle(document.querySelector(".administration-layout-picker")).backgroundColor,
            toolbarWidth:actions.clientWidth,previewWidth:preview.offsetWidth,
            sameRow:preview.offsetTop===save.offsetTop,
            fits:document.documentElement.scrollWidth<=innerWidth+1};
        },mode);
        assert.equal(layout.rows,1,`Tabs share one row at ${viewport.width}px in ${mode} mode`);
        assert.equal(layout.overflow,"auto");
        assert.ok(layout.tabWidth<layout.tabStrip,`Tab should size to its label at ${viewport.width}px`);
        assert.notEqual(layout.currentUnderline,layout.otherUnderline);
        assert.notEqual(layout.currentBackground,layout.otherBackground,"Active tab has a distinct solid fill");
        assert.notEqual(layout.headerBackground,layout.cardBackground,"Nav Items header stands apart from its card");
        assert.ok(layout.previewWidth<layout.toolbarWidth && layout.sameRow && layout.fits,
          `Compact toolbar should fit at ${viewport.width}px in ${mode} mode: ${JSON.stringify(layout)}`);
      }
      assert.equal(await page.getByRole("button",{name:"Attendance Settings",exact:true}).count(),0);
      const visibility=page.locator("#administration-visibility");
      const picker=page.locator(".administration-layout-list");
      await picker.getByRole("button",{name:/PLC & Leadership/}).click();
      const leadershipRows=visibility.locator(".administration-tool-row:visible");
      assert.equal(await leadershipRows.count(),3,"Each protected tool has one row");
      assert.deepEqual(await leadershipRows.locator(".administration-tool-name").allTextContents(),["Reports","Attendance","Quartermaster"]);
      assert.equal(await page.locator(".administration-detail-body").getByText("Troop Operations",{exact:true}).count(),0,"No duplicate built-in groups");
      assert.equal(await visibility.getByRole("button",{name:"Save visibility",exact:true}).isVisible(),false,"Clean visibility does not show save controls");
      assert.equal(await visibility.getByRole("button",{name:"Attendance settings",exact:true}).isVisible(),false,"Restricted settings are not exposed");
      await visibility.getByRole("button",{name:"Reports settings",exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>window.__toolOpens),["leadership-reports-panel:plc"],"Settings uses the exact authorized route");
      await page.evaluate(()=>document.querySelector('#admin-navigation [data-panel="quartermaster-admin-panel"]').disabled=true);
      await visibility.getByRole("button",{name:"Quartermaster settings",exact:true}).waitFor({state:"hidden"});
      await page.evaluate(()=>document.querySelector('#admin-navigation [data-panel="quartermaster-admin-panel"]').disabled=false);
      await visibility.getByRole("button",{name:"Quartermaster settings",exact:true}).waitFor({state:"visible"});
      const reportsHide=visibility.getByRole("checkbox",{name:"Hide Reports",exact:true});
      await reportsHide.check();
      assert.equal(await visibility.getByRole("button",{name:"Save visibility",exact:true}).isEnabled(),true);
      await visibility.getByRole("button",{name:"Discard visibility changes",exact:true}).click();
      assert.equal(await reportsHide.isChecked(),false);
      await reportsHide.check();
      await visibility.getByRole("button",{name:"Save visibility",exact:true}).click();
      await visibility.getByText("Visibility saved.",{exact:true}).waitFor({state:"visible"});
      assert.equal(await reportsHide.isChecked(),true);
      await reportsHide.uncheck();
      await visibility.getByRole("button",{name:"Save visibility",exact:true}).click();
      await visibility.getByRole("button",{name:"Save visibility",exact:true}).waitFor({state:"hidden"});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Combined rows fit the viewport");
      assert.equal(await page.locator(".administration-custom-header").getByRole("button",{name:"Add Section",exact:true}).isVisible(),true);
      await picker.getByRole("button",{name:/^Patrols/}).click();
      const patrolTools=page.locator(".administration-detail-body .administration-group").filter({hasText:"Patrol Operations"});
      assert.deepEqual(await patrolTools.locator(".administration-layout-row > span").allTextContents(),["Menu Planning","Patrol Roster"],"Both protected patrol tools appear as separate built-in rows");
      assert.deepEqual(await patrolTools.getByRole("button").allTextContents(),["+Add Button"],"Built-in patrol tools remain read-only and their section accepts new buttons");
      await picker.getByRole("button",{name:/New Scouts & Parents/}).click();
      assert.equal(await page.locator(".administration-detail-header > #administration-visibility").count(),1,"New Scouts & Parents uses the same inline header visibility editor");
      const welcomeHide=visibility.getByRole("checkbox",{name:"Hide from Left Nav",exact:true});
      const welcomeHeader=await page.locator(".administration-detail-header").evaluate(header=>{
        const r=node=>node.getBoundingClientRect();
        const title=r(header.querySelector(":scope > div:first-child > h3"));
        const form=r(header.querySelector("#administration-visibility form"));
        const save=r(header.querySelector("#administration-visibility button[type=submit]"));
        return {titleRight:title.right,formLeft:form.left,formRight:form.right,headerRight:r(header).right,
          titleMid:(title.top+title.bottom)/2,saveMid:(save.top+save.bottom)/2};
      });
      assert.ok(welcomeHeader.formRight<=welcomeHeader.headerRight+1,"New Scouts header fits");
      if(viewport.width>700){
        assert.ok(welcomeHeader.formLeft>=welcomeHeader.titleRight,"Visibility is to the right of the New Scouts title");
        assert.ok(Math.abs(welcomeHeader.titleMid-welcomeHeader.saveMid)<=3,"New Scouts title and visibility controls share a line");
      }
      await welcomeHide.check();
      await visibility.getByRole("button",{name:"Save visibility",exact:true}).click();
      await page.locator('#navigation [data-panel="welcome-panel"]').waitFor({state:"hidden"});
      await welcomeHide.uncheck();
      await visibility.getByRole("button",{name:"Discard visibility changes",exact:true}).click();
      assert.equal(await welcomeHide.isChecked(),true);
      await picker.getByRole("button",{name:/My Advancement/}).click();
      assert.equal(await visibility.isVisible(),false,"Pages without visibility settings have no empty panel");
      await picker.getByRole("button",{name:"Troop Desk",exact:true}).click();
      const eagles=visibility.getByRole("checkbox",{name:"Hide Eagles Nest",exact:true});
      await eagles.check();
      await picker.getByRole("button",{name:/Pictures & Albums/}).click();
      const inline=page.locator(".administration-inline-photos #photos-panel");
      await inline.waitFor({state:"visible"});
      assert.equal(await page.locator("#photos-panel").count(),1,"Reuse the one existing panel");
      assert.equal(await picker.isVisible(),true,"Keep the Nav Items editor open");
      assert.equal(await page.locator(".administration-detail-header > div:first-child > h3").textContent(),"Pictures & Albums");
      assert.equal(await page.locator(".administration-detail-body").getByRole("button",{name:"Settings",exact:true}).count(),0);
      for(const name of ["Manage Categories","+ Add Album","Upload Settings"])assert.equal(await inline.getByRole("button",{name,exact:true}).isVisible(),true);
      await inline.getByRole("button",{name:"Manage Categories",exact:true}).click();
      await inline.locator("#photos-dialog").waitFor({state:"visible"});
      await inline.locator("#photos-close").click();
      assert.equal(await page.evaluate(()=>window.__photoLoads),1,"Selection opens the authorized route once");
      await page.getByRole("button",{name:"Roles & Permissions",exact:true}).click();
      assert.equal(await inline.count(),0,"Switching tabs restores the standalone panel");
      assert.equal(await page.locator("#photos-panel").isVisible(),false);
      await page.getByRole("button",{name:"Navigation & Resources",exact:true}).click();
      assert.equal(await page.locator(".administration-layout-detail").isVisible(),false,"Returning starts unselected");
      await picker.getByRole("button",{name:/Pictures & Albums/}).click();
      await inline.waitFor({state:"visible"});
      assert.equal(await page.evaluate(()=>window.__photoLoads),2,"Reselecting reloads the existing route");
      await page.evaluate(()=>{document.querySelector('#admin-navigation [data-panel="photos-panel"]').disabled=true;});
      await page.waitForFunction(()=>!document.querySelector(".administration-inline-photos #photos-panel"));
      assert.equal(await page.locator("#photos-panel").isVisible(),false,"Revoked route cannot leave embedded controls visible");
      await picker.getByRole("button",{name:/Pictures & Albums/}).click();
      assert.match(await page.locator(".administration-inline-photos").textContent(),/unavailable/);
      await page.evaluate(()=>{document.querySelector('#admin-navigation [data-panel="photos-panel"]').disabled=false;});
      await picker.getByRole("button",{name:/Pictures & Albums/}).click();
      await inline.waitFor({state:"visible"});
      await page.evaluate(()=>window.__openMemberPhotos());
      await page.locator("#photos-panel").waitFor({state:"visible"});
      assert.equal(await inline.count(),0,"Normal member route restores the original panel");
      assert.equal(await page.locator("#photos-categories").isVisible(),false);
      await page.evaluate(()=>window.__openAdmin());
      await page.getByRole("button",{name:"Navigation & Resources",exact:true}).click();
      assert.equal(await page.locator(".administration-layout-detail").isVisible(),false);
      await picker.getByRole("button",{name:/Pictures & Albums/}).click();
      await inline.waitFor({state:"visible"});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Inline album management fits the viewport");
      assert.equal(await visibility.getByRole("checkbox").count(),1);
      const checkbox=visibility.getByRole("checkbox",{name:"Hide from Left Nav",exact:true});
      assert.equal(await page.locator('.administration-detail-header > #administration-visibility').count(),1,"Visibility is part of the Pictures & Albums header");
      assert.equal(await visibility.getByRole("heading",{name:"Visibility",exact:true}).isVisible(),false);
      const photoHeader=await page.locator(".administration-detail-header").evaluate(header=>{
        const rect=node=>node.getBoundingClientRect();
        const title=rect(header.querySelector(":scope > div:first-child > h3"));
        const controls=rect(header.querySelector("#administration-visibility form"));
        const save=rect(header.querySelector("#administration-visibility button[type=submit]"));
        const bounds=rect(header);
        return {titleRight:title.right,controlsLeft:controls.left,controlsRight:controls.right,headerRight:bounds.right,
          titleMid:(title.top+title.bottom)/2,saveMid:(save.top+save.bottom)/2,height:bounds.height,saveHeight:save.height};
      });
      assert.ok(photoHeader.controlsRight<=photoHeader.headerRight+1,"Header controls do not overflow");
      if(viewport.width>700){
        assert.ok(photoHeader.controlsLeft>=photoHeader.titleRight,"Visibility is positioned to the right of the title");
        assert.ok(Math.abs(photoHeader.titleMid-photoHeader.saveMid)<=3,"Title and visibility controls share a line");
        assert.ok(photoHeader.height<=55 && photoHeader.saveHeight<=30,"Header remains compact: "+JSON.stringify(photoHeader));
      }
      assert.equal(await checkbox.evaluate(input=>Math.round(input.getBoundingClientRect().width)),18);
      const density=await page.evaluate(()=>{
        const rect=selector=>document.querySelector(selector).getBoundingClientRect();
        const navRows=[...document.querySelectorAll(".administration-layout-list button[aria-pressed]")];
        const checkbox=rect("#administration-visibility fieldset:not([hidden]) input");
        const label=rect("#administration-visibility fieldset:not([hidden]) span");
        return {tabs:rect(".administration-tabs button").height,
          add:rect(".administration-picker-header button").height,
          save:rect("#administration-visibility button[type=submit]").height,
          rows:navRows.map(row=>row.getBoundingClientRect().height),
          picker:rect(".administration-layout-picker").height,
          checkboxBesideLabel:label.left-checkbox.right<16 && label.left>=checkbox.right};
      });
      assert.ok(density.checkboxBesideLabel,"Visibility checkbox sits beside its label");
      if(viewport.width>700){
        assert.ok(density.tabs<=38 && density.add<=34 && density.save<=34,
          "Desktop admin controls are compact: "+JSON.stringify(density));
        assert.ok(density.rows.every(height=>height>=34 && height<=43),"Compact desktop navigation rows");
        assert.ok(density.picker<=570,"Desktop navigation fits without excessive vertical scrolling");
      }else{
        assert.ok(density.tabs>=44 && density.add>=44 && density.save>=44 && density.rows.every(height=>height>=44),
          "Mobile controls retain 44px tap targets: "+JSON.stringify(density));
      }
      await checkbox.check();
      await visibility.getByRole("button",{name:"Save visibility",exact:true}).click();
      await page.locator('#navigation [data-panel="photos-panel"]').waitFor({state:"hidden"});
      await picker.getByRole("button",{name:"Troop Desk",exact:true}).click();
      assert.equal(await inline.count(),0,"Selecting another Nav Item restores the photo panel");
      assert.equal(await page.locator(".administration-detail-header > #administration-visibility").count(),0,"Other pages keep their original visibility layout");
      assert.equal(await page.locator("#photos-panel").isVisible(),false);
      assert.equal(await eagles.isChecked(),true,"A draft survives leaving its page");
      assert.equal(await visibility.getByRole("button",{name:"Save visibility",exact:true}).isEnabled(),true,"Saving another page leaves this draft unsaved");
      await visibility.getByRole("button",{name:"Discard visibility changes",exact:true}).click();
      assert.equal(await eagles.isChecked(),false);
      const editor=page.locator("#administration-layout");
      const editorActions=page.locator(".administration-layout-actions");
      page.on("dialog",async dialog=>{assert.match(dialog.message(),/Save pending layout changes along with this button|Save changes to this document|Remove this Button|Permanently delete the unused resource/);await dialog.accept();});
      const saveButton=async()=>{
        await editor.getByRole("button",{name:"Save Button",exact:true}).click();
        await editor.getByRole("status").filter({hasText:"Navigation layout saved."}).waitFor();
      };
      for(const title of ["Dashboard","Patrols","PLC & Leadership","My Advancement","New Scouts & Parents","Posts & Chats","Administration","My Settings"]){
        await picker.getByRole("button",{name:new RegExp("^"+title)}).click();
        assert.ok(await editor.getByRole("button",{name:"Add Section",exact:true}).isVisible(),title);
        assert.ok(await editor.getByRole("button",{name:"Add Button",exact:true}).count(),title);
      }
      for(const title of ["Upcoming Events","Pictures & Albums","My Scouts / My Trail to Eagle"]){
        await picker.getByRole("button",{name:new RegExp("^"+title)}).click();
        assert.equal(await editor.getByRole("button",{name:"Add Section",exact:true}).count(),0,title);
      }
      await picker.getByRole("button",{name:/^Dashboard/}).click();
      await editor.getByRole("region",{name:"Section: Announcements",exact:true}).getByRole("button",{name:"Add Button",exact:true}).click();
      await editor.getByLabel("Button label").fill("Fictional announcement reference");
      await editor.getByLabel("Destination type").selectOption("website");
      await editor.getByLabel("Website URL").fill("https://example.invalid/announcements");
      await saveButton();
      await page.evaluate(()=>window.__openDashboardFixture());
      await page.locator("#dashboard-panel article").getByRole("link",{name:"Fictional announcement reference"}).waitFor({state:"visible",timeout:5000});
      await page.evaluate(()=>window.__reloadLayout("fictional-admin-a"));
      await page.evaluate(()=>window.__openDashboardFixture());
      await page.locator("#dashboard-panel article").getByRole("link",{name:"Fictional announcement reference"}).waitFor({state:"visible",timeout:5000});
      await page.evaluate(()=>window.__openAdminHome());
      await page.getByRole("button",{name:"Navigation & Resources",exact:true}).click();
      await picker.getByRole("button",{name:/^PLC & Leadership/}).click();
      await editor.getByRole("region",{name:"Section: Patrol Leaders’ Council",exact:true}).getByRole("button",{name:"Add Button",exact:true}).click();
      await editor.getByLabel("Button label").fill("PLC Agenda #2");
      await editor.getByLabel("Destination type").selectOption("website");
      await editor.getByLabel("Website URL").fill("https://example.invalid/plc");
      await saveButton();
      await page.evaluate(()=>window.__openLeadershipFixture());
      const plcGrid=page.locator('#leadership-center [data-resource-builtin-section="plc"] > .resource-center-grid');
      const plcCustom=plcGrid.getByRole("link",{name:"PLC Agenda #2",exact:true});
      await plcCustom.waitFor({state:"visible"});
      assert.equal(await plcGrid.locator(":scope > .resource-center-card").count(),3);
      assert.equal(await plcGrid.locator(":scope > .resource-center-card").last().textContent(),"PLC Agenda #2");
      assert.equal(await page.locator('#leadership-center [data-resource-builtin-section="plc"] .administration-attached-buttons').count(),0);
      await page.mouse.move(0,0);
      await page.evaluate(()=>document.body.classList.toggle("mobile-basecamp",innerWidth<=700));
      for(const mode of ["light","dark"]){
        await page.evaluate(mode=>document.documentElement.dataset.basecampAppearance=mode,mode);
        const geometry=await plcGrid.evaluate(grid=>{
          const cards=[...grid.children],rect=cards.map(c=>c.getBoundingClientRect()),heading=grid.parentElement.querySelector(":scope > .troop-desk-group-title");
          return {widths:rect.map(r=>r.width),tops:rect.map(r=>r.top),heights:rect.map(r=>r.height),colors:cards.map(c=>getComputedStyle(c).backgroundColor),radii:cards.map(c=>getComputedStyle(c).borderRadius),fits:grid.scrollWidth<=grid.clientWidth+1,display:getComputedStyle(grid).display,heading:{weight:getComputedStyle(heading).fontWeight,size:parseFloat(getComputedStyle(heading).fontSize),border:getComputedStyle(heading).borderBottomWidth,accent:getComputedStyle(heading,"::before").content}};
        });
        assert.ok(geometry.fits);
        assert.equal(new Set(geometry.colors).size,1,"Custom PLC card inherits the native section color: "+JSON.stringify(geometry));
        assert.equal(geometry.display,"flex","PLC destinations stack vertically");
        assert.ok(Math.max(...geometry.widths)-Math.min(...geometry.widths)<=1,"Destinations fill the same section width");
        assert.ok(geometry.tops.every((top,i)=>i===0||top>geometry.tops[i-1]),"Buttons stack in configured order");
        assert.ok(geometry.radii.every(value=>value==="8px"),"Native and custom destinations use rounded rectangles");
        assert.ok(geometry.heights.every(value=>value>=52),"Buttons retain accessible 52px minimum height");
        assert.ok(Number(geometry.heading.weight)>=700&&geometry.heading.size>=16,"Section heading is bold and slightly larger");
        assert.equal(geometry.heading.border,"1px");
        assert.equal(geometry.heading.accent,"none");
      }
      await page.evaluate(()=>document.body.classList.remove("mobile-basecamp"));
      // load() deliberately closes the current member view and clears its
      // extension state; navigating back must reattach only the configured
      // cards, leaving the two remaining hard-coded PLC cards untouched.
      await page.evaluate(()=>window.__reloadLayout("fictional-admin-a"));
      assert.equal(await plcGrid.locator(":scope > .resource-center-card").count(),2,"Closing the member view removes only configured cards");
      await page.evaluate(()=>window.__openLeadershipFixture());
      assert.equal(await plcGrid.locator(":scope > .resource-center-card").count(),3,"Reopening after refresh restores the configured card");
      await page.evaluate(()=>window.__openLeadershipFixture());
      assert.equal(await plcGrid.locator(":scope > .resource-center-card").count(),3,"Repeated navigation never duplicates cards");
      await page.evaluate(()=>{document.getElementById("leadership-reports-panel").hidden=true;window.__openAdminHome();});
      await page.getByRole("button",{name:"Navigation & Resources",exact:true}).click();
      // Reproduce a section saved under the protected, existing Packing Lists page,
      // with the legacy Page Only default and a Google document destination.
      await picker.getByRole("button",{name:"Packing Lists",exact:true}).click();
      await editor.getByRole("button",{name:"Add Section",exact:true}).click();
      await editor.getByLabel("Section name").fill("Frontcountry");
      assert.equal(await editor.getByLabel("Display Location",{exact:true}).inputValue(),"page");
      await editor.getByRole("button",{name:"Apply",exact:true}).click();
      await editor.getByRole("region",{name:"Section: Frontcountry",exact:true}).getByRole("button",{name:"Add Button",exact:true}).click();
      await editor.getByLabel("Button label").fill("Scout Frontcountry Pack List");
      assert.equal(await editor.getByLabel("Display Location",{exact:true}).count(),0);
      await editor.getByLabel("Destination type").selectOption("google-document");
      await editor.getByLabel("Google Drive file URL",{exact:true}).fill("https://docs.google.com/document/d/fictional-frontcountry/edit?usp=sharing");
      await saveButton();
      await editor.getByRole("region",{name:"Section: Frontcountry",exact:true}).getByRole("button",{name:"Add Button",exact:true}).click();
      await editor.getByLabel("Button label").fill("Camping gear sheet");
      await editor.getByLabel("Destination type").selectOption("google-document");
      await editor.getByLabel("Google Drive file URL",{exact:true}).fill("https://docs.google.com/spreadsheets/d/fictional-camping-gear/edit#gid=123");
      await saveButton();
      await editor.getByRole("region",{name:"Section: Frontcountry",exact:true}).getByRole("button",{name:"Add Button",exact:true}).click();
      await editor.getByLabel("Button label").fill("Frontcountry Documents");
      await editor.getByLabel("Destination type").selectOption("google-folder");
      await editor.getByLabel("Google Drive folder URL",{exact:true}).fill("https://drive.google.com/drive/folders/fictional-frontcountry-folder?usp=sharing");
      await saveButton();
      await editor.getByRole("button",{name:"Add Nav Item",exact:true}).click();
      await editor.getByLabel("Nav Item name").fill("Training");
      await editor.getByRole("button",{name:"Apply",exact:true}).click();
      await editor.getByRole("button",{name:"Add Section",exact:true}).click();
      const sectionDialog=editor.getByRole("dialog",{name:"Add Section",exact:true});
      await sectionDialog.waitFor({state:"visible"});
      const hideSection=sectionDialog.getByRole("checkbox",{name:"Hide Section",exact:true});
      const checkLayout=await hideSection.evaluate(input=>{
        const rect=node=>node.getBoundingClientRect();
        const checkbox=rect(input),label=rect(input.nextElementSibling),row=rect(input.parentElement);
        return {width:checkbox.width,height:checkbox.height,gap:label.left-checkbox.right,
          alignment:Math.abs((label.top+label.bottom-checkbox.top-checkbox.bottom)/2),rowHeight:row.height};
      });
      assert.equal(Math.round(checkLayout.width),18);
      assert.equal(Math.round(checkLayout.height),18);
      assert.ok(checkLayout.gap>=0 && checkLayout.gap<=12 && checkLayout.alignment<=2,"Native checkbox is inline with its text");
      if(viewport.width<=700)assert.ok(checkLayout.rowHeight>=44,"Mobile checkbox label retains a large tap target");
      await hideSection.check();
      assert.equal(await hideSection.isChecked(),true);
      await hideSection.uncheck();
      await editor.getByLabel("Section name").fill("Sources");
      await editor.getByLabel("Display Location",{exact:true}).selectOption("both");
      await editor.getByRole("button",{name:"Apply",exact:true}).click();
      await editor.getByRole("button",{name:"Add Button",exact:true}).click();
      await editor.getByLabel("Button label").fill("Fictional website");
      assert.equal(await editor.getByLabel("Display Location",{exact:true}).count(),0);
      await editor.getByLabel("Destination type").selectOption("website");
      await editor.getByLabel("Website URL",{exact:true}).fill("javascript:alert(1)");
      assert.equal(await editor.locator(".administration-destination-summary").count(),0);
      await editor.getByRole("button",{name:"Save Button",exact:true}).click();
      assert.ok(await editor.locator(".administration-destination-error").isVisible());
      assert.equal(await editor.getByLabel("Website URL",{exact:true}).getAttribute("aria-invalid"),"true");
      assert.equal(await editor.getByLabel("Website URL",{exact:true}).evaluate(node=>node===document.activeElement),true);
      await editor.getByLabel("Website URL",{exact:true}).fill("https://example.invalid/help");
      assert.equal(await editor.getByLabel("Website URL",{exact:true}).getAttribute("aria-invalid"),null);
      assert.equal(await editor.getByRole("link",{name:"Test link",exact:true}).getAttribute("href"),"https://example.invalid/help");
      await editor.getByLabel("Destination type").selectOption("checklist");
      await editor.getByLabel("Destination type").selectOption("website");
      assert.equal(await editor.getByLabel("Website URL",{exact:true}).inputValue(),"https://example.invalid/help");
      await saveButton();
      const sectionCard=editor.getByRole("region",{name:"Section: Sources",exact:true});
      const sectionRow=sectionCard.locator(".administration-section-row");
      const buttonRow=sectionCard.locator(".administration-section-buttons > .administration-button-row");
      assert.equal(await sectionRow.getByRole("button",{name:"Sources",exact:true}).count(),1);
      assert.equal(await buttonRow.getByRole("button",{name:"Fictional website",exact:true}).count(),1);
      assert.equal(await sectionRow.locator(".administration-entry-type").textContent(),"Section · 1 button");
      assert.equal(await buttonRow.locator(".administration-entry-type").textContent(),"External website");
      assert.equal(await buttonRow.locator(".administration-location-badge").textContent(),"Both Page and Left Navigation");
      for(const mode of ["light","dark"]){
        await page.evaluate(mode=>document.documentElement.dataset.basecampAppearance=mode,mode);
        const hierarchy=await sectionCard.evaluate(card=>{
          const section=card.querySelector(".administration-section-row");
          const child=card.querySelector(".administration-button-row");
          const a=section.querySelector(".administration-entry-edit"),b=child.querySelector(".administration-entry-edit");
          return {sectionBackground:getComputedStyle(section).backgroundColor,buttonBackground:getComputedStyle(child).backgroundColor,cardBackground:getComputedStyle(card).backgroundColor,pageBackground:getComputedStyle(card.closest(".administration-detail-body")).backgroundColor,sectionDivider:getComputedStyle(section).borderBottomWidth,
            sectionLeft:section.getBoundingClientRect().left,buttonLeft:child.getBoundingClientRect().left,
            sectionAlign:getComputedStyle(a).justifyContent,buttonAlign:getComputedStyle(b).justifyContent,
            sectionWeight:Number(getComputedStyle(a.querySelector("strong")).fontWeight),buttonWeight:Number(getComputedStyle(b.querySelector("strong")).fontWeight),
            rowFits:card.scrollWidth<=card.clientWidth+1,buttonHeight:b.getBoundingClientRect().height};
        });
        assert.equal(hierarchy.sectionBackground,hierarchy.cardBackground,"Legacy v2 section heading matches the card in "+mode);
        assert.notEqual(hierarchy.cardBackground,hierarchy.pageBackground,"Card is visibly distinct from page canvas in "+mode);
        assert.equal(hierarchy.sectionDivider,"1px","Section heading has a divider");
        assert.ok(hierarchy.buttonLeft>hierarchy.sectionLeft+5,"Buttons are visibly nested under their section");
        assert.ok(["flex-start","flow-start"].includes(hierarchy.sectionAlign));assert.ok(["flex-start","flow-start"].includes(hierarchy.buttonAlign));
        assert.ok(hierarchy.sectionWeight>hierarchy.buttonWeight,"Section title is visually dominant");
        assert.ok(hierarchy.rowFits,"Hierarchy fits "+viewport.width+"px in "+mode);
        if(viewport.width<=700)assert.ok(hierarchy.buttonHeight>=44,"Mobile edit target remains touch friendly");
      }
      await page.evaluate(()=>document.documentElement.dataset.basecampAppearance="light");
      await sectionRow.getByRole("button",{name:"Sources",exact:true}).click();
      await editor.getByRole("dialog",{name:"Edit Section",exact:true}).waitFor();
      await editor.getByRole("button",{name:"Cancel",exact:true}).click();
      await buttonRow.getByRole("button",{name:"Fictional website",exact:true}).click();
      await editor.getByRole("dialog",{name:"Edit Button",exact:true}).waitFor();
      await editor.getByRole("button",{name:"Cancel",exact:true}).click();
      const addButton=async(title,kind="checklist")=>{
        await editor.getByRole("button",{name:"Add Button",exact:true}).click();
        assert.equal(await editor.locator(".administration-button-advanced").evaluate(node=>node.open),false);
        await editor.locator(".administration-button-advanced > summary").click();
        const dashboardToggle=editor.locator(".administration-button-advanced input[type=checkbox][aria-label=\"Show on Dashboard\"]");
        assert.equal(await dashboardToggle.count(),1,"Advanced button settings include Dashboard assignment");
        assert.equal(await dashboardToggle.isChecked(),false,"New buttons are not automatically assigned to Dashboard");
        assert.match(await editor.locator("#administration-dashboard-card-count").textContent(),/of 4 assigned/);
        assert.equal(await editor.getByLabel("Dashboard position").isVisible(),false,"Dashboard order is hidden until assignment");
        await editor.locator(".administration-button-advanced > summary").click();
        assert.equal(await editor.getByLabel("Destination type").locator("option").count(),5);
        assert.equal(await editor.getByLabel("Display Location",{exact:true}).count(),0);
        assert.equal(await editor.getByLabel("Section",{exact:true}).count(),0);
        await editor.getByLabel("Button label").fill(title);
        await editor.getByLabel("Destination type").selectOption(kind);
      };
      await addButton("Native destination");
      await editor.getByRole("button",{name:"Save Button",exact:true}).click();
      await editor.getByRole("alert").filter({hasText:"Select an available destination"}).waitFor();
      await editor.getByLabel("Search destinations").fill("Native");
      assert.equal(await editor.getByLabel("Select checklist",{exact:true}).locator("option").count(),2);
      await editor.getByLabel("Select checklist",{exact:true}).selectOption("00000000-0000-4000-8000-000000000101");
      await saveButton();
      await addButton("Imported destination");
      await editor.getByLabel("Source",{exact:true}).selectOption("packing");
      await editor.getByLabel("Select checklist",{exact:true}).selectOption("packing:00000000-0000-4000-8000-000000000102");
      await saveButton();
      await sectionCard.getByRole("button",{name:"Imported destination",exact:true}).click();
      await editor.locator(".administration-button-advanced > summary").click();
      await editor.getByLabel("Display Location",{exact:true}).selectOption("nav");
      await saveButton();
      await addButton("Cancelled destination");
      await editor.getByLabel("Source",{exact:true}).selectOption("create");
      await editor.getByRole("button",{name:"Add checklist item"}).click();
      await editor.getByLabel("Checklist item 1",{exact:true}).fill("Cancelled item");
      await editor.getByRole("button",{name:"Cancel",exact:true}).click();
      assert.equal(await page.evaluate(()=>window.__draftWrites.length),0);
      await addButton("New checklist");
      await editor.getByLabel("Source",{exact:true}).selectOption("create");
      await editor.getByRole("button",{name:"Add checklist item"}).click();
      await editor.getByLabel("Checklist item 1",{exact:true}).fill("Water");
      await editor.getByRole("button",{name:"Add checklist item"}).click();
      await editor.getByLabel("Checklist item 2",{exact:true}).fill("Food");
      await editor.getByRole("button",{name:"Move item 2 up",exact:true}).click();
      await editor.getByText("Resource settings",{exact:true}).click();
      await editor.getByLabel("Description / instructions").fill("Bring water.");
      const audience=editor.getByRole("group",{name:"Resource visibility"});
      await audience.getByRole("checkbox",{name:"Parents / Guardians",exact:true}).check();
      await audience.getByRole("checkbox",{name:"Scouts",exact:true}).check();
      await page.evaluate(()=>window.__draftFailure="server");
      await editor.getByRole("button",{name:"Save Button",exact:true}).click();
      await editor.locator('p[role="status"]').filter({hasText:"Save could not be confirmed. Your edits are retained."}).waitFor();
      const saveDraft=editorActions.getByRole("button",{name:"Save layout",exact:true});
      await page.evaluate(()=>window.__draftFailure="network");
      await saveDraft.click();
      await editor.locator('p[role="status"]').filter({hasText:"Save could not be confirmed. Your edits are retained."}).waitFor();
      assert.equal(await page.evaluate(()=>window.__draftWrites.length),0);
      await page.evaluate(()=>window.__draftFailure="lost-response");
      await saveDraft.click();
      await page.waitForFunction(()=>window.__draftWrites.length===1);
      await editor.locator('p[role="status"]').filter({hasText:"Save could not be confirmed. Your edits are retained."}).waitFor();
      await saveDraft.click();
      await editor.locator('p[role="status"]').filter({hasText:"The layout changed. Your unsaved edits are retained."}).waitFor();
      assert.equal(await page.evaluate(()=>window.__draftWrites.length),1);
      const attempts=await page.evaluate(()=>window.__draftAttempts);
      assert.equal(attempts.length,4);
      for(const attempt of attempts.slice(1))assert.deepEqual(attempt,attempts[0]);
      await page.evaluate(()=>window.__reloadLayout("fictional-admin-a"));
      await picker.getByRole("button",{name:/^Training/}).click();
      const staged=await page.evaluate(()=>window.__draftWrites[0]);
      assert.deepEqual(staged[0].checklist_items.map(i=>i.label),["Food","Water"]);
      assert.deepEqual(staged[0].visible_roles,["scout","parent"]);
      await addButton("Same new checklist");
      await editor.getByLabel("Select checklist",{exact:true}).selectOption({label:"New checklist"});
      await saveButton();
      await addButton("Structured guide","structured-document");
      assert.equal(await editor.getByLabel("Source",{exact:true}).inputValue(),"google");
      assert.deepEqual(await editor.getByLabel("Source",{exact:true}).locator("option").allTextContents(),["Google Drive File","Upload Document","Create Written Content"]);
      await editor.getByLabel("Source",{exact:true}).selectOption("create");
      await editor.getByLabel("Written content",{exact:true}).fill("# Heading\nA fictional guide.");
      await saveButton();
      await sectionCard.getByRole("button",{name:"Structured guide",exact:true}).click();
      assert.match(await editor.getByLabel("Written content",{exact:true}).inputValue(),/fictional guide/);
      await editor.getByLabel("Written content",{exact:true}).fill("# Updated heading");
      await saveButton();
      await sectionCard.getByRole("button",{name:"Structured guide",exact:true}).click();
      assert.equal(await editor.getByLabel("Written content",{exact:true}).inputValue(),"# Updated heading");
      await editor.getByRole("button",{name:"Cancel",exact:true}).click();
      await addButton("Uploaded guide","structured-document");
      await editor.getByLabel("Source",{exact:true}).selectOption("upload");
      await editor.getByLabel("Document file").setInputFiles({name:"fictional-guide.txt",mimeType:"text/plain",buffer:Buffer.from("Fictional document")});
      assert.equal(await page.evaluate(()=>window.__uploads.length),0);
      await saveButton();
      assert.equal(await page.evaluate(()=>window.__uploads.length),1);
      await sectionCard.getByRole("button",{name:"Uploaded guide",exact:true}).click();
      await editor.getByRole("button",{name:"Remove Button",exact:true}).click();
      await editor.getByRole("status").filter({hasText:"Unused resource removed."}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.__cleanupCalls.map(c=>c.p_operation)),["inspect","begin"]);
      await page.evaluate(()=>{window.__seedLegacyButtons();return window.__reloadLayout("fictional-admin-a");});
      await picker.getByRole("button",{name:/^Training/}).click();
      await sectionCard.getByRole("button",{name:"Existing tool",exact:true}).click();
      assert.equal(await editor.getByLabel("Destination type").inputValue(),"tool");
      await editor.getByRole("button",{name:"Cancel",exact:true}).click();
      await page.evaluate(()=>window.__openPackingFixture());
      const packingHome=page.locator("#packing-center");
      const frontcountry=packingHome.getByRole("group",{name:"Frontcountry",exact:true});
      const frontcountryLink=frontcountry.getByRole("button",{name:"Scout Frontcountry Pack List",exact:true});
      await page.locator("#administration-workspace").waitFor({state:"hidden"});
      assert.equal(await frontcountryLink.isVisible(),true,"Saved page-only section is visible on the Packing Lists directory");
      assert.equal(await frontcountryLink.getAttribute("href"),null);
      assert.equal(await frontcountryLink.getAttribute("class"),"resource-center-card");
      assert.equal(await page.locator("#packing-reader").isVisible(),false);
      const reader=page.locator(".google-destination-page");
      for(const mode of ["light","dark"]){
        await page.evaluate(mode=>document.documentElement.dataset.basecampAppearance=mode,mode);
        await frontcountryLink.click();
        await reader.waitFor({state:"visible"});
        await page.waitForFunction(()=>document.querySelector(".google-destination-page iframe")?.src.startsWith("blob:"));
        assert.match(await reader.locator("iframe").getAttribute("src"),/^blob:/);
        assert.ok(await reader.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
        assert.ok(await reader.evaluate(d=>{
          const back=d.querySelector(".resource-back-button").getBoundingClientRect();
          const heading=d.querySelector("h2").getBoundingClientRect();
          const preview=d.querySelector("iframe").getBoundingClientRect();
          return back.bottom<=heading.top && Math.abs(back.left-preview.left)<2;
        }));
        assert.equal(await page.locator("#administration-resource-dialog").isVisible(),false);
        assert.ok(await reader.getByRole("button",{name:"Print",exact:true}).isVisible());
        assert.equal(await reader.getByRole("button",{name:"PDF View",exact:true}).getAttribute("aria-pressed"),"true");
        await reader.getByRole("link",{name:"View Original",exact:true}).waitFor({state:"visible"});
        await reader.getByRole("button",{name:"Back to Packing Lists",exact:false}).click();
        await reader.waitFor({state:"hidden"});
        assert.equal(await frontcountryLink.isVisible(),true);
      }
      await frontcountry.getByRole("button",{name:"Camping gear sheet",exact:true}).click();
      await reader.waitFor({state:"visible"});
      assert.equal(await reader.locator("iframe").getAttribute("src"),"https://docs.google.com/spreadsheets/d/fictional-camping-gear/preview?gid=123#gid=123");
      assert.equal(await reader.getByRole("link",{name:"Print",exact:true}).getAttribute("href"),"https://docs.google.com/spreadsheets/d/fictional-camping-gear/export?gid=123&format=pdf");
      await reader.getByRole("button",{name:"Back to Packing Lists",exact:false}).click();
      await reader.waitFor({state:"hidden"});
      await frontcountry.getByRole("button",{name:"Frontcountry Documents",exact:true}).click();
      const folderDoc=reader.getByRole("button",{name:"Folder document",exact:true});
      await folderDoc.waitFor({state:"visible"});
      await folderDoc.click();
      await page.waitForFunction(()=>document.querySelector(".google-destination-page iframe")?.src.startsWith("blob:"));
      assert.match(await reader.locator("iframe").getAttribute("src"),/^blob:/);
      await reader.getByRole("button",{name:"Back to folder",exact:true}).click();
      await folderDoc.waitFor({state:"visible"});
      const yearFolder=reader.getByRole("button",{name:"Open folder 2026",exact:true});
      await yearFolder.click();
      await folderDoc.waitFor({state:"visible"});
      assert.equal(await yearFolder.count(),0,"Child listing differs from root");
      assert.ok(await reader.evaluate(d=>d.scrollWidth<=d.clientWidth+1),"Nested view fits the viewport");
      await folderDoc.click();
      await page.waitForFunction(()=>document.querySelector(".google-destination-page iframe")?.src.startsWith("blob:"));
      assert.match(await reader.locator("iframe").getAttribute("src"),/^blob:/);
      await reader.getByRole("button",{name:"Back to folder",exact:true}).click();
      await folderDoc.waitFor({state:"visible"});
      await reader.getByRole("button",{name:"Back to parent folder",exact:true}).click();
      await yearFolder.waitFor({state:"visible"});
      await reader.getByRole("button",{name:"Back to Packing Lists",exact:false}).click();
      await reader.waitFor({state:"hidden"});
      const request=await page.evaluate(()=>window.__folderRequests[0]);
      assert.equal(request.name,"resource-document-sources");
      assert.deepEqual(Object.keys(request.body).sort(),["action","button_id","folder_path","unit_id"]);
      assert.deepEqual(request.body.folder_path,[]);
      const paths=await page.evaluate(()=>window.__folderRequests.map(r=>r.body.folder_path));
      assert.deepEqual(paths.slice(-3),[["fictional-year-folder"],["fictional-year-folder"],[]]);
      assert.equal(request.body.action,"list-navigation-folder");
      const pdfRequests=await page.evaluate(()=>window.__pdfRequests.map(r=>r.body));
      assert.equal(pdfRequests.length,4,"ordinary Google Docs default to the authenticated PDF endpoint");
      assert.ok(pdfRequests.every(r=>r.action==="read-navigation-pdf"&&r.unit_id==="fictional"&&r.button_id));
      assert.ok(pdfRequests.some(r=>r.document_id==="fictional-folder-document"&&JSON.stringify(r.folder_path)===JSON.stringify(["fictional-year-folder"])),"nested folder membership path is preserved");
      assert.equal(await page.evaluate(()=>window.__externalOpens.length),0,"Google destinations never open external tabs by default");
      assert.equal(await page.locator("#navigation").getByRole("button",{name:"Scout Frontcountry Pack List",exact:true}).count(),0,"Page-only button does not leak into the sidebar");
      await page.evaluate(()=>{const el=id=>document.getElementById(id);el("packing-panel").hidden=true;});
      await page.locator("#navigation").getByRole("button",{name:"Training",exact:true}).click();
      const member=page.locator("#custom-navigation-panel");
      assert.equal(await member.getByRole("link",{name:"Fictional website"}).getAttribute("href"),"https://example.invalid/help");
      await member.getByRole("button",{name:"Native destination",exact:true}).click();
      assert.equal(await member.getByRole("button",{name:"Imported destination",exact:true}).count(),0,"Left-navigation-only destination is absent from the page");
      const nested=page.locator("#navigation .administration-nav-branch").filter({has:page.getByRole("button",{name:"Training sections",exact:true})});
      const parentToggle=nested.getByRole("button",{name:"Training sections",exact:true});
      if(await parentToggle.getAttribute("aria-expanded")!=="true")await parentToggle.click();
      const sectionToggle=nested.getByRole("button",{name:"Sources",exact:true});
      if(await sectionToggle.getAttribute("aria-expanded")!=="true")await sectionToggle.click();
      assert.equal(await nested.getByRole("button",{name:"Fictional website",exact:true}).isVisible(),true);
      await nested.getByRole("button",{name:"Imported destination",exact:true}).click();
      assert.equal(await nested.getByRole("button",{name:"Imported destination",exact:true}).getAttribute("aria-current"),"page");
      await parentToggle.click();
      assert.equal(await nested.getByRole("button",{name:"Imported destination",exact:true}).isVisible(),false);
      await parentToggle.click();
      assert.equal(await nested.getByRole("button",{name:"Imported destination",exact:true}).isVisible(),true);
      await member.getByRole("button",{name:"New checklist",exact:true}).click();
      await member.getByRole("button",{name:"Same new checklist",exact:true}).click();
      const opened=await page.evaluate(()=>window.__openedDestinations);
      assert.deepEqual(opened.slice(0,2),[["resource","00000000-0000-4000-8000-000000000101"],["packing","00000000-0000-4000-8000-000000000102"]]);
      assert.equal(opened[2][1],opened[3][1],"Both buttons reference the same saved master");
      assert.equal(await member.getByRole("link",{name:"Fictional video",exact:true}).getAttribute("href"),"https://example.invalid/video");
      await member.getByRole("button",{name:"Existing tool",exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>window.__openedTools),["packing-lists"]);
      for(const title of ["Saved resource","Saved written content","Saved documents"])await member.getByRole("button",{name:title,exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>window.__openedDestinations.slice(-3)),[
        ["resource","00000000-0000-4000-8000-000000000103"],
        ["resource","00000000-0000-4000-8000-000000000103"],
        ["resource","00000000-0000-4000-8000-000000000104"]
      ]);
      await page.evaluate(()=>window.__reloadLayout("fictional-admin-a"));
      assert.equal(await parentToggle.getAttribute("aria-expanded"),"true","Same actor restores expansion after reload");
      await page.evaluate(()=>window.__reloadLayout("fictional-admin-b"));
      assert.equal(await parentToggle.getAttribute("aria-expanded"),"false","Different actor does not inherit expansion");
      await page.evaluate(()=>window.__reloadLayout("fictional-admin-a"));
      assert.equal(await parentToggle.getAttribute("aria-expanded"),"true","Original actor retains independent preferences");
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Workspace should fit the viewport");
      await page.evaluate(()=>{
        const nav=document.getElementById("admin-navigation");nav.hidden=false;
        const badge=document.getElementById("system-health-badge");badge.hidden=false;badge.dataset.level="unknown";
        window.BasecampSystemHealth.syncNavigationTrail(document);
      });
      const systemTab=page.locator('#administration-workspace [data-admin-tab="system"]');
      await systemTab.waitFor({state:"visible"});
      await systemTab.click();
      const systemModule=page.locator('#administration-workspace [data-health-trail-route="health"]');
      assert.equal(await systemTab.locator(".health-trail-indicator").textContent(),"?");
      assert.equal(await systemModule.locator(".health-trail-indicator").textContent(),"?");
      await page.evaluate(()=>{document.querySelector('#admin-navigation button[data-panel="system-health-panel"]').hidden=true;});
      await systemModule.waitFor({state:"detached"});
      assert.equal(await systemTab.locator(".health-trail-indicator").count(),0,"No trail through an unauthorized admin route");
      await page.close();
    }
  }finally{await browser.close();}
  console.log("PASS: Administration tabs, protected visibility, layout edit, preview, save and member route at desktop and mobile widths.");
}

module.exports=run;
if(require.main===module)(process.argv.includes("--pages-only")?runPagesEditor():run()).catch(error=>{console.error(error);process.exitCode=1;});
