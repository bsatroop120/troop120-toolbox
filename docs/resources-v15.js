"use strict";
// Shared item editor for Resource Management and the Administration button draft.
window.renderBasecampChecklistItemEditor=function({container,items,onChange,isBusy=()=>false}){
  const doc=container.ownerDocument;
  function control(text,fn,aria,disabled=false){
    const b=doc.createElement("button");b.type="button";b.className="secondary";
    b.textContent=text;b.setAttribute("aria-label",aria);
    b.disabled=disabled||isBusy();b.addEventListener("click",fn);return b;
  }
  function draw(){
    container.replaceChildren();
    for(const [index,item] of items.entries()){
      const row=doc.createElement("div"),input=doc.createElement("input");
      row.className="resource-checklist-edit-row";input.maxLength=160;input.value=item.label;
      input.disabled=isBusy();input.setAttribute("aria-label","Checklist item "+(index+1));input.dataset.checklistEditItem=item.id;
      input.addEventListener("input",()=>{item.label=input.value;onChange();});
      const move=direction=>{const next=index+direction;if(isBusy()||next<0||next>=items.length)return;[items[index],items[next]]=[items[next],items[index]];draw();onChange();};
      const up=control("↑",()=>move(-1),"Move item "+(index+1)+" up",index===0);
      const down=control("↓",()=>move(1),"Move item "+(index+1)+" down",index===items.length-1);
      up.dataset.checklistBoundary=String(index===0);down.dataset.checklistBoundary=String(index===items.length-1);
      const remove=control("Remove",()=>{if(isBusy())return;items.splice(index,1);draw();onChange();},"Remove item "+(index+1));
      row.append(input,up,down,remove);container.append(row);
    }
  }
  draw();
};
window.createBasecampResourceAudienceEditor=function(doc,id,legend,onChange=()=>{}){
    const roleLabels=new Map([["everyone","Everyone"],["scout","Scouts"],["parent","Parents / Guardians"],["leader","Adult Leaders"],["youth-leadership","Youth Leadership"],["admin","Administrators"]]);
    const validAudience=roles=>Array.isArray(roles)&&roles.length>0&&roles.length<=5&&roles.every(r=>roleLabels.has(r))&&new Set(roles).size===roles.length&&(!roles.includes("everyone")||roles.length===1);
    const audienceRow=row=>row&&validAudience(row.visible_roles)&&typeof row.hidden==="boolean";
    const node=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
    const field=node("fieldset","resource-audience");if(id)field.id=id;
    field.append(node("legend","",legend));
    const choices=node("div","resource-audience-options"),controls=new Map();
    for(const [role,label] of roleLabels){
      const wrapper=node("label","resource-audience-option"),input=node("input");
      input.type="checkbox";input.dataset.audienceRole=role;controls.set(role,input);
      wrapper.append(input,node("span","",label));choices.append(wrapper);
      input.addEventListener("change",()=>{
        if(input.checked){
          if(role==="everyone"){
            for(const [other,control] of controls)if(other!=="everyone")control.checked=false;
          }else controls.get("everyone").checked=false;
        }
        onChange();
      });
    }
    field.append(choices);
    const hiddenLabel=node("label","resource-audience-option"),hidden=node("input");
    hidden.type="checkbox";hidden.dataset.audienceHidden="true";
    hiddenLabel.append(hidden,node("span","","Hide from members"));field.append(hiddenLabel);
    hidden.addEventListener("change",onChange);
    field.append(node("p","small","Choose Everyone or one or more roles. Section restrictions also apply. Authorized resource administrators can manage hidden items."));
    const set=row=>{
      const value=audienceRow(row)?row:{visible_roles:["everyone"],hidden:false};
      for(const [role,input] of controls)input.checked=value.visible_roles.includes(role);
      hidden.checked=value.hidden;
    };
    const value=()=>({visible_roles:[...controls].filter(([,input])=>input.checked).map(([role])=>role),hidden:hidden.checked});
    set(null);field.hidden=true;
    return {field,set,value};
};
window.createToolboxResources=function({client,el,message,icon,getUnit,getAdminUnit,getGeneration,getLegacyUnit=()=>true,listPublishedPacking=async()=>[],openPublishedPacking=()=>false}){
  const categories=new Map([["electronic-use-policy","Electronic Use Policy"],["eagle-source","Trail to Eagle"],["leadership-resources","Position of Responsibility"],["advancement-resources","Playbook"],["camping-gear","Camping Gear"],["new-scouts-parents","New Scouts & Parents"]]);
  const dedicated=new Set(["leadership-resources","electronic-use-policy","camping-gear","new-scouts-parents","eagle-source"]);
  const placementLabels=new Map([["advancement-resources","My Advancement - Playbook"],["camping-gear","Troop Desk - Camping Gear"],["eagle-source","Troop Desk - Trail to Eagle"],["troop-services","Troop Desk - Troop Services"],["electronic-use-policy","Troop Desk - Electronic Use Policy"],["new-scouts-parents","New Scouts & Parents - Parent & Scout Handbook"],["leadership-resources","PLC & Leadership - Position of Responsibility"]]);
  const isAdminScope=key=>key===null||dedicated.has(key);
  let adminScope=null,builtinConfig=null;
  let sections=[],sectionReady=false,deskSeq=0,sectionAudienceReady=false,resourceAudienceReady=false,resourceTypedReady=false;
  const roleLabels=new Map([["everyone","Everyone"],["scout","Scouts"],["parent","Parents / Guardians"],["leader","Adult Leaders"],["youth-leadership","Youth Leadership"],["admin","Administrators"]]);
  const validAudience=roles=>Array.isArray(roles)&&roles.length>0&&roles.length<=5&&roles.every(r=>roleLabels.has(r))&&new Set(roles).size===roles.length&&(!roles.includes("everyone")||roles.length===1);
  const audienceRow=row=>row&&validAudience(row.visible_roles)&&typeof row.hidden==="boolean";
  const canonicalRoles=roles=>[...roleLabels.keys()].filter(r=>roles.includes(r));
  const audienceLabel=row=>row.hidden?"Hidden":canonicalRoles(row.visible_roles).map(r=>roleLabels.get(r)).join(", ");
  const audienceEqual=(row,value)=>audienceRow(row)&&row.hidden===value.hidden&&JSON.stringify(canonicalRoles(row.visible_roles))===JSON.stringify(value.visible_roles);
  const missingColumn=error=>error&&["42703","PGRST204"].includes(error.code);
  const cardTypes=new Map([["auto","Automatic (link or written)"],["link","Direct link (file, folder or website)"],["google-doc","Google Drive File"],["written","Written content"],["checklist","Interactive checklist"],["video","Video link"],["native-upload","Upload file(s)"],["connected-folder","Connected Google Drive folder"]]);
  const cardIcons=new Map([["","Default"],["link","Link"],["book","Book"],["document","Document"],["video","Video"],["checklist","Checklist"],["info","Information"],["pack","Backpack"]]);
  const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const validItems=items=>Array.isArray(items)&&items.length<=200&&items.every(i=>i&&uuidPattern.test(i.id)&&typeof i.label==="string"&&i.label.trim().length>0&&i.label.length<=160)&&new Set(items.map(i=>i.id)).size===items.length;
  const typedRow=r=>Object.hasOwn(r,"card_type")&&(r.card_type===null||cardTypes.has(r.card_type)&&r.card_type!=="auto")&&typeof r.description==="string"&&Object.hasOwn(r,"card_icon")&&validItems(r.checklist_items)&&Number.isInteger(r.sort_order)&&r.sort_order>=0;
  const sortResources=items=>items.slice().sort((a,b)=>(a.category||"").localeCompare(b.category||"")||(typedRow(a)&&typedRow(b)?a.sort_order-b.sort_order:0)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
  const typedColumns=",card_type,description,card_icon,checklist_items,sort_order";
  async function readResourceRows(query,columns,admin=false){
    let typed=true,hasAudience=admin;
    const order=(fields,includeTyped)=>{let q=query(fields);if(admin)q=q.order("category");if(includeTyped)q=q.order("sort_order");return q.order("title").order("id").limit(200);};
    let result=await order(columns+(admin?",visible_roles,hidden":"")+typedColumns,true);
    if(missingColumn(result.error)){typed=false;result=await order(columns+(admin?",visible_roles,hidden":""),false);}
    if(admin&&missingColumn(result.error)){hasAudience=false;result=await order(columns,false);}
    if(result.error||!Array.isArray(result.data))return result;
    return {...result,data:sortResources(result.data),typed:typed&&result.data.every(typedRow),audience:hasAudience&&result.data.every(audienceRow)};
  }
  const sectionKey=row=>"custom-"+row.id;
  const versionedSection=row=>Number.isInteger(row.version)&&row.version>0&&Number.isInteger(row.sort_order)&&row.sort_order>=0;
  const sortSections=items=>items.slice().sort((a,b)=>a.area.localeCompare(b.area)||(versionedSection(a)&&versionedSection(b)?a.sort_order-b.sort_order:0)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
  let draggedSection=null,draggedResource=null;
  const areaLabel=area=>area==="advancement"?"My Advancement":(areaCatalog.find(a=>a.id===area)?.title||"Resources");
  const scopeKeys=()=>adminScope?[adminScope]:[...placementLabels.keys()].filter(k=>sectionReady||k!=="troop-services").concat(builtinConfig?extraBuiltinKeys:[],sections.map(sectionKey));
  const placementLabel=key=>{
    const def=builtinDefinitions.find(s=>s.keys.includes(key)),configured=def&&builtinConfig?.sections.find(s=>s.key===def.id);
    if(def&&configured?.title&&configured.title!==def.title)return areaLabel(def.area)+" - "+configured.title;
    return placementLabels.get(key)||categories.get(key)||(def?areaLabel(def.area)+" - "+def.title:null)||sections.filter(row=>sectionKey(row)===key).map(row=>areaLabel(row.area)+" - "+row.title)[0];
  };

  // The catalog is a presentation layer only: stable IDs preserve existing tool routes.
  // Content and permissions remain in the existing unit-scoped stores.
  const areaCatalog=[
    {id:"advancement",title:"Advancement",sections:[
      {id:"rank",title:"Rank",note:"Protected advancement tool. Requirements and records are managed in My Advancement.",builtins:["Rank advancement"]},
      {id:"merit-badges",title:"Merit Badges",note:"Protected advancement tool. Requirements and records are managed in My Advancement.",builtins:["Merit badge workbooks"]},
      {id:"playbook",title:"Playbook",keys:["advancement-resources"],note:"Add supplemental resources to the existing Playbook.",builtins:["Guide to Advancement","Scouter Rob Videos","Trail to Eagle Videos","Scout Study Guide"]}]},
    {id:"troop-desk",title:"Troop Desk",sections:[
      {id:"troop-information",title:"Troop Information",keys:["electronic-use-policy"],builtins:["Annual Calendar","Eagles Nest","Troop Bylaws","Electronic Use Policy"]},
      {id:"planning-preparation",title:"Planning & Preparation",keys:["camping-gear","eagle-source"],builtins:["Trip Planner","Camping Gear","Trail to Eagle"]},
      {id:"troop-services",title:"Troop Services",keys:["troop-services"],builtins:["Troop Certificate Builder","Venmo"]}]},
    {id:"new-scouts-parents",title:"New Scouts & Parents",sections:[
      {id:"welcome",title:"Welcome",builtins:["Welcome"]},
      {id:"handbook",title:"Parent & Scout Handbook",keys:["new-scouts-parents"],note:"Manage the existing handbook and related resources. Original document sharing permissions still apply.",builtins:["Parent & Scout Handbook"]},
      {id:"orientation",title:"Orientation Slideshow",builtins:["Orientation Slideshow"]},
      {id:"first-campout",title:"First Campout Gear",builtins:["First Campout Gear"]}]},
    {id:"packing-lists",title:"Packing Lists",sections:[
      {id:"backpacking",title:"Backpacking"},{id:"truck-camping",title:"Truck Camping"},{id:"day-hikes",title:"Day Hikes"},{id:"summer-camp",title:"Summer Camp"},{id:"uss-yorktown",title:"USS Yorktown"},{id:"chuck-box",title:"Chuck Box"}
    ].map(section=>({...section,packing:true,note:"Create interactive checklist masters here. The existing Packing Lists manager remains available for imported Google lists."}))},
    {id:"plc-leadership",title:"PLC & Leadership",sections:[
      {id:"plc",title:"Patrol Leaders’ Council",builtins:["PLC Agendas","PLC Minutes","Reports"]},
      {id:"troop-operations",title:"Troop Operations",keys:["leadership-resources"],builtins:["Attendance","Quartermaster","Troop Committee Minutes","Position of Responsibility"]},
      {id:"program-planning",title:"Program Planning",builtins:["Meeting Plans","Themed Modules"]}]}
  ];
  const builtinDefinitions=areaCatalog.flatMap(a=>a.sections.map(s=>({...s,area:a.id,keys:s.keys||(["rank","merit-badges"].includes(s.id)?[]:["builtin-"+s.id])})));
  const extraBuiltinKeys=builtinDefinitions.flatMap(s=>s.keys).filter(k=>k.startsWith("builtin-"));
  const builtinDefinition=key=>builtinDefinitions.find(s=>s.id===key);
  const modeFor=key=>["rank","merit-badges"].includes(key)?"fixed":key==="playbook"?"rename":"configurable";
  function validBuiltinConfig(data,admin){
    if(!data||typeof data.legacy_unit!=="boolean"||typeof data.can_initialize!=="boolean"||!Array.isArray(data.sections)||data.sections.length!==builtinDefinitions.length)return false;
    return builtinDefinitions.every(def=>{
      const rows=data.sections.filter(s=>s.key===def.id),r=rows[0];
      return rows.length===1&&r.area===def.area&&r.mode===modeFor(def.id)&&typeof r.allowed==="boolean"&&
        (!r.allowed&&!admin||typeof r.title==="string"&&r.title.length>0&&r.title.length<=80)&&
        (!admin||audienceRow(r)&&Number.isInteger(r.version)&&r.version>=0);
    });
  }
  async function readBuiltinConfig(unit,admin=false){
    try{
      const {data,error}=await client.rpc("get_toolbox_resource_builtin_sections",{p_unit_id:unit});
      return !error&&validBuiltinConfig(data,admin)?data:null;
    }catch{return null;}
  }
  const builtinFor=(config,key)=>config?.sections.find(s=>s.key===key);
  let selectedArea="advancement",selectedSection="playbook";
  const supportsCustomSections=area=>["advancement","troop-desk"].includes(area)||(sectionAudienceReady&&areaCatalog.some(a=>a.id===area));
  const areaSections=()=>[...builtinDefinitions.filter(s=>s.area===selectedArea).map(s=>{
    const config=builtinFor(builtinConfig,s.id);
    return {...s,title:config?.title||s.title,keys:builtinConfig?s.keys:s.keys.filter(k=>!k.startsWith("builtin-")),config};
  }),...sections.filter(s=>s.area===selectedArea).map(s=>({id:sectionKey(s),title:s.title,keys:[sectionKey(s)],custom:true}))];
  function currentSection(){
    const available=areaSections();
    const found=available.find(s=>s.id===selectedSection)||available[0];
    if(found)selectedSection=found.id;
    return found;
  }
  const visibleKeys=()=>adminScope?[adminScope]:(currentSection()?.keys||[]).filter(key=>scopeKeys().includes(key));
  function renderAreaPicker(){
    const central=adminScope===null;
    const tabs=el("resource-area-tabs"),picker=el("resource-section-picker"),workspace=el("resource-management-workspace");
    tabs.hidden=!central;el("resource-management-sidebar").hidden=!central;
    workspace.classList.toggle("resource-management-dedicated",!central);
    el("resource-section-context").hidden=!central;
    if(!central){el("resource-admin-form").hidden=false;el("resource-admin-list").hidden=false;el("resource-saved-heading").hidden=false;el("resource-builtin-settings").replaceChildren();el("resource-starter-button").hidden=true;return;}
    const change=(area,section)=>{
      if(busy||dirty()&&!window.confirm("Discard unsaved resource changes?"))return;
      selectedArea=area;selectedSection=section;
      configureScope(null);form();renderAdmin();renderSections();
    };
    tabs.replaceChildren(...areaCatalog.map(area=>{
      const b=button(area.title,()=>change(area.id,area.id==="advancement"?"playbook":area.sections[0].id),"resource-area-tab");
      b.dataset.resourceArea=area.id;b.setAttribute("aria-pressed",String(area.id===selectedArea));return b;
    }));
    const current=currentSection();
    picker.replaceChildren(...areaSections().map(section=>{
      const b=button(section.title,()=>change(selectedArea,section.id),"resource-section-choice");
      b.dataset.resourceSection=section.id;b.setAttribute("aria-pressed",String(section.id===current?.id));
      if(section.id==="rank"||section.id==="merit-badges")b.append(node("span","resource-section-flag","Fixed"));
      else if(section.config?.hidden)b.append(node("span","resource-section-flag","Hidden"));
      return b;
    }));
    el("resource-section-display-title").textContent=current?.title||"Sections";
    el("resource-section-description").textContent=current?.note||"Existing built-in tools are preserved. Add saved content where supported.";
    renderBuiltinSettings(current);
    el("resource-starter-button").hidden=!builtinConfig?.can_initialize;
    const builtins=el("resource-section-builtins");
    builtins.replaceChildren(...(current?.builtins||[]).map(title=>{
      const card=node("div","resource-existing-card");card.append(node("strong","",title),node("small","","Existing tool or resource"));return card;
    }));
    builtins.hidden=!builtins.children.length;
    el("resource-packing-open").hidden=true;
    const editable=visibleKeys().length>0;
    el("resource-admin-form").hidden=!editable;
    el("resource-admin-list").hidden=!editable;
    el("resource-saved-heading").hidden=!editable;
    el("resource-section-manager").hidden=!supportsCustomSections(selectedArea);
    el("resource-section-area").value=supportsCustomSections(selectedArea)?selectedArea:"advancement";
    el("resource-section-availability").hidden=supportsCustomSections(selectedArea);
    el("resource-section-availability").textContent="Custom sections in this area require the resource foundation migration. Existing resources remain available.";
    const keys=visibleKeys();
    for(const option of el("resource-category").options){option.hidden=!keys.includes(option.value);option.disabled=option.hidden;}
    if(!keys.includes(el("resource-category").value))el("resource-category").value=keys[0]||"";
    el("resource-category-field").hidden=keys.length<2;
    el("resource-filter-field").hidden=true;
  }
  function renderBuiltinSettings(section){
    const box=el("resource-builtin-settings");box.replaceChildren();
    const config=section?.config;
    if(!config||config.mode==="fixed")return;
    const editor=node("div","resource-builtin-editor");editor.hidden=true;
    const toggle=button("Configure Section",()=>{
      if(busy||!loaded||dirty())return;
      editor.hidden=!editor.hidden;toggle.setAttribute("aria-expanded",String(!editor.hidden));
    });
    toggle.setAttribute("aria-expanded","false");
    box.append(toggle,node("p","small",config.mode==="rename"?"Playbook is required and can be renamed.":("Visibility: "+audienceLabel(config))),editor);
    const label=node("label","meal-field","Section title"),title=node("input");
    title.maxLength=80;title.value=config.title;title.dataset.builtinTitle="true";label.append(title);editor.append(label);
    let audience=null;
    if(config.mode==="configurable"){
      audience=makeAudienceEditor(null,"Section visibility");audience.set(config);audience.field.hidden=false;editor.append(audience.field);
      editor.append(node("p","small","This controls saved resources and the section's landing-page display. Existing functional tools retain their independent permissions."));
    }
    const actions=node("div","resource-row-actions");
    const cancel=button("Cancel",()=>{title.value=config.title;if(audience)audience.set(config);editor.hidden=true;toggle.setAttribute("aria-expanded","false");});
    const save=button("Save Section Settings",()=>void saveBuiltinSettings(config,title.value.trim(),audience?audience.value():{visible_roles:["everyone"],hidden:false}));
    actions.append(cancel,save);editor.append(actions);
  }
  async function saveBuiltinSettings(config,title,value){
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq;
    if(!u||!loaded||busy||dirty()||adminScope!==null||builtinFor(builtinConfig,config.key)?.version!==config.version||config.mode==="fixed")return;
    if(!title||title.length>80||!validAudience(value.visible_roles)){message("resource-admin-status","Enter a section title and at least one visibility role.",true);return;}
    if(title===config.title&&audienceEqual(config,value))return;
    if(!audienceEqual(config,value)&&!window.confirm("Change this section's visibility and its saved resources?"))return;
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    busy=true;sync();message("resource-admin-status","Saving section settings…");
    try{
      const {data,error}=await client.rpc("save_toolbox_resource_builtin_section",{p_unit_id:u,p_section_key:config.key,p_expected_version:config.version,p_title:title,p_visible_roles:value.visible_roles,p_hidden:value.hidden});
      if(!valid())return;
      if(error||data?.key!==config.key||data.version!==config.version+1||data.title!==title||!audienceEqual(data,value))throw error||Error();
      builtinConfig={...builtinConfig,sections:builtinConfig.sections.map(s=>s.key===config.key?data:s)};
      configureScope(null);form();renderAdmin();renderSections();message("resource-admin-status","Section settings saved.");
    }catch{if(valid())message("resource-admin-status","Unable to save section settings. Check the title, visibility and current version.",true);}
    finally{if(valid()){busy=false;sync();}}
  }
  async function initializeStarters(){
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq;
    if(!u||!loaded||busy||dirty()||adminScope!==null||!builtinConfig?.can_initialize||!window.confirm("Add editable generic starter resources to this unit? Existing resources will not be overwritten."))return;
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    busy=true;sync();message("resource-admin-status","Adding starter resources…");
    try{
      const {data,error}=await client.rpc("initialize_toolbox_resource_starters",{p_unit_id:u});
      if(!valid())return;
      if(error||!Number.isInteger(data)||data<0)throw error||Error();
      busy=false;await openAdmin(null,true);
      if(u===getAdminUnit()&&g===getGeneration()&&adminVisible())message("resource-admin-status","Starter resources added: "+data+".");
    }catch{if(valid())message("resource-admin-status","Unable to add starter resources. Refresh and check available space and access.",true);}
    finally{if(valid()){busy=false;sync();}}
  }
  el("resource-starter-button").addEventListener("click",()=>void initializeStarters());
  async function readSections(unit,admin=false){
    const query=columns=>client.from("toolbox_resource_sections").select(columns).eq("unit_id",unit).order("area").order("sort_order").order("id").limit(30);
    let hasAudience=admin;
    let result=await query("id,area,title,sort_order,version"+(admin?",visible_roles,hidden":""));
    if(admin&&missingColumn(result.error)){
      hasAudience=false;result=await query("id,area,title,sort_order,version");
    }
    // Old databases retain existing supported controls.
    if(missingColumn(result.error)){
      hasAudience=false;
      result=await client.from("toolbox_resource_sections").select("id,area,title").eq("unit_id",unit).order("area").order("title").order("id").limit(30);
    }
    if(result.error||!Array.isArray(result.data))throw result.error||Error();
    const sorted=sortSections(result.data);
    return admin?{rows:sorted,audience:hasAudience&&sorted.every(audienceRow)}:sorted;
  }
  const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
  const button=(text,fn,cls="secondary")=>{const b=node("button",cls,text);b.type="button";b.addEventListener("click",fn);return b};
  const makeAudienceEditor=(id,legend,onChange)=>window.createBasecampResourceAudienceEditor(document,id,legend,onChange);
  const cardAudience=makeAudienceEditor("resource-card-audience","Resource visibility",()=>sync());
  const sectionAudience=makeAudienceEditor("resource-new-section-audience","Section visibility");
  el("resource-admin-form").insertBefore(cardAudience.field,el("resource-admin-form").querySelector(".resource-form-actions"));
  el("resource-section-form").insertBefore(sectionAudience.field,el("resource-section-form").querySelector(".resource-form-actions"));
  function safeUrl(value){
  if(typeof value!=="string"||!value||value.length>2048||/[\s\u0000-\u001f\u007f\\]/.test(value))return null;
  try{const u=new URL(value);return /^https:\/\//.test(value)&&u.protocol==="https:"&&u.hostname&&!u.username&&!u.password?u.href:null}catch{return null}
}
  function campingSheetLinks(value){
  if(typeof value!=="string"||value.length>2048||/[\s\u0000-\u001f\u007f\\]/.test(value))return null;
  const m=value.match(/^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,200})(?:\/(?:edit|view|preview|htmlview))?\/?(?:\?([^#]*))?(?:#(.*))?$/);
  if(!m)return null;
  let gid=null,key=null;
  try{
    for(const part of (m[2]||"").split("&")){
      const i=part.indexOf("="),name=decodeURIComponent(i<0?part:part.slice(0,i));
      if(name!=="gid"&&name!=="resourcekey")continue;
      const v=decodeURIComponent(i<0?"":part.slice(i+1));
      if(name==="gid"){if(gid!==null||!/^\d{1,10}$/.test(v)||Number(v)>2147483647)return null;gid=v;}
      else{if(key!==null||!/^[A-Za-z0-9_-]{1,200}$/.test(v))return null;key=v;}
    }
    const fragment=(m[3]||"").match(/(?:^|&)gid=([^&]*)/);
    if(fragment){
      const v=decodeURIComponent(fragment[1]);
      if(!/^\d{1,10}$/.test(v)||Number(v)>2147483647||gid!==null&&gid!==v)return null;
      gid=v;
    }
  }catch{return null}
  const base="https://docs.google.com/spreadsheets/d/"+m[1];
  const query=[gid!==null?"gid="+gid:"",key?"resourcekey="+key:""].filter(Boolean).join("&");
  return {preview:base+"/preview"+(query?"?"+query:"")+(gid!==null?"#gid="+gid:""),original:value,print:base+"/export?format=pdf"+(query?"&"+query:"")};
}
  function handbookDocLinks(value){
    const safe=safeUrl(value);if(!safe)return null;
    const url=new URL(safe);
    if(url.origin!=="https://docs.google.com")return null;
    const match=url.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,200})(?:\/(?:edit|view|preview))?\/?$/);
    if(!match)return null;
    const keys=url.searchParams.getAll("resourcekey"),tabs=url.searchParams.getAll("tab");
    if(keys.length>1||tabs.length>1||keys.some(v=>!/^[A-Za-z0-9_-]{1,200}$/.test(v))||tabs.some(v=>!/^t\.[A-Za-z0-9_-]{1,100}$/.test(v)))return null;
    const query=new URLSearchParams();if(keys.length)query.set("resourcekey",keys[0]);if(tabs.length)query.set("tab",tabs[0]);
    const base="https://docs.google.com/document/d/"+match[1],suffix=query.toString()?"?"+query.toString():"";
    const printQuery=new URLSearchParams(query);printQuery.set("format","pdf");
    return {preview:base+"/preview"+suffix,original:base+"/edit"+suffix,print:base+"/export?"+printQuery.toString()};
  }
  const googleFileLinks=value=>window.BasecampGoogleDestinationLinks?.fileUrlLinks(value)||handbookDocLinks(value)&&{...handbookDocLinks(value),type:"document",label:"Google Docs"}||null;
  const resourceEditorType=row=>row?.card_type==="link"&&googleFileLinks(row.url)?"google-doc":row?.card_type||"auto";
  let active=null,rows=[],editing=null,loaded=false,busy=false,readSeq=0,adminSeq=0,baseline=null;
  let campingSheets=[],selectedSheet=null,playbookSeq=0,additionalSeq=0;
  const additionalAreas=new Map([["new-scouts-parents","welcome-panel"],["packing-lists","packing-panel"],["plc-leadership","leadership-center"]]);
  function closePlaybook(){
    playbookSeq++;
    const nav=el("advancement-playbook-links");
    if(nav){nav.setAttribute("aria-label","Playbook");if(nav.previousElementSibling?.matches("h3"))nav.previousElementSibling.textContent="Playbook";
      for(const item of nav.querySelectorAll("[data-resource-legacy-only]"))item.removeAttribute("data-resource-suppressed");}
    if(nav)for(const item of nav.querySelectorAll("[data-saved-playbook-resource]"))item.remove();
    for(const item of el("advancement-navigation").querySelectorAll("[data-custom-advancement-section]"))item.remove();
  }
  function writtenBody(body){
    const root=node("div","resource-text resource-written");
    for(const line of String(body||"").split("\n")){
      const heading=line.match(/^(#{1,3})\s+(.+)$/),bullet=line.match(/^[-*]\s+(.+)$/);
      const text=heading?heading[2]:bullet?bullet[1]:line;
      const p=node(heading?"h4":"p");
      if(bullet)p.append(document.createTextNode("• "));
      for(const [index,part] of text.split(/\*\*(.+?)\*\*/g).entries())p.append(index%2?node("strong","",part):document.createTextNode(part));
      root.append(p);
    }
    return root;
  }
  function structuredDocumentOpen(row){
    const open=button("Open document",()=>{
      const source=open.closest("#resource-center-panel,#leadership-center,#packing-center,#advancement-panel,#welcome-panel,[data-resource-viewer-source]")||open.closest("section");
      if(!source||!window.BasecampStructuredDocumentViewer?.open)return;
      window.BasecampStructuredDocumentViewer.open({source,title:row.title,text:row.body,backLabel:"Back to resources"});
    });
    open.classList.add("structured-document-open");open.setAttribute("aria-label","Open "+row.title+" in document reader");return open;
  }
  function printChecklist(row){
    document.getElementById("resource-checklist-print")?.remove();
    const sheet=node("section");sheet.id="resource-checklist-print";sheet.append(node("h1","",row.title));
    if(row.description)sheet.append(node("p","",row.description));
    for(const item of row.checklist_items)sheet.append(node("p","","□  "+item.label));
    document.body.append(sheet);document.body.classList.add("resource-checklist-print-mode");
    const cleanup=()=>{sheet.remove();document.body.classList.remove("resource-checklist-print-mode");};
    window.addEventListener("afterprint",cleanup,{once:true});
    try{window.print();}catch{cleanup();}
  }
  function checklistCard(row){
    const root=node("div","resource-native-checklist");
    root.dataset.nativeChecklist=row.id;
    const u=getUnit(),g=getGeneration(),items=row.checklist_items;
    const status=node("p","small","Loading your checklist…"),list=node("div","resource-checklist-items"),actions=node("div","resource-row-actions");
    status.setAttribute("role","status");
    const inputs=new Map();let checked=new Set(),ready=false,working=false;
    for(const item of items){
      const label=node("label","resource-check-item"),input=node("input");input.type="checkbox";input.disabled=true;
      input.dataset.checklistItem=item.id;label.append(input,node("span","",item.label));inputs.set(item.id,input);list.append(label);
      input.addEventListener("change",()=>void change(item.id,input.checked));
    }
    const reset=button("Reset Checklist",()=>{if(window.confirm("Clear your checkmarks on this list?"))void change(null,false);});
    const print=button("Print List",()=>printChecklist(row));
    actions.append(reset,print);root.append(status,list,actions);reset.disabled=true;
    const valid=()=>root.isConnected&&u===getUnit()&&g===getGeneration();
    const update=data=>{
      if(!Array.isArray(data)||data.some(id=>!inputs.has(id))||new Set(data).size!==data.length)throw Error("Invalid progress");
      checked=new Set(data);
    };
    const paint=()=>{
      for(const [id,input] of inputs){input.checked=checked.has(id);input.disabled=!ready||working;input.parentElement.classList.toggle("is-checked",input.checked);}
      reset.disabled=!ready||working||checked.size===0;
      if(ready&&!working)status.textContent=checked.size+" of "+items.length+" packed";
    };
    async function change(id,value){
      if(!valid()||!ready||working){paint();return;}
      working=true;paint();status.textContent="Saving checklist…";
      try{
        const {data,error}=await client.rpc("set_toolbox_resource_master_check",{p_unit_id:u,p_card_id:row.id,p_item_id:id,p_checked:value});
        if(!valid())return;
        if(error)throw error;update(data);
      }catch{if(valid()){ready=false;status.textContent="Could not save checklist progress. Reopen this area to reload.";}}
      finally{if(valid()){working=false;paint();}}
    }
    queueMicrotask(async()=>{
      if(!valid())return;
      try{
        const {data,error}=await client.rpc("get_toolbox_resource_master_checks",{p_unit_id:u,p_card_id:row.id});
        if(!valid())return;
        if(error)throw error;update(data);ready=true;
      }catch{if(valid())status.textContent="Personal progress is unavailable. You can still print this list.";}
      finally{if(valid())paint();}
    });
    return root;
  }
  const nativeChecklist=row=>row.card_type==="checklist"&&validItems(row.checklist_items)&&row.checklist_items.length>0;
  function resourceGlyph(row){
    const paths={link:"M9 15l6-6 M7 17l-2-2a4 4 0 0 1 0-6l4-4a4 4 0 0 1 6 0 M17 7l2 2a4 4 0 0 1 0 6l-4 4a4 4 0 0 1-6 0",book:"M4 5h6l2 2 2-2h6v14h-6l-2 2-2-2H4z M12 7v14",document:"M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6",video:"M4 5h16v14H4z M10 9l5 3-5 3z",checklist:"M5 6l2 2 3-4 M5 13l2 2 3-4 M5 20l2 2 3-4 M13 6h7 M13 13h7 M13 20h7",info:"M12 3a9 9 0 1 0 .01 0 M12 11v6 M12 7v1",pack:"M8 6V4h8v2 M6 6h12l2 4v11H4V10z M8 13h8v5H8z"};
    const d=paths[row.card_icon];if(!d)return null;
    const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.classList.add("resource-card-icon");
    p.setAttribute("d",d);p.setAttribute("fill","none");p.setAttribute("stroke","currentColor");p.setAttribute("stroke-width","1.7");p.setAttribute("stroke-linecap","round");p.setAttribute("stroke-linejoin","round");svg.append(p);return svg;
  }
  function addResourceGlyph(target,row){const glyph=resourceGlyph(row);if(glyph)target.prepend(glyph);}
  function navResource(row){
    if(isDocumentSource(row)){const details=node("details","resource-library-item");details.append(node("summary","",row.title),documentSourceCard(row));return details;}
    if(nativeChecklist(row)){const details=node("details","resource-library-item");details.append(node("summary","",row.title));addResourceGlyph(details.firstElementChild,row);if(row.description)details.append(node("p","small",row.description));details.append(checklistCard(row));return details;}
    if(row.card_type==="written"){const details=node("details","resource-library-item");details.append(node("summary","",row.title));addResourceGlyph(details.firstElementChild,row);if(row.description)details.append(node("p","small",row.description));details.append(writtenBody(row.body),structuredDocumentOpen(row));return details;}
    const url=safeUrl(row.url);
    if(url){const link=node("a","resource-external-link");link.href=url;link.target="_blank";link.rel="noopener noreferrer";link.append(node("span","",row.title));addResourceGlyph(link,row);link.setAttribute("aria-label",row.title+" (opens in a new tab)");if(row.description||row.body)link.title=row.description||row.body;return link;}
    if(row.body){const details=node("details","resource-library-item");details.append(node("summary","",row.title),node("p","resource-text",row.body));return details;}
    return null;
  }
  async function openPlaybook(){
    closePlaybook();
    const nav=el("advancement-playbook-links"),u=getUnit(),g=getGeneration(),seq=playbookSeq;
    if(!nav||!u)return;
    const valid=()=>seq===playbookSeq&&u===getUnit()&&g===getGeneration()&&!el("advancement-navigation").hidden;
    const append=item=>{item.dataset.savedPlaybookResource="true";nav.append(item);};
    for(const item of nav.querySelectorAll("[data-resource-legacy-only]"))item.toggleAttribute("data-resource-suppressed",getLegacyUnit()===false);
    try{
      const config=await readBuiltinConfig(u);
      if(!valid())return;
      const playbook=builtinFor(config,"playbook");
      if(playbook?.title){nav.setAttribute("aria-label",playbook.title);if(nav.previousElementSibling?.matches("h3"))nav.previousElementSibling.textContent=playbook.title;}
      for(const item of nav.querySelectorAll("[data-resource-legacy-only]"))item.toggleAttribute("data-resource-suppressed",config?.legacy_unit===false||getLegacyUnit()===false);
      const {data,error}=await readResourceRows(columns=>client.from("toolbox_resources").select(columns).eq("unit_id",u).eq("category","advancement-resources"),"id,title,url,body");
      if(!valid())return;
      if(error||!Array.isArray(data))throw Error();
      for(const row of data){const item=navResource(row);if(item)append(item);}
      const custom=await readSections(u).catch(()=>null);
      if(!custom||!valid())return;
      const placements=custom.filter(row=>row.area==="advancement");
      if(!placements.length)return;
      const result=await readResourceRows(columns=>client.from("toolbox_resources").select(columns).eq("unit_id",u).in("category",placements.map(sectionKey)),"id,category,title,url,body");
      if(!valid())return;
      if(result.error||!Array.isArray(result.data))throw Error();
      for(const section of placements){
        const key=sectionKey(section),aside=el("advancement-navigation");
        const divider=node("hr","advancement-nav-divider"),heading=node("h3","eyebrow advancement-section-heading",section.title),group=node("nav");
        for(const item of [divider,heading,group])item.dataset.customAdvancementSection=key;
        group.dataset.legacySectionId=section.id;
        group.setAttribute("aria-label",section.title);
        for(const row of result.data.filter(row=>row.category===key)){const item=navResource(row);if(item)group.append(item);}
        if(!group.children.length)group.append(node("p","small","No resources have been added to this section yet."));
        aside.append(divider,heading,group);
      }
    }catch{if(valid())append(node("p","small","Saved Playbook resources could not be loaded. Reopen My Advancement to retry."));}
  }
  function resetBuiltinDisplay(panel){
    if(!panel)return;
    for(const group of panel.querySelectorAll("[data-resource-suppressed]"))group.removeAttribute("data-resource-suppressed");
    for(const heading of panel.querySelectorAll("[data-resource-original-title]")){
      if(heading.matches("button")){
        const textNode=[...heading.childNodes].find(n=>n.nodeType===3);
        if(textNode)textNode.nodeValue=heading.dataset.resourceOriginalTitle;
      }else heading.textContent=heading.dataset.resourceOriginalTitle;
      delete heading.dataset.resourceOriginalTitle;
    }
  }
  function applyBuiltinDisplay(panel,config){
    if(!panel)return;
    for(const group of panel.querySelectorAll("[data-resource-builtin-section]")){
      const entry=builtinFor(config,group.dataset.resourceBuiltinSection);
      group.toggleAttribute("data-resource-suppressed",entry?.allowed===false);
      const heading=group.querySelector(".troop-desk-group-title");
      if(heading&&entry?.title){heading.dataset.resourceOriginalTitle??=heading.textContent;heading.textContent=entry.title;}
    }
    for(const item of panel.querySelectorAll("[data-resource-legacy-only]"))item.toggleAttribute("data-resource-suppressed",item.hasAttribute("data-resource-suppressed")||config?.legacy_unit===false||getLegacyUnit()===false);
  }
  function closeDesk(){
    deskSeq++;
    const panel=el("resource-center-panel");resetBuiltinDisplay(panel);
    for(const item of panel.querySelectorAll("[data-saved-desk-resource]"))item.remove();
  }
  function deskResource(row){
    const checklist=nativeChecklist(row),source=isDocumentSource(row),url=checklist||source?null:safeUrl(row.url),card=node(url?"a":"article","resource-center-card");
    if(url){card.href=url;card.target="_blank";card.rel="noopener noreferrer";}
    card.append(node("span","resource-center-name",row.title));addResourceGlyph(card.firstElementChild,row);
    if(row.description)card.append(node("span","resource-center-description",row.description));
    if(source){card.classList.add("resource-checklist-card");card.append(documentSourceCard(row));}
    else if(checklist){card.classList.add("resource-checklist-card");const checklist=checklistCard(row);card.append(checklist);window.BasecampDocumentFullscreen?.attach(card,checklist,checklist.querySelector(".resource-row-actions"));}
    else if(row.card_type==="written")card.append(writtenBody(row.body),structuredDocumentOpen(row));
    else if(row.body)card.append(node("span","resource-center-description",row.body));
    if(url)card.append(node("span","resource-center-action",row.card_type==="video"?"Watch video ↗":"Open resource ↗"));
    card.dataset.savedDeskResource="true";return card;
  }
  async function openConfiguredResource(target,container,structured=false){
    container.dataset.resourceViewerSource="";
    const ticket=container.dataset.resourceRequest=crypto.randomUUID();
    const unit=getUnit(),generation=getGeneration();
    if(!unit||!uuidPattern.test(target))return;
    container.replaceChildren(node("p","small","Loading resource…"));
    try{
      const result=await readResourceRows(columns=>client.from("toolbox_resources").select(columns).eq("unit_id",unit).eq("id",target),"id,category,title,url,body");
      if(unit!==getUnit()||generation!==getGeneration()||!container.isConnected||container.dataset.resourceRequest!==ticket)return;
      if(result.error||result.data.length!==1)throw Error();
      const row=result.data[0];
      container.replaceChildren(deskResource(row));
      if(structured&&row.body?.trim()&&!row.url&&(!row.card_type||row.card_type==="written")&&container.closest("dialog")?.open){
        window.BasecampStructuredDocumentViewer?.open({source:container,title:row.title,text:row.body,backLabel:"Back to resource"});
      }
    }catch{
      if(unit===getUnit()&&generation===getGeneration()&&container.isConnected)container.replaceChildren(node("p","small","This resource is unavailable."));
    }
  }
  async function openDesk(){
    closeDesk();
    const u=getUnit(),g=getGeneration(),seq=deskSeq,panel=el("resource-center-panel");
    if(!u)return;
    const valid=()=>seq===deskSeq&&u===getUnit()&&g===getGeneration()&&!panel.hidden;
    applyBuiltinDisplay(panel,null);
    try{
      const [custom,config]=await Promise.all([readSections(u).catch(()=>null),readBuiltinConfig(u)]);
      if(!custom||!valid())return;
      applyBuiltinDisplay(panel,config);
      const placements=custom.filter(row=>row.area==="troop-desk"),keys=["troop-services","electronic-use-policy","camping-gear","eagle-source",...placements.map(sectionKey)];
      const {data,error}=await readResourceRows(columns=>client.from("toolbox_resources").select(columns).eq("unit_id",u).in("category",keys),"id,category,title,url,body");
      if(!valid())return;
      if(error||!Array.isArray(data))throw Error();
      const services=el("troop-desk-services-grid");
      for(const row of data.filter(row=>row.category==="troop-services"))services.append(deskResource(row));
      for(const row of data.filter(row=>row.category!=="troop-services"&&!row.category.startsWith("custom-")&&isDocumentSource(row))){const key=row.category==="electronic-use-policy"?"troop-information":"planning-preparation";panel.querySelector(`[data-resource-builtin-section="${key}"] .resource-center-grid`)?.append(deskResource(row));}
      for(const section of placements){
        const group=node("div","troop-desk-group"),heading=node("h3","troop-desk-group-title",section.title),grid=node("div","resource-center-grid");
        group.dataset.savedDeskResource="true";group.dataset.legacySectionId=section.id;group.setAttribute("role","group");heading.id="desk-"+section.id;group.setAttribute("aria-labelledby",heading.id);
        for(const row of data.filter(row=>row.category===sectionKey(section)))grid.append(deskResource(row));
        if(!grid.children.length)grid.append(node("p","small","No resources have been added to this section yet."));
        group.append(heading,grid);panel.append(group);
      }
    }catch{if(valid()){const status=node("p","small","Saved Troop Desk resources could not be loaded. Reopen Troop Desk to retry.");status.dataset.savedDeskResource="true";panel.append(status);}}
  }
  function closeAdditionalArea(){
    additionalSeq++;
    for(const id of [...additionalAreas.values(),"parent-handbook-panel","orientation-panel","first-campout-panel"]){
      const panel=el(id);if(panel){resetBuiltinDisplay(panel);for(const group of panel.querySelectorAll("[data-saved-area-resource]"))group.remove();}
    }
    resetBuiltinDisplay(el("new-parents-navigation"));resetBuiltinDisplay(el("packing-navigation"));
    el("packing-resource-groups")?.replaceChildren();
  }
  async function openAdditionalArea(area,parentPanel=null){
    closeAdditionalArea();
    const parentSections={"parent-handbook-panel":"handbook","orientation-panel":"orientation","first-campout-panel":"first-campout"};
    const section=area==="new-scouts-parents"?parentSections[parentPanel]:null;
    const panelId=section?parentPanel:additionalAreas.get(area),panel=panelId?el(panelId):null,u=getUnit(),g=getGeneration(),seq=additionalSeq;
    const packingDirectory=area==="packing-lists";
    const target=packingDirectory?el("packing-resource-groups"):panel;
    if(!panel||!target||!u||target.closest("[hidden]"))return;
    const valid=()=>seq===additionalSeq&&u===getUnit()&&g===getGeneration()&&!target.closest("[hidden]");
    if(packingDirectory)target.append(node("p","small","Loading packing lists…"));
    const nav=area==="new-scouts-parents"?el("new-parents-navigation"):area==="packing-lists"?el("packing-navigation"):null;
    applyBuiltinDisplay(panel,null);
    try{
      const [available,config,published]=await Promise.all([readSections(u),readBuiltinConfig(u),packingDirectory?listPublishedPacking().catch(()=>null):Promise.resolve([])]);
      if(!valid())return;
      applyBuiltinDisplay(panel,config);applyBuiltinDisplay(nav,config);
      if(area==="new-scouts-parents"&&nav){
        for(const [id,key] of [["welcome-nav","welcome"],["parent-handbook-nav","handbook"],["orientation-nav","orientation"],["first-campout-nav","first-campout"]]){
          const target=el(id),entry=builtinFor(config,key);
          if(target&&entry?.title){const textNode=[...target.childNodes].find(n=>n.nodeType===3);if(textNode){target.dataset.resourceOriginalTitle??=textNode.nodeValue;textNode.nodeValue=entry.title;}}
        }
      }
      const placements=section?[]:available.filter(s=>s.area===area);
      const builtinPlacements=config?builtinDefinitions.filter(s=>s.area===area&&(!section||s.id===section)&&builtinFor(config,s.id)?.allowed===true&&s.keys.length).map(s=>({id:s.id,title:builtinFor(config,s.id).title,keys:s.keys})):[];
      const groups=[...builtinPlacements,...placements.map(s=>({...s,keys:[sectionKey(s)]}))];
      const keys=groups.flatMap(s=>s.keys);
      const {data,error}=keys.length?await readResourceRows(columns=>client.from("toolbox_resources").select(columns).eq("unit_id",u).in("category",keys),"id,category,title,url,body"):{data:[],error:null};
      if(!valid())return;
      if(error||!Array.isArray(data))throw error||Error();
      if(packingDirectory)target.replaceChildren();
      // These are unit-owned resource groups, never new grants to protected tool routes.
      for(const section of groups){
        const group=node("div","troop-desk-group"),heading=node("h3","troop-desk-group-title",section.title),grid=node("div","resource-center-grid");
        group.dataset.savedAreaResource=section.id;
        if(uuidPattern.test(section.id))group.dataset.legacySectionId=section.id;
        group.setAttribute("role","group");heading.id="area-resource-"+section.id;group.setAttribute("aria-labelledby",heading.id);
        if(packingDirectory&&Array.isArray(published)){
          // Only builtin groups authorized by the existing section configuration
          // receive their published, unit-scoped lists. Never copy checklist data.
          for(const row of published.filter(row=>row.category===section.id)){
            const card=button("",()=>{if(valid()&&card.isConnected)openPublishedPacking(row.category,row.id);},"resource-center-card");
            card.dataset.publishedPackingList=row.id;
            const label=node("span","resource-center-name",row.title);
            card.append(icon("pack"),label);grid.append(card);
          }
        }
        for(const row of data.filter(r=>section.keys.includes(r.category)&&(r.category.startsWith("builtin-")||r.category.startsWith("custom-")||isDocumentSource(r)))){
          const card=deskResource(row);delete card.dataset.savedDeskResource;grid.append(card);
        }
        if(!grid.children.length){if(builtinDefinition(section.id))continue;grid.append(node("p","small","No resources have been added to this section yet."));}
        group.append(heading,grid);target.append(group);
      }
      if(packingDirectory&&(!config||published===null)){
        const status=node("p","small","Some published packing lists could not be loaded. Reopen Packing Lists to retry.");status.dataset.savedAreaResource="error";target.append(status);
      }
    }catch{
      if(valid()){if(packingDirectory)target.replaceChildren();const status=node("p","small","Additional resources could not be loaded. Reopen this area to retry.");status.dataset.savedAreaResource="error";target.append(status);}
    }
  }
  function clearCampingPreview(){
    el("camping-sheet-panel").hidden=true;el("camping-sheet-actions").hidden=true;
    el("camping-sheet-frame").removeAttribute("src");el("camping-sheet-frame").title="Camping Gear spreadsheet preview";
    el("camping-sheet-original").removeAttribute("href");el("camping-sheet-print").removeAttribute("href");
    el("camping-sheet-title").textContent="";el("camping-sheet-description").textContent="";el("camping-sheet-description").hidden=true;
    el("camping-sheet-picker").replaceChildren();el("camping-sheet-choice").hidden=true;
    campingSheets=[];selectedSheet=null;
  }
  function closeReader(){
    readSeq++;active=null;clearCampingPreview();
    el("resource-library-list").replaceChildren();el("resource-library-refresh").disabled=false;
    message("resource-library-status","");
  }
  function showCampingSheet(id){
    const entry=campingSheets.find(d=>d.row.id===id);
    if(!entry||!["camping-gear","new-scouts-parents"].includes(active)||!getUnit()||el("resource-library-panel").hidden)return;
    selectedSheet=entry.row.id;el("camping-sheet-picker").value=selectedSheet;
    el("camping-sheet-title").textContent=entry.row.title;
    const handbook=active==="new-scouts-parents";
    el("camping-sheet-frame").title=entry.row.title+(handbook?" — read-only document preview":" — read-only spreadsheet preview");
    el("camping-sheet-choice-label").textContent=handbook?"Document":"Workbook";
    el("camping-sheet-print").setAttribute("aria-label",handbook?"Open printable document PDF":"Open printable spreadsheet PDF");
    el("camping-sheet-note").textContent=handbook?"Use Open Original if the preview requires Google sign-in. The document’s original sharing permissions apply.":"Use the workbook tabs to browse gear categories, or Open Original for the full Google Sheets view. Original sharing permissions apply.";
    el("camping-sheet-frame").src=entry.links.preview;
    el("camping-sheet-original").href=entry.links.original;el("camping-sheet-print").href=entry.links.print;
    el("camping-sheet-description").textContent=entry.row.body||"";
    el("camping-sheet-description").hidden=!entry.row.body;
    el("camping-sheet-panel").hidden=false;el("camping-sheet-actions").hidden=false;
  }
  function renderCampingGear(data,preferred){
    campingSheets=data.flatMap(row=>{const links=active==="new-scouts-parents"?handbookDocLinks(row.url):campingSheetLinks(row.url);return links?[{row,links}]:[]});
    if(!campingSheets.length){renderLibrary(data);return;}
    const ids=new Set(campingSheets.map(d=>d.row.id)),other=data.filter(row=>!ids.has(row.id));
    el("camping-sheet-picker").replaceChildren(...campingSheets.map(d=>new Option(d.row.title,d.row.id)));
    el("camping-sheet-choice").hidden=campingSheets.length<2;
    showCampingSheet(campingSheets.some(d=>d.row.id===preferred)?preferred:campingSheets[0].row.id);
    if(other.length)renderLibrary(other);
  }
  el("camping-sheet-picker").addEventListener("change",()=>showCampingSheet(el("camping-sheet-picker").value));
  const typeField=el("resource-card-type"),descField=el("resource-card-description"),iconField=el("resource-card-icon"),checklistEditor=el("resource-checklist-editor"),checklistRows=el("resource-checklist-rows");
  let draftItems=[];
  // Document source rollout: existing links remain supported. Never offer an
  // upload or automatic listing as functional before its authorization and
  // storage/provider capability is deployed.
  let sourceCapabilities={native_upload:false,connected_folder:false};
  const sourceTypes=new Map([["native-upload","native_upload"],["connected-folder","connected_folder"]]);
  typeField.replaceChildren(...[...cardTypes].map(([key,label])=>new Option(label,key)));
  function refreshSourceOptions(){
    for(const option of typeField.options){
      const capability=sourceTypes.get(option.value);
      if(!capability)continue;
      option.disabled=!sourceCapabilities[capability];
      option.textContent=cardTypes.get(option.value)+(option.disabled?" — not enabled yet":"");
    }
  }
  refreshSourceOptions();
  async function loadSourceCapabilities(unit){
    const unavailable={native_upload:false,connected_folder:false};
    // The Edge Function is the explicit deployment gate for both options.
    // Old schemas, missing functions and disconnected providers fail closed.
    try{
      const {data,error}=await client.functions.invoke("resource-document-sources",{body:{action:"capabilities",unit_id:unit}});
      if(error||!data)return unavailable;
      return {native_upload:data.native_upload===true,connected_folder:data.connected_folder===true};
    }catch{return unavailable;}
  }
  function isDocumentSource(row){return sourceTypes.has(row?.card_type);}
  const folderURL=value=>typeof value==="string"&&/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]{10,200}\/?(?:\?resourcekey=[A-Za-z0-9_-]{1,200})?$/.test(value);
  const fileTypes=new Map([["pdf","application/pdf"],["docx","application/vnd.openxmlformats-officedocument.wordprocessingml.document"],["xlsx","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],["pptx","application/vnd.openxmlformats-officedocument.presentationml.presentation"],["jpg","image/jpeg"],["jpeg","image/jpeg"],["png","image/png"],["txt","text/plain"]]);
  const fileType=file=>fileTypes.get(file.name.toLowerCase().split(".").pop());
  const fileSize=bytes=>bytes>=1000000?(bytes/1000000).toFixed(1)+" MB":Math.ceil(bytes/1000)+" KB";
  async function fetchResourceFiles(unit,row){
    const {data,error}=await client.from("toolbox_resource_files").select("id,file_name,mime_type,size_bytes,state,object_name,created_at").eq("unit_id",unit).eq("resource_id",row.id).order("created_at").limit(100);
    if(error||!Array.isArray(data))throw Error("File list unavailable");
    if(data.some(f=>!uuidPattern.test(f.id)||f.object_name!==unit+"/"+row.id+"/"+f.id||typeof f.file_name!=="string"||!Number.isSafeInteger(f.size_bytes)||f.size_bytes<1||f.size_bytes>5000000||!["pending","ready","deleting"].includes(f.state)))throw Error("Invalid file response");
    return data;
  }
  async function downloadResourceFile(file,valid){
    const unit=file.object_name.split("/")[0];
    const {data,error}=await client.functions.invoke("resource-document-sources",{body:{action:"download",unit_id:unit,file_id:file.id}});
    if(!valid())return;
    if(error||!(data instanceof Blob))throw Error("File unavailable");
    // Always download; never render untrusted document bytes in the app origin.
    const url=URL.createObjectURL(new Blob([data],{type:"application/octet-stream"}));
    const a=node("a");a.href=url;a.download=file.file_name;a.hidden=true;document.body.append(a);
    a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function documentSourceCard(row,admin=false){
    const root=node("div","resource-document-source");
    root.dataset.documentSource=row.id;
    const unit=admin?getAdminUnit():getUnit(),g=getGeneration();
    const valid=()=>root.isConnected&&unit===(admin?getAdminUnit():getUnit())&&g===getGeneration()&&!root.closest("[hidden]");
    const status=node("p","small"),list=node("div","resource-document-list");
    status.setAttribute("role","status");
    const refresh=button("Load files",()=>void load());root.append(refresh,status,list);
    async function load(){
      if(!valid())return;
      refresh.disabled=true;list.replaceChildren();status.textContent="Loading files…";
      try{
        if(row.card_type==="connected-folder"){
          const {data,error}=await client.functions.invoke("resource-document-sources",{body:{action:"list",unit_id:unit,resource_id:row.id}});
          if(!valid())return;
          if(error||!Array.isArray(data?.files)||data.files.length>500)throw Error("Folder unavailable");
          for(const file of data.files){
            if(typeof file.name!=="string"||!/^[A-Za-z0-9_-]{10,200}$/.test(file.id)||!safeUrl(file.url)||!new RegExp("^https://drive\\.google\\.com/open\\?id="+file.id+"(?:&resourcekey=[A-Za-z0-9_-]{1,200})?$").test(file.url))throw Error("Invalid file link");
            const link=node("a","resource-external-link",file.name);link.href=file.url;link.target="_blank";link.rel="noopener noreferrer";list.append(link);
          }
          status.textContent=data.files.length?data.files.length+" file(s). Google controls access when opened.":"No supported files in this folder.";
        }else{
          const files=await fetchResourceFiles(unit,row);
          if(!valid())return;
          for(const file of files.filter(f=>f.state==="ready")){
            const line=node("div","resource-row-actions"),download=button(file.file_name,async()=>{
              if(!valid())return;download.disabled=true;
              try{await downloadResourceFile(file,valid);}catch{if(valid())status.textContent="Unable to download file. Check access and refresh.";}finally{if(valid())download.disabled=false;}
            });
            line.append(download,node("small","",fileSize(file.size_bytes)));list.append(line);
          }
          status.textContent=list.children.length?list.children.length+" file(s)":"No uploaded files.";
        }
        refresh.textContent="Refresh files";
      }catch{if(valid()){list.replaceChildren();status.textContent=row.card_type==="connected-folder"?"Unable to list folder. Check sharing or ask your administrator.":"Unable to load files. Check access and refresh.";}}
      finally{if(valid())refresh.disabled=false;}
    }
    return root;
  }

  const uploadPanel=node("div","resource-editor"),uploadStatus=node("p","small"),uploadList=node("div","resource-document-list");
  const uploadInput=node("input");uploadInput.type="file";uploadInput.multiple=true;uploadInput.accept=".pdf,.docx,.xlsx,.pptx,.jpg,.jpeg,.png,.txt";
  uploadInput.setAttribute("aria-label","Choose resource files");uploadStatus.setAttribute("role","status");
  uploadPanel.id="resource-upload-panel";uploadPanel.hidden=true;
  const uploadButton=button("Upload selected files",()=>void uploadSelected());
  const uploadRefresh=button("Refresh uploaded files",()=>void renderSourceEditor());
  uploadPanel.append(node("h4","","Uploaded files"),node("p","small","PDF, Word, Excel, PowerPoint, JPG, PNG or text; 5 MB per file. Download only. Do not upload health forms, confidential Scout records or sensitive personal information."),uploadInput,uploadButton,uploadRefresh,uploadStatus,uploadList);
  checklistEditor.after(uploadPanel);
  let uploadSeq=0;
  function editorContext(){
    const unit=getAdminUnit(),g=getGeneration(),s=adminSeq,card=editing?.id;
    return {unit,card,valid:()=>unit===getAdminUnit()&&g===getGeneration()&&s===adminSeq&&card===editing?.id&&adminVisible()};
  }
  async function renderSourceEditor(){
    const seq=++uploadSeq;
    uploadList.replaceChildren();uploadStatus.textContent="";uploadInput.value="";
    if(editing?.card_type!=="native-upload"||!sourceCapabilities.native_upload)return;
    const row=editing,{unit,valid}=editorContext();
    try{
      const files=await fetchResourceFiles(unit,row);
      if(!valid()||seq!==uploadSeq)return;
      uploadStatus.textContent=files.length?files.length+" file record(s).":"No files uploaded yet.";
      for(const file of files){
        const line=node("div","resource-row-actions");
        line.append(node("span","",file.file_name+" · "+(file.state==="ready"?fileSize(file.size_bytes):file.state)));
        if(file.state==="ready")line.append(button("Download",async()=>{try{await downloadResourceFile(file,valid);}catch{if(valid())uploadStatus.textContent="Download failed.";} }));
        const remove=button(file.state==="ready"?"Remove":"Retry cleanup",()=>void deleteFile(file));
        line.append(remove);uploadList.append(line);
      }
    }catch{if(valid()&&seq===uploadSeq)uploadStatus.textContent="Unable to load file records.";}
    finally{if(valid()&&seq===uploadSeq)sync();}
  }
  async function uploadSelected(){
    if(busy||dirty()||!sourceCapabilities.native_upload||editing?.card_type!=="native-upload")return;
    const row=editing,{unit,valid}=editorContext(),files=[...uploadInput.files];
    if(!files.length){uploadStatus.textContent="Choose files to upload.";return;}
    if(files.length>20||files.some(f=>!fileType(f)||f.size<1||f.size>5000000||f.name.length>160||/[\u0000-\u001f\u007f/\\]/.test(f.name))){uploadStatus.textContent="Choose up to 20 supported files, each no larger than 5 MB.";return;}
    busy=true;sync();let finished=0,failed=false;
    try{
      for(const file of files){
        if(!valid())return;
        uploadStatus.textContent="Uploading "+file.name+"…";
        const metadata=new TextEncoder().encode(JSON.stringify({action:"upload",unit_id:unit,resource_id:row.id,file_name:file.name,mime_type:fileType(file)}));
        if(metadata.length>4096)throw Error("Invalid file metadata");
        const head=new Uint8Array(4);new DataView(head.buffer).setUint32(0,metadata.length);
        // Blob framing keeps filenames out of HTTP headers and avoids
        // converting the entire file to a large Base64 JSON string.
        const body=new Blob([head,metadata,file],{type:"application/octet-stream"});
        if(!valid())return;
        const done=await client.functions.invoke("resource-document-sources",{body,headers:{"Content-Type":"application/octet-stream"}});
        if(!valid())return;
        if(done.error||done.data?.uploaded!==true)throw Error("Upload verification failed");
        finished++;
      }
    }catch{failed=true;}
    finally{if(valid()){busy=false;await renderSourceEditor();if(valid())uploadStatus.textContent=finished+" file(s) uploaded."+ (failed?" An upload failed. Pending records can be cleaned up after 15 minutes; verify capacity and try again.":"");}}
  }
  async function deleteFile(file){
    if(busy||dirty()||editing?.card_type!=="native-upload"||!sourceCapabilities.native_upload||!window.confirm("Permanently remove "+file.file_name+"?"))return;
    const {unit,valid}=editorContext();
    busy=true;sync();uploadStatus.textContent="Removing file…";
    let removed=false;
    try{
      const done=await client.functions.invoke("resource-document-sources",{body:{action:"delete",unit_id:unit,file_id:file.id}});
      if(!valid())return;
      if(done.error||done.data?.removed!==true)throw Error("Removal not verified");
      removed=true;
    }catch{}
    finally{if(valid()){busy=false;await renderSourceEditor();if(valid())uploadStatus.textContent=removed?"File removed.":"Removal incomplete. Wait for pending uploads or use Retry cleanup.";}}
  }

  const urlField=el("resource-url"),sourcePreview=node("div","resource-source-preview");
  const sourceStatus=node("p","small"),sourceLink=node("a","","Test direct link (opens in a new tab)");
  sourcePreview.id="resource-source-preview";sourceStatus.id="resource-source-status";
  sourceStatus.setAttribute("aria-live","polite");sourceLink.id="resource-source-test-link";
  sourceLink.target="_blank";sourceLink.rel="noopener noreferrer";sourceLink.hidden=true;
  urlField.setAttribute("aria-describedby",sourceStatus.id);
  sourcePreview.append(sourceStatus,sourceLink);urlField.closest("label").after(sourcePreview);
  function updateSourcePreview(){
    const type=typeField.value,raw=urlField.value.trim(),url=safeUrl(raw);
    sourcePreview.hidden=urlField.closest("label").hidden;
    sourceLink.hidden=true;sourceLink.removeAttribute("href");
    if(type==="written"){sourcePreview.hidden=false;sourceStatus.textContent="Written content opens in the Basecamp document reader. Use # headings, numbered headings or Article/Section headings to create a clickable table of contents automatically.";return;}
    if(type==="native-upload"){sourcePreview.hidden=false;sourceStatus.textContent="Save the resource first, then add its private files. Maximum 5 MB per file.";return;}
    if(sourcePreview.hidden){sourceStatus.textContent="";return;}
    if(type==="connected-folder"){sourceStatus.textContent=folderURL(raw)?"Saved folder files will be listed here. Share a resource-only folder with the unit’s authorized Google connection; original file permissions apply.":"Paste a Google Drive folder URL (no Apps Script).";if(folderURL(raw)){sourceLink.href=raw;sourceLink.hidden=false;}return;}
    if(!raw){sourceStatus.textContent="Paste an HTTPS link to a file, folder or website. External access is controlled by its owner.";return;}
    if(!url){sourceStatus.textContent="Enter a valid HTTPS link without embedded credentials.";return;}
    const parsed=new URL(url);
    const folder=parsed.hostname==="drive.google.com"&&/^\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname);
    const google=googleFileLinks(raw);
    if(type==="google-doc"&&!google){sourceStatus.textContent="Paste a full Google Docs, Sheets, Slides, Forms or Drive file URL. For a folder, use a folder destination.";return;}
    sourceStatus.textContent=google?google.label+" — opens in the BASE C.A.M.P. viewer where supported. Original Google sharing permissions apply.":folder
      ?"Google Drive folder — opens the folder in Drive. This direct link does not list files inside BASE C.A.M.P."
      :"External link — the original provider controls access. Test it before saving.";
    sourceLink.href=url;sourceLink.hidden=false;
  }
  iconField.replaceChildren(...[...cardIcons].map(([key,label])=>new Option(label,key)));
  function newItemId(){
    if(crypto.randomUUID)return crypto.randomUUID();
    const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
    const h=[...bytes].map(b=>b.toString(16).padStart(2,"0")).join("");
    return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20);
  }
  function renderChecklistEditor(){
    window.renderBasecampChecklistItemEditor({container:checklistRows,items:draftItems,onChange:sync,isBusy:()=>busy});
  }
  el("resource-add-checklist-item").addEventListener("click",()=>{
    if(busy||!loaded||!resourceTypedReady||draftItems.length>=200)return;
    draftItems.push({id:newItemId(),label:""});renderChecklistEditor();sync();checklistRows.lastElementChild?.querySelector("input")?.focus();
  });
  for(const input of [typeField,descField,iconField]){input.addEventListener("input",()=>sync());input.addEventListener("change",()=>sync());}
  function typePayload(){
    const chosen=typeField.value,rawUrl=el("resource-url").value.trim(),rawBody=el("resource-body").value.trim();
    const google=googleFileLinks(rawUrl);
    const type=chosen==="auto"?(rawUrl?(google?.type==="document"?"google-doc":"link"):"written"):chosen==="google-doc"&&google&&google.type!=="document"?"link":chosen;
    // Keep server-supported card types while deriving a unified Google-file editor.
    return {card_type:type,description:descField.value.trim(),card_icon:iconField.value||null,checklist_items:type==="checklist"?draftItems.map(i=>({id:i.id,label:i.label.trim()})):[],url:["written","checklist","native-upload"].includes(type)?"":type==="google-doc"&&google?google.original:rawUrl,body:type==="checklist"?"":type==="native-upload"?(rawBody||"Uploaded documents"):rawBody};
  }
  const payload=()=>({category:el("resource-category").value,title:el("resource-title").value.trim(),url:el("resource-url").value.trim(),body:el("resource-body").value.trim(),...(resourceAudienceReady?cardAudience.value():{}),...(resourceTypedReady?typePayload():{})});
  function validCardPayload(p){
    if(!resourceTypedReady)return !!(p.url||p.body);
    if(typeField.value==="google-doc"&&!googleFileLinks(p.url))return false;
    if(!cardTypes.has(p.card_type)||p.card_type==="auto"||p.description.length>500||!validItems(p.checklist_items))return false;
    if(sourceTypes.has(p.card_type)&&!sourceCapabilities[sourceTypes.get(p.card_type)])return false;
    if(p.card_type==="native-upload")return !p.url;
    if(p.card_type==="connected-folder")return folderURL(p.url);
    if(p.card_type==="checklist")return p.checklist_items.length>0;
    if(p.card_type==="written")return !!p.body;
    if(p.card_type==="google-doc")return !!handbookDocLinks(p.url);
    return !!safeUrl(p.url);
  }
  const dirty=()=>baseline!==null&&JSON.stringify(payload())!==baseline;
  const adminVisible=()=>!el("resource-admin-panel").hidden;
  function configureScope(scope){
    const same=scope===adminScope,previous=el("resource-filter").value;
    adminScope=scope;
    const keys=scopeKeys();
    el("resource-category").replaceChildren(...keys.map(k=>new Option(placementLabel(k),k)));
    el("resource-filter").replaceChildren(new Option("All sections",""),...keys.map(k=>new Option(placementLabel(k),k)));
    el("resource-filter").value=scope||(same&&keys.includes(previous)?previous:"");
    el("resource-section-manager").hidden=scope!==null;
    el("resource-category-field").hidden=scope!==null;
    el("resource-filter-field").hidden=scope!==null;
    el("resource-admin-title").textContent=scope==="eagle-source"?"Trail to Eagle — Additional Links":scope?categories.get(scope):"Resource Management";
    el("resource-admin-intro").textContent=scope==="new-scouts-parents"?"Add the handbook title and Google Docs link. Basecamp displays the original document in a read-only preview; Google Drive sharing permissions still apply.":scope==="camping-gear"?"Add or edit the title and original Google Sheets link for the gear guide. Basecamp displays the saved workbook in a read-only preview, beginning at the linked tab. Source sharing permissions still apply; changes to the original sheet do not require a new import. Other gear links and written guidance are supported.":scope?"Manage links and written guidance for this section. Do not add personal records or private Scout information.":"Select an area and section to manage its resources. Existing Google Integrations remain available. Do not add personal records or private Scout information.";
    renderAreaPicker();
  }
  function sync(){
    for(const id of ["resource-category","resource-title","resource-url","resource-body","resource-filter"])el(id).disabled=busy||!loaded||(adminScope!==null&&["resource-category","resource-filter"].includes(id));
    if(resourceAudienceReady&&editing)el("resource-category").disabled=true;
    cardAudience.field.disabled=busy||!loaded;
    const typed=resourceTypedReady,type=typeField.value,blocked=busy||!loaded;
    el("resource-card-metadata").hidden=!typed;el("resource-card-metadata").disabled=blocked;
    checklistEditor.hidden=!typed||type!=="checklist";
    el("resource-url").closest("label").hidden=typed&&["written","checklist","native-upload"].includes(type);
    el("resource-body").closest("label").hidden=typed&&type==="checklist";
    if(el("resource-url").closest("label").hidden)el("resource-url").disabled=true;
    if(el("resource-body").closest("label").hidden)el("resource-body").disabled=true;
    updateSourcePreview();
    uploadPanel.hidden=!typed||editing?.card_type!=="native-upload"||type!=="native-upload";
    for(const c of uploadPanel.querySelectorAll("button,input"))c.disabled=blocked||dirty()||!sourceCapabilities.native_upload;
    for(const control of checklistEditor.querySelectorAll("input,button"))control.disabled=blocked||control.dataset.checklistBoundary==="true";
    el("resource-add-checklist-item").disabled=blocked||draftItems.length>=200;
    el("resource-save").disabled=busy||!loaded||!getAdminUnit()||!dirty()||!visibleKeys().includes(el("resource-category").value)||(resourceAudienceReady&&!validAudience(cardAudience.value().visible_roles))||(typed&&!validCardPayload(payload()));
    el("resource-cancel").disabled=busy;el("resource-admin-refresh").disabled=busy;
    for(const b of el("resource-admin-list").querySelectorAll("button,select"))b.disabled=busy||!loaded;
    for(const b of el("resource-area-tabs").querySelectorAll("button"))b.disabled=busy;
    for(const b of el("resource-section-picker").querySelectorAll("button"))b.disabled=busy;
    for(const b of el("resource-section-manager").querySelectorAll("button,input,select"))b.disabled=busy||!loaded||!sectionReady||dirty();
    for(const b of el("resource-builtin-settings").querySelectorAll("button,input"))b.disabled=busy||!loaded||!builtinConfig||dirty();
    el("resource-starter-button").disabled=busy||!loaded||!builtinConfig?.can_initialize||dirty();
  }
  function form(row=null,category=null){
    editing=row;
    const keys=visibleKeys(),choice=row?.category||category||el("resource-filter").value;
    el("resource-category").value=keys.includes(choice)?choice:(keys[0]||"");
    el("resource-title").value=row?.title||"";
    el("resource-url").value=row?.url||"";
    el("resource-body").value=row?.body||"";
    el("resource-form-title").textContent=row?"Edit Resource":"Add Resource";
    el("resource-cancel").hidden=!row;
    cardAudience.field.hidden=!resourceAudienceReady;cardAudience.set(row);
    typeField.value=resourceEditorType(row);descField.value=row?.description||"";iconField.value=row?.card_icon||"";
    draftItems=validItems(row?.checklist_items)?row.checklist_items.map(i=>({...i})):[];renderChecklistEditor();
    baseline=JSON.stringify(payload());sync();renderSourceEditor();
  }
  function reset(){
    sourceCapabilities={native_upload:false,connected_folder:false};refreshSourceOptions();
    closeReader();closePlaybook();closeDesk();closeAdditionalArea();adminSeq++;builtinConfig=null;sections=[];sectionReady=false;sectionAudienceReady=false;resourceAudienceReady=false;resourceTypedReady=false;sectionAudience.set(null);sectionAudience.field.hidden=true;rows=[];editing=null;loaded=false;busy=false;baseline=null;
    el("resource-library-title").textContent="Troop Desk";
    el("resource-library-list").replaceChildren();el("resource-admin-list").replaceChildren();
    selectedArea="advancement";selectedSection="playbook";configureScope(null);renderSections();el("resource-filter").value="";el("resource-library-refresh").disabled=false;
    message("resource-library-status","");message("resource-admin-status","");
    form();baseline=null;sync();
  }
  function canLeave(id,nextScope=null){
    if(!adminVisible())return true;
    if(busy){message("resource-admin-status","Wait for the resource update to finish.");return false}
    if(id==="resource-admin-panel"&&nextScope===adminScope)return true;
    if(dirty()&&!window.confirm("Discard unsaved resource changes?"))return false;
    form();return true;
  }
  function renderLibrary(data){
    const box=el("resource-library-list");box.replaceChildren();
    if(!data.length){box.append(node("p","small","No resources have been added to this section yet."));return}
    for(const row of data){
      const card=node("article","resource-library-item"),title=node("h3","",row.title);
      card.append(title);addResourceGlyph(title,row);
      if(row.description)card.append(node("p","small",row.description));
      if(isDocumentSource(row)){card.append(documentSourceCard(row));box.append(card);continue;}
      if(nativeChecklist(row)){card.append(checklistCard(row));box.append(card);continue;}
      if(row.card_type==="written"){card.append(writtenBody(row.body));box.append(card);continue;}
      const url=safeUrl(row.url);
      if(url){const link=node("a","","Open document or website");link.href=url;link.target="_blank";link.rel="noopener noreferrer";card.append(link)}
      if(row.body){
        const body=node("p","resource-text",row.body);
        if(row.body.length>800){const details=node("details");details.append(node("summary","","Read more"),body);card.append(details)}
        else card.append(body);
      }
      box.append(card);
    }
  }
  async function open(category){
    if(!categories.has(category)||!getUnit())return;
    const preferred=active===category?selectedSheet:null;
    closeReader();active=category;
    const u=getUnit(),g=getGeneration(),seq=++readSeq;
    const valid=()=>u===getUnit()&&g===getGeneration()&&seq===readSeq&&active===category&&!el("resource-library-panel").hidden;
    el("resource-library-title").textContent=categories.get(category);el("resource-library-list").replaceChildren();
    el("resource-library-refresh").disabled=true;message("resource-library-status","Loading resources…");
    try{
      const {data,error}=await readResourceRows(columns=>client.from("toolbox_resources").select(columns).eq("unit_id",u).eq("category",category),"id,title,url,body");
      if(!valid())return;
      if(error||!Array.isArray(data))throw Error();
      if(["camping-gear","new-scouts-parents"].includes(category))renderCampingGear(data,preferred);else renderLibrary(data);
      message("resource-library-status","");
    }catch{if(valid())message("resource-library-status","Resources are not available yet. Check the database setup or your access.",true)}
    finally{if(valid())el("resource-library-refresh").disabled=false}
  }
  function renderAdmin(){
    const box=el("resource-admin-list");box.replaceChildren();draggedResource=null;
    const keys=visibleKeys();
    const list=rows.filter(r=>keys.includes(r.category));
    if(!list.length)box.append(node("p","small",loaded?"No saved resources in this section.":"Resource records are not loaded."));
    for(const row of list){
      const item=node("div","resource-admin-row"),title=node("div","resource-row-title"),actions=node("div","resource-row-actions");
      title.append(node("strong","",row.title),node("small","",placementLabel(row.category)||"Unknown section"));addResourceGlyph(title.firstElementChild,row);
      if(audienceRow(row))title.append(node("small","resource-audience-summary","Visibility: "+audienceLabel(row)));
      if(typedRow(row))title.append(node("small","",row.card_type?cardTypes.get(resourceEditorType(row)):"Legacy link / text"));
      item.dataset.resourceCardId=row.id;
      const edit=button("Edit",()=>{
        if(busy||!loaded||dirty()&&!window.confirm("Discard unsaved resource changes?"))return;
        form(row);el("resource-title").focus();
      });
      const remove=button("",()=>void removeRow(row),"danger resource-trash");
      remove.append(icon("trash"));remove.title="Remove resource";remove.setAttribute("aria-label","Remove "+row.title);
      actions.append(edit);
      if(resourceTypedReady){
        const peers=rows.filter(r=>r.category===row.category),index=peers.findIndex(r=>r.id===row.id);
        if(peers.length>1){
          const handle=node("span","resource-card-drag","⠿");handle.draggable=true;handle.title="Drag to reorder in this section";handle.setAttribute("aria-hidden","true");
          handle.addEventListener("dragstart",event=>{if(busy){event.preventDefault();return;}draggedResource=row;event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",row.id);});
          handle.addEventListener("dragend",()=>{draggedResource=null;});
          item.addEventListener("dragover",event=>{if(draggedResource&&draggedResource.id!==row.id&&draggedResource.category===row.category&&!busy){event.preventDefault();event.dataTransfer.dropEffect="move";}});
          item.addEventListener("drop",event=>{const source=draggedResource;draggedResource=null;if(!source||source.id===row.id||source.category!==row.category||busy)return;event.preventDefault();void reorderCard(source,index);});
          title.prepend(handle);
        }
        if(index>0){const up=button("Up",()=>void reorderCard(row,index-1));up.setAttribute("aria-label","Move resource "+row.title+" up");actions.append(up);}
        if(index<peers.length-1){const down=button("Down",()=>void reorderCard(row,index+1));down.setAttribute("aria-label","Move resource "+row.title+" down");actions.append(down);}
      }
      item.append(title,actions);
      if(resourceAudienceReady&&adminScope===null&&scopeKeys().some(key=>key!==row.category)){
        const picker=node("div","resource-fields");
        picker.hidden=true;
        const label=node("label","meal-field","Destination section");
        const select=node("select");select.setAttribute("aria-label","Destination for "+row.title);
        select.append(...scopeKeys().filter(key=>key!==row.category).map(key=>new Option(placementLabel(key),key)));
        label.append(select);picker.append(label);
        const controls=node("div","resource-row-actions");
        controls.append(button("Move",()=>void transferRow(row,select.value,false)));if(row.card_type!=="native-upload")controls.append(button("Copy",()=>void transferRow(row,select.value,true)));
        picker.append(controls);
        const transfer=button(row.card_type==="native-upload"?"Move":"Move / Copy",()=>{
          if(busy||!loaded||dirty()&&!window.confirm("Discard unsaved resource changes?"))return;
          form();picker.hidden=!picker.hidden;transfer.setAttribute("aria-expanded",String(!picker.hidden));
          if(!picker.hidden)select.focus();
        });
        transfer.setAttribute("aria-expanded","false");
        actions.append(transfer);item.append(picker);
      }
      actions.append(remove);box.append(item);
    }
    sync();
  }
  async function reorderCard(row,target){
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq;
    if(!u||!loaded||busy||!resourceTypedReady||dirty()&&!window.confirm("Discard unsaved resource changes?"))return;
    const ordered=rows.filter(r=>r.category===row.category),from=ordered.findIndex(r=>r.id===row.id&&r.version===row.version);
    if(from<0||target<0||target>=ordered.length||target===from||!ordered.every(typedRow))return;
    const [card]=ordered.splice(from,1);ordered.splice(target,0,card);
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    form();busy=true;sync();message("resource-admin-status","Saving resource order…");
    try{
      const {data,error}=await client.rpc("reorder_toolbox_resource_cards",{p_unit_id:u,p_category:row.category,p_order:ordered.map(r=>r.id),p_versions:ordered.map(r=>r.version)});
      if(!valid())return;
      if(error||!Array.isArray(data)||data.length!==ordered.length||data.some((r,i)=>r.id!==ordered[i].id||r.category!==row.category||r.version!==ordered[i].version+1||r.sort_order!==i||!typedRow(r)))throw error||Error();
      rows=sortResources(rows.filter(r=>r.category!==row.category).concat(data));
      form();renderAdmin();message("resource-admin-status","Resource order saved.");
    }catch{if(valid())message("resource-admin-status","Unable to save resource order. Refresh before retrying.",true);}
    finally{if(valid()){busy=false;sync();}}
  }
  function renderSections(){
    const list=el("resource-section-list");list.replaceChildren();draggedSection=null;
    if(!sectionReady){list.append(node("p","small","Custom sections require the resource section database update."));return;}
    const shown=sections.filter(section=>section.area===selectedArea);
    const canOrder=shown.length>1&&shown.every(versionedSection);
    if(!shown.length)list.append(node("p","small","No custom sections yet."));
    for(const [index,section] of shown.entries()){
      const row=node("div","resource-admin-row"),title=node("div","resource-row-title"),actions=node("div","resource-row-actions");
      row.dataset.managedSection=section.id;
      row.append(title,actions);
      title.append(node("strong","",section.title),node("small","",areaLabel(section.area)));
      if(sectionAudienceReady&&audienceRow(section)){
        title.append(node("small","resource-audience-summary","Visibility: "+audienceLabel(section)));
        const editor=makeAudienceEditor(null,"Visibility for "+section.title);
        editor.set(section);
        const editVisibility=button("Visibility",()=>{
          if(busy||!loaded||dirty())return;
          editor.set(section);editor.field.hidden=!editor.field.hidden;
          editVisibility.setAttribute("aria-expanded",String(!editor.field.hidden));
        });
        editVisibility.setAttribute("aria-expanded","false");
        editVisibility.setAttribute("aria-label","Visibility for "+section.title);
        const apply=button("Save visibility",()=>{
          if(busy||!loaded||dirty())return;
          const value=editor.value();
          if(!validAudience(value.visible_roles)){message("resource-section-status","Select at least one visibility role.",true);return;}
          if(audienceEqual(section,value)){editor.field.hidden=true;editVisibility.setAttribute("aria-expanded","false");return;}
          if(window.confirm("Change visibility for "+section.title+" and its resources?"))void changeSectionAudience(section,value);
        });
        const cancel=button("Cancel",()=>{editor.set(section);editor.field.hidden=true;editVisibility.setAttribute("aria-expanded","false");});
        const controls=node("div","resource-row-actions");controls.append(cancel,apply);editor.field.append(controls);
        actions.append(editVisibility);row.append(editor.field);
      }
      if(versionedSection(section)){
        const rename=button("Rename",()=>{
          if(busy||!loaded||dirty())return;
          const value=window.prompt("Rename section",section.title);
          if(value!==null)void renameSection(section,value.trim());
        });
        rename.setAttribute("aria-label","Rename "+section.title);actions.append(rename);
      }
      if(canOrder){
        const grip=node("span","resource-section-drag-handle","\u22ee\u22ee");
        grip.draggable=true;grip.title="Drag to reorder";grip.setAttribute("aria-hidden","true");
        grip.addEventListener("dragstart",event=>{
          if(busy||!loaded||dirty()||!event.dataTransfer){event.preventDefault();return;}
          draggedSection=section.id;event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",section.id);
        });
        grip.addEventListener("dragend",()=>{draggedSection=null;});
        row.addEventListener("dragover",event=>{if(draggedSection&&draggedSection!==section.id&&!busy&&!dirty()){event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect="move";}});
        row.addEventListener("drop",event=>{
          if(!draggedSection||busy||dirty())return;
          event.preventDefault();
          const source=draggedSection;draggedSection=null;
          if(event.dataTransfer?.getData("text/plain")===source&&source!==section.id)void reorderSection(source,index);
        });
        title.prepend(grip);
        if(index>0){const up=button("Up",()=>void reorderSection(section.id,index-1));up.setAttribute("aria-label","Move "+section.title+" up");actions.append(up);}
        if(index<shown.length-1){const down=button("Down",()=>void reorderSection(section.id,index+1));down.setAttribute("aria-label","Move "+section.title+" down");actions.append(down);}
      }
      const remove=button("Remove",()=>void changeSection(section),"danger");actions.append(remove);list.append(row);
    }
  }
  async function updateSectionMetadata(name,args,apply,success){
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq;
    if(!u||!loaded||!sectionReady||busy||dirty()||adminScope!==null)return;
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    busy=true;sync();message("resource-section-status","Saving section changes…");
    try{
      const {data,error}=await client.rpc(name,{p_unit_id:u,...args});
      if(!valid())return;
      if(error)throw error;
      sections=sortSections(apply(data));
      configureScope(null);form();renderAdmin();renderSections();
      message("resource-section-status",success);
    }catch{if(valid())message("resource-section-status","Unable to save section changes. Refresh before retrying; check for duplicate names or changes by another administrator.",true);}
    finally{if(valid()){busy=false;sync();}}
  }
  async function changeSectionAudience(section,value){
    const current=sections.find(s=>s.id===section.id&&s.area===selectedArea&&s.version===section.version);
    if(!sectionAudienceReady||!current||!audienceRow(current)||!validAudience(value.visible_roles))return;
    await updateSectionMetadata("save_toolbox_resource_section_with_visibility",{
      p_section_id:current.id,p_expected_version:current.version,p_area:current.area,p_title:current.title,
      p_visible_roles:value.visible_roles,p_hidden:value.hidden
    },data=>{
      if(!data||data.id!==current.id||data.area!==current.area||data.version!==current.version+1||!versionedSection(data)||!audienceEqual(data,value))throw Error("Unexpected section visibility");
      return sections.map(s=>s.id===current.id?data:s);
    },"Section visibility saved.");
  }
  async function renameSection(section,title){
    const current=sections.find(s=>s.id===section.id&&s.area===selectedArea&&s.version===section.version);
    if(!current||!versionedSection(current)||title===current.title)return;
    if(!title||title.length>80){message("resource-section-status","Enter a section name between 1 and 80 characters.",true);return;}
    await updateSectionMetadata("rename_toolbox_resource_section",{p_section_id:current.id,p_expected_version:current.version,p_title:title},data=>{
      if(!data||data.id!==current.id||data.area!==current.area||data.version!==current.version+1||!versionedSection(data))throw Error("Unexpected section");
      return sections.map(s=>s.id===current.id?data:s);
    },"Section renamed.");
  }
  async function reorderSection(id,target){
    const area=selectedArea,ordered=sections.filter(s=>s.area===area),from=ordered.findIndex(s=>s.id===id);
    if(from<0||target<0||target>=ordered.length||from===target||!ordered.every(versionedSection))return;
    const [item]=ordered.splice(from,1);ordered.splice(target,0,item);
    await updateSectionMetadata("reorder_toolbox_resource_sections",{p_area:area,p_order:ordered.map(s=>s.id),p_versions:ordered.map(s=>s.version)},data=>{
      if(!Array.isArray(data)||data.length!==ordered.length||data.some((s,i)=>s.id!==ordered[i].id||s.area!==area||s.sort_order!==i||s.version!==ordered[i].version+1||!versionedSection(s)))throw Error("Unexpected section order");
      return sections.filter(s=>s.area!==area).concat(data);
    },"Section order saved.");
  }
  async function changeSection(section=null){
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq,area=el("resource-section-area").value,title=el("resource-section-title").value.trim();
    if(!u||!loaded||!sectionReady||busy||dirty()||adminScope!==null)return;
    if(section){
      if(rows.some(row=>row.category===sectionKey(section))){message("resource-section-status","Move or remove all resources in this section before removing it.",true);return;}
      if(!window.confirm("Remove section "+section.title+"?"))return;
    }else if(!title||title.length>80||!supportsCustomSections(area)){message("resource-section-status","Enter a section name and choose its location.",true);return;}
    const visibility=sectionAudience.value();
    if(!section&&sectionAudienceReady&&!validAudience(visibility.visible_roles)){message("resource-section-status","Select at least one visibility role.",true);return;}
    busy=true;sync();message("resource-section-status",section?"Removing section…":"Adding section…");
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    try{
      const {data,error}=section?await client.rpc("remove_toolbox_resource_section",{p_unit_id:u,p_section_id:section.id}):sectionAudienceReady?await client.rpc("save_toolbox_resource_section_with_visibility",{p_unit_id:u,p_section_id:null,p_expected_version:0,p_area:area,p_title:title,p_visible_roles:visibility.visible_roles,p_hidden:visibility.hidden}):await client.rpc("add_toolbox_resource_section",{p_unit_id:u,p_area:area,p_title:title});
      if(!valid())return;
      if(error||(section?data!==true:!data?.id))throw error||Error();
      sections=sortSections(section?sections.filter(row=>row.id!==section.id):[...sections,data]);
      if(!section){selectedArea=data.area;selectedSection=sectionKey(data);}
      configureScope(null);form();renderAdmin();renderSections();
      el("resource-section-title").value="";sectionAudience.set(null);message("resource-section-status",section?"Section removed.":"Section added.");
    }catch(err){if(valid())message("resource-section-status",err?.message?.includes("Move or remove")?"Move or remove all resources in this section first.":"Unable to update the section. Check that the name is unique and not built in.",true);}
    finally{if(valid()){busy=false;sync();}}
  }
  el("resource-section-form").addEventListener("submit",e=>{e.preventDefault();void changeSection();});
  async function openAdmin(scope=null,force=false,draft=null){
    if(!isAdminScope(scope)||busy||!getAdminUnit()||!force&&dirty())return;
    configureScope(scope);
    const u=getAdminUnit(),g=getGeneration(),seq=++adminSeq;
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    sourceCapabilities={native_upload:false,connected_folder:false};refreshSourceOptions();
    loaded=false;rows=[];builtinConfig=null;sections=[];sectionReady=false;sectionAudienceReady=false;resourceAudienceReady=false;resourceTypedReady=false;sectionAudience.set(null);sectionAudience.field.hidden=true;configureScope(scope);form();renderAdmin();renderSections();message("resource-section-status","");el("resource-admin-refresh").disabled=true;
    message("resource-admin-status","Loading resources…");
    try{
      if(scope===null){
        const [custom,config]=await Promise.all([readSections(u,true).catch(()=>null),readBuiltinConfig(u,true)]);if(!valid())return;
        builtinConfig=config;sections=custom?.rows||[];sectionReady=custom!==null;sectionAudienceReady=custom?.audience===true;
        sectionAudience.field.hidden=!sectionAudienceReady;configureScope(scope);renderSections();
      }
      const result=await readResourceRows(columns=>client.from("toolbox_resources").select(columns).eq("unit_id",u).in("category",scopeKeys()),"id,category,title,url,body,version",true);
      if(!valid())return;
      if(result.error||!Array.isArray(result.data))throw Error();
      resourceAudienceReady=result.audience===true;resourceTypedReady=result.typed===true&&resourceAudienceReady;
      const capabilities=resourceTypedReady?await loadSourceCapabilities(u):{native_upload:false,connected_folder:false};
      if(!valid())return;
      sourceCapabilities=capabilities;refreshSourceOptions();
      loaded=true;rows=result.data;form();renderAdmin();message("resource-admin-status","");
      if(scope===null&&draft?.kind==="native-upload"&&sourceCapabilities.native_upload){
        el("resource-title").value=typeof draft.title==="string"?draft.title.trim().slice(0,160):"";
        typeField.value="native-upload";sync();
        message("resource-admin-status","Choose a resource section, save the document resource, and upload its files. Return to the button when finished.");
      }
      if(scope==="new-scouts-parents"&&draft&&typeof draft.title==="string"&&draft.title.trim()&&draft.title.length<=160&&handbookDocLinks(draft.url)){
        const doc=handbookDocLinks(draft.url);
        const existing=rows.find(row=>handbookDocLinks(row.url)?.original===doc.original);
        if(existing){form(existing);message("resource-admin-status","This handbook is already saved.");}
        else{el("resource-title").value=draft.title.trim();el("resource-url").value=doc.original;sync();message("resource-admin-status","Review the handbook link and select Save Resource to publish it to Basecamp.");}
      }
    }catch{if(valid())message("resource-admin-status","Resource Management requires migration 030 and an active administrator account.",true)}
    finally{if(valid())sync()}
  }
  // The server reads source content and visibility under the unit lock. Never fall back to generic save on failure.
  async function transferRow(row,destination,copy){
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq;
    if(!u||!loaded||busy||adminScope!==null||!rows.some(r=>r.id===row.id&&r.version===row.version)||destination===row.category||!scopeKeys().includes(destination))return;
    if(dirty()&&!window.confirm("Discard unsaved resource changes?"))return;
    if(!window.confirm((copy?"Copy ":"Move ")+row.title+" to "+placementLabel(destination)+"?"))return;
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    form();busy=true;sync();message("resource-admin-status",copy?"Copying resource…":"Moving resource…");
    try{
      const {data,error}=await client.rpc("transfer_toolbox_resource",{
        p_unit_id:u,p_resource_id:row.id,p_expected_version:row.version,
        p_destination:destination,p_copy:copy
      });
      if(!valid())return;
      if(error||!data?.id||data.category!==destination||(!copy&&data.id!==row.id)||(copy&&data.id===row.id))throw error||Error();
      rows=rows.filter(r=>r.id!==data.id);rows.push(data);
      rows=sortResources(rows);
      form();renderAdmin();
      message("resource-admin-status",(copy?"Resource copied to ":"Resource moved to ")+placementLabel(destination)+".");
    }catch(err){if(valid())message("resource-admin-status",err?.message?.includes("broaden resource visibility")?"This transfer would make the resource visible to additional members. Choose a section with compatible visibility.":"Unable to "+(copy?"copy":"move")+" the resource. Refresh and verify the destination and access.",true);}
    finally{if(valid()){busy=false;sync();}}
  }
  async function removeRow(row){
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq;
    if(!u||!loaded||busy||dirty()&&!window.confirm("Discard unsaved resource changes?"))return;
    if(!window.confirm("Remove "+row.title+" from the resource library? "+(row.card_type==="native-upload"?"Remove all uploaded files first.":"The linked document itself will not be deleted.")))return;
    form();busy=true;sync();message("resource-admin-status","Removing resource…");
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    try{
      const {data,error}=await client.rpc("remove_toolbox_resource",{p_unit_id:u,p_resource_id:row.id,p_expected_version:row.version});
      if(!valid())return;
      if(error||data!==true)throw Error();
      rows=rows.filter(r=>r.id!==row.id);form();renderAdmin();message("resource-admin-status","Resource removed.");
    }catch{if(valid())message("resource-admin-status",row.card_type==="native-upload"?"Unable to remove resource. Edit it and remove all uploaded files first.":"Unable to remove the resource. Refresh before retrying.",true)}
    finally{if(valid()){busy=false;sync()}}
  }
  el("resource-library-refresh").addEventListener("click",()=>{if(active)void open(active)});
  el("resource-admin-refresh").addEventListener("click",()=>{if(!busy&&(!dirty()||window.confirm("Discard unsaved resource changes?")))void openAdmin(adminScope,true)});
  el("resource-filter").addEventListener("change",renderAdmin);
  el("resource-packing-open").addEventListener("click",()=>{if(!busy)el("google-admin-packing-nav").click();});
  el("resource-cancel").addEventListener("click",()=>{if(!busy&&(!dirty()||window.confirm("Discard unsaved resource changes?")))form()});
  for(const id of ["resource-category","resource-title","resource-url","resource-body"]){
    el(id).addEventListener("input",sync);el(id).addEventListener("change",sync);
  }
  el("resource-admin-form").addEventListener("submit",async e=>{
    e.preventDefault();
    const u=getAdminUnit(),g=getGeneration(),seq=adminSeq,p=payload();
    if(!u||!loaded||busy||!dirty()||!visibleKeys().includes(p.category))return;
    if(resourceAudienceReady&&(!validAudience(p.visible_roles)||typeof p.hidden!=="boolean")){message("resource-admin-status","Select at least one visibility role.",true);return;}
    if(resourceAudienceReady&&editing&&p.category!==editing.category){message("resource-admin-status","Use Move / Copy to change sections without broadening visibility.",true);return;}
    if(resourceAudienceReady&&editing&&!audienceEqual(editing,p)&&!window.confirm("Change visibility for "+editing.title+"?"))return;
    if(!p.title||p.title.length>160||p.body.length>30000||p.url&&!safeUrl(p.url)||!validCardPayload(p)){message("resource-admin-status","Enter a title and valid content for the selected resource type.",true);return}
    const valid=()=>u===getAdminUnit()&&g===getGeneration()&&seq===adminSeq&&adminVisible();
    busy=true;sync();message("resource-admin-status","Saving resource…");
    try{
      const args={p_unit_id:u,p_resource_id:editing?.id||null,p_expected_version:editing?.version||0,p_category:p.category,p_title:p.title,p_url:p.url||null,p_body:p.body};
      const {data,error}=resourceTypedReady?await client.rpc("save_toolbox_resource_card",{...args,p_visible_roles:p.visible_roles,p_hidden:p.hidden,p_card_type:p.card_type,p_description:p.description,p_card_icon:p.card_icon,p_checklist_items:p.checklist_items}):resourceAudienceReady?await client.rpc("save_toolbox_resource_with_visibility",{...args,p_visible_roles:p.visible_roles,p_hidden:p.hidden}):await client.rpc("save_toolbox_resource",args);
      if(!valid())return;
      if(error||!data?.id)throw error||Error();
      rows=rows.filter(r=>r.id!==data.id);rows.push(data);
      rows=sortResources(rows);
      form(isDocumentSource(data)?data:null,p.category);renderAdmin();message("resource-admin-status","Resource saved.");
    }catch(err){if(valid())message("resource-admin-status",err?.message==="Resource changed or unavailable; refresh before saving"?"This resource has changed. Copy your changes before refreshing.":"Unable to save resource. Verify the link, text and administrator access.",true)}
    finally{if(valid()){busy=false;sync()}}
  });
  async function listConfiguredPlacements(){
    const unit=getAdminUnit(),generation=getGeneration();
    if(!unit)return [];
    const [config,custom]=await Promise.all([readBuiltinConfig(unit,true),readSections(unit,true)]);
    if(unit!==getAdminUnit()||generation!==getGeneration())return [];
    if(!config||!custom)throw Error("Resource sections unavailable");
    const choices=builtinDefinitions.flatMap(def=>def.keys.map(key=>({key,area:def.area,title:areaLabel(def.area)+" — "+(builtinFor(config,def.id)?.title||def.title),hidden:builtinFor(config,def.id)?.hidden||false,visible_roles:builtinFor(config,def.id)?.visible_roles||["everyone"]})));
    return choices.concat(custom.rows.map(row=>({key:sectionKey(row),area:row.area,title:areaLabel(row.area)+" — "+row.title,hidden:row.hidden||false,visible_roles:row.visible_roles||["everyone"]})));
  }
  return {listConfiguredPlacements,openConfiguredResource,reset,canLeave,closeReader,open,openPlaybook,closePlaybook,openDesk,closeDesk,openAdditionalArea,closeAdditionalArea,openAdmin,isAdminScope,hasCategory:key=>categories.has(key)};
};
