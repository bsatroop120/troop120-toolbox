"use strict";
(function (root) {
  const icons = ["home","calendar","image","people","pack","list","award","book","settings","file","video","link","checklist","star","menu"];
  const audiences = [["everyone","Everyone"],["scout","Scouts"],["parent","Parents / Guardians"],["leader","Adult Leaders"],["admin","Administrators"]];
  const kinds = [
    ["tool","Existing BASE C.A.M.P. Tool"],["resource","Resource page"],["structured-document","Structured Document"],["uploaded-documents","Uploaded documents"],
    ["google-document","Google Drive File"],["google-folder","Google Drive Folder"],["website","External website"],
    ["written","Written content"],["checklist","Interactive checklist"],["video","Video link"]
  ];
  const destinationGuidance = {
    tool:"Open an existing BASE C.A.M.P. tool without creating a resource.",
    "structured-document":"Read written content with search and a table of contents. Files without readable text open in their original viewer.",
    resource:"Reuse a saved resource page. Its original permissions and content remain unchanged.",
    "uploaded-documents":"Choose a saved private document resource or manage uploads in Resource Management.",
    "google-document":"Link to a Google Drive file, including Docs, Sheets, Slides and Forms.",
    "google-folder":"Link to a Google Drive folder, not an individual file.",
    website:"Link to an external HTTPS website.",
    written:"Reuse saved written content or prepare a new written resource.",
    checklist:"Reuse a native checklist or an imported packing list, or prepare a new checklist.",
    video:"Link to a video using its HTTPS address."
  };
  const referenceKinds = new Set(["structured-document","resource","uploaded-documents","written","checklist"]);
  const googleKinds = new Set(["google-document","google-folder"]);
  const googleFileLinks=value=>root.BasecampGoogleDestinationLinks?.fileUrlLinks(value)||null;
  // Preserve existing wire types and permissions: Docs keep their historical kind;
  // other Google files use the existing safe HTTPS destination contract.
  const isGoogleDestination=button=>googleKinds.has(button.kind)||(button.kind==="website"&&!!googleFileLinks(button.target));
  const editorKind=entry=>entry?.structured?"structured-document":entry?.kind==="packing-list"?"checklist":entry?.kind==="website"&&googleFileLinks(entry.target)?"google-document":entry?.kind||"resource";
  const displayLocations = [["page","Page Only"],["nav","Left Navigation Only"],["both","Both Page and Left Navigation"]];
  const locationOf = entry => entry?.display==="dashboard"||displayLocations.some(([value])=>value===entry?.display) ? entry.display : "page";
  const onSurface = (entry,surface) => locationOf(entry)===surface || locationOf(entry)==="both";
  const displayName = entry => locationOf(entry)==="dashboard" ? "Dashboard Only" : displayLocations.find(([value])=>value===locationOf(entry))[1];
  // Describe the stored audience, without claiming a member has access to its destination.
  const audienceName = entry => !entry.roles?.length || entry.roles.includes("everyone")
    ? "Everyone" : entry.roles.map(role=>audiences.find(([value])=>value===role)?.[1]||"Configured audience").join(", ");
  const countLabel = (count, noun) => count+" "+noun+(count===1?"":"s");
  const audienceAllows=(entry,audience)=>!entry.hidden&&(!entry.roles||audience==="everyone"||entry.roles.includes("everyone")||entry.roles.includes(audience));
  const patrolAllows=(button,patrol)=>!Array.isArray(button.patrolIds)||!!patrol&&button.patrolIds.includes(patrol);
  const fits=(section,button)=>(!Array.isArray(section.patrolIds)||locationOf(button)==="page"&&!button.native&&!button.dashboard)&&(!Array.isArray(button.patrolIds)||onSurface(section,"page"))&&["page","nav"].every(surface=>!onSurface(button,surface)||onSurface(section,surface));
  function visibleGroups(item,surface,audience="everyone",canOpen=()=>true,canSeeSection=()=>true){
    if(!audienceAllows(item,audience))return [];
    return item.sections.filter(section=>audienceAllows(section,audience)&&onSurface(section,surface)&&canSeeSection(section)&&(!Array.isArray(section.patrolIds)||surface==="page")).map(section=>({
      section,buttons:section.buttons.filter(button=>audienceAllows(button,audience)&&onSurface(button,surface)&&canOpen(button))
    })).filter(group=>group.buttons.length||(item.anchor==="patrols"&&surface==="page"&&!group.section.builtin));
  }
  // Move by stable identity, preserving the entry and its destination/permissions.
  function relocateButton(item,id,sectionId,beforeId=null) {
    const source=item.sections.find(section=>section.buttons.some(button=>button.id===id));
    const destination=item.sections.find(section=>section.id===sectionId);
    const button=source?.buttons.find(entry=>entry.id===id);
    if(!button||!destination||!fits(destination,button)||beforeId===id)return false;
    if(beforeId!==null&&!destination.buttons.some(entry=>entry.id===beforeId))return false;
    const previous=source.buttons.indexOf(button);
    let index=beforeId===null?destination.buttons.length:destination.buttons.findIndex(entry=>entry.id===beforeId);
    if(source===destination&&previous<index)index--;
    if(source===destination&&previous===index)return false;
    source.buttons.splice(previous,1);
    destination.buttons.splice(index,0,button);
    return true;
  }
  root.BasecampNavigationPlacement={locationOf,onSurface,fits,visibleGroups,relocateButton,patrolAllows};
  const urlLabels={"google-document":"Google Drive file URL","google-folder":"Google Drive folder URL",website:"Website URL",video:"Video URL"};
  const validId=value=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
  function safeDestinationUrl(kind,value){
    try{
      const url=new URL(value);
      if(url.protocol!=="https:"||url.username||url.password||value.length>2048||/[\s\\]/.test(value))return null;
      if(kind==="google-document")return googleFileLinks(value)?.original||null;
      if(kind==="google-folder"){
        if(url.origin!=="https://drive.google.com")return null;
        url.pathname=url.pathname.replace(/^\/drive\/u\/\d+\/folders\//,"/drive/folders/");
        if(!/^\/drive\/folders\/[A-Za-z0-9_-]+(?:\/|$)/.test(url.pathname))return null;
      }
      return url.href;
    }catch{return null;}
  }
  const builtins = [
    ["dashboard","Dashboard","home","extendable","dashboard-panel"],["upcoming","Upcoming Events","calendar","fixed"],
    ["pictures","Pictures & Albums","image","photos"],["patrols","Patrols","people","extendable","patrol-center-panel"],
    ["packing","Packing Lists","pack","editable","packing-panel"],["leadership","PLC & Leadership","list","extendable","leadership-reports-panel"],
    ["advancement","My Advancement","award","extendable","advancement-panel"],["desk","Troop Desk","book","editable","resource-center-panel"],
    ["new","New Scouts & Parents","people","extendable","welcome-panel"],["communications","Posts & Chats","list","extendable","posts-chats-panel"],
    ["admin","Administration","settings","extendable","administration-workspace"],
    ["settings","My Settings","settings","extendable","my-settings-panel"],
    ["family","My Scouts / My Trail to Eagle","award","fixed"]
  ];
  // Determine colors from stable section identities, not their display order or labels.
  const resourcePage = item => !item.anchor || ["desk","leadership","packing"].includes(item.anchor);
  const sectionKey = section => section.builtin || section.id;
  function sectionTone(item,section){
    const native=(protectedSections[item.anchor]||[]).map(([key])=>key);
    const keys=[...native,...item.sections.map(sectionKey).filter(key=>!native.includes(key)).sort()];
    return String(Math.max(0,keys.indexOf(sectionKey(section)))%12);
  }
  root.BasecampResourceSectionTone=sectionTone;
  const defaultSelection = null;
  const defaultFor = anchor => builtins.find(([key]) => key === anchor);
  const protectedSections = {
    dashboard: [
      ["upcoming-card","Upcoming Events","#dashboard-events","article"],
      ["meeting-plans","Meeting Plans","#dashboard-meeting-title","article"],
      ["plc-minutes","PLC Minutes","#dashboard-minutes-title","article"],
      ["scoutbook-reports","Scoutbook Reports","#dashboard-advancement-report-date","article"],
      ["announcements","Announcements","#dashboard-announcements","article"],
      ["quick-access","Quick Access","#dashboard-quick-customize","article"]
    ],
    patrols: [
      ["patrol-tools","Patrol Operations","#patrol-tools-grid",null,["Menu Planning","Patrol Roster"]],
      ["patrol-sites","Sites & Resources","#patrol-configured-resources"]
    ],
    packing: [
      ["directory","Packing List Directory"]
    ],
    leadership: [
      ["plc","Patrol Leaders’ Council","[data-resource-builtin-section=plc]"],
      ["operations","Troop Operations","[data-resource-builtin-section=troop-operations]"],
      ["planning","Program Planning","[data-resource-builtin-section=program-planning]"]
    ],
    advancement: [
      ["rank","Rank",null,null,["Rank advancement"]],
      ["badges","Merit Badges",null,null,["Merit badge workbooks"]],
      ["playbook","Sites & Resources"]
    ],
    desk: [
      ["information","Troop Information","[data-resource-builtin-section=troop-information]"],
      ["planning","Planning & Preparation","[data-resource-builtin-section=planning-preparation]"],
      ["services","Troop Services","[data-resource-builtin-section=troop-services]"]
    ],
    new: [
      ["handbook","Parent & Scout Handbook"],
      ["welcome","Welcome"],
      ["orientation","Orientation Slideshow"],
      ["campout","First Campout Gear"]
    ],
    communications: [
      ["communication","Posts & Chats"]
    ],
    admin: [
      ["tools","Administration Tools"]
    ],
    settings: [
      ["scrolling-announcements","Scrolling Announcements","#my-settings-scrolling-announcements"],
      ["appearance","Appearance","#my-settings-appearance"],
      ["quick-access","Quick Access","#my-settings-quick-access"],
      ["notifications","Notifications","#my-settings-notifications"],
      ["preferences","Settings"]
    ]
  };
  const packingSlot=key=>key.startsWith("packing-")&&key!=="packing-directory";
  const legacySlot=key=>typeof key==="string"&&key.startsWith("resource-");
  const colorOnly=section=>!!section?.builtin&&(packingSlot(section.builtin)||legacySlot(section.builtin));
  const legacyAreas={"troop-desk":"desk","packing-lists":"packing","plc-leadership":"leadership","advancement":"advancement","new-scouts-parents":"new"};
  // Existing protected hosts, kept separate from destination attachment selectors.
  const nativeCatalog=[
    ["patrols","patrol-tools","patrol-menu","Menu Planning","menu",'[data-patrol-target="patrol-menu-planning"]'],
    ["patrols","patrol-tools","patrol-roster","Patrol Roster","people",'[data-patrol-target="patrol-roster-nav"]'],
    ["desk","information","trip-archive","Troop History","file","#trip-archive-open"],
    ["desk","information","annual-calendar","Annual Calendar","calendar",'[data-resource-target="resources-annual-calendar-nav"]'],
    ["desk","information","eagles-nest","Eagles Nest","award",'[data-resource-target="resources-eagles-nav"]'],
    ["desk","planning","packing-lists","Packing Lists","pack","#troop-desk-packing"],
    ["desk","planning","trail-to-eagle","Trail to Eagle","award",'[data-resource-target="resources-road-eagle-nav"]'],
    ["desk","services","certificate-builder","Troop Certificate Builder","award","#troop-desk-services-grid a[data-resource-legacy-only]"],
    ["desk","services","venmo","Venmo","file",'[data-resource-target="resources-venmo-nav"]'],
    ["leadership","plc","plc-minutes","PLC Minutes","file",'[data-leadership-card="minutes"]'],
    ["leadership","plc","reports","Reports","list",'[data-leadership-card="reports"]'],
    ["leadership","operations","attendance","Attendance","people",'[data-leadership-card="attendance"]'],
    ["leadership","operations","quartermaster","Quartermaster","pack",'[data-leadership-card="quartermaster"]'],
    ["leadership","operations","historian","Historian","book",'[data-leadership-card="historian"]'],
    ["leadership","planning","trip-planner","Trip Planner","pack","#leadership-trip-planner"],
    ["leadership","planning","advancement-planning","Advancement Planning","award",'[data-leadership-card="advancement-planning"]'],
    ["leadership","planning","themed-modules","Themed Modules","book",'#leadership-center a.resource-center-card[href*="program-features"]']
  ];
  const onboardingSections = {
    "welcome-panel":"welcome",
    "parent-handbook-panel":"handbook",
    "orientation-panel":"orientation",
    "first-campout-panel":"campout"
  };
  const sidebarLinks = {
    desk:'#navigation [data-nav-key="resources"], #account-navigation [data-panel="resource-center-panel"]'
  };

  function create({isGuidePage=()=>false,isGuideButton=()=>false,openGuides=()=>false,client, getCache=()=>null, getUnit, getAdminUnit, getGeneration, tools, icon, editor, nav, panel,
                   enter, listResources, openResource, openGoogle=()=>false, listPacking=async()=>[], listPlacements=async()=>[], openPacking=()=>{}, manageDocuments=null, getActor=()=>null, readNavOrder=null, writeNavOrder=null, afterNavRender=()=>{}, getPatrol=()=>null}) {
    const doc = editor.ownerDocument;
    editor.classList.add("administration-visual-editor");
    const make = (tag, label, className) => {
      const node = doc.createElement(tag);
      if (label) node.textContent = label;
      if (className) node.className = className;
      return node;
    };
    const action = (label, act) => {
      const button = make("button", label, label==="Back to Admin"?"secondary basecamp-back-button":"secondary");
      button.type = "button";
      button.addEventListener("click", act);
      return button;
    };
    const picker = make("section", "", "administration-layout-picker");
    const pickerHeader = make("header", "", "administration-picker-header");
    const pickerTitle = make("div");
    pickerTitle.append(make("h3", "Nav Items"));
    const addSlot = make("div");
    pickerHeader.append(pickerTitle, addSlot);
    const list = make("div", "", "administration-layout-list");
    const navOrderControls=make("div","","administration-nav-order-controls");
    const navOrderStatus=make("p");navOrderStatus.setAttribute("role","status");
    const filterBar = make("div", "", "administration-picker-filter");
    const filter = make("input");
    filter.type="search";
    filter.placeholder="Find a page…";
    filter.setAttribute("aria-label","Find a navigation item");
    const filterFeedback=make("span","","administration-picker-feedback");
    filterFeedback.setAttribute("role","status");
    filterBar.append(filter,filterFeedback);
    const filterList=()=>{
      const query=filter.value.trim().toLocaleLowerCase();
      let count=0;
      for(const child of list.children){
        if(!child.dataset.pageLabel)continue;
        child.hidden=!child.dataset.pageLabel.toLocaleLowerCase().includes(query);
        if(!child.hidden)count++;
      }
      const customHeading=list.querySelector(".administration-custom-nav-heading");
      if(customHeading)customHeading.hidden=![...list.children].some(child=>child.dataset.customPage==="true"&&!child.hidden);
      filterFeedback.textContent=query?(count?(count+" "+(count===1?"match":"matches")):"No matching pages."):"";
    };
    filter.addEventListener("input",filterList);
    const detail = make("section", "", "administration-layout-detail");
    const photoSlot = make("div", "", "administration-inline-photos");
    photoSlot.setAttribute("aria-label", "Album management");
    const closeInlinePhotos = () => editor.dispatchEvent(new CustomEvent("administration-inline-photos-close", {bubbles:true}));
    const controls = make("div", "", "administration-layout-actions");
    const topActions = doc.querySelector("#administration-workspace .administration-heading-actions");
    const visibility = doc.getElementById("administration-visibility");
    if (topActions) topActions.append(controls);
    const status = make("p");
    status.setAttribute("role", "status");
    const changes = make("span","","administration-layout-save-state");
    changes.setAttribute("role","status");
    const footer = make("div", "", "administration-editor-footer");
    const dialog = make("dialog");
    const dialogTitle = make("h3");
    dialogTitle.id = "administration-layout-dialog-title";
    dialog.setAttribute("aria-labelledby", dialogTitle.id);
    const form = make("form");
    dialog.append(dialogTitle, form);
    const workspace = make("div", "", "administration-layout-workspace");
    picker.append(pickerHeader, filterBar, list, navOrderControls, navOrderStatus);
    workspace.append(picker, detail);
    if (!topActions) editor.append(controls);
    editor.append(workspace, footer, status, dialog);
    let revision = 0, serial = 0, loaded = false, busy = false;
    let loadScope=null;
    let membersReady=false;
    let selected = defaultSelection, baseline = [], draft = [], members = [], resourceOptions = [], packingOptions=[], placements=[], suppressed = [], patrolOptions=[];
    let catalogWarning="",editSession=0,catalogRequest=0,legacyHidden=[],managedNative=[];
    let navSaved=null,navDraft=null,navSaving=false;
    const navKeys={upcoming:"overview-panel",pictures:"pictures",patrols:"menus",leadership:"leadership-reports",advancement:"advancement",desk:"resources",new:"new-scouts-parents",family:"my-scouts-panel"};
    const navDirty=()=>JSON.stringify(navDraft)!==JSON.stringify(navSaved);
    const pendingResources=new Map(),pendingUploads=new Set();
    const originalLinks = new WeakMap();
    const parentBranches = new Map();
    let activeDestination=null, activePage=null, activeExtension=null, expansionScope="", expanded={}, memberRequest=0, permissionSignature="";
    const parentSelectors={
      packing:'[data-nav-key="packing"]',desk:'[data-nav-key="resources"]',
      leadership:'[data-nav-key="leadership-reports"]',advancement:'[data-nav-key="advancement"]',
      new:'[data-nav-key="new-scouts-parents"]',patrols:'[data-nav-key="menus"]',
      dashboard:'[data-panel="dashboard-panel"]',communications:'[data-panel="posts-chats-panel"]',
      admin:'[data-tool="administration-home"]',settings:'[data-panel="my-settings-panel"]'
    };
    function preferences(){
      const actor=getActor(),unit=getUnit();
      const key=actor&&unit?"basecamp.navigation.expanded."+unit+"."+actor:"";
      if(key!==expansionScope){
        expansionScope=key;expanded={};
        if(key)try{
          const saved=JSON.parse(root.localStorage.getItem(key)||"{}");
          if(saved&&typeof saved==="object"&&!Array.isArray(saved))
            expanded=Object.fromEntries(Object.entries(saved).filter(([id,value])=>validId(id)&&typeof value==="boolean").slice(0,650));
        }catch{}
      }
      return expanded;
    }
    function remember(id,value){
      preferences()[id]=value;
      if(expansionScope)try{root.localStorage.setItem(expansionScope,JSON.stringify(expanded));}catch{}
    }
    function updateActive(){
      for(const control of doc.querySelectorAll("[data-administration-destination]")){
        if(control.dataset.administrationDestination===activeDestination?.button)control.setAttribute("aria-current","page");
        else control.removeAttribute("aria-current");
      }
    }
    function activate(item,section,button){
      activeDestination={item:item.id,section:section.id,button:button.id};
      if(nav.querySelector('[data-administration-toggle="'+section.id+'"]')&&onSurface(button,"nav")){
        remember(item.id,true);remember(section.id,true);
      }
      for(const id of onSurface(button,"nav")?[item.id,section.id]:[]){
        const toggle=nav.querySelector('[data-administration-toggle="'+id+'"]');
        if(toggle?.getAttribute("aria-expanded")==="false")toggle.click();
      }
      updateActive();
    }

    const dirty = () => JSON.stringify(baseline) !== JSON.stringify(draft);
    const fresh = (label, defaults = {}) => ({id: root.crypto.randomUUID(), label, hidden: false, ...defaults});
    const current = () => selected ? draft.find(item => item.id === selected || item.anchor === selected) : undefined;
    const editableCustom = () => draft.filter(item=>!item.anchor);
    function withBuiltins(items,previous=[],availablePlacements=placements) {
      const result=[...items];
      for(const [anchor,label,glyph,mode] of builtins){
        if(!["editable","extendable"].includes(mode))continue;
        let item=result.find(entry=>entry.anchor===anchor);
        if(!item){const prior=previous.find(entry=>entry.anchor===anchor);item=fresh(label,{...(prior?{id:prior.id}:{}),anchor,icon:glyph,roles:["everyone"],sections:[]});result.push(item);}
        if(anchor==="patrols"){const slot=item.sections.find(section=>section.builtin==="patrol-tools");if(slot?.label==="Patrol Tools")slot.label="Patrol Operations";for(const section of item.sections)for(const button of section.buttons)if(button.native==="patrol-menu"&&button.icon==="list")button.icon="menu";}
        if(anchor==="advancement"){const slot=item.sections.find(section=>section.builtin==="playbook");if(slot?.label==="Playbook")slot.label="Sites & Resources";}
        const legacy=availablePlacements.filter(p=>legacyAreas[p.area]===anchor&&p.key?.startsWith("custom-")&&validId(p.key.slice(7))).map(p=>["resource-"+p.key.slice(7),p.title.slice(p.title.indexOf(" - ")+3)]);
        for(const [builtin,title] of [...protectedSections[anchor],...legacy]){
          if(!item.sections.some(section=>section.builtin===builtin)){
            const prior=previous.find(entry=>entry.anchor===anchor)?.sections.find(section=>section.builtin===builtin);
            item.sections.push(fresh(title,{...(prior?{id:prior.id}:{}),builtin,display:"both",buttons:[]}));
          }
        }
      }
      const existing=new Set(result.flatMap(item=>item.sections.flatMap(section=>section.buttons.map(button=>button.native))).filter(Boolean));
      // A configured Trip Planner shortcut already owns its placement; do not seed another.
      if(result.some(item=>item.sections.some(section=>section.buttons.some(button=>button.kind==="tool"&&button.target==="trip-planner"&&locationOf(button)!=="dashboard"))))existing.add("trip-planner");
      for(const [anchor,slot,key,label,glyph] of [...nativeCatalog].reverse()){
        if(existing.has(key)||!tools[key])continue;
        const section=result.find(item=>item.anchor===anchor)?.sections.find(section=>section.builtin===slot);
        if(section)section.buttons.unshift(fresh(label,{native:key,kind:"tool",target:key,icon:glyph,roles:["everyone"],display:"page",hidden:legacyHidden.includes(key)}));
      }
      // Empty protected slots omitted by earlier releases retain their editor identity.
      if(previous.length){
        const order=new Map(previous.map((page,index)=>[page.id,index]));
        result.sort((a,b)=>(order.get(a.id)??999)-(order.get(b.id)??999));
        for(const page of result){
          const positions=new Map((previous.find(entry=>entry.id===page.id)?.sections||[]).map((section,index)=>[section.id,index]));
          page.sections.sort((a,b)=>(positions.get(a.id)??999)-(positions.get(b.id)??999));
        }
      }
      return result;
    }
    const option = ([value, caption]) => {
      const node = make("option", caption);
      node.value = value;
      return node;
    };
    function field(label, input) {
      const node = make("label");
      // Explicit names prevent option text from contaminating the control's label.
      input.setAttribute("aria-label",label);
      if (input.type === "checkbox") {
        node.className = "administration-dialog-checkbox";
        node.append(input, make("span", label));
      } else node.append(make("span", label), input);
      return node;
    }
    function choose(options, value) {
      const select = make("select");
      select.append(...options.map(option));
      select.value = value;
      return select;
    }
    function destinationAvailable(button){
      if(button.kind==="tool"){
        if(button.native){
          const definition=nativeCatalog.find(([,,key])=>key===button.native);
          if(!definition||button.target!==button.native)return false;
          if(doc.querySelector(definition[5])?.hasAttribute("data-administration-generic-suppressed"))return false;
        }
        return !!tools[button.target]?.allowed(button);
      }
      if(button.kind==="packing-list")return !!tools["packing-lists"]?.allowed();
      if(referenceKinds.has(button.kind))return true; // server-filtered master resource; the existing opener rechecks access
      return !!safeDestinationUrl(button.kind,button.target);
    }
    function destinationControl(item,section,button,preview=false,sidebar=false){
      let control;
      const perform=()=>{
        const unit=getUnit(),generation=getGeneration(),actor=getActor();
        // Recheck the latest server-filtered layout and current tool permission on activation.
        const currentSection=members.find(entry=>entry.id===item.id)?.sections.find(entry=>entry.id===section.id);
        const current=currentSection?.buttons.find(entry=>entry.id===button.id);
        if(!current||current.kind!==button.kind||current.target!==button.target||!destinationAvailable(current)||!patrolAllows(current,getPatrol())||!patrolAllows(currentSection,getPatrol()))return;
        if(isGuideButton(current))return openGuides();
        let result;
        if(button.kind==="tool")result=tools[button.target].open({item,section,button:current});
        else if(button.kind==="packing-list")result=openPacking(button.target);
        else if(referenceKinds.has(button.kind))result=openResource(button.target,!!current.structured);
        else if(isGoogleDestination(button))result=openGoogle(item.anchor==="packing"?{...current,legacyFolder:true}:current,()=>unit===getUnit()&&generation===getGeneration()&&actor===getActor()&&assignmentAvailable(current));
        else {const url=safeDestinationUrl(button.kind,button.target);if(!url)return;root.open(url,"_blank","noopener,noreferrer");result=true;}
        const complete=success=>{if(success!==false&&unit===getUnit()&&generation===getGeneration()&&actor===getActor())activate(item,section,button);};
        if(result&&typeof result.then==="function")void result.then(complete).catch(()=>{});
        else complete(result);
      };
      if(preview){control=action(button.label,()=>{});control.disabled=true;}
      else if(!sidebar&&!referenceKinds.has(button.kind)&&!isGoogleDestination(button)&&button.kind!=="tool"&&button.kind!=="packing-list"){
        const url=safeDestinationUrl(button.kind,button.target);if(!url)return null;
        control=make("a",button.label,"secondary administration-module");
        control.href=url;control.target="_blank";control.rel="noopener noreferrer";
        control.addEventListener("click",event=>{event.preventDefault();perform();});
      }else control=action(button.label,perform);
      if(sidebar)control.classList.add("administration-nav-destination");
      else if(control.tagName==="BUTTON")control.classList.add("administration-module");
      if(!preview)control.dataset.administrationDestination=button.id;
      control.prepend(icon(button.icon));
      return control;
    }
    function previewAvailable(button,audience){
      if(referenceKinds.has(button.kind)){
        const resource=pendingResources.get(button.target)||resourceOptions.find(entry=>entry.id===button.target);
        const placement=placements.find(entry=>entry.key===resource?.category);
        return !!resource&&!resource.hidden&&audienceAllows({roles:resource.visible_roles},audience)&&(!placement||audienceAllows({hidden:placement.hidden,roles:placement.visible_roles},audience));
      }
      return button.kind==="tool"||button.kind==="packing-list"||!!safeDestinationUrl(button.kind,button.target);
    }
    function memberPage(item,preview=false,audience="everyone",grouped=false){
      const content=make("div","","administration-navigation-page");
      if(resourcePage(item))content.classList.add("resource-page-grid");
      content.append(make("h2",item.label));
      for(const {section,buttons} of visibleGroups(item,"page",audience,button=>(item.anchor!=="packing"||button.target!=="packing-lists")&&(item.anchor!=="patrols"||preview||patrolAllows(button,getPatrol()))&&(preview?previewAvailable(button,audience):destinationAvailable(button)),section=>item.anchor!=="patrols"||preview||patrolAllows(section,getPatrol()))){
        const box=make("section","",grouped?"troop-desk-group":"administration-group");
        const heading=make("h3",section.label,grouped?"troop-desk-group-title":undefined);
        if(resourcePage(item)||item.anchor==="patrols")box.dataset.resourceTone=sectionTone(item,section);
        if(section.builtin)box.dataset.builtinSection=section.builtin;
        box.append(heading);
        const grid=grouped?make("div","","resource-center-grid"):box;
        if(grouped){
          heading.id="configured-section-"+section.id;
          box.setAttribute("role","group");box.setAttribute("aria-labelledby",heading.id);
        }
        for(const button of buttons){
          const control=destinationControl(item,section,button,preview);
          if(!control)continue;
          if(grouped){
            control.className="resource-center-card";
            control.replaceChildren(icon(button.native==="patrol-menu"&&button.icon==="list"?"menu":button.icon),make("span",button.label,"resource-center-name"));
          }
          grid.append(control);
        }
        if(grouped){if(grid.children.length||(item.anchor==="patrols"&&!section.builtin)){box.append(grid);content.append(box);}}
        else if(box.children.length>1)content.append(box);
      }
      return content;
    }
    function collapsible(id,label,body,preview,depth){
      const toggle=action(label,()=>{const next=toggle.getAttribute("aria-expanded")!=="true";sync(next);if(!preview)remember(id,next);});
      toggle.className="administration-nav-toggle";toggle.setAttribute("aria-label",label);toggle.dataset.administrationToggle=id;toggle.dataset.administrationDepth=String(depth);
      const chevron=make("span","›","administration-nav-chevron");chevron.setAttribute("aria-hidden","true");toggle.prepend(chevron);
      const targetId=(preview?"preview-":"member-")+"administration-nav-"+id;body.id=targetId;
      toggle.setAttribute("aria-controls",targetId);
      const sync=open=>{toggle.setAttribute("aria-expanded",String(open));body.hidden=!open;};
      sync(preview||preferences()[id]===true);
      return toggle;
    }
    function sidebarTree(item,preview=false,audience="everyone"){
      const groups=visibleGroups(item,"nav",audience,button=>!Array.isArray(button.patrolIds)&&(preview?previewAvailable(button,audience):destinationAvailable(button)));
      if(!groups.length)return null;
      const branch=make("div","","administration-nav-branch");
      const children=make("div","","administration-nav-sections");
      const toggle=collapsible(item.id,item.label+" sections",children,preview,0);
      branch.append(toggle,children);
      for(const {section,buttons} of groups){
        const destinations=make("div","","administration-nav-destinations");
        const sectionToggle=collapsible(section.id,section.label,destinations,preview,1);
        children.append(sectionToggle,destinations);
        for(const button of buttons){
          const control=destinationControl(item,section,button,preview,true);
          if(control){control.dataset.administrationDepth="2";destinations.append(control);}
        }
      }
      return branch;
    }
    function repositionBranches(){
      for(const [branch,parent] of parentBranches){
        if(!parent.isConnected){branch.remove();continue;}
        if(parent.nextElementSibling!==branch)parent.after(branch);
        const hidden=parent.hidden||parent.disabled===true||parent.hasAttribute("data-administration-hidden")||parent.hasAttribute("data-administration-layout-hidden");
        if(branch.hidden!==hidden)branch.hidden=hidden;
      }
    }
    function renderAdvancementResources(){
      const nav=doc.getElementById("advancement-resource-links"),grid=doc.getElementById("advancement-configured-resources");
      if(!nav||!grid)return;
      const item=members.find(entry=>entry.anchor==="advancement");
      const section=item?.sections.find(entry=>entry.builtin==="playbook");
      const visible=membersReady&&!section?.hidden&&!suppressed.includes("advancement/playbook");
      const label=section?.label&&section.label!=="Playbook"?section.label:"Sites & Resources";
      nav.hidden=!visible;
      nav.setAttribute("aria-label",label);
      for(const heading of doc.querySelectorAll("[data-advancement-resources-heading]")){heading.hidden=!visible;if(heading.tagName==="H3")heading.textContent=label;}
      const tab=doc.querySelector('[data-advancement-view="resources"]');
      if(tab){tab.hidden=!visible;tab.querySelector(".resource-center-name").textContent=label;}
      grid.replaceChildren();
      if(visible&&section)for(const button of section.buttons.filter(button=>!button.hidden&&onSurface(button,"page")&&destinationAvailable(button))){
        const control=destinationControl(item,section,button,false);
        if(!control)continue;
        control.className="resource-center-card";
        control.replaceChildren(icon(button.icon),make("span",button.label,"resource-center-name"));
        grid.append(control);
      }
    }
    function renderMembers(){
      renderAdvancementResources();
      for(const [, ,key,,,selector] of nativeCatalog)for(const node of doc.querySelectorAll(selector))node.toggleAttribute("data-administration-native-managed",managedNative.includes(key));
      const roots=[nav,doc.getElementById("account-navigation")].filter(Boolean);
      for(const branch of parentBranches.keys())branch.remove();
      parentBranches.clear();
      for(const rootNode of roots){
        for(const button of rootNode.querySelectorAll("[data-administration-nav-item]"))button.remove();
      }
      for(const [anchor,selector] of Object.entries(sidebarLinks)){
        const override=members.find(item=>item.anchor===anchor);
        for(const link of doc.querySelectorAll(selector)){
          link.toggleAttribute("data-administration-layout-hidden",suppressed.includes(anchor));
          const label=link.querySelector("span");
          if(!label)continue;
          if(!originalLinks.has(link))originalLinks.set(link,{label:label.textContent,glyph:link.querySelector("svg")?.cloneNode(true)});
          const original=originalLinks.get(link);
          label.textContent=override?.label||original.label;
          if(override)link.querySelector("svg")?.replaceWith(icon(override.icon));
          else if(original.glyph)link.querySelector("svg")?.replaceWith(original.glyph.cloneNode(true));
        }
      }
      for(const item of members){
        if(isGuidePage(item))continue;
        let parent=item.anchor&&parentSelectors[item.anchor]
          ? roots.map(element=>element.querySelector(parentSelectors[item.anchor])).find(Boolean) : null;
        if(!item.anchor){
          // Match built-in sidebar links; mobile mirrors these in the Troop menu.
          const control=make("button");
          control.type="button";
          control.append(icon(item.icon),make("span",item.label));
          control.addEventListener("click",()=>{
            if(!enter(item.id))return;
            if(activePage!==item.id)showMemberPage(item.id);
          });
          control.dataset.administrationNavItem=item.id;
          control.dataset.navKey="administration-"+item.id;
          nav.append(control);
          parent=control;
        }
        if(parent){
          const branch=sidebarTree(item);
          if(branch){branch.dataset.administrationBranch=item.id;parentBranches.set(branch,parent);parent.after(branch);}
        }
      }
      permissionSignature=JSON.stringify(members.flatMap(item=>item.sections.flatMap(section=>section.buttons.map(button=>[button.id,destinationAvailable(button)]))));
      repositionBranches();updateActive();afterNavRender();
    }
    function updateOpenPage(){
      if(activeDestination&&!members.some(item=>item.id===activeDestination.item&&item.sections.some(section=>section.id===activeDestination.section&&section.buttons.some(button=>button.id===activeDestination.button&&destinationAvailable(button)))))activeDestination=null;
      if(activePage&&!panel.hidden){
        const item=members.find(entry=>entry.id===activePage);
        if(item){const openFolder=panel.querySelector(":scope > .google-destination-page[data-drive-folder-browser]");panel.replaceChildren(memberPage(item),...(openFolder?[openFolder]:[]));for(const link of doc.querySelectorAll('[data-administration-nav-item="'+item.id+'"]'))link.setAttribute("aria-current","page");}
        else {activePage=null;panel.replaceChildren(make("p","This page is no longer available."));}
      }
      for(const block of doc.querySelectorAll("[data-administration-extension]"))block.remove();
      if(activeExtension){const {panelId,tool}=activeExtension;renderExtension(panelId,tool);}
      updateActive();
    }
    // The existing member RPC enforces role and resource visibility; refresh it without
    // discarding any administrator draft. Never retain custom destinations after access fails.
    function readLayout(unit,edit){
      const load=()=>client.rpc("get_toolbox_admin_navigation_layout",{p_unit_id:unit,p_edit:edit});
      const cache=getCache();return cache?cache.share("navigation:live:"+edit,load):load();
    }
    async function refreshMembers(){
      const unit=getUnit(),generation=getGeneration(),actor=getActor(),request=serial,call=++memberRequest;
      if(!unit)return;
      const matches=()=>unit===getUnit()&&generation===getGeneration()&&actor===getActor()&&request===serial&&call===memberRequest;
      try{
        const result=await readLayout(unit,false);
        if(!matches())return;
        if(result.error||!Array.isArray(result.data?.items))throw Error("Navigation unavailable");
        const next=result.data.items,hidden=result.data.suppressed||[];
        const signature=JSON.stringify(next.flatMap(item=>item.sections.flatMap(section=>section.buttons.map(button=>[button.id,destinationAvailable(button)]))));
        if(membersReady&&JSON.stringify(next)===JSON.stringify(members)&&JSON.stringify(hidden)===JSON.stringify(suppressed)&&JSON.stringify(result.data.managedNative||[])===JSON.stringify(managedNative)&&signature===permissionSignature){repositionBranches();return;}
        membersReady=true;members=next;suppressed=hidden;managedNative=result.data.managedNative||[];renderMembers();updateOpenPage();
      }catch{
        if(matches()){membersReady=false;members=[];activeDestination=null;renderMembers();updateOpenPage();}
      }
    }
    function canOpenMemberPage(id){return !!members.find(item=>item.id===id&&!item.anchor&&!item.hidden);}
    function showMemberPage(id){
      const item=members.find(item=>item.id===id&&!item.anchor&&!item.hidden);
      if(!item)return false;
      activePage=item.id;panel.replaceChildren(memberPage(item));panel.hidden=false;
      for(const link of doc.querySelectorAll('[data-administration-nav-item="'+item.id+'"]'))link.setAttribute("aria-current","page");
      panel.querySelector("h2").tabIndex=-1;panel.querySelector("h2").focus();return true;
    }
    function closeMember() {
      activeDestination=null;activePage=null;activeExtension=null;updateActive();
      panel.hidden = true;
      panel.replaceChildren();
      for (const button of doc.querySelectorAll("[data-administration-nav-item]")) button.removeAttribute("aria-current");
      for (const block of doc.querySelectorAll("[data-administration-extension]")) block.remove();
    }
    function renderExtension(panelId,tool) {
      const onboarding=onboardingSections[panelId];
      const builtin=onboarding?defaultFor("new"):builtins.find(([, , , ,target])=>target===panelId);
      if(!builtin)return;
      if(builtin[0]==="leadership"){
        // In-place section changes do not run closeMember. Replace only generated
        // leadership controls, leaving the native cards and handlers intact.
        for(const block of doc.querySelectorAll('[data-administration-extension="leadership"]'))block.remove();
        if(activeExtension?.panelId===panelId)activeExtension=null;
        if(typeof tool==="string"&&tool!=="home")return;
      }
      if(builtin[0]==="patrols"&&typeof tool==="string"&&tool.startsWith("attendance:"))return;
      const packingDirectory=builtin[0]==="packing";
      activeExtension={panelId,tool};
      const target=doc.getElementById(packingDirectory?"packing-center":builtin[0]==="leadership"?"leadership-center":panelId);
      if(!target||target.closest("[hidden]"))return;
      const item=members.find(entry=>entry.anchor===builtin[0]);
      if(packingDirectory){
        const heading=doc.getElementById("packing-center-title");
        if(heading)heading.textContent=item?.label||"Packing Lists";
      }
      if(!item?.sections.length&&!["desk","leadership"].includes(builtin[0]))return;
      if(!item)return;
      const sections=onboarding?item.sections.filter(section=>section.builtin===onboarding||(!section.builtin&&onboarding==="welcome")):builtin[0]==="advancement"?item.sections.filter(section=>section.builtin!=="playbook"):item.sections;
      const cardPage=["desk","leadership"].includes(builtin[0]);
      const addition=memberPage({...item,sections},false,"everyone",packingDirectory||cardPage||builtin[0]==="patrols");
      addition.firstElementChild.remove();
      if(!addition.children.length&&!cardPage)return;
      addition.dataset.administrationExtension=builtin[0];
      if(builtin[0]==="patrols"){
        const home=target.querySelector("#patrol-configured-resources"),native=target.querySelector("#patrol-tools-grid"),columns=target.querySelector("#patrol-home-grid");
        if(!home||!native)return;
        for(const box of [...addition.children]){
          if(box.dataset.builtinSection==="patrol-tools"){
            for(const control of [...box.querySelector(".resource-center-grid").children]){
              control.dataset.administrationExtension="patrols";
              native.append(control);
            }
          }else{
            if(box.dataset.builtinSection==="patrol-sites"){
              for(const control of [...box.querySelector(".resource-center-grid").children]){control.dataset.administrationExtension="patrols";home.append(control);}
            }else if(columns){box.className="av-card";box.dataset.administrationExtension="patrols";columns.append(box);}
          }
        }
        return;
      }

      const orderedGroups=[];
      if(cardPage)for(const section of item.sections){
        const selector=protectedSections[builtin[0]].find(([key])=>key===section.builtin)?.[2];
        const host=selector&&target.querySelector(selector);
        if(host)host.dataset.resourceTone=sectionTone(item,section);
      }
      for(const box of [...addition.children]){
        const [, ,selector,parentSelector]=protectedSections[builtin[0]].find(([key])=>key===box.dataset.builtinSection)||[];
        if(!selector){if(cardPage)orderedGroups.push(box);continue;}
        const host=target.querySelector(selector);
        const container=parentSelector?host?.closest(parentSelector):host;
        // Settings tabs switch panes in place. Attach within the pane so its
        // existing visibility controls when the buttons are displayed.
        if(!container||(builtin[0]!=="settings"&&container.closest("[hidden]"))){box.remove();continue;}
        if(cardPage){orderedGroups.push(container);const title=container.querySelector(".troop-desk-group-title");if(title)title.textContent=sections.find(section=>section.builtin===box.dataset.builtinSection)?.label||title.textContent;}
        box.firstElementChild.remove();
        // Built-in card sections share one grid with their configured buttons.
        // Mark only the added controls so refreshing never removes native cards.
        const grid=container.matches(".resource-center-grid")?container
          :container.querySelector(":scope > .resource-center-grid");
        if(grid){
          const contents=box.querySelector(":scope > .resource-center-grid")||box;
          for(const control of [...contents.children]){
            const label=control.textContent;
            const glyph=control.querySelector("svg");
            control.className="resource-center-card";
            control.replaceChildren(...(glyph?[glyph]:[]),make("span",label,"resource-center-name"));
            control.dataset.administrationExtension=builtin[0];
            grid.append(control);
          }
          box.remove();
        }else{
          box.classList.remove("administration-group");
          box.classList.add("administration-attached-buttons");
          box.dataset.administrationExtension=builtin[0];
          container.append(box);
        }
      }
      if(cardPage){
        for(const group of orderedGroups){
          if(group.parentElement===addition){group.dataset.administrationExtension=builtin[0];}
          target.append(group);
        }
        // Native cards retain their original DOM and handlers, but their managed
        // representations are rendered exactly once in the saved section.
        for(const group of target.querySelectorAll(":scope > .troop-desk-group")) {
          const grid=group.querySelector(":scope > .resource-center-grid");
          const available=grid&&[...grid.children].some(node=>!node.hidden&&!node.hasAttribute("data-administration-native-managed")&&!node.hasAttribute("data-administration-hidden")&&!node.hasAttribute("data-administration-generic-suppressed"));
          group.toggleAttribute("data-administration-empty-group",!available);
        }
      }
      if(addition.children.length)target.append(addition);
    }
    function move(items, index, direction) {
      if (busy) return;
      const target = index + direction;
      if (target < 0 || target >= items.length) return;
      const first=draft.indexOf(items[index]), second=draft.indexOf(items[target]);
      if(first>=0&&second>=0){
        [draft[first],draft[second]]=[draft[second],draft[first]];
      }else{
        const siblings=draft.find(item=>item.sections.includes(items[index]))?.sections||items;
        const from=siblings.indexOf(items[index]),to=siblings.indexOf(items[target]);
        [siblings[from],siblings[to]]=[siblings[to],siblings[from]];
      }
      render();
    }
    let dragging=null;
    const pointerTargets=new WeakMap();
    function pointerDrag(handle,source,resolveTarget,{touchOnly=false}={}){
      handle.addEventListener("pointerdown",event=>{
        if(busy||event.button!==0||(touchOnly&&event.pointerType==="mouse"))return;
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
        const startX=event.clientX,startY=event.clientY,pointer=event.pointerId;
        let active=false,hover=null;
        const find=event=>{let node=doc.elementFromPoint(event.clientX,event.clientY);while(node&&node!==editor){const target=resolveTarget(node);if(target)return {node,...target};node=node.parentElement;}return null;};
        const clear=()=>{hover?.node.classList.remove("administration-drop-target");hover=null;};
        const move=event=>{if(event.pointerId!==pointer)return;if(!active&&Math.hypot(event.clientX-startX,event.clientY-startY)<6)return;active=true;clear();const target=find(event);if(target?.accept(source)){hover=target;hover.node.classList.add("administration-drop-target");}};
        const end=event=>{if(event.pointerId!==pointer)return;const target=active&&event.type==="pointerup"?find(event):null;clear();handle.removeEventListener("pointermove",move);handle.removeEventListener("pointerup",end);handle.removeEventListener("pointercancel",end);if(target?.accept(source)&&target.perform(source))render();};
        handle.addEventListener("pointermove",move);handle.addEventListener("pointerup",end);handle.addEventListener("pointercancel",end);
      });
    }
    function setDropTarget(element,accept,perform) {
      pointerTargets.set(element,{accept,perform});
      element.addEventListener("dragover",event=>{
        if(!dragging||busy||!accept(dragging))return;
        event.preventDefault();event.stopPropagation();
        event.dataTransfer.dropEffect="move";element.classList.add("administration-drop-target");
      });
      element.addEventListener("dragleave",event=>{if(!element.contains(event.relatedTarget))element.classList.remove("administration-drop-target");});
      element.addEventListener("drop",event=>{
        if(!dragging||busy||!accept(dragging))return;
        event.preventDefault();event.stopPropagation();
        element.classList.remove("administration-drop-target");
        const source=dragging;dragging=null;
        if(perform(source))render();
      });
    }
    function row(items, entry, index, edit) {
      const element = make("div", "", "administration-layout-row");
      const editButton=action(entry.label + (entry.hidden ? " (Hidden)" : ""), edit);
      if(!entry.sections){
        const isSection=Array.isArray(entry.buttons);
        element.classList.add(isSection?"administration-section-row":"administration-button-row");
        editButton.classList.add("administration-entry-edit");
        const label=make("strong",entry.label+(entry.hidden?" (Hidden)":""),"administration-entry-title");
        const text=make("span","","administration-entry-text");
        const metadata=make("span","","administration-entry-meta");
        const description=isSection
          ? "Section · "+countLabel(entry.buttons.length,"button")
          : kinds.find(([value])=>value===editorKind(entry))?.[1]||"Button";
        metadata.append(make("span",description,"administration-entry-type"));
        const location=make("small",displayName(entry),"administration-location-badge");
        location.dataset.display=locationOf(entry);
        const audience=make("small",audienceName(entry),"administration-audience-badge");
        audience.title="Configured audience; actual destination access still depends on permissions.";
        metadata.append(location,audience);
        metadata.id="administration-entry-meta-"+entry.id;
        text.append(label,metadata);
        editButton.setAttribute("aria-describedby",metadata.id);
        const glyph=icon(isSection?"list":entry.icon||"file");
        glyph.classList.add("administration-entry-icon");
        glyph.setAttribute("aria-hidden","true");
        editButton.replaceChildren(glyph,text);
        editButton.setAttribute("aria-label",entry.label+(entry.hidden?" (Hidden)":""));
        editButton.title="Edit "+(isSection?"section":"button");
        const editHint=make("small","Edit","administration-entry-edit-hint");
        editHint.setAttribute("aria-hidden","true");
        editButton.append(editHint);
      }
      element.append(editButton);
      editButton.dataset.layoutFocus="edit-"+entry.id;
      const handle=make("span","↕","administration-drag-handle");
      handle.setAttribute("aria-hidden","true");
      const type=entry.sections?"nav":Array.isArray(entry.buttons)?"section":"button";
      const dragStart=event=>{
        if(busy){event.preventDefault();return;}
        dragging={entry,items,type};
        event.dataTransfer.setData("text/plain",entry.id);
        event.dataTransfer.effectAllowed="move";
      };
      const finishDrag=()=>{dragging=null;for(const target of editor.querySelectorAll(".administration-drop-target"))target.classList.remove("administration-drop-target");};
      handle.draggable=!busy;
      pointerDrag(handle,{entry,items,type},node=>pointerTargets.get(node),{touchOnly:true});
      handle.addEventListener("dragstart",dragStart);
      handle.addEventListener("dragend",finishDrag);
      if(type==="button"){
        element.draggable=!busy;
        element.addEventListener("dragstart",dragStart);
        element.addEventListener("dragend",finishDrag);
      }
      setDropTarget(element,source=>{
        if(type!==source.type||entry.id===source.entry.id)return false;
        if(type!=="button")return source.items===items;
        const item=current(),section=item?.sections.find(group=>group.buttons===items);
        return !!section&&fits(section,source.entry);
      },source=>{
        if(type==="button"){
          const item=current(),section=item?.sections.find(group=>group.buttons===items);
          return !!section&&relocateButton(item,source.entry.id,section.id,entry.id);
        }
        const from=items.indexOf(source.entry),to=items.indexOf(entry);
        if(from<0||to<0||from===to)return false;
        move(items,from,to-from);return false;
      });
      element.append(handle);
      for (const [direction, label] of [[-1,"Move up"],[1,"Move down"]]) {
        const button = action(direction === -1 ? "↑" : "↓", () => move(items,index,direction));
        button.disabled = busy || !items[index+direction];
        button.setAttribute("aria-label", label + " " + entry.label);
        button.title=label+" "+entry.label;
        button.dataset.layoutFocus=(direction===-1?"up-":"down-")+entry.id;
        element.append(button);
      }
      return element;
    }
    function confirmLeave(proceed,onlyPage=false){
      if(busy||navSaving)return false;
      if(!dirty()&&(onlyPage||!navDirty()))return true;
      const prompt=make("dialog");prompt.setAttribute("aria-label","Unsaved layout changes");
      const feedback=make("p");feedback.setAttribute("role","status");
      const finish=()=>{prompt.close();prompt.remove();proceed();};
      const save=action("Save",async()=>{
        save.disabled=discard.disabled=cancel.disabled=true;
        try{
          if(dirty()&&!await saveLayout())throw Error("Layout save could not be confirmed.");
          if(!onlyPage&&navDirty()&&writeNavOrder){await writeNavOrder(navDraft.slice());navSaved=navDraft.slice();}
          finish();
        }catch(err){feedback.textContent=err.message||"Save failed.";save.disabled=discard.disabled=cancel.disabled=false;}
      });
      const discard=action("Discard",async()=>{
        draft=structuredClone(baseline);pendingResources.clear();
        if(!onlyPage&&navSaved)navDraft=navSaved.slice();
        const abandoned=[...pendingUploads];pendingUploads.clear();
        const unit=getAdminUnit(),generation=getGeneration(),request=serial;
        const current=()=>unit===getAdminUnit()&&generation===getGeneration()&&request===serial;
        for(const id of abandoned){if(!current())return;await cleanupButtonResource(unit,id,current);}
        if(current()){render();finish();}
      });
      const cancel=action("Cancel",()=>{prompt.close();prompt.remove();});
      prompt.append(make("p","Save unsaved changes before leaving?"),feedback,save,discard,cancel);
      prompt.addEventListener("cancel",()=>prompt.remove());editor.append(prompt);prompt.showModal();return false;
    }
    function selectPage(next){
      if(next===selected||busy)return;
      const proceed=()=>{selected=next;render();};
      if(confirmLeave(proceed,true))proceed();
    }
    function canLeave(proceed){
      if(!loaded||editor.closest("[hidden]")||(!dirty()&&!navDirty()))return true;
      return confirmLeave(proceed);
    }
    root.addEventListener?.("beforeunload",event=>{if(loaded&&(dirty()||navDirty())){event.preventDefault();event.returnValue="";}});
    function render() {
      editor.hidden = !loaded || getUnit() !== getAdminUnit();
      controls.hidden = editor.hidden || (!selected && !dirty() && !busy);
      footer.hidden = !selected && !dirty() && !busy;
      if (editor.hidden || selected !== "pictures") closeInlinePhotos();
      if (editor.hidden) return;
      const focused=doc.activeElement?.dataset?.layoutFocus;
      const restoreFocus=()=>{
        if(!focused)return;
        const candidates=[...editor.querySelectorAll("[data-layout-focus]")];
        const same=candidates.find(node=>node.dataset.layoutFocus===focused&&!node.disabled&&!node.closest("[hidden]"));
        const id=focused.replace(/^(?:up|down|edit)-/,"");
        const fallback=candidates.find(node=>node.dataset.layoutFocus==="edit-"+id&&!node.disabled&&!node.closest("[hidden]"));
        (same||fallback)?.focus({preventScroll:true});
      };
      const item = current();
      const add = action("Add Nav Item", () => editEntry("Nav Item", draft, null));
      const preview = action("Preview", () => showPreview(item));
      const discard = action("Discard layout changes", async () => {
        if(busy)return;
        draft = structuredClone(baseline); pendingResources.clear();
        if(!current()&&!defaultFor(selected))selected=defaultSelection;
        status.textContent="Unsaved layout changes discarded.";
        const unit=getAdminUnit(),generation=getGeneration(),request=serial;
        const matches=()=>unit===getAdminUnit()&&generation===getGeneration()&&request===serial;
        const abandoned=[...pendingUploads];pendingUploads.clear();
        busy=true;render();
        try{for(const id of abandoned){if(!matches())return;const note=await cleanupButtonResource(unit,id,matches);if(matches())status.textContent+=note;}}
        finally{if(matches()){busy=false;render();}}
      });
      const save = action("Save layout", () => void saveLayout());
      add.disabled = busy;
      preview.disabled = !item || busy;
      discard.disabled = save.disabled = busy || !dirty();
      save.classList.remove("secondary");
      addSlot.replaceChildren(add);
      controls.replaceChildren(preview, save);
      changes.textContent = busy ? "Saving layout…" : dirty() ? "Unsaved layout changes" : "Layout saved";
      changes.dataset.dirty=String(dirty());
      footer.replaceChildren(changes, discard);
      const navLabel = (label, glyph, description) => {
        const text = make("span", "", "administration-nav-label");
        text.append(make("strong", label));
        if (description) text.append(make("small", description));
        return [icon(glyph), text];
      };
      const builtinRows = builtins.map(([anchor,label,glyph,mode]) => {
        const entry = draft.find(item => item.anchor === anchor);
        const link=action("",()=>selectPage(anchor));
        link.append(...navLabel(entry?.label || label, entry?.icon || glyph, anchor==="packing" ? "Built-in subpage" : entry?.hidden ? "Hidden from Left Nav" :
          {fixed:"Dedicated page",photos:"Albums & visibility"}[mode]));
        link.setAttribute("aria-pressed",String(selected===anchor));
        link.dataset.pageLabel=entry?.label||label;
        link.dataset.layoutFocus="edit-"+anchor;
        if(navDraft&&navKeys[anchor]){
          const line=make("div","","administration-layout-row administration-nav-order-row");line.dataset.pageLabel=entry?.label||label;line.dataset.navOrderKey=navKeys[anchor];line.append(link);return line;
        }
        return link;
      });
      const custom = editableCustom();
      const customHeading=make("h4","Custom pages","administration-custom-nav-heading");
      const customRows=custom.map((entry, i) => {
        const line=make("div","","administration-layout-row");
        if(navDraft)line.classList.add("administration-nav-order-row");
        line.append(action(entry.label,()=>selectPage(entry.id)));
        const link = line.firstElementChild;
        link.setAttribute("aria-pressed",String(selected===entry.id));
        link.replaceChildren(...navLabel(entry.label, entry.icon, entry.hidden ? "Hidden from Left Nav" : "Custom"));
        line.dataset.pageLabel=entry.label;
        line.dataset.customPage="true";line.dataset.navOrderKey="administration-"+entry.id;
        return line;
      });
      list.replaceChildren(...builtinRows,...(custom.length?[customHeading]:[]),...customRows);
      if(navDraft&&navSaved){
        const reorderable=new Map([...builtinRows,...customRows].filter(node=>node.dataset.navOrderKey).map(node=>[node.dataset.navOrderKey,node]));
        const keys=[...navDraft.filter(key=>reorderable.has(key)),...[...reorderable.keys()].filter(key=>!navDraft.includes(key))];
        for(const key of keys){const node=reorderable.get(key);node.draggable=false;const grip=make("span","⠿","administration-nav-order-grip");grip.draggable=false;grip.setAttribute("aria-hidden","true");node.prepend(grip);
          pointerDrag(grip,key,node=>{const targetKey=node.dataset?.navOrderKey;if(!targetKey)return null;return {accept:source=>!navSaving&&source!==targetKey,perform:source=>{const from=keys.indexOf(source),to=keys.indexOf(targetKey);if(from<0||to<0)return false;const next=keys.slice();next.splice(to,0,next.splice(from,1)[0]);navDraft=next;return true;}};});
        }
        const firstNonPinned=builtinRows.find(node=>node.dataset.navOrderKey);
        if(firstNonPinned){const marker=make("span");firstNonPinned.before(marker);for(const key of keys)marker.before(reorderable.get(key));marker.remove();}
        customHeading.remove();
        const saveNav=action("Save Nav Order",async()=>{if(navSaving||!navDirty()||!writeNavOrder)return;const unit=getUnit(),request=serial;navSaving=true;render();try{await writeNavOrder(navDraft.slice());if(request===serial&&unit===getUnit()){navSaved=navDraft.slice();navOrderStatus.textContent="Navigation order saved.";}}catch{if(request===serial)navOrderStatus.textContent="Navigation order could not be saved. Try again.";}finally{if(request===serial){navSaving=false;render();}}});
        const cancelNav=action("Cancel",()=>{navDraft=navSaved.slice();render();});
        saveNav.disabled=cancelNav.disabled=navSaving||!navDirty();navOrderControls.replaceChildren(cancelNav,saveNav);
      }else navOrderControls.replaceChildren();
      filterList();
      const builtin=defaultFor(selected);
      detail.hidden = !item && !builtin;
      if (detail.hidden) {
        detail.removeAttribute("data-nav-item");
        if (visibility) {
          visibility.dispatchEvent(new CustomEvent("administration-nav-item", {detail:null}));
          detail.replaceChildren(visibility);
        } else detail.replaceChildren();
        restoreFocus();
        return;
      }
      const header = make("header", "", "administration-detail-header");
      const title = make("div");
      const name = make("h3");
      if (item || builtin) name.append(icon(item?.icon || builtin[2]), doc.createTextNode(item?.label || builtin[1]));
      title.append(name);
      if(selected!=="pictures"&&selected!=="new"&&(item||builtin)){
        const mode=builtin?.[3];
        const summary=make("p","","administration-selected-summary");
        const type=make("span",!builtin?"Custom page":mode==="fixed"?"Protected page":mode==="editable"?"Editable built-in page":"Extendable built-in page","administration-page-type");
        summary.append(type);
        if(item){
          summary.append(make("span",countLabel(item.sections.filter(section=>!section.builtin).length,"custom section")+" · "+countLabel(item.sections.reduce((total,section)=>total+section.buttons.length,0),"configured button")));
          if(!builtin||mode==="editable")summary.append(make("span",item.hidden?"Hidden from Left Nav":"Audience: "+audienceName(item)));
        }
        title.append(summary);
      }
      header.append(title);
      const body = make("div", "", "administration-detail-body");
      if(item&&resourcePage(item))body.classList.add("resource-page-grid");
      detail.dataset.navItem = selected;
      detail.replaceChildren(header, body);
      if (visibility) {
        if(["desk","leadership"].includes(selected)){visibility.dispatchEvent(new CustomEvent("administration-nav-item",{detail:null}));visibility.remove();}
        else if (selected === "pictures" || selected === "new") header.append(visibility);
        else body.before(visibility);
        if(!["desk","leadership"].includes(selected))visibility.dispatchEvent(new CustomEvent("administration-nav-item", {detail:selected}));
      }
      if (!item) {
        if(selected==="pictures"){
          body.append(make("h4","Album management","administration-detail-caption"),photoSlot);
          editor.dispatchEvent(new CustomEvent("administration-inline-photos-open", {bubbles:true,detail:photoSlot}));
        }else if(builtin)body.append(make("p","This built-in page keeps its dedicated tools and layout. Custom sections cannot be added here.","administration-dedicated-page"));
        restoreFocus();
        return;
      }
      if(!builtin||builtin[3]==="editable")header.append(action("Edit Nav Item", () => editEntry("Nav Item", draft, item)));
      const addSection=action("Add Section",()=>editEntry("Section",item.sections,null));
      addSection.disabled=busy;addSection.classList.add("administration-section-add");
      for(const section of item.sections){
        const box=make("section","","administration-group administration-custom-section");
        box.dataset.sectionBackgroundScope=item.anchor||"custom";
        if(resourcePage(item)||item.anchor==="patrols")box.dataset.resourceTone=sectionTone(item,section);
        box.setAttribute("aria-label","Section: "+section.label);
        box.append(row(item.sections,section,item.sections.indexOf(section),()=>editEntry("Section",item.sections,section)));
        const children=make("div","","administration-section-children");
        const buttons=make("div","","administration-section-buttons");
        for (const [j, button] of section.buttons.entries()) {
          buttons.append(row(section.buttons, button, j, () => editEntry("Button", section.buttons, button, item)));
        }

        const addButton=action("Add Button", () => editEntry("Button", section.buttons, null, item));
        addButton.classList.add("administration-section-add");
        addButton.disabled=busy;
        const plus=make("span","+","administration-section-add-icon");
        plus.setAttribute("aria-hidden","true");
        addButton.prepend(plus);
        addButton.setAttribute("aria-label","Add Button");
        setDropTarget(addButton,source=>!colorOnly(section)&&source.type==="button"&&fits(section,source.entry),
          source=>relocateButton(item,source.entry.id,section.id));
        if(!colorOnly(section))buttons.append(addButton);
        children.append(buttons);
        box.append(children);
        body.append(box);
        if(item.anchor==="patrols"&&section.builtin==="patrol-tools"){
          const attendance=make("section","","administration-group administration-custom-section");
          attendance.setAttribute("aria-label","Section: Attendance");
          const head=make("div","","administration-section-row administration-layout-row");
          head.append(make("strong","Attendance","administration-entry-title"));attendance.append(head);
          const children=make("div","","administration-section-children"),buttons=make("div","","administration-section-buttons");
          for(const [title,glyph] of [["Attendance Summary","calendar"],["Troop Meeting Attendance","people"],["Troop Activity Attendance","tent"]]){
            const row=make("div","","administration-layout-row administration-button-row");
            row.append(icon(glyph),make("span",title));buttons.append(row);
          }
          children.append(buttons);attendance.append(children);body.append(attendance);
        }
      }
      body.append(addSection);
      restoreFocus();
    }
    function showPreview(item) {
      if (!item) return;
      editSession++;
      dialog.classList.remove("administration-editor-flyout");
      form.classList.remove("administration-button-editor");
      dialogTitle.textContent = "Member preview";
      const role = choose(audiences, "everyone");
      const area = make("div");
      const draw = () => {
        if (item.hidden || role.value !== "everyone" && !item.roles.includes("everyone") && !item.roles.includes(role.value)) {
          area.replaceChildren(make("p", "This Nav Item is hidden for this audience."));
        } else {
          const navPreview=sidebarTree(item,true,role.value);
          const left=make("div","","administration-preview-navigation");
          left.append(make("h3","Left navigation"),make("p",item.label));
          if(navPreview)left.append(navPreview);
          else left.append(make("p","No sections or buttons configured for left navigation."));
          const main=make("div","","administration-preview-page");
          main.append(make("h3","Page content"),memberPage(item,true,role.value),make("p","Placement preview. Individual tool and document access still depends on each member’s actual permissions.","small"));
          area.replaceChildren(left,main);
          area.className="administration-placement-preview";
        }
      };
      role.addEventListener("change", draw);
      form.replaceChildren(field("View as",role), area, action("Back to Admin", () => dialog.close()));
      form.onsubmit = event => event.preventDefault();
      draw();
      dialog.showModal();
    }
    function dashboardButtons(items=draft) {
      return items.flatMap(nav=>nav.sections||[]).flatMap(section=>section.buttons||[])
        .filter(button=>button.dashboard===true)
        .sort((a,b)=>Number(a.dashboardOrder||99)-Number(b.dashboardOrder||99));
    }
    function normalizeDashboardButtons(items=draft,ordered=dashboardButtons(items)) {
      const active=new Set(ordered);
      for(const nav of items)for(const section of nav.sections||[])for(const button of section.buttons||[]){
        if(!active.has(button)){delete button.dashboard;delete button.dashboardOrder;delete button.dashboardOpenBehavior;delete button.dashboardShowFilename;delete button.dashboardIncludeSubfolders;delete button.dashboardExcludedFolders;}
      }
      ordered.forEach((button,index)=>{button.dashboard=true;button.dashboardOrder=index+1;});
    }
    function applyDashboardAssignment(button,enabled,requestedOrder,items=draft) {
      const ordered=dashboardButtons(items).filter(candidate=>candidate!==button);
      if(enabled){
        const position=Math.max(0,Math.min(ordered.length,Number(requestedOrder)-1));
        ordered.splice(position,0,button);
      }else{
        delete button.dashboard;delete button.dashboardOrder;delete button.dashboardOpenBehavior;delete button.dashboardShowFilename;delete button.dashboardIncludeSubfolders;delete button.dashboardExcludedFolders;
      }
      normalizeDashboardButtons(items,ordered);
    }
    function editEntry(type, entries, entry, item) {
      if (busy) return;
      const session=++editSession,unit=getUnit(),generation=getGeneration(),request=serial;
      const currentSession=()=>session===editSession&&unit===getUnit()&&unit===getAdminUnit()&&generation===getGeneration()&&request===serial;
      dialog.classList.toggle("administration-editor-flyout",type==="Button");
      dialogTitle.textContent = (entry ? "Edit " : "Add ") + type;
      const label = make("input");
      label.required = true;
      label.maxLength = 80;
      label.value = entry?.label || "";
      const hidden = make("input");
      hidden.type = "checkbox";
      hidden.checked = entry?.hidden || false;
      const glyph = choose(icons.map(name => [name,name]), entry?.icon || "book");
      const roles = choose(audiences, entry?.roles?.[0] || "everyone");
      const currentKind=entry?editorKind(entry):"google-document";
      const newKinds=["google-document","google-folder","structured-document","checklist","website"];
      const kind=choose([...newKinds.map(key=>kinds.find(([value])=>value===key)),...kinds.filter(([key])=>key===currentKind&&!newKinds.includes(key))],currentKind);
      const destination = make("div", "", "administration-destination-editor");
      const display=choose(type==="Button"&&entry?.display==="dashboard"?[...displayLocations,["dashboard","Dashboard Only"]]:displayLocations,locationOf(entry));
      const eligibleSections=type==="Button"?(entry?((entry.native?.startsWith("patrol-")||Array.isArray(entry.patrolIds))?[item]:draft):[item]).filter(page=>entry?.target!=="packing-lists"||page.anchor!=="packing").flatMap(page=>page.sections.filter(section=>!colorOnly(section)).map(section=>({page,section}))):[];
      const sectionForPlacement=()=>eligibleSections.find(candidate=>candidate.section.id===placement.value)?.section;
      const originalSectionId=type==="Button"?item.sections.find(section=>section.buttons===entries)?.id:null;
      const placement = type === "Button"
        ? choose(eligibleSections.map(({page,section})=>[section.id,entry?page.label+" / "+section.label:section.label]), item.sections.find(section => section.buttons === entries).id)
        : null;
      const error=make("p","","administration-destination-error");
      error.setAttribute("role","alert");error.hidden=true;
      const errorId="administration-entry-error";
      error.id=errorId;
      let invalidField=null;
      const showError=(message,control=null)=>{
        invalidField?.removeAttribute("aria-invalid");
        invalidField=message?control:null;
        if(invalidField)invalidField.setAttribute("aria-invalid","true");
        error.textContent=message;error.hidden=!message;
      };
      label.setAttribute("aria-describedby",errorId);
      label.addEventListener("input",()=>{if(invalidField===label)showError("");});
      const values=new Map(),searches=new Map(),localDrafts=new Map();
      if(entry?.kind)values.set(kind.value,entry.kind==="packing-list"?"packing:"+entry.target:entry.target);
      let target, searchInput=null, refreshAction=null, drawnKind, creating=null, refreshing=false, submit, finishResource=null, sourceMode=null;
      const modes=new Map();
      let uploadInput=null,uploadResource=null,uploaded=false,uploadFile=null,editingWritten=null,originalWritten=null,savingResource=false;
      let automaticIcon=!entry;
      glyph.addEventListener("change",()=>{automaticIcon=false;});
      const suggestIcon=()=>{if(automaticIcon)glyph.value=({"google-document":"file","google-folder":"pack","structured-document":"book",checklist:"checklist",website:"link"})[kind.value]||"book";};
      const suggestLabel=title=>{if(!label.value.trim()&&title)label.value=title.slice(0,80);};
      const confirmLayout=()=>true;
      const guide=make("p","","administration-destination-guide");
      const summary=make("div","","administration-destination-summary");
      summary.setAttribute("role","status");
      function updateSummary(){
        if(!target)return;
        const direct=kind.value==="structured-document"&&target.type==="url";
        const reference=!direct&&(kind.value==="tool"||referenceKinds.has(kind.value));
        const selected=reference?sourceGroups().flatMap(([,rows])=>rows).find(([id])=>id===target.value):null;
        const url=reference?null:safeDestinationUrl(direct?"google-document":kind.value,target.value.trim());
        const title=reference?selected?.[1]:url?new URL(url).hostname:null;
        summary.replaceChildren(make("strong",title?"Selected destination":"Destination not selected"),
          make("span",title||"Choose an available resource or enter a valid link."));
        summary.dataset.ready=String(!!title);
      }
      function setCreating(value){
        creating=value;
        if(!value)finishResource=null;
      }
      const structuredSource=r=>["written","native-upload","google-doc"].includes(r.card_type)||(!r.card_type&&!r.url)||(["link",null].includes(r.card_type)&&!!googleFileLinks(r.url));
      const draftCatalog=()=>[...resourceOptions,...pendingResources.values(),...localDrafts.values()];
      function sourceGroups(){
        if(kind.value==="tool")return [["Existing tools",Object.entries(tools).filter(([key])=>key!=="packing-lists"||item.anchor!=="packing"&&entry?.native==="packing-lists").map(([key,tool])=>[key,tool.label])]];
        const valid=resource=>kind.value==="structured-document"?structuredSource(resource):kind.value==="resource"||resource.card_type===({written:"written",checklist:"checklist","uploaded-documents":"native-upload"})[kind.value]||kind.value==="written"&&resource.card_type==null&&!resource.url;
        const available=[...new Map(draftCatalog().filter(valid).map(r=>[r.id,r])).values()];
        const saved=available.filter(r=>!r.pending).map(r=>[r.id,r.title+(r.hidden?" (hidden)":"")]);
        const staged=available.filter(r=>r.pending).map(r=>[r.id,r.title+" (new — not saved yet)"]);
        const imported=kind.value==="checklist"?packingOptions.map(r=>["packing:"+r.id,(r.display_title||r.title)+" — "+r.category.replace(/-/g," ")]):[];
        return [[kind.value==="checklist"?"Resource Management checklists":"Saved resources",saved],["Packing Lists Manager (imported Google lists)",imported],["New resources in this layout draft",staged]];
      }
      function createResourceDraft(){
        const isChecklist=kind.value==="checklist",isWritten=kind.value==="structured-document"||kind.value==="written"||kind.value==="resource";
        if(!isChecklist&&!isWritten)return;
        const available=placements.filter(p=>!isChecklist||p.area==="packing-lists");
        if(!available.length){showError("Resource sections could not be loaded. Reopen Administration and try again.");return;}
        const previous=values.get(kind.value)||"";
        const selectedDraft=localDrafts.get(previous);
        const initial=selectedDraft&&selectedDraft.card_type===(isChecklist?"checklist":"written")?structuredClone(selectedDraft):null;
        const model=initial||{id:root.crypto.randomUUID(),title:label.value.trim(),description:"",body:"",card_type:isChecklist?"checklist":"written",category:available[0].key,visible_roles:[roles.value||"everyone"],hidden:false,checklist_items:[],pending:true};
        setCreating(model);showError("");
        const group=make("section","","administration-inline-resource");

        const name=make("input");name.maxLength=160;name.value=model.title;
        const category=choose(available.map(p=>[p.key,p.title]),model.category);
        const description=make("input");description.maxLength=500;description.value=model.description;
        const audience=root.createBasecampResourceAudienceEditor(doc,null,"Resource visibility",()=>showError(""));
        audience.set(model);audience.field.hidden=false;
        const body=make("textarea");body.rows=5;body.maxLength=30000;body.value=model.body;
        const resourceAdvanced=make("details");
        resourceAdvanced.append(make("summary","Resource settings"),field("Resource section",category),field("Description / instructions",description),audience.field);
        group.append(resourceAdvanced);
        if(isChecklist){
          const rows=make("div","","administration-inline-checklist-items");
          const add=action("Add checklist item",()=>{
            if(model.checklist_items.length>=200)return;
            model.checklist_items.push({id:root.crypto.randomUUID(),label:""});
            drawItems();rows.lastElementChild?.querySelector("input")?.focus();
          });
          function drawItems(){
            root.renderBasecampChecklistItemEditor({container:rows,items:model.checklist_items,onChange:()=>{add.disabled=model.checklist_items.length>=200;}});
            add.disabled=model.checklist_items.length>=200;
          }
          group.append(make("p","Add and reorder the items on the master list."),rows,add);drawItems();
        }else group.append(field("Written content",body));
        finishResource=()=>{
          name.value=label.value.trim();
          const title=name.value.trim(),desc=description.value.trim(),content=body.value.trim();
          if(!title||title.length>160||/[\x00-\x1f\x7f]/.test(title+desc)||!category.value){showError("Enter a valid resource name, section and description.");return false;}
          const items=model.checklist_items.map(i=>({id:i.id,label:i.label.trim()}));
          if(isChecklist&&(!items.length||items.some(i=>!i.label||i.label.length>160||/[\x00-\x1f\x7f]/.test(i.label)))){showError("Enter at least one checklist item, and complete every item.");return false;}
          if(isWritten&&!content){showError("Enter the written content.");return false;}
          const visibility=audience.value();
          if(!visibility.visible_roles.length||visibility.visible_roles.length>5){showError("Choose Everyone or one to five resource roles.");return false;}
          const resource={...model,title,description:desc,body:isChecklist?"":content,category:category.value,...visibility,checklist_items:isChecklist?items:[]};
          localDrafts.set(resource.id,resource);
          values.set(kind.value,resource.id);
          target=make("input");target.value=resource.id;
          return true;
        };
        destination.append(group);
      }
      async function refreshChoices(){
        if(refreshing||!currentSession())return;
        refreshing=true;
        let ok=false;
        try { ok=await refreshCatalog(); } catch {} finally { refreshing=false; }
        if(!currentSession()||!dialog.open||creating||savingResource||["upload","legacy"].includes(sourceMode?.value))return;
        if(ok){
          if(kind.value==="tool"||referenceKinds.has(kind.value)){
            const focused=doc.activeElement===searchInput?"search":doc.activeElement===target?"target":doc.activeElement===refreshAction?"refresh":null;
            const message=invalidField===target?error.textContent:null;
            drawTarget();
            if(message)showError(message,target);
            if(focused==="search")searchInput?.focus();
            if(focused==="target")target?.focus();
            if(focused==="refresh")refreshAction?.focus();
          }
        }else showError("The destination catalog could not be refreshed. Try Refresh choices again.");
      }
      function drawTarget(remember=true) {
        if(remember&&drawnKind&&target&&!creating){
          values.set(drawnKind,target.value);
          if(searchInput)searches.set(drawnKind,searchInput.value);
        }
        drawnKind=kind.value;kind.disabled=!!entry?.native;searchInput=null;refreshAction=null;showError("");guide.textContent=destinationGuidance[kind.value]||"";
        const value=values.get(kind.value)||"";
        const structured=kind.value==="structured-document";
        destination.replaceChildren();sourceMode=null;uploadInput=null;editingWritten=null;
        if(structured||kind.value==="checklist"){
          const saved=structured&&entry?.structured&&!googleFileLinks(entry.target)&&entry.target;
          const savedResource=saved&&draftCatalog().find(r=>r.id===saved);
          const choices=structured?[["google","Google Drive File"],["upload","Upload Document"],["create","Create Written Content"]]:[["native","Existing Interactive Checklist"],["create","Create New Checklist"]];
          if(saved)choices.push(["legacy","Current document"]);
          sourceMode=choose(choices,modes.get(kind.value)||(structured?(saved?"legacy":"google"):(value.startsWith("packing:")?"packing":"native")));
          sourceMode.addEventListener("change",()=>{
            modes.set(kind.value,sourceMode.value);setCreating(null);values.delete(kind.value);drawTarget(false);
          });
          destination.append(field("Source",sourceMode));
          if(sourceMode.value==="create"){createResourceDraft();return;}
          if(sourceMode.value==="legacy"&&savedResource?.card_type==="written"&&typeof savedResource.body==="string"){
            target=make("input");target.value=savedResource.id;
            editingWritten=make("textarea");editingWritten.rows=8;editingWritten.maxLength=30000;
            if(originalWritten?.id!==savedResource.id)originalWritten={id:savedResource.id,body:savedResource.body};
            editingWritten.value=originalWritten.body;
            destination.append(field("Written content",editingWritten));return;
          }
          if(sourceMode.value==="upload"){
            target=make("input");target.value=uploadResource?.id||"";
            uploadInput=make("input");uploadInput.type="file";uploadInput.accept=".pdf,.docx,.xlsx,.pptx,.jpg,.jpeg,.png,.txt";
            uploadInput.addEventListener("change",()=>{
              const file=uploadInput.files[0];
              if(file)suggestLabel(file.name.replace(/\.[^.]+$/,""));
              showError("");
            });
            destination.append(field("Document file",uploadInput),make("p","One PDF, Office document, image or text file, up to 5 MB. Do not upload confidential Scout records."));
            return;
          }
          if(structured&&sourceMode.value==="google"){
            target=make("input");target.type="url";target.maxLength=2048;target.value=googleFileLinks(value)?value:"";
            const preview=make("a","Test link");preview.target="_blank";preview.rel="noopener noreferrer";
            const update=()=>{const url=googleFileLinks(target.value)?.original;preview.hidden=!url;if(url)preview.href=url;else preview.removeAttribute("href");showError("");};
            target.addEventListener("input",update);update();
            destination.append(field("Google Drive file URL",target),preview);return;
          }
        }
        if (kind.value === "tool" || referenceKinds.has(kind.value)) {
          const groups=sourceGroups().map(([name,rows])=>[name,rows.filter(([id])=>sourceMode?.value==="packing"?id.startsWith("packing:"):sourceMode?.value==="native"?!id.startsWith("packing:"):sourceMode?.value==="legacy"?id===entry?.target:true)]);
          const caption=kind.value==="structured-document"?"Select document":kind.value==="checklist"?"Select checklist":kind.value==="tool"?"Select tool":kind.value==="written"?"Select written content":kind.value==="uploaded-documents"?"Select uploaded documents":"Select resource";
          const search=make("input");search.type="search";search.placeholder="Search by name";
          searchInput=search;search.value=searches.get(kind.value)||"";
          target=make("select");
          const note=make("p","","administration-destination-help");
          const drawOptions=selected=>{
            target.replaceChildren(option(["",caption]));
            const query=search.value.trim().toLowerCase();let count=0,found=false;
            for(const [heading,entries] of groups){
              const matches=entries.filter(([id,title])=>id===selected||title.toLowerCase().includes(query));
              if(!matches.length)continue;
              const group=make("optgroup");group.label=heading;group.append(...matches.map(option));target.append(group);count+=matches.length;
              if(matches.some(([id])=>id===selected))found=true;
            }
            if(selected&&!found)target.append(option([selected,"Unavailable destination — choose a replacement"]));
            target.value=selected||"";
            note.textContent=catalogWarning||(count?"Choose a saved destination. Its own permissions still apply.":query?"No matching destinations.":"No eligible saved destinations. Refresh choices or create a resource where available.");
          };
          drawOptions(value);search.addEventListener("input",()=>{drawOptions(target.value);updateSummary();});
          target.addEventListener("change",()=>{showError("");suggestLabel(groups.flatMap(([,rows])=>rows).find(([id])=>id===target.value)?.[1]);});
          destination.append(field(caption,target),field("Search destinations",search),note);
          refreshAction=action("Refresh choices",()=>void refreshChoices());refreshAction.disabled=refreshing;
          destination.append(refreshAction);
        } else {
          target = make("input");target.type = "url";target.maxLength = 2048;target.value = value;
          const preview=make("a","Test link");preview.target="_blank";preview.rel="noopener noreferrer";
          const update=()=>{const url=safeDestinationUrl(kind.value,target.value.trim());preview.hidden=!url;if(url)preview.href=url;else preview.removeAttribute("href");showError("");};
          target.addEventListener("input",()=>{update();updateSummary();});update();
          const destinationHelp=make("details","","administration-destination-help-details");
          destinationHelp.append(make("summary","About this destination"),guide,make("p",kind.value==="google-document"?"Paste a full Google Docs, Sheets, Slides, Forms or Drive file link. Google sharing permissions still apply. Use Google Drive Folder for a folder.":"Use an HTTPS link. Access is controlled by the original provider."));
          destination.replaceChildren(field(urlLabels[kind.value]||"Destination URL",target),preview);
        }
        target.setAttribute("aria-describedby",errorId);
        updateSummary();
      }
      let patrolVisibility=null,patrolSelection=null;
      let hint,dashboardToggle=null,dashboardPosition=null,newestChoice=null,filenameToggle=null,subfoldersToggle=null,exclusions=null;
      form.noValidate=true;
      form.classList.toggle("administration-button-editor",type==="Button");
      form.replaceChildren(field(type === "Button" ? "Button label" : type+" name",label));
      if(type!=="Nav Item"){
        if(!entry&&type==="Button"){
          const section=sectionForPlacement();
          display.value=section.builtin?"page":locationOf(section);
        }

        hint=make("p","","administration-placement-hint");
        const explain=()=>{
          if(type==="Section"){
            const affected=entry?.buttons.filter(button=>!fits({display:display.value},button)).length||0;
            hint.textContent=affected?affected+" existing button(s) will be moved to this location when you apply.":"Choose where this section appears.";
          }else{
            const section=sectionForPlacement();
            for(const option of display.options)option.disabled=!fits(section,{display:option.value});
            if(!fits(section,{display:display.value}))display.value=locationOf(section);
            hint.textContent="Button locations must be available in the selected section. Edit that section to add another location.";
          }
        };
        display.addEventListener("change",explain);placement?.addEventListener("change",explain);explain();
        if(type!=="Button")form.append(field("Display Location",display),hint);
      }
      if(type==="Button")form.append(field("Destination type",kind), destination, field("Icon",glyph));
        if(type==="Button"&&!entry?.native||type==="Section"&&!entry?.builtin&&current()?.anchor==="patrols"){
          patrolVisibility=make("fieldset","","administration-patrol-visibility");
          patrolVisibility.append(make("legend","Patrol Visibility"));
          const all=make("input");all.type="checkbox";all.checked=!Array.isArray(entry?.patrolIds);
          const list=make("div","","administration-patrol-options");
          const checks=patrolOptions.map(p=>{
            const input=make("input");input.type="checkbox";input.checked=all.checked||entry.patrolIds.includes(p.id);
            list.append(field(p.name+(p.active===false?" (inactive)":""),input));
            return {id:p.id,input};
          });
          const sync=()=>{all.indeterminate=!all.checked&&checks.some(p=>p.input.checked);};
          all.addEventListener("change",()=>{for(const p of checks)p.input.checked=all.checked;sync();});
          for(const p of checks)p.input.addEventListener("change",()=>{all.checked=checks.length>0&&checks.every(p=>p.input.checked);sync();});
          sync();patrolVisibility.append(field("Select All",all),list);
          if(!checks.length)patrolVisibility.append(make("small","No patrols configured."));
          const update=()=>{patrolVisibility.hidden=type==="Button"&&eligibleSections.find(p=>p.section.id===placement.value)?.page.anchor!=="patrols";};
          placement?.addEventListener("change",update);update();form.append(patrolVisibility);
          patrolSelection=()=>patrolVisibility.hidden||all.checked?null:checks.filter(p=>p.input.checked).map(p=>p.id);
        }
      if (type === "Button") {
        if(entry?.native)kind.disabled=true;
        kind.addEventListener("change",()=>{
          if(kind.value==="structured-document"&&!values.has(kind.value)&&entry&&
            (googleFileLinks(entry.target)||draftCatalog().some(r=>r.id===entry.target&&structuredSource(r))))values.set(kind.value,entry.target);
          setCreating(null);suggestIcon();drawTarget();
        });
        suggestIcon();drawTarget(false);
        if(entry?.native){destination.replaceChildren(make("p","Built-in destination: "+tools[entry.target]?.label));target.value=entry.target;}
        const advanced=make("details","","administration-button-advanced");
        advanced.append(make("summary","Advanced Settings"));
        if(entry)advanced.append(field("Display Location",display),hint,field("Move To",placement));
        advanced.append(field("Audience",roles),field("Hide Button",hidden));
        const dashboardCount=dashboardButtons().length;
        dashboardToggle=make("input");dashboardToggle.type="checkbox";dashboardToggle.checked=entry?.dashboard===true;
        dashboardPosition=choose(Array.from({length:Math.max(1,Math.min(4,dashboardCount+(entry?.dashboard?0:1)))},(_,i)=>[String(i+1),"Card "+(i+1)]),String(entry?.dashboardOrder||dashboardCount+1));
        const dashboardPositionField=field("Dashboard position",dashboardPosition);
        const dashboardCountHint=make("p","","administration-page-hint");
        const behaviorGroup=make("div","","administration-dashboard-open-behavior");
        const behaviorName="dashboard-open-behavior-"+(entry?.id||session);
        const originalChoice=make("input");originalChoice.type="radio";originalChoice.name=behaviorName;originalChoice.value="original";originalChoice.checked=entry?.dashboardOpenBehavior!=="newest-file";
        const originalLabel=make("label","Open original destination");originalLabel.prepend(originalChoice);
        newestChoice=make("input");newestChoice.type="radio";newestChoice.name=behaviorName;newestChoice.value="newest-file";newestChoice.checked=entry?.dashboardOpenBehavior==="newest-file";
        const newestLabel=make("label","Open newest file");newestLabel.prepend(newestChoice);
        behaviorGroup.append(originalLabel,newestLabel);
        const behaviorField=field("Dashboard Open Behavior",behaviorGroup);
        filenameToggle=make("input");filenameToggle.type="checkbox";filenameToggle.checked=entry?.dashboardShowFilename!==false;
        const filenameField=field("Display filename on Dashboard card",filenameToggle);
        subfoldersToggle=make("input");subfoldersToggle.type="checkbox";subfoldersToggle.checked=entry?.dashboardIncludeSubfolders===true;
        const subfoldersField=field("Include subfolders",subfoldersToggle);
        exclusions=new Set(Array.isArray(entry?.dashboardExcludedFolders)?entry.dashboardExcludedFolders:[]);
        const exclusionPanel=make("div","","administration-dashboard-exclusions");
        const exclusionStatus=make("p","","administration-page-hint");
        const exclusionList=make("div","","administration-dashboard-exclusion-list");
        const loadExclusions=action("Choose folders to exclude",async()=>{
          if(!currentSession()||!entry?.id||kind.value!=="google-folder"||safeDestinationUrl(kind.value,target.value.trim())!==entry.target){exclusionStatus.textContent="Save this folder button first, then reopen it to select exclusions.";return;}
          exclusionStatus.textContent="Loading the Google Drive folder hierarchy…";loadExclusions.disabled=true;
          try{
            const {data,error:failure}=await client.functions.invoke("resource-document-sources",{body:{action:"dashboard-folder-tree",unit_id:unit,button_id:entry.id}});
            if(!currentSession())return;
            if(failure||!Array.isArray(data?.folders)||data.folders.length>200)throw Error();
            exclusionList.replaceChildren();
            for(const folder of data.folders){
              if(typeof folder?.id!=="string"||typeof folder?.name!=="string"||!Number.isInteger(folder.depth))throw Error();
              const check=make("input");check.type="checkbox";check.checked=exclusions.has(folder.id);
              check.addEventListener("change",()=>{if(check.checked)exclusions.add(folder.id);else exclusions.delete(folder.id);});
              const label=make("label",folder.name);label.prepend(check);label.style.marginInlineStart=Math.max(0,folder.depth)*18+"px";exclusionList.append(label);
            }
            exclusionStatus.textContent=data.folders.length?"Select any folders to exclude; each selected folder and all its descendants will be skipped.": "This folder has no subfolders.";
          }catch{if(currentSession())exclusionStatus.textContent="Unable to load the folder hierarchy. Verify the saved folder and Google Drive connection, then retry.";}
          finally{loadExclusions.disabled=false;}
        });
        exclusionPanel.append(loadExclusions,exclusionStatus,exclusionList);
        const updateDashboardControls=()=>{
          const total=dashboardButtons().length,enabled=dashboardToggle.checked,isFolder=kind.value==="google-folder",newest=enabled&&isFolder&&newestChoice.checked;
          dashboardCountHint.textContent=dashboardToggle.disabled?"Dashboard cards: 4 of 4 assigned. Remove a Dashboard assignment before adding another.":"Dashboard cards: "+total+" of 4 assigned. Cards resize automatically; this order is separate from navigation order.";
          dashboardPositionField.hidden=!enabled;
          behaviorField.hidden=!enabled||!isFolder;
          filenameField.hidden=!newest;
          subfoldersField.hidden=!newest;
          exclusionPanel.hidden=!newest||!subfoldersToggle.checked;
          if(enabled&&!isFolder)newestChoice.checked=false;
        };
        newestChoice.addEventListener("change",updateDashboardControls);
        originalChoice.addEventListener("change",updateDashboardControls);
        subfoldersToggle.addEventListener("change",updateDashboardControls);
        kind.addEventListener("change",updateDashboardControls);
        dashboardToggle.disabled=!entry?.dashboard&&dashboardCount>=4;
        dashboardToggle.setAttribute("aria-describedby","administration-dashboard-card-count");
        dashboardCountHint.id="administration-dashboard-card-count";
        if(dashboardToggle.disabled)dashboardCountHint.textContent="Dashboard cards: 4 of 4 assigned. Remove a Dashboard assignment before adding another.";
        dashboardToggle.addEventListener("change",updateDashboardControls);
        updateDashboardControls();
        advanced.append(field("Show on Dashboard",dashboardToggle),dashboardPositionField,dashboardCountHint,behaviorField,filenameField,subfoldersField,exclusionPanel);
        advanced.append(make("p","Audience controls who sees this button. Dashboard cards use the same title, icon, destination and access rules.","administration-page-hint"));
        form.append(advanced);
      }else{
        if (type !== "Section") form.append(field("Icon",glyph));
        form.append(field("Visibility",roles));
        const audienceHint=make("p","Audience controls who sees this item. Existing tool and resource permissions still apply.","administration-page-hint");
        form.append(audienceHint);
      }

      form.append(error);
      if(type!=="Button")form.append(field(type === "Nav Item" ? "Hide from Left Nav" : "Hide "+type,hidden));
      submit = make("button", type==="Button"?"Save Button":"Save "+type);
      submit.type = "submit";
      const dialogActions = make("div", "", "administration-dialog-actions");
      if (entry && !entry.anchor && !entry.builtin && !entry.native && (type!=="Section" || !entry.buttons.length)) {
        const remove=action("Remove "+type, () => {
          if (!currentSession()||busy||!entries.includes(entry)||!root.confirm("Remove this "+type+" from the layout?")||(type==="Button"&&!confirmLayout())) return;
          const removeFrom=source=>{const next=structuredClone(source);if(type==="Nav Item"){const index=next.findIndex(nav=>nav.id===entry.id);if(index>=0)next.splice(index,1);}else if(type==="Section"){for(const page of next){const index=page.sections.findIndex(section=>section.id===entry.id);if(index>=0)page.sections.splice(index,1);}}else{for(const page of next)for(const section of page.sections){const index=section.buttons.findIndex(button=>button.id===entry.id);if(index>=0)section.buttons.splice(index,1);}normalizeDashboardButtons(next);}return next;};
          void (async()=>{if(await saveLayout(removeFrom(baseline),removeFrom(draft))){if(type==="Nav Item"&&selected===entry.id){selected=defaultSelection;filter.value="";}dialog.close();render();}else showError("Delete could not be confirmed. Try again.");})();
        });
        remove.classList.remove("secondary");
        remove.classList.add("danger");
        dialogActions.append(remove);
      }
      const cancelEditor=async()=>{
        if(savingResource)return;
        if(uploadResource){
          savingResource=true;
          try{
            const note=await cleanupButtonResource(unit,uploadResource.id,currentSession);
            if(!currentSession())return;
            pendingUploads.delete(uploadResource.id);
            if(note)status.textContent=note.trim();
          }finally{savingResource=false;}
        }
        if(currentSession())dialog.close();
      };
      dialogActions.append(action("Cancel",()=>void cancelEditor()), submit);
      if(type==="Button")form.prepend(dialogActions);else form.append(dialogActions);
      form.onsubmit = async event => {
        event.preventDefault();
        const name=label.value.trim();
        if(!name||name.length>80||/[\x00-\x1f\x7f]/.test(name)){showError("Enter a valid name (1–80 characters).",label);label.focus();return;}
        if(!currentSession()||busy||savingResource)return;
        const attributes = {label:name,hidden:hidden.checked,roles:entry&&roles.value===(entry.roles?.[0]||"everyone")?(entry.roles||["everyone"]):[roles.value]};
        if(type!=="Nav Item")attributes.display=entry?.builtin?"both":display.value;
        if(colorOnly(entry))Object.assign(attributes,{label:entry.label,hidden:entry.hidden,roles:entry.roles||["everyone"],display:"both"});
        if (type !== "Section") attributes.icon=glyph.value;
        {
          const selectedPatrols=patrolSelection?.();
          if(Array.isArray(selectedPatrols)){
            if(!selectedPatrols.length){showError("Select at least one patrol or Select All.");return;}
            if(display.value!=="page"||dashboardToggle?.checked){showError("Selected-patrol entries must use Page Only and cannot appear on the Dashboard.");return;}
            if(type==="Section"&&entry?.buttons.some(b=>b.native||b.dashboard)){showError("Move built-in tools or Dashboard buttons to another section before limiting patrol visibility.");return;}
            attributes.patrolIds=selectedPatrols;
          }
        }
        if(type==="Button"){
          if(Array.isArray(sectionForPlacement()?.patrolIds)&&(dashboardToggle.checked||entry?.native||display.value!=="page")){showError("Selected-patrol sections can contain page-only resource buttons, not Dashboard or built-in buttons.");return;}
          if(display.value==="dashboard"&&!dashboardToggle.checked){showError("Choose a page or navigation location, or remove this Dashboard-only button.",display);return;}
          if(creating&&(!finishResource||!finishResource()))return;
          let confirmed=false;
          if(uploadInput||editingWritten&&editingWritten.value!==originalWritten.body){
            if(!confirmLayout())return;
            confirmed=true;
            savingResource=true;
            const controls=[...form.querySelectorAll("input,select,textarea,button")];
            const disabled=controls.map(node=>node.disabled);
            controls.forEach(node=>node.disabled=true);
            try{
              if(uploadInput){
                const file=uploadInput.files[0]||uploadFile;
                const mime=({"pdf":"application/pdf","docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document","xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","pptx":"application/vnd.openxmlformats-officedocument.presentationml.presentation","jpg":"image/jpeg","jpeg":"image/jpeg","png":"image/png","txt":"text/plain"})[file?.name.toLowerCase().split(".").pop()];
                if(!file||!mime||file.size<1||file.size>5000000||file.name.length>160||/[\x00-\x1f\x7f/\\]/.test(file.name))throw Error("Choose one supported document no larger than 5 MB.");
                if(uploadFile&&file!==uploadFile)throw Error("Retry the original document or reopen the editor.");
                const category=placements.find(p=>p.area!=="packing-lists")?.key||placements[0]?.key;
                if(!category)throw Error("Resource sections unavailable. Reopen the editor and retry.");
                if(!uploadResource){
                  const created=await client.rpc("save_toolbox_resource_card",{p_unit_id:unit,p_resource_id:null,p_expected_version:0,p_category:category,p_title:name,p_url:null,p_body:file.name,p_visible_roles:attributes.roles,p_hidden:false,p_card_type:"native-upload",p_description:"",p_card_icon:"document",p_checklist_items:[]});
                  if(!created.data?.id||created.error)throw Error("Document resource could not be created.");
                  uploadResource=created.data;uploadFile=file;
                  if(!currentSession())return;
                  resourceOptions.push(uploadResource);pendingUploads.add(uploadResource.id);
                }
                if(!uploaded){
                  const metadata=new TextEncoder().encode(JSON.stringify({action:"upload",unit_id:unit,resource_id:uploadResource.id,file_name:file.name,mime_type:mime}));
                  const head=new Uint8Array(4);new DataView(head.buffer).setUint32(0,metadata.length);
                  const done=await client.functions.invoke("resource-document-sources",{body:new Blob([head,metadata,file],{type:"application/octet-stream"}),headers:{"Content-Type":"application/octet-stream"}});
                  if(done.error||done.data?.uploaded!==true)throw Error("Upload could not be verified. The resource is retained; retry or inspect it in Resource Management.");
                  uploaded=true;
                }
                if(!currentSession())return;
                target.value=uploadResource.id;
              }else{
                const saved=draftCatalog().find(r=>r.id===originalWritten.id);
                const body=editingWritten.value.trim();
                if(!saved||!body||body.length>30000)throw Error("Enter valid written content.");
                if(!root.confirm("Save changes to this document? Other buttons using it will show the updated content."))return;
                const updated=await client.rpc("save_toolbox_resource_card",{p_unit_id:unit,p_resource_id:saved.id,p_expected_version:saved.version,p_category:saved.category,p_title:saved.title,p_url:saved.url||null,p_body:body,p_visible_roles:saved.visible_roles,p_hidden:saved.hidden,p_card_type:"written",p_description:saved.description||"",p_card_icon:saved.card_icon||"book",p_checklist_items:[]});
                if(updated.error||!updated.data?.id)throw Error("Document changed or could not be saved. Reopen the editor and try again.");
                if(!currentSession())return;
                resourceOptions=resourceOptions.map(r=>r.id===saved.id?updated.data:r);
                originalWritten.body=body;
              }
            }catch(err){if(currentSession())showError(err.message||"Resource save failed.");return;}
            finally{savingResource=false;controls.forEach((node,i)=>node.disabled=disabled[i]);}
          }
          const value=entry?.native?entry.target:target.value.trim();
          let selectedKind=kind.value,selectedTarget=value;
          if(kind.value==="checklist"&&value.startsWith("packing:")){selectedKind="packing-list";selectedTarget=value.slice(8);}
          if(kind.value==="structured-document"&&target.type==="url"){
            const file=googleFileLinks(value);
            if(!file){showError("Choose a Google Drive file.",target);return;}
            selectedKind=file.type==="document"?"google-document":"website";selectedTarget=file.original;
          }else if(referenceKinds.has(kind.value)||kind.value==="tool"){
            if(kind.value==="structured-document")selectedKind="resource";
            const known=sourceGroups().some(([,entries])=>entries.some(([id])=>id===value));
            if(!value||!known){showError("Select an available destination or create a new resource.",target);target.focus();return;}
            if(selectedKind!=="tool"&&!validId(selectedTarget)){showError("Choose a valid saved resource.",target);target.focus();return;}
          }else{
            selectedTarget=safeDestinationUrl(kind.value,value);
            if(!selectedTarget){showError(kind.value==="google-document"?"Paste a valid full Google Docs, Sheets, Slides, Forms or Drive file URL. Use Google Drive Folder for folders.":"Enter a valid HTTPS link for this destination type.",target);target.focus();return;}
            if(kind.value==="google-document"&&googleFileLinks(selectedTarget)?.type!=="document")selectedKind="website";
          }
          Object.assign(attributes,{kind:selectedKind,target:selectedTarget});
          if(!confirmed&&!confirmLayout())return;
          if(dashboardToggle.checked){
            if(kind.value==="google-folder"){
              attributes.dashboardOpenBehavior=newestChoice.checked?"newest-file":"original";
              if(newestChoice.checked){
                attributes.dashboardShowFilename=filenameToggle.checked;
                attributes.dashboardIncludeSubfolders=subfoldersToggle.checked;
                attributes.dashboardExcludedFolders=subfoldersToggle.checked?[...exclusions]:[];
              }
            }else attributes.dashboardOpenBehavior="original";
          }
          const staged=localDrafts.get(selectedTarget);
          if(staged)pendingResources.set(staged.id,staged);
        }
        const rowEntry = {...(entry||fresh(attributes.label,type==="Nav Item"?{sections:[]}:type==="Section"?{buttons:[]}:{})),...attributes};
        if(!Array.isArray(attributes.patrolIds))delete rowEntry.patrolIds;
        if(type==="Button"){
          if(kind.value==="structured-document")rowEntry.structured=true;
          else delete rowEntry.structured;
          if(!dashboardToggle.checked||kind.value!=="google-folder"||!newestChoice.checked){
            delete rowEntry.dashboardShowFilename;delete rowEntry.dashboardIncludeSubfolders;delete rowEntry.dashboardExcludedFolders;
          }
          if(!dashboardToggle.checked)delete rowEntry.dashboardOpenBehavior;
        }
        const nextSectionId=placement?sectionForPlacement().id:null;
        const explicitMove=type==="Button"&&nextSectionId!==originalSectionId;
        const project=(source,forSaved)=>{
          const next=structuredClone(source);
          if(type==="Button"){
            const sections=next.flatMap(page=>page.sections);
            const previous=sections.find(section=>section.buttons.some(button=>button.id===rowEntry.id));
            const destination=sections.find(section=>section.id===(forSaved&&previous&&!explicitMove?previous.id:nextSectionId));
            if(!destination||!fits(destination,rowEntry))throw Error("Choose a compatible saved section before saving this button.");
            const newButton=structuredClone(rowEntry);
            if(previous===destination){previous.buttons[previous.buttons.findIndex(button=>button.id===rowEntry.id)]=newButton;}
            else{
              if(previous)previous.buttons.splice(previous.buttons.findIndex(button=>button.id===rowEntry.id),1);
              destination.buttons.push(newButton);
            }
            applyDashboardAssignment(newButton,dashboardToggle.checked,Number(dashboardPosition.value),next);
          }else if(type==="Section"){
            const page=next.find(page=>page.sections.some(section=>section.id===rowEntry.id))||next.find(page=>page.id===current()?.id);
            if(!page)throw Error("Save the Nav Item first.");
            const index=page.sections.findIndex(section=>section.id===rowEntry.id);
            const nextEntry={...structuredClone(rowEntry),buttons:index<0?[]:page.sections[index].buttons};
            for(const button of nextEntry.buttons){
              if(Array.isArray(nextEntry.patrolIds)&&(button.native||button.dashboard))throw Error("Move built-in tools or Dashboard buttons to another section before limiting patrol visibility.");
              if(!fits(nextEntry,button))button.display=locationOf(nextEntry);
            }
            if(index<0)page.sections.push(nextEntry);else page.sections[index]=nextEntry;
          }else{
            const index=next.findIndex(page=>page.id===rowEntry.id);
            const nextEntry={...structuredClone(rowEntry),sections:index<0?[]:next[index].sections};
            if(index<0)next.push(nextEntry);else next[index]=nextEntry;
          }
          return next;
        };
        let savedLayout,nextDraft;
        try{savedLayout=project(baseline,true);nextDraft=project(draft,false);}
        catch(err){showError(err.message);return;}
        const controls=[...form.querySelectorAll("input,select,textarea,button")];
        const disabled=controls.map(node=>node.disabled);
        controls.forEach(node=>node.disabled=true);
        const oldText=submit.textContent;submit.textContent="Saving...";
        let saved=false;
        try{saved=await saveLayout(savedLayout,nextDraft);}
        finally{controls.forEach((node,index)=>node.disabled=disabled[index]);submit.textContent=oldText;}
        if(!saved){showError("Save could not be confirmed. Your settings are still here; retry or reload to verify.");return;}
        if(type==="Nav Item"){selected=rowEntry.anchor||rowEntry.id;filter.value="";}
        dialog.close();
        render();
      };
      submit.addEventListener("click",event=>{event.preventDefault();void form.onsubmit(event);});
      dialog.oncancel=event=>{event.preventDefault();void cancelEditor();};
      dialog.showModal();
      if(type==="Button"&&!entry?.native)void refreshChoices();
    }
    async function refreshCatalog(){
      const unit=getUnit(),generation=getGeneration(),request=serial,call=++catalogRequest;
      if(!unit||unit!==getAdminUnit())return false;
      const [resources,imported,sections]=await Promise.all([listResources().catch(()=>null),listPacking().catch(()=>null),listPlacements().catch(()=>null)]);
      if(request!==serial||call!==catalogRequest||unit!==getUnit()||unit!==getAdminUnit()||generation!==getGeneration())return false;
      resourceOptions=Array.isArray(resources)?resources:[];
      packingOptions=Array.isArray(imported)?imported:[];
      placements=Array.isArray(sections)?sections:[];
      catalogWarning=resources===null||imported===null||sections===null?"Some destination sources are unavailable. Refresh choices to retry.":"";
      return true;
    }
    async function load() {
      const unit=getUnit(),generation=getGeneration(),actor=getActor();
      const scope=unit&&actor?JSON.stringify([unit,generation,actor]):null;
      // Sign-in loads the member layout first, then requests the editor data
      // once administrator access is known. A same-scope refresh must not clear
      // the active directory: doing so hides managed native cards without
      // rebuilding their configured replacements.
      if(scope&&scope===loadScope){
        serial++;memberRequest++;
        if(getAdminUnit()!==unit&&loaded)clearEditor();
      }else {reset();loadScope=scope;}
      const request=serial;
      if(!unit)return;
      const matches=()=>request===serial&&unit===getUnit()&&generation===getGeneration()&&actor===getActor();
      const read = edit => readLayout(unit,edit);
      try {
        const [result, edit] = await Promise.all([
          read(false).catch(()=>({error:true})),
          getAdminUnit()===unit ? Promise.all([read(true).catch(()=>({error:true})),listResources().catch(()=>null),listPacking().catch(()=>null),listPlacements().catch(()=>null)]) : null
        ]);
        if (matches() && !result.error && Array.isArray(result.data?.items)) {
          membersReady=true;members = result.data.items;
          suppressed = result.data.suppressed || [];
          managedNative=result.data.managedNative||[];
          renderMembers();updateOpenPage();
        }else if(matches()){
          membersReady=false;members=[];activeDestination=null;renderMembers();updateOpenPage();
        }
        if (!edit) return;
        const [manager, resources, imported, sections] = edit;
        if(!matches())return;
        if(getAdminUnit()!==unit||manager.error||!Array.isArray(manager.data?.items)){
          clearEditor();return;
        }
        if(loaded&&(busy||dirty()||dialog.open))return;
        legacyHidden=manager.data.legacyHidden||[];
        patrolOptions=Array.isArray(manager.data.patrols)?manager.data.patrols:[];
        baseline=withBuiltins(manager.data.items,[],Array.isArray(sections)?sections:[]);
        draft=structuredClone(baseline);
        revision=manager.data.revision;
        resourceOptions=Array.isArray(resources)?resources:[];
        packingOptions=Array.isArray(imported)?imported:[];
        placements=Array.isArray(sections)?sections:[];
        catalogWarning=resources===null||imported===null||sections===null?"Some destination sources are unavailable. Reopen Administration to retry.":"";
        loaded=true;
        if(readNavOrder&&writeNavOrder){try{const order=await readNavOrder();if(matches()&&Array.isArray(order)){const keys=[...Object.values(navKeys),...editableCustom().map(item=>"administration-"+item.id)];navSaved=[...order.filter(key=>keys.includes(key)),...keys.filter(key=>!order.includes(key))];navDraft=navSaved.slice();}}catch{navOrderStatus.textContent="Navigation order unavailable.";}}
        if(matches())render();
      } catch {}
    }
    // Delete only after a committed layout update and a second explicit confirmation.
    // The server rechecks all references under the same unit lock used by assignments.
    async function cleanupButtonResource(unit,id,matches){
      if(!matches()||!validId(id))return "";
      const call=(operation,version=null)=>client.rpc("cleanup_toolbox_button_resource",{p_unit_id:unit,p_resource_id:id,p_expected_version:version,p_operation:operation});
      try{
        const inspected=await call("inspect");
        if(!matches())return "";
        if(inspected.error)throw inspected.error;
        const candidate=inspected.data;
        if(!candidate?.eligible)return candidate?.reason==="shared"?" Shared resource retained.":"";
        if(!root.confirm("Permanently delete the unused resource ‘"+candidate.title+"’ and any uploaded files? This cannot be undone."))return " Resource retained.";
        const started=await call("begin",candidate.version);
        if(!matches())return "";
        if(started.error||!started.data?.eligible)throw Error("Cleanup unavailable");
        if(!started.data.removed){
          for(const fileId of started.data.files||[]){
            if(!matches())return "";
            const removed=await client.functions.invoke("resource-document-sources",{body:{action:"delete",unit_id:unit,file_id:fileId}});
            if(removed.error||removed.data?.removed!==true)throw Error("File removal not confirmed");
          }
          if(!matches())return "";
          const done=await call("finish",candidate.version);
          if(done.error||done.data?.removed!==true)throw Error("Resource removal not confirmed");
        }
        if(!matches())return "";
        resourceOptions=resourceOptions.filter(r=>r.id!==id);
        return " Unused resource removed.";
      }catch{return " Resource cleanup could not be confirmed. Review Resource Management; shared resources are retained.";}
    }
    async function saveLayout(snapshot=draft,retainDraft=null) {
      const unit = getAdminUnit(), generation = getGeneration(), request = serial;
      if (!unit || !loaded || busy) return false;
      if(JSON.stringify(snapshot)===JSON.stringify(baseline))return true;
      const matches = () => request === serial && unit === getAdminUnit() && generation === getGeneration();
      busy=true;
      render();
      status.textContent="Saving navigation layout…";
      try {
        const referenced=new Set(snapshot.flatMap(item=>item.sections.flatMap(section=>section.buttons.filter(button=>referenceKinds.has(button.kind)).map(button=>button.target))));
        const before=new Set(baseline.flatMap(item=>item.sections.flatMap(section=>section.buttons.filter(button=>referenceKinds.has(button.kind)).map(button=>button.target))));
        const removedResources=[...new Set([...before,...pendingUploads])].filter(id=>!referenced.has(id)&&resourceOptions.some(r=>r.id===id&&["written","checklist","native-upload"].includes(r.card_type)));
        const resources=[...pendingResources.values()].filter(r=>referenced.has(r.id)).map(({pending,...resource})=>resource);
        const items=snapshot;
        const args={p_unit_id:unit,p_expected_revision:revision,p_items:items};
        const result=resources.length
          ? await client.rpc("save_toolbox_admin_navigation_layout_with_resources",{...args,p_resources:resources})
          : await client.rpc("save_toolbox_admin_navigation_layout",args);
        if (!matches()) return;
        if (result.error || !Array.isArray(result.data?.items)) throw result.error || Error();
        baseline=withBuiltins(result.data.items,snapshot);
        draft=retainDraft?structuredClone(retainDraft):structuredClone(baseline);
        revision=result.data.revision;
        for(const id of referenced){pendingResources.delete(id);pendingUploads.delete(id);}
        if(resources.length){try{const refreshed=await listResources();if(matches()&&Array.isArray(refreshed))resourceOptions=refreshed;}catch{}}
        if(!matches())return;
        getCache()?.invalidatePrefix("navigation:");
        ++memberRequest; // invalidate older background reads before fetching the saved layout
        // A failed follow-up read must not report a committed save as failed.
        let member;
        try { member=await client.rpc("get_toolbox_admin_navigation_layout",{p_unit_id:unit,p_edit:false}); } catch {}
        if (!matches()) return;
        if (member && !member.error && Array.isArray(member.data?.items)) {
          membersReady=true;members=member.data.items;
          suppressed=member.data.suppressed||[];
          managedNative=member.data.managedNative||[];
          renderMembers();updateOpenPage();
          status.textContent="Navigation layout saved.";
        }else{
          membersReady=false;members=[];activeDestination=null;renderMembers();updateOpenPage();
          status.textContent="Layout saved. Member navigation could not refresh; reload to verify.";
        }
        for(const id of removedResources){
          if(!matches())return false;
          const note=await cleanupButtonResource(unit,id,matches);
          if(matches())status.textContent+=note;
        }
        return true;
      } catch (error) {
        if (matches()) status.textContent=error?.code==="40001"
          ? "The layout changed. Your unsaved edits are retained. Copy any needed edits before reloading."
          : "Save could not be confirmed. Your edits are retained. Retry or reload to check the saved layout.";
        return false;
      } finally {
        if (matches()) { busy=false; render(); }
      }
    }
    function clearEditor(){
      editSession++;catalogRequest++;
      loaded=busy=false;selected=defaultSelection;
      filter.value="";navSaved=navDraft=null;navSaving=false;navOrderStatus.textContent="";
      draft=baseline=resourceOptions=packingOptions=placements=patrolOptions=[];
      pendingResources.clear();pendingUploads.clear();catalogWarning="";legacyHidden=[];
      status.textContent="";
      if(dialog.open)dialog.close();
      render();
    }
    function reset() {
      loadScope=null;
      serial++;memberRequest++;
      clearEditor();
      for(const group of doc.querySelectorAll("[data-administration-empty-group]"))group.removeAttribute("data-administration-empty-group");
      membersReady=false;members=suppressed=[];managedNative=[];
      closeMember();
      renderMembers();
    }
    editor.addEventListener("administration-selection-reset", () => {
      selected=defaultSelection;
      filter.value="";
      render();
    });
    doc.addEventListener("visibilitychange",()=>{if(!doc.hidden)void refreshMembers();});
    root.setInterval(()=>{if(!doc.hidden&&getUnit())void refreshMembers();},60000);
    // Hidden protected parents must never leave orphaned nested entries.
    const parentObserver=new root.MutationObserver(()=>repositionBranches());
    parentObserver.observe(nav,{subtree:true,attributes:true,attributeFilter:["hidden","disabled","data-administration-hidden","data-administration-layout-hidden"]});
    function assignmentAvailable(button){
      const nav=members.find(item=>item.sections.some(group=>group.buttons.some(candidate=>candidate.id===button.id)));
      const section=nav?.sections.find(group=>group.buttons.some(candidate=>candidate.id===button.id));
      const current=section?.buttons.find(candidate=>candidate.id===button.id);
      return !!current&&!nav.hidden&&!section.hidden&&!current.hidden&&current.kind===button.kind&&current.target===button.target&&destinationAvailable(current)&&patrolAllows(section,getPatrol())&&patrolAllows(current,getPatrol());
    }
    async function openAssignment(button){
      const unit=getUnit(),generation=getGeneration(),actor=getActor();
      const live=()=>unit===getUnit()&&generation===getGeneration()&&actor===getActor()&&assignmentAvailable(button);
      await refreshMembers();
      if(!live())return false;
      const current=members.flatMap(item=>item.sections.flatMap(group=>group.buttons)).find(candidate=>candidate.id===button.id);
      if(!current)return false;
      if(isGuideButton(current))return openGuides();
      if(current.kind==="tool")return tools[current.target]?.open?.()??false;
      if(current.kind==="packing-list")return openPacking(current.target);
      if(referenceKinds.has(current.kind))return openResource(current.target,!!current.structured);
      if(isGoogleDestination(current)){
        const item=members.find(entry=>entry.sections.some(group=>group.buttons.some(candidate=>candidate.id===current.id)));
        return openGoogle(item?.anchor==="packing"?{...current,legacyFolder:true}:current,live);
      }
      const url=safeDestinationUrl(current.kind,current.target);
      if(!url)return false;
      root.open(url,"_blank","noopener,noreferrer");
      return true;
    }
    function restoreFolder(detail){
      const item=members.find(entry=>entry.sections.some(group=>group.buttons.some(candidate=>candidate.id===detail.id)));
      const section=item?.sections.find(group=>group.buttons.some(candidate=>candidate.id===detail.id));
      const button=section?.buttons.find(candidate=>candidate.id===detail.id);
      if(!button||item.anchor==="packing"||button.kind!=="google-folder"||button.target!==detail.target||!assignmentAvailable(button))return false;
      const unit=getUnit(),generation=getGeneration(),actor=getActor();
      const opened=openGoogle(button,()=>unit===getUnit()&&generation===getGeneration()&&actor===getActor()&&assignmentAvailable(button),detail);
      if(opened)activate(item,section,button);
      return opened;
    }
    async function openDashboardFile(button,file){
      const links=root.BasecampGoogleDestinationLinks?.fileLinks(file);
      if(!button||!links)return false;
      const unit=getUnit(),generation=getGeneration(),actor=getActor();
      const live=()=>unit===getUnit()&&generation===getGeneration()&&actor===getActor()&&assignmentAvailable(button);
      await refreshMembers();
      if(!live())return false;
      const current=members.flatMap(item=>item.sections.flatMap(group=>group.buttons)).find(candidate=>candidate.id===button.id);
      if(!current||current.kind!=="google-folder")return false;
      const packing=members.some(item=>item.anchor==="packing"&&item.sections.some(group=>group.buttons.some(candidate=>candidate.id===current.id)));
      return openGoogle({...current,legacyFolder:packing,dashboardResourceTarget:current.target,dashboardFileId:file.id,kind:"google-document",target:links.original,dashboardFolderPath:file.folder_path,label:typeof file.name==="string"?file.name:current.label},live);
    }
    return {isGuideRoute:id=>members.some(item=>item.id===id&&isGuidePage(item)),canOpenMemberPage,showMemberPage,assignmentAvailable,openAssignment,restoreFolder,openDashboardFile,load, reset, closeMember, renderExtension, repositionBranches, refreshMembers,canLeave};
  }

  root.createBasecampAdministrationLayout = create;
})(window);

