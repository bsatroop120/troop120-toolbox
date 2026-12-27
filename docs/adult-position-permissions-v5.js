"use strict";
(function(root){
 const positions=Object.freeze([["scoutmaster","Scoutmaster"],["assistant-scoutmaster","Assistant Scoutmaster"],["chartered-organization-representative","Chartered Organization Representative"],["executive-officer","Principal / Executive Officer"],["committee-chair","Troop Committee Chair"],["committee-member","Troop Committee Member"],["new-member-coordinator","New Member Coordinator"],["unit-chaplain","Unit Chaplain"],["unit-religious-emblems-coordinator","Unit Religious Emblems Coordinator"],["unit-scouter-reserve","Unit Scouter Reserve"],["unit-college-scouter-reserve","Unit College Scouter Reserve"],["secretary","Secretary"],["treasurer","Treasurer"],["advancement","Advancement Coordinator"],["outdoor-activities","Outdoor / Activities Coordinator"],["equipment","Equipment Coordinator"],["training","Training Coordinator"],["membership","Membership Coordinator"],["fundraising","Fundraising Coordinator"],["communications","Communications / Publicity Coordinator"],["merit-badge-coordinator","Merit Badge Coordinator"],["life-to-eagle","Life to Eagle Coordinator"],["youth-protection","Safeguarding Youth / Youth Protection Coordinator"],["transportation","Transportation Coordinator"],["key-3-delegate","Key 3 Delegate"],["cor-delegate","Chartered Organization Representative Delegate"]]);
 const features=Object.freeze([["plc-minutes","PLC Minutes"],["plc-agendas","PLC Agendas"],["reports","Leadership Reports"],["committee-minutes","Committee Minutes"],["attendance","Attendance"],["quartermaster","Quartermaster"],["advancement","Advancement"],["events","Events"],["meeting-plans","Meeting Plans"],["announcements","Announcements"],["historian","Historian"]]);
 const values=["None","View","Create","Edit","Manage"],codes=new Set(positions.map(p=>p[0]));
 const documents=["plc-agendas","committee-minutes","meeting-plans"],baseFeatures=["plc-minutes",...documents],enforced=[...baseFeatures,"reports","attendance","quartermaster","announcements","events","advancement","historian"];
 const cellKey=(code,feature)=>feature==="plc-minutes"?code:feature+":"+code;
 const choices=feature=>feature==="plc-minutes"?values:feature==="advancement"?["None","View","Manage"]:["attendance","quartermaster","announcements","events","historian"].includes(feature)?["None","View","Edit","Manage"]:documents.includes(feature)||feature==="reports"?["None","View"]:[];
 const allowed=new Map(positions.flatMap(([code])=>enforced.map(feature=>[cellKey(code,feature),choices(feature)])));
 // Display the currently enforced role baseline, never turn inheritance into an override.
 const roleNames={"adult-leader":"Adult Leader","adult-admin":"Troop Admin"};
 const rank=v=>values.indexOf(v);
 const min=(a,b)=>rank(a)<=rank(b)?a:b;
 const max=levels=>levels.reduce((a,b)=>rank(a)>=rank(b)?a:b,"None");
 function normalizeBaseline(data){
  if(!data||data.enforced!==true||!Number.isSafeInteger(data.revision)||data.revision!==data.release_revision)return null;
  for(const role of Object.keys(roleNames))for(const feature of features.map(f=>f[0]).filter(f=>!["events","advancement"].includes(f))){
   const v=data.matrix?.[role]?.[feature]??(feature==="historian"?(role==="adult-admin"?"Manage":"View"):undefined),options=feature==="reports"?["None","View All"]:feature==="plc-minutes"?["None","View","Edit","Manage"]:choices(feature);
   if(!options.includes(v))return null;
  }
  return data.matrix;
 }
 function roleBase(matrix,delegation,role,feature){
  if(!Object.hasOwn(roleNames,role))return null;
  const delegated=role==="adult-admin";
  if(feature==="events"||feature==="advancement"){
   if(!delegated)return feature==="events"?"Edit":"View";
   return typeof delegation?.[feature]!=="boolean"?null:delegation[feature]?"Manage":"None";
  }
  const value=matrix?.[role]?.[feature]??(feature==="historian"?(role==="adult-admin"?"Manage":"View"):undefined);if(!value)return null;
  return value==="View All"?"View":value;
 }
 function resolvePosition(code,feature,override,base,delegation,role){
  if(base===null)return null;
  if(base==="None")return "None";
  if(feature==="plc-minutes"){
   if(!code)return "None";
   if(override!==undefined)return override;
   return code==="scoutmaster"?(rank(base)>=rank("Edit")?"Manage":"View"):["assistant-scoutmaster","treasurer"].includes(code)?"Create":"None";
  }
  let result=override===undefined?base:min(base,override);
  if(role==="adult-admin"&&["attendance","quartermaster","announcements"].includes(feature)&&rank(result)>=rank("Edit")){
   const gate=delegation?.[feature==="quartermaster"?"equipment":feature];
   if(typeof gate!=="boolean")return null;
   if(!gate)result="View";
  }
  return result;
 }
 function roleLevels(code,feature,override,matrix,delegation){
  return Object.entries(roleNames).map(([role,label])=>({role,label,level:resolvePosition(code,feature,override,roleBase(matrix,delegation,role,feature),delegation,role)}));
 }
 function levelLabel(levels){
  const distinct=[...new Set(levels.map(x=>x.level??"Unresolved"))];
  return distinct.join(" / ");
 }
 function previewLevels(member,assigned,feature,overrides,matrix,delegation){
  if(!member.linked)return "No linked account";
  if(member.roles.includes("admin"))return "Site Admin — separate authority";
  const roles=Object.keys(roleNames).filter(r=>member.roles.includes(r==="adult-leader"?"leader":"unit_admin"));
  if(!roles.length)return "None from adult roles";
  const levels=roles.flatMap(role=>(assigned.length?assigned:[null]).map(code=>resolvePosition(code,feature,code?overrides[cellKey(code,feature)]:undefined,roleBase(matrix,delegation,role,feature),delegation,role)));
  return levels.includes(null)?"Unresolved":max(levels);
 }
 function normalize(data){
  if(!data||!Number.isSafeInteger(data.revision)||data.revision<0||!data.overrides||Array.isArray(data.overrides)||typeof data.overrides!=="object"||!Array.isArray(data.enforced_features)||!baseFeatures.every(f=>data.enforced_features.includes(f))||data.enforced_features.some(f=>!enforced.includes(f))||new Set(data.enforced_features).size!==data.enforced_features.length)return null;
  if(Object.entries(data.overrides).some(([k,v])=>!allowed.get(k)?.includes(v)||!data.enforced_features.includes(k.includes(":")?k.split(":")[0]:"plc-minutes")))return null;
  return {revision:data.revision,overrides:{...data.overrides},enforced_features:[...data.enforced_features]};
 }
 const equal=(a,b)=>[...allowed.keys()].every(key=>a[key]===b[key]);
 function create({el,client,getScope}){
  const panel=el("adult-position-permissions"),head=el("adult-permission-head"),body=el("adult-permission-body"),save=el("adult-permission-save"),resetButton=el("adult-permission-reset"),cancel=el("adult-permission-cancel"),status=el("adult-permission-status"),summary=el("adult-permission-summary");
  const search=el("adult-permission-search"),featureFilter=el("adult-permission-feature"),filterStatus=el("adult-permission-filter-status"),reload=el("adult-permission-reload");
  let generation=0,scope=null,record=null,draft={},fields=[],busy=false,writing=false,needsReload=false,matrix=null,delegation=null;
  let previewSeq=0,previewMembers=[],previewAssignments=null,previewMember=null;
  const doc=panel.ownerDocument;
  const node=(tag,cls,txt)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
  const preview=node("section","adult-permission-preview"),previewHeading=node("h3","","Adult permission preview"),previewNote=node("p","small","Read-only preview of saved adult-position grants and account roles. Parent/guardian rights, verified account eligibility and individual feature restrictions remain separate; this is not a sign-in as that adult or a guarantee of record access.");
  const previewControls=node("div","adult-permission-preview-controls"),previewLoad=node("button","secondary","Load adults"),previewLabel=node("label","","Select adult"),previewSelect=node("select"),previewStatus=node("p","status small"),previewOutput=node("div","adult-permission-preview-results");
  preview.id="adult-permission-preview";previewHeading.id="adult-permission-preview-title";preview.setAttribute("aria-labelledby",previewHeading.id);previewSelect.id="adult-permission-preview-select";previewLabel.htmlFor=previewSelect.id;previewLoad.type="button";previewStatus.setAttribute("role","status");previewStatus.setAttribute("aria-live","polite");previewLabel.append(previewSelect);previewControls.append(previewLoad,previewLabel);preview.append(previewHeading,previewNote,previewControls,previewStatus,previewOutput);panel.insertBefore(preview,panel.querySelector(".lp-grid-scroll"));
  function clearPreview(){
   previewSeq++;previewMembers=[];previewMember=null;previewAssignments=null;
   previewSelect.replaceChildren(node("option","","Choose an adult"));previewSelect.firstElementChild.value="";previewSelect.disabled=true;previewOutput.replaceChildren();previewStatus.textContent="";
  }
  function renderPreview(){
   previewOutput.replaceChildren();
   if(!previewMember||!previewAssignments||!record)return;
   const assigned=previewAssignments,roleLabels={leader:"Adult Leader",unit_admin:"Troop Admin",parent:"Parent / Guardian",admin:"Site Admin",scout:"Scout"};
   previewOutput.append(node("p","small","Positions: "+(assigned.map(c=>positions.find(p=>p[0]===c)?.[1]).join(", ")||"None assigned")),
    node("p","small","Account roles: "+(previewMember.roles.map(r=>roleLabels[r]||"Other").join(", ")||"None")));
   if(previewMember.roles.includes("parent"))previewOutput.append(node("p","small","Independent parent permissions may apply to linked Scouts. The configured parent rules are shown separately below; linked-Scout eligibility and scope are not simulated."));
   const table=node("dl","adult-permission-preview-grid");
   for(const [feature,label] of features){
    let level=record.enforced_features.includes(feature)?previewLevels(previewMember,assigned,feature,record.overrides,matrix,delegation):"Not active here";
    const parent=previewMember.roles.includes("parent")?matrix?.parent?.[feature]:null;
    table.append(node("dt","",label),node("dd","",level+(parent?" · Parent rule: "+parent:"")));
   }
   previewOutput.append(table,node("p","small","PLC Minutes approval remains SPL-only. Events and Advancement retain separate staff/delegation checks. A position grant never bypasses account-level denial or record-specific restrictions."));
  }
  previewLoad.addEventListener("click",async()=>{
   if(!active()||!record||busy||needsReload)return;
   clearPreview();const ticket=previewSeq,unit=scope.unit,valid=()=>ticket===previewSeq&&active()&&!!record&&!needsReload;
   previewLoad.disabled=true;previewStatus.textContent="Loading active adults…";
   try{
    const [members,links,roles,system]=await Promise.all([
     client.from("members").select("id,display_name",{count:"exact"}).eq("unit_id",unit).eq("member_type","adult").eq("active",true).order("display_name").limit(500),
     client.from("member_accounts").select("member_id,profile_id",{count:"exact"}).eq("unit_id",unit).limit(500),
     client.from("user_roles").select("profile_id,role_code",{count:"exact"}).eq("unit_id",unit).limit(500),
     client.rpc("get_toolbox_system_member",{p_unit_id:unit})
    ]);
    if(!valid())return;
    if([members,links,roles].some(r=>r.error||!Array.isArray(r.data)||r.count!==r.data.length)||system.error)throw Error("Incomplete roster");
    const linkMap=new Map(links.data.map(r=>[r.member_id,r.profile_id])),byProfile=new Map();
    for(const r of roles.data){if(!byProfile.has(r.profile_id))byProfile.set(r.profile_id,[]);byProfile.get(r.profile_id).push(r.role_code);}
    previewMembers=members.data.filter(m=>m.id!==system.data).map(m=>({id:m.id,name:m.display_name,linked:linkMap.has(m.id),roles:byProfile.get(linkMap.get(m.id))||[]}));
    for(const m of previewMembers){const opt=node("option","",m.name);opt.value=m.id;previewSelect.append(opt);}
    previewSelect.disabled=!previewMembers.length;previewStatus.textContent=previewMembers.length?"Choose an adult to inspect saved position grants.":"No active adults available.";
   }catch{if(valid())previewStatus.textContent="Adult roster unavailable or incomplete. Reload adults to retry.";}
   finally{if(valid())previewLoad.disabled=false;}
  });
  previewSelect.addEventListener("change",async()=>{
   if(!active()||!record||busy||needsReload)return;
   const member=previewMembers.find(m=>m.id===previewSelect.value),ticket=++previewSeq,unit=scope.unit,valid=()=>ticket===previewSeq&&active()&&!!record&&!needsReload;
   previewMember=null;previewAssignments=null;previewOutput.replaceChildren();previewStatus.textContent="";
   if(!member)return;
   previewStatus.textContent="Loading saved positions…";
   try{
    const r=await client.rpc("get_toolbox_adult_positions",{p_unit_id:unit,p_member_id:member.id});
    if(!valid())return;
    const d=r.data,assigned=d&&Array.isArray(d.unit_positions)&&Array.isArray(d.committee_positions)?[...new Set([...d.unit_positions,...d.committee_positions])]:null;
    if(r.error||!assigned||assigned.some(c=>!codes.has(c)))throw Error("Invalid positions");
    previewMember=member;previewAssignments=assigned;previewStatus.textContent="Saved permissions only. Unsaved grid changes are not included.";renderPreview();
   }catch{if(valid())previewStatus.textContent="Saved positions unavailable. Select the adult again to retry.";}
  });
  function filter(){
   const query=search.value.trim().toLowerCase(),chosen=featureFilter.value;
   let count=0;
   for(const row of body.children){
    const visible=!query||row.firstElementChild.textContent.toLowerCase().includes(query);
    row.hidden=!visible;if(visible)count++;
    for(const cell of row.querySelectorAll("[data-column]"))cell.hidden=!!chosen&&cell.dataset.column!==chosen;
   }
   for(const cell of head.querySelectorAll("[data-column]"))cell.hidden=!!chosen&&cell.dataset.column!==chosen;
   filterStatus.textContent="Showing "+count+" of "+positions.length+" positions · "+(chosen?1:features.length)+" of "+features.length+" features";
  }
  for(const [feature,label] of features){const option=panel.ownerDocument.createElement("option");option.value=feature;option.textContent=label;featureFilter.append(option);}
  search.addEventListener("input",filter);featureFilter.addEventListener("change",filter);
  const active=()=>scope&&!panel.hidden&&!el("leadership-permissions-panel").hidden&&scope.unit===getScope()?.unit&&scope.actor===getScope()?.actor;
  const dirty=()=>record&&!equal(draft,record.overrides);
  function message(s,error=false){status.textContent=s;status.dataset.error=String(error);}
  function sync(){
   const enabled=!!active()&&!!record&&!busy&&!needsReload;
   reload.hidden=!needsReload;reload.disabled=busy||!active();
   save.disabled=!enabled||!dirty();cancel.disabled=!enabled||!dirty();resetButton.disabled=!enabled||Object.keys(draft).length===0;
   for(const [key,input,feature,code,caption,resetCell] of fields){
    const available=record?.enforced_features.includes(feature),custom=Object.hasOwn(draft,key);
    const defaults=available?roleLevels(code,feature,undefined,matrix,delegation):[],resolved=available?roleLevels(code,feature,custom?draft[key]:undefined,matrix,delegation):[];
    // Native select labels must distinguish inheritance from an explicit override, even when their levels match.
    input.firstElementChild.textContent=available?levelLabel(defaults)+" (Default)":record?"Not active":"Loading…";
    input.disabled=!enabled||!available;
    input.title=record&&!available?"Enable the feature in existing Leadership Permissions first":"Select a position override; account-level limits still apply.";
    input.value=custom?draft[key]:"Default";
    caption.textContent=available?(custom?"Customized":"Default")+" · "+resolved.map(r=>r.label+": "+(r.level??"Unresolved")).join(" · "):"";
    resetCell.hidden=!custom;resetCell.disabled=!enabled||!available||!custom;
   }
   previewLoad.disabled=!enabled;previewSelect.disabled=!enabled||!previewMembers.length;
   if(enabled&&previewMember&&previewAssignments)renderPreview();
   summary.textContent=busy?(writing?"Saving…":"Loading…"):needsReload?"Reload required":record?(dirty()?"Unsaved changes":"No unsaved changes"):"";
  }
  function reset(){generation++;scope=null;record=null;draft={};fields=[];busy=false;writing=false;needsReload=false;matrix=null;delegation=null;clearPreview();search.value="";featureFilter.value="";head.replaceChildren();body.replaceChildren();filterStatus.textContent="";message("");sync();}
  async function open(){
   const requested=getScope();if(!requested||panel.hidden){reset();return false;}
   if(active()){sync();return !!record&&!needsReload;}
   reset();scope={...requested};const ticket=++generation,doc=panel.ownerDocument;
   const header=doc.createElement("tr");
   for(const [feature,label] of [["","Adult position"],...features]){const cell=doc.createElement("th");cell.scope="col";cell.textContent=label;if(feature)cell.dataset.column=feature;header.append(cell);}head.append(header);
   for(const [code,label] of positions){
    const tr=doc.createElement("tr"),row=doc.createElement("th");row.scope="row";row.textContent=label;tr.append(row);
    for(const [feature,name] of features){
     const td=doc.createElement("td");td.dataset.column=feature;
     if(enforced.includes(feature)){
      const key=cellKey(code,feature),options=choices(feature);
      const input=doc.createElement("select");input.dataset.position=code;input.dataset.feature=feature;input.setAttribute("aria-label",label+" – "+name);
      for(const value of ["Default",...options]){const option=doc.createElement("option");option.value=value;option.textContent=value==="Default"?"Loading…":value;input.append(option);}
      const caption=node("small","adult-permission-cell-detail"),resetCell=node("button","secondary adult-permission-cell-reset","Reset");
      resetCell.type="button";resetCell.setAttribute("aria-label","Reset "+label+" – "+name+" to default");
      resetCell.addEventListener("click",()=>{if(!active()||busy||needsReload||!record?.enforced_features.includes(feature))return;delete draft[key];message("");sync();});
      fields.push([key,input,feature,code,caption,resetCell]);input.addEventListener("change",()=>{if(!active()||busy||needsReload||!record?.enforced_features.includes(feature)){sync();return;}if(input.value==="Default")delete draft[key];else if(options.includes(input.value))draft[key]=input.value;message("");sync();});td.append(input,caption,resetCell);
     }else{const note=doc.createElement("span");note.className="adult-permission-unavailable";note.textContent="Not configured here";note.setAttribute("aria-label",name+" — existing permissions unchanged");td.append(note);}
     tr.append(td);
    }
    body.append(tr);
   }
   filter();busy=true;sync();
   try{
    const unit=scope.unit;
    const [response,baseline,gates]=await Promise.all([
     client.rpc("get_toolbox_adult_position_permissions",{p_unit_id:unit}),
     Promise.resolve(client.rpc("get_toolbox_leadership_permission_settings",{p_unit_id:unit})).catch(()=>null),
     Promise.resolve(client.rpc("get_toolbox_unit_admin_permissions",{p_unit_id:unit})).catch(()=>null)
    ]);
    if(ticket!==generation||!active())return false;
    record=response.error?null:normalize(response.data);if(!record)throw Error("Invalid settings");draft={...record.overrides};
    matrix=baseline&&!baseline.error?normalizeBaseline(baseline.data):null;
    delegation=gates&&!gates.error&&gates.data?.site_admin===true&&gates.data?.can_edit===true?gates.data.permissions:null;
    if(!matrix||!delegation)message("Some role defaults could not be verified. Unresolved values are not guessed.",true);
   }
   catch{if(ticket===generation&&active()){record=null;needsReload=true;message("Settings unavailable. Reload settings to retry.",true);}}
   finally{if(ticket===generation&&active()){busy=false;sync();}}return !!record;
  }
  resetButton.addEventListener("click",()=>{if(!active()||busy||!record)return;draft={};message("Existing permissions restored in the grid. Save Changes to apply.");sync();});
  cancel.addEventListener("click",()=>{if(!active()||busy||!record)return;draft={...record.overrides};message("Unsaved changes discarded.");sync();});
  save.addEventListener("click",async()=>{
   if(!active()||busy||needsReload||!dirty())return;const ticket=++generation,prior=record.revision,snapshot={...draft},unit=scope.unit;busy=true;writing=true;message("");sync();
   try{const response=await client.rpc("save_toolbox_adult_position_permissions",{p_unit_id:unit,p_expected_revision:prior,p_overrides:snapshot});if(ticket!==generation||!active())return;const next=response.error?null:normalize(response.data);if(!next||next.revision!==prior+1||!equal(next.overrides,snapshot))throw Error("Unverified save");record=next;draft={...next.overrides};message("Changes saved. Configured feature permissions are in effect.");}
   catch{if(ticket===generation&&active()){needsReload=true;message("Save could not be verified. Reload settings before making further changes.",true);}}
   finally{if(ticket===generation&&active()){busy=false;writing=false;sync();}}
  });
  reload.addEventListener("click",()=>{if(!active()||busy||!needsReload)return;if(dirty()&&!root.confirm("Reload the saved settings and discard the local draft? The previous save may have completed."))return;reset();void open();});
  function canLeave(remaining){if(remaining||!active())return true;if(writing){message("Permission changes are being saved.",true);return false;}return !dirty()||root.confirm("Discard unsaved Adult Leader Position Permissions changes?");}
  reset();return {open,reset,canLeave};
 }
 if(typeof module!=="undefined"&&module.exports)module.exports={positions,features,enforced,normalize,normalizeBaseline,roleBase,resolvePosition,roleLevels,levelLabel,previewLevels};
 else {root.BasecampAdultPositionPermissionModel={positions,features,enforced,choices,normalize,normalizeBaseline,roleBase,resolvePosition,roleLevels,levelLabel,previewLevels};root.createBasecampAdultPositionPermissions=create;}
})(typeof window!=="undefined"?window:globalThis);
