"use strict";
// Presentation and coordinated drafts only. All writes retain existing RPC authorization and optimistic checks.
(function(root){
 const copy=v=>JSON.parse(JSON.stringify(v));
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const mapEqual=(a,b)=>Object.keys({...a,...b}).every(k=>a[k]===b[k]);
 const cellKey=(code,feature)=>feature==="plc-minutes"?code:feature+":"+code;
 const accountRows=[["admin","Site Admin"],["adult-admin","Unit Admin"],["adult-leader","Adult Leader"],["parent","Parent / Guardian"],["scout","Scout"],["pending","Pending"]];
 const scoutGroups=[["Troop Leadership",["senior-patrol-leader","assistant-senior-patrol-leader","junior-assistant-scoutmaster"]],["Patrol Leadership",["patrol-leader","assistant-patrol-leader"]],["General Membership",["troop-member"]]];
 const adultGroups=[["Unit Leadership",["scoutmaster","assistant-scoutmaster"]],["Chartered Organization",["chartered-organization-representative","executive-officer","cor-delegate"]],["Committee",["committee-chair","committee-member","secretary","treasurer","advancement","outdoor-activities","equipment","training","membership","fundraising","communications","merit-badge-coordinator","life-to-eagle","youth-protection","transportation","new-member-coordinator"]]];
 function grouped(rows,groups,other){
  const remaining=new Map(rows),out=[];
  for(const [name,ids] of groups){const items=ids.filter(id=>remaining.has(id)).map(id=>{const pair=[id,remaining.get(id)];remaining.delete(id);return pair;});if(items.length)out.push([name,items]);}
  if(remaining.size)out.splice(groups===scoutGroups?2:out.length,0,[other,[...remaining]]);
  return out;
 }
 const descriptions={
  reports:"Report access remains scoped to authorized submissions, own assigned reports or linked Scouts. Private drafts remain protected.",
  "plc-agendas":"Read-only legacy agenda access. Existing server and navigation dependencies still use this setting.",
  "plc-minutes":"Structured minutes access; submission, approval and deletion remain subject to the existing workflow.",
  "committee-minutes":"Read-only committee placeholder. Confidential information must not be included.",
  attendance:"Attendance grants may be limited to the assigned patrol or linked Scouts; administration has separate limits.",
  quartermaster:"Inventory access and operations remain subject to role, position and checkout restrictions.",
  "meeting-plans":"Read-only document access; Google Drive sharing remains independent.",
  announcements:"Controls announcement administration, not published troop-wide announcements.",
  "advancement-planning":"View authorized advancement planning, not private workbook editing.",
  historian:"Read published history, edit authorized history records, or manage the archive. Attendance access is independent.",
  advancement:"Staff review or authorized Scoutbook report administration; no new workbook editing rights.",
  events:"Staff event and RSVP administration; personal participation remains independent."
 };
 const levels={"None":"No additional grant.","View":"Read-only access.","View All":"Review authorized submitted reports.","View All + Own":"Review authorized submissions and edit own assigned reports.","Own Reports":"Create and edit own assigned reports.","Own Patrol":"Limited to assigned active patrol.","Linked Scout":"Limited to authorized linked Scouts.","Create":"Create and edit own permitted drafts.","Edit":"Create or modify authorized records.","Manage":"Authorized feature administration; not site administration.","Default":"Inherit existing role and position rules.","Inherit":"Inherit authorized linked-Scout permissions."};
 function create({el,client,getScope,getUnitAdminLabel,onRoleState=()=>{},scoutConsentState=()=> "unavailable"}){
  const L=root.BasecampLeadershipPermissionModel,A=root.BasecampAdultPositionPermissionModel,R=root.BasecampUnitRoles;
  const panel=el("roles-permissions-panel"),host=el("rp-editor"),history=el("role-permissions-history"),status=el("role-permissions-status"),save=el("rp-save"),cancel=el("rp-cancel"),resetButton=el("rp-reset"),summary=el("rp-summary"),refresh=el("role-permissions-refresh"),tabs=el("rp-tabs"),doc=panel.ownerDocument;
  const tabNames=[["account","Account Roles"],["scout","Scout Positions"],["adult","Adult Positions"],["preview","Permission Preview"]];
  const roleRows=()=>accountRows.map(([id,label])=>[id,id==="adult-admin"?getUnitAdminLabel():label]);
  const scouts=L.rows.filter(r=>!["adult-admin","adult-leader","parent"].includes(r.id)).map(r=>[r.id,r.label]);
  const groupsFor=t=>t==="account"?[["Account Roles",roleRows()]]:t==="scout"?grouped(scouts,scoutGroups,"Other Leadership Positions"):grouped(A.positions,adultGroups,"Other Adult Positions");
  const fList=t=>t==="adult"?A.features:t==="scout"?L.features:[...L.features,...Object.entries(R.labels).map(([k,v])=>["delegation:"+k,v+" (delegation)"])];
  let scope=null,ticket=0,busy=false,writing=false,roles=null,matrix=null,adult=null,draftRoles=null,draftMatrix=null,draftAdult=null,activate=false,blocked=false;
  let tab="account",views={},selections={},assignedOnly={},roster=null,assignments=new Map(),rosterBusy=false,previewId="",previewTicket=0,rosterError="";
  const viewPreferences=new Map();let previewContext=new Map(),familyLinks=[];
  const preferenceKey=()=>scope?scope.unit+":"+scope.actor:null;
  const accountDescriptions={admin:"System configuration, integrations, backups and protected role management.","adult-admin":"Unit-scoped delegated administration, independently of other assigned roles.","adult-leader":"Adult leadership access, activities and authorized advancement review.",parent:"Verified linked-Scout and family access.",scout:"Own advancement, permitted patrol tools and assigned youth leadership.",pending:"Account status only until approved."};
  const node=(tag,cls,txt)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
  const button=(txt,fn,cls="secondary")=>{const b=node("button",cls,txt);b.type="button";b.addEventListener("click",fn);return b;};
  const valid=()=>{const s=getScope();return !!scope&&!!s&&s.unit===scope.unit&&s.actor===scope.actor&&s.edit===scope.edit&&!panel.hidden;};
  const editable=()=>valid()&&scope.edit&&roles?.can_edit&&!busy&&!rosterBusy&&!blocked;
  const message=(s,error=false)=>{status.textContent=s;status.dataset.error=String(error);};
  const matrixDirty=()=>matrix&&draftMatrix?L.countChanges(draftMatrix,matrix.matrix||L.defaults()):0;
  const adultDirty=()=>adult&&draftAdult?Object.keys({...adult.overrides,...draftAdult}).filter(k=>adult.overrides[k]!==draftAdult[k]).length:0;
  const roleDirty=()=>roles&&draftRoles?Object.keys(R.labels).filter(k=>roles.permissions[k]!==draftRoles[k]).length:0;
  const count=()=>matrixDirty()+adultDirty()+roleDirty()+(activate?1:0);
  const validTicket=n=>valid()&&ticket===n;
  function rpc(name,args={}){return client.rpc(name,{p_unit_id:scope.unit,...args});}
  function requireData(res,normalizer){const data=!res.error&&normalizer(res.data);if(!data)throw Error("Unverified settings");return data;}
  function renderHistory(){
   history.replaceChildren();if(!roles?.site_admin)return;
   history.append(node("h3","","Recent role and permission changes"));
   if(!roles.history.length)history.append(node("p","","No recent changes."));
   for(const entry of roles.history){const date=new Date(entry.occurred_at),action=entry.action==="permission.unit_admin.updated"?(R.labels[entry.details?.permission]||"Permission")+(entry.details?.enabled?" enabled":" disabled"):entry.action==="role.granted.unit_admin"?getUnitAdminLabel()+" assigned":getUnitAdminLabel()+" revoked";
    history.append(node("p","small",[Number.isFinite(date.getTime())?date.toLocaleString():"",entry.actor_name,action,entry.member_name].filter(Boolean).join(" · ")));
   }
  }
  function controls(){
   const n=count(),allowed=editable();save.disabled=!allowed||!n;cancel.disabled=!valid()||busy||!n;
   resetButton.hidden=tab==="preview";resetButton.disabled=!allowed||!selectedCells().some(c=>c.editable&&c.value!==c.baseline);
   summary.textContent=busy?(writing?"Saving changes…":"Loading permissions…"):n?n+" unsaved change"+(n===1?"":"s"):"No unsaved changes";
   refresh.disabled=busy||rosterBusy;
  }
  function makeSelect(values,value,aria,change){
   const input=node("select","rp-select");input.setAttribute("aria-label",aria);
   for(const v of values){const [id,label]=Array.isArray(v)?v:[v,v];const opt=node("option","",label);opt.value=id;input.append(opt);}
   input.value=value;input.addEventListener("change",()=>change(input.value));return input;
  }
  const cell=(t,id,f)=>{
   if(t==="adult"){
    const k=cellKey(id,f),available=adult?.enforced_features.includes(f),value=draftAdult?.[k]??"Default";
    const base=matrix?.enforced?matrix.matrix:null;
    const inherited=available?A.roleLevels(id,f,value==="Default"?undefined:value,base,roles?.permissions):[];
    return {t,id,f,value,baseline:"Default",choices:["Default",...A.choices(f)],editable:!!available&&!!adult,detail:available?inherited.map(x=>(x.role==="adult-admin"?getUnitAdminLabel():x.label)+": "+(x.level??"Unresolved")).join(" · "):"Not active in existing permissions"};
   }
   if(f.startsWith("delegation:")){
    const key=f.slice(11),value=id==="adult-admin"?(draftRoles?.[key]?"Enabled":"Disabled"):id==="admin"?"Protected": "Not delegated here";
    return {t,id,f,value,baseline:"Enabled",choices:["Enabled","Disabled"],editable:id==="adult-admin"&&key!=="members"&&!!roles,detail:id==="adult-admin"&&key==="members"?"Required":""};
   }
   if(!draftMatrix||!Object.hasOwn(draftMatrix,id)){
    return {t,id,f,value:id==="scout"?"By assigned position":id==="admin"?"Separate authority":id==="pending"?"No approved access":"Unavailable",editable:false};
   }
   return {t,id,f,value:draftMatrix[id][f],baseline:(matrix.baseline||L.defaults())[id][f],choices:L.options(id,f),editable:!!matrix};
  };
  function visibleGroups(){
   const groups=groupsFor(tab);
   if(tab==="account"||!assignedOnly[tab])return groups;
   if(!roster||rosterBusy||rosterError||assignments.size!==roster.length)return groups;
   const type=tab==="scout"?"youth":"adult",used=new Set(roster.filter(m=>m.type===type).flatMap(m=>assignments.get(m.id)||[]));
   return groups.map(([g,rows])=>[g,rows.filter(([id])=>used.has(id))]).filter(([,rows])=>rows.length);
  }
  function selectedCells(){
   if(tab==="preview")return [];
   const mode=views[tab]||"position",selected=selections[tab+mode],rows=(mode==="feature"?groupsFor(tab):visibleGroups()).flatMap(([,r])=>r),features=fList(tab);
   return mode==="feature"?rows.map(([id])=>cell(tab,id,selected||"")):rows.some(([id])=>id===selected)?features.map(([f])=>cell(tab,selected,f)):[];
  }
  function setCell(c,value){
   if(!editable()||!c.editable||!c.choices.includes(value))return;
   if(c.t==="adult"){const k=cellKey(c.id,c.f);if(value==="Default")delete draftAdult[k];else draftAdult[k]=value;}
   else if(c.f.startsWith("delegation:"))draftRoles[c.f.slice(11)]=value==="Enabled";
   else draftMatrix[c.id][c.f]=value;
  }
  function drawCell(c,label){
   const line=node("div","rp-row"),name=node("div","rp-name"),info=node("details","rp-info"),trigger=node("summary","","ⓘ"),def=node("span","rp-info-copy",c.f.startsWith("delegation:")?"Additional unit administration only; separate account roles and protected safeguards remain unchanged.":descriptions[c.f]||"Existing feature restrictions still apply.");
   trigger.setAttribute("aria-label","About "+label);info.append(trigger,def);name.append(node("span","",label),info);line.append(name);
   if(c.editable&&scope.edit){
    const select=makeSelect(c.choices,c.value,label+" permission",v=>{setCell(c,v);message("");draw();});select.dataset.role=c.id;select.dataset.feature=c.f;select.disabled=!editable();line.append(select);
    const detail=node("div","rp-detail");
    if(c.detail)detail.append(node("small","",c.detail));
    if(c.value!==c.baseline){detail.append(node("small","rp-custom","Customized"));const reset=button("↶",()=>{setCell(c,c.baseline);draw();},"secondary rp-reset-cell");reset.disabled=!editable();reset.setAttribute("aria-label","Reset "+label);detail.append(reset);}
    line.append(detail);
   }else{
    const locked=node("span","rp-locked","🔒 "+c.value);line.append(locked);if(c.detail)line.append(node("small","rp-detail",c.detail));
   }
   return line;
  }
  function draw(){
   if(!valid())return;
   tabs.replaceChildren();for(const [id,label] of tabNames){if(id!=="account"&&!scope.edit)continue;const b=button(label,()=>{tab=id;draw();if(id==="preview")void loadRoster(false);},"secondary rp-tab");b.setAttribute("aria-pressed",String(tab===id));b.disabled=writing;tabs.append(b);}
   host.replaceChildren();history.hidden=tab!=="account";
   if(!roles){controls();return;}
   if(tab==="preview"){drawPreview();controls();return;}
   if(tab!=="account"&&!matrix&&!adult){host.append(node("p","","Position permissions unavailable. Refresh to retry."));controls();return;}
   const mode=views[tab]||"position",bar=node("div","rp-controls"),roleWord=tab==="account"?"Role":"Position";
   for(const [v,label] of [["position","By "+roleWord],["feature","By Feature"]]){const l=node("label","rp-radio"),r=node("input");r.type="radio";r.name="rp-view";r.checked=mode===v;r.disabled=writing;r.addEventListener("change",()=>{views[tab]=v;viewPreferences.set(preferenceKey(),{...views});draw();});l.append(r,doc.createTextNode(label));bar.append(l);}
   host.append(bar);
   const choices=mode==="feature"?fList(tab):visibleGroups().flatMap(([,rows])=>rows),key=tab+mode;
   if(!choices.some(([id])=>id===selections[key]))selections[key]=tab==="account"&&mode==="position"?"adult-admin":choices[0]?.[0]||"";
   const name=mode==="feature"?"Feature":roleWord,filter=node("div","rp-controls"),label=node("label","rp-selector",name+": ");
   const select=makeSelect(choices,selections[key],name,v=>{selections[key]=v;draw();});select.title=choices.find(([id])=>id===selections[key])?.[1]||name;select.id="rp-selection";select.disabled=writing||!choices.length;
   if(mode==="position"&&tab!=="account"){
    select.replaceChildren();for(const [group,rows] of visibleGroups()){const optgroup=node("optgroup");optgroup.label=group;for(const [id,label] of rows){const opt=node("option","",label);opt.value=id;optgroup.append(opt);}select.append(optgroup);}select.value=selections[key];
   }
   label.append(select);filter.append(label);
   if(tab!=="account"){
    const l=node("label","rp-radio"),check=node("input");check.type="checkbox";check.checked=!!assignedOnly[tab];check.disabled=writing;check.addEventListener("change",()=>{assignedOnly[tab]=check.checked;draw();if(check.checked)void loadRoster(true);});l.append(check,doc.createTextNode("Assigned Positions Only"));filter.append(l);
   }
   host.append(filter);
   if(tab==="account"&&mode==="position"&&accountDescriptions[selections[key]])host.append(node("p","small",accountDescriptions[selections[key]]));
   if(tab!=="account"&&assignedOnly[tab]&&(rosterBusy||rosterError))host.append(node("p","small",rosterBusy?"Loading assignments; showing all positions.":rosterError+" Showing all positions."));
   if(matrix&&!matrix.enforced&&scope.edit&&(tab==="scout"||tab==="account")){
    const l=node("label","rp-radio"),check=node("input");check.type="checkbox";check.checked=activate;check.disabled=!editable();check.addEventListener("change",()=>{activate=check.checked;controls();});l.append(check,doc.createTextNode("Apply leadership permissions (currently not enforced)"));host.append(l);
   }
   const list=node("div","rp-list");
   if(mode==="feature"){
    for(const [group,rows] of visibleGroups()){if(tab!=="account")list.append(node("h3","rp-group",group));for(const [id,label] of rows)list.append(drawCell(cell(tab,id,selections[key]),label));}
   }else if(selections[key]){
    const features=fList(tab);for(const [f,label] of features){
     if(tab==="account"&&f.startsWith("delegation:")&&!["adult-admin","admin"].includes(selections[key]))continue;
     list.append(drawCell(cell(tab,selections[key],f),label));
    }
   }
   if(!choices.length)list.append(node("p","","No assigned positions."));
   host.append(list);
   const defs=node("details","rp-definitions"),dl=node("dl");defs.append(node("summary","","Permission definitions"));
   for(const [name,text] of Object.entries(levels)){dl.append(node("dt","",name),node("dd","",text));}defs.append(dl,node("p","small","Parent and Scout access remains scoped to verified eligibility, active assignments and authorized linked Scouts. Unit isolation, safeguarding, system administration and feature-specific restrictions remain enforced."));host.append(defs);
   controls();
  }
  async function load(){
   if(!valid()||busy)return;
   const n=++ticket;busy=true;blocked=false;message("Loading saved permissions…");draw();
   try{
    const [r,m,a]=await Promise.all([rpc("get_toolbox_unit_admin_permissions"),scope.edit?rpc("get_toolbox_leadership_permission_settings"):null,scope.edit?rpc("get_toolbox_adult_position_permissions"):null]);
    if(!validTicket(n))return;
    roles=requireData(r,R.normalize);if(scope.edit&&!roles.can_edit)throw Error("Administrator access changed");
    matrix=scope.edit?requireData(m,L.normalizeSettings):null;adult=scope.edit?requireData(a,A.normalize):null;
    draftRoles={...roles.permissions};draftMatrix=matrix?copy(matrix.matrix||L.defaults()):null;draftAdult=adult?{...adult.overrides}:null;activate=false;
    onRoleState(roles);renderHistory();message("");
   }catch{if(validTicket(n)){blocked=true;message("Unable to verify saved permissions. Refresh to retry.",true);}}
   finally{if(validTicket(n)){busy=false;draw();}}
  }
  function reset(){ticket++;previewTicket++;scope=null;busy=writing=blocked=activate=rosterBusy=false;roles=matrix=adult=draftRoles=draftMatrix=draftAdult=roster=null;assignments=new Map();previewContext=new Map();familyLinks=[];rosterError="";previewId="";tab="account";views={};selections={};assignedOnly={};host.replaceChildren();tabs.replaceChildren();history.replaceChildren();message("");}
  function open(){const s=getScope();if(!s||panel.hidden){reset();return;}if(valid()){draw();return;}reset();scope={...s};views={...(viewPreferences.get(preferenceKey())||{})};void load();}
  // A lost response is re-read before retry; a concurrent divergent revision is never overwritten.
  async function reconcile(kind,prior,desired,n){
   try{
    if(kind==="matrix"){
     const next=requireData(await rpc("get_toolbox_leadership_permission_settings"),L.normalizeSettings);if(!validTicket(n))return false;
     if(next.enforced&&next.matrix&&L.countChanges(next.matrix,desired)===0){matrix=next;draftMatrix=copy(next.matrix);activate=false;return true;}
     if(next.revision===prior.revision&&next.release_revision===prior.release_revision&&same(next.matrix,prior.matrix))return false;
    }else if(kind==="adult"){
     const next=requireData(await rpc("get_toolbox_adult_position_permissions"),A.normalize);if(!validTicket(n))return false;
     if(mapEqual(next.overrides,desired)){adult=next;draftAdult={...next.overrides};return true;}
     if(next.revision===prior.revision&&mapEqual(next.overrides,prior.overrides))return false;
    }else{
     const next=requireData(await rpc("get_toolbox_unit_admin_permissions"),R.normalize);if(!validTicket(n))return false;
     const {key,value}=desired;
     if(!next.can_edit)throw Error("Access changed");
     if(next.permissions[key]===value){
      for(const k of Object.keys(R.labels)){if(k!==key&&next.permissions[k]!==prior.permissions[k]){if(draftRoles[k]!==prior.permissions[k]&&draftRoles[k]!==next.permissions[k]){blocked=true;return false;}draftRoles[k]=next.permissions[k];}}
      roles=next;onRoleState(roles);renderHistory();return true;}
     if(next.permissions[key]===prior.permissions[key])return false;
    }
   }catch{return false; /* transient read failure: optimistic RPC checks keep retries safe */}
   blocked=true;return false;
  }
  async function commit(){
   if(!editable()||!count())return;
   const n=++ticket;busy=writing=true;message("");draw();
   try{
    if(matrixDirty()||activate){
     const prior=matrix,desired=copy(draftMatrix);
     try{const next=requireData(await rpc("save_toolbox_leadership_permission_settings",{p_expected_revision:prior.revision,p_expected_release_revision:prior.release_revision,p_matrix:desired}),L.normalizeSettings);if(!validTicket(n))return;
      const expected=prior.revision+(prior.matrix&&L.countChanges(prior.matrix,desired)===0?0:1);
      if(!next.enforced||next.revision!==expected||L.countChanges(next.matrix,desired)||L.countChanges(next.baseline,prior.baseline||desired))throw Error("Unverified save");
      matrix=next;draftMatrix=copy(next.matrix);activate=false;
     }catch{if(!validTicket(n)||!await reconcile("matrix",prior,desired,n))throw Error("Leadership permissions");}
    }
    if(!validTicket(n))return;
    if(adultDirty()){
     const prior=adult,desired={...draftAdult};
     try{const next=requireData(await rpc("save_toolbox_adult_position_permissions",{p_expected_revision:prior.revision,p_overrides:desired}),A.normalize);if(!validTicket(n))return;
      if(next.revision!==prior.revision+1||!mapEqual(next.overrides,desired))throw Error("Unverified save");
      adult=next;draftAdult={...next.overrides};
     }catch{if(!validTicket(n)||!await reconcile("adult",prior,desired,n))throw Error("Adult position permissions");}
    }
    if(!validTicket(n))return;
    for(const k of Object.keys(R.labels)){
     if(k==="members"||roles.permissions[k]===draftRoles[k])continue;
     const prior=roles,value=draftRoles[k];
     try{const res=await rpc("set_toolbox_unit_admin_permission",{p_permission:k,p_expected_enabled:prior.permissions[k],p_enabled:value});if(!validTicket(n))return;if(res.error)throw res.error;
      roles={...roles,permissions:{...roles.permissions,[k]:value}};onRoleState(roles);
     }catch{if(!validTicket(n)||!await reconcile("role",prior,{key:k,value},n))throw Error("Account delegation");}
    }
    if(!validTicket(n))return;
    try{const r=requireData(await rpc("get_toolbox_unit_admin_permissions"),R.normalize);if(validTicket(n)){roles=r;draftRoles={...r.permissions};onRoleState(r);renderHistory();}}catch{/* verified writes remain saved; history refresh can be retried */}
    if(validTicket(n))message("Changes saved. Permissions are in effect.");
   }catch{if(validTicket(n))message("Save stopped. Verified changes are retained; remaining changes are unsaved. "+(blocked?"Settings may have changed elsewhere or could not be verified. Refresh after reviewing your pending changes.":"Retry Save Changes."),true);}
   finally{if(validTicket(n)){busy=writing=false;draw();}}
  }
  async function readAssignments(member){
   const res=await rpc(member.type==="youth"?"get_toolbox_scout_responsibility":"get_toolbox_adult_positions",{p_member_id:member.id});
   const d=res.data;if(res.error||!d)throw Error("Assignments unavailable");
   let codes;
   if(member.type==="youth"){
    if(!Array.isArray(d.troop_positions))throw Error("Scout assignments unavailable");
    codes=[...d.troop_positions,...(d.patrol_active&&d.patrol_position?[d.patrol_position]:[])];if(!codes.length)codes=["troop-member"];
    if(codes.some(c=>!scouts.some(([id])=>id===c)))throw Error("Unrecognized Scout assignment");
   }else{
    if(!Array.isArray(d.unit_positions)||!Array.isArray(d.committee_positions))throw Error("Adult assignments unavailable");
    codes=[...d.unit_positions,...d.committee_positions];if(codes.some(c=>!A.positions.some(([id])=>id===c)))throw Error("Unrecognized adult assignment");
   }
   const out=[...new Set(codes)];out.patrolActive=d.patrol_active===true;return out;
  }
  async function loadRoster(all){
   if(!valid()||!scope.edit||rosterBusy)return;
   if(roster&&(!all||assignments.size===roster.length)){draw();return;}
   const n=ticket;rosterBusy=true;rosterError="";draw();
   try{
    if(!roster){
     const u=scope.unit;
     const [members,links,roleList,families,system]=await Promise.all([
      client.from("members").select("id,display_name,member_type",{count:"exact"}).eq("unit_id",u).eq("active",true).order("display_name").limit(500),
      client.from("member_accounts").select("member_id,profile_id",{count:"exact"}).eq("unit_id",u).limit(500),
      client.from("user_roles").select("profile_id,role_code",{count:"exact"}).eq("unit_id",u).limit(500),
      client.from("family_relationships").select("adult_member_id,scout_member_id",{count:"exact"}).eq("unit_id",u).limit(500),
      rpc("get_toolbox_system_member")
     ]);
     if(!validTicket(n))return;
     if([members,links,roleList,families].some(r=>r.error||!Array.isArray(r.data)||r.count!==r.data.length)||system.error)throw Error("Incomplete roster");
     familyLinks=families.data;const byMember=new Map(links.data.map(r=>[r.member_id,r.profile_id]));
     roster=members.data.filter(m=>m.id!==system.data&&["youth","adult"].includes(m.member_type)).map(m=>({id:m.id,name:m.display_name,type:m.member_type,linked:byMember.has(m.id),roles:roleList.data.filter(r=>r.profile_id===byMember.get(m.id)).map(r=>r.role_code)}));
    }
    if(all){for(let i=0;i<roster.length;i+=6){
     const batch=roster.slice(i,i+6).filter(m=>!assignments.has(m.id)),data=await Promise.all(batch.map(readAssignments));
     if(!validTicket(n))return;batch.forEach((m,j)=>assignments.set(m.id,data[j]));
    }}
   }catch{if(validTicket(n))rosterError="Roster or assignments unavailable or incomplete. Refresh to retry.";}
   finally{if(validTicket(n)){rosterBusy=false;draw();if(!all&&!rosterError&&(assignedOnly.scout||assignedOnly.adult)&&assignments.size!==roster?.length)void loadRoster(true);}}
  }
  function drawPreview(){
   host.append(node("p","small","Saved access preview. Record-level eligibility, verified accounts, consent, family links and separate feature-specific restrictions are enforced on the server. This does not sign in as the member."));
   if(rosterBusy){host.append(node("p","","Loading members…"));return;}
   if(rosterError){host.append(node("p","",rosterError));return;}
   if(!roster){host.append(button("Load members",()=>void loadRoster(false)));return;}
   const label=node("label","rp-selector","Member: "),select=makeSelect([["","Choose a Scout or adult"],...roster.map(m=>[m.id,m.name+" — "+(m.type==="youth"?"Scout":"Adult")])],previewId,"Member",id=>{previewId=id;draw();void loadPreview(id);});
   label.append(select);host.append(label);
   const m=roster.find(x=>x.id===previewId);if(!m)return;
   const codes=assignments.get(m.id),ctx=previewContext.get(m.id);if(!codes||!ctx){host.append(node("p","small","Loading saved assignments…"));return;}
   const names=m.type==="youth"?scouts:A.positions,roleNames={admin:"Site Admin",unit_admin:getUnitAdminLabel(),leader:"Adult Leader",parent:"Parent / Guardian",scout:"Scout"};
   host.append(node("p","small","Account roles: "+(m.roles.map(r=>roleNames[r]||r).join(", ")||"None")),node("p","small","Positions: "+(codes.map(c=>names.find(([id])=>id===c)?.[1]).join(", ")||"None assigned")));
   if(!m.linked){host.append(node("p","","No linked account. No signed-in member access."));return;}
   if(m.type==="youth"&&m.roles.includes("scout")){host.append(node("p","small","Scout consent: "+ctx.consent));if(ctx.consent!=="confirmed"){host.append(node("p","","Scout access "+(ctx.consent==="unavailable"?"cannot be verified.":"is not granted by this account without current consent.")));return;}}
   if(m.roles.includes("parent"))host.append(node("p","small","Active linked Scouts: "+(ctx.linked.map(x=>x.name).join(", ")||"None")));
   if(m.roles.includes("admin"))host.append(node("p","small","Site Admin — separate protected authority."));
   if(!matrix?.enforced)host.append(node("p","small","Leadership settings are not enforced; legacy access applies."));
   const list=node("div","rp-list"),sourceMatrix=matrix?.enforced?matrix.matrix:null;
   const features=m.type==="youth"?L.features:[...A.features,...L.features.filter(([f])=>!A.features.some(([g])=>f===g))];
   for(const [f,label] of features){
    const row=node("div","rp-row"),grants=[];
    if(m.type==="youth"&&m.roles.includes("scout")&&sourceMatrix){
     if(f==="committee-minutes")grants.push("None — Scout restriction");
     else for(const c of codes){let level=sourceMatrix[c]?.[f]||"None";if(level==="Own Patrol"&&!codes.patrolActive||f==="reports"&&c==="troop-member"&&level==="Own Reports")level="None";if(f==="reports"&&c==="troop-member"&&level==="View All + Own")level="View All";grants.push(level+" — "+names.find(([id])=>id===c)?.[1]);}
    }
    if(m.type==="adult"&&adult?.enforced_features.includes(f)){
     const roleCodes=[["leader","adult-leader"],["unit_admin","adult-admin"]].filter(([r])=>m.roles.includes(r));
     for(const [r,role] of roleCodes){
      for(const c of codes.length?codes:[null]){
       const override=c?adult.overrides[cellKey(c,f)]:undefined,level=A.resolvePosition(c,f,override,A.roleBase(sourceMatrix,roles.permissions,role,f),roles.permissions,role);
       grants.push((level??"Unresolved")+" — "+roleNames[r]+(c?" / "+names.find(([id])=>id===c)?.[1]+(override!==undefined?" (override)":" (default)"):""));
      }
     }

    }
    if(m.type==="adult"&&f==="advancement-planning")for(const [r,role] of [["leader","adult-leader"],["unit_admin","adult-admin"]])if(m.roles.includes(r))grants.push((sourceMatrix?.[role]?.[f]??"Unresolved")+" — "+roleNames[r]);
    if(m.type==="adult"&&m.roles.includes("parent")&&sourceMatrix?.parent?.[f]){
     const rule=sourceMatrix.parent[f];for(const child of ctx.linked){const childCodes=assignments.get(child.id)||[];let level=rule;
      if(rule.startsWith("Inherit"))level=f!=="committee-minutes"&&childCodes.some(c=>["View","Edit","Manage","Own Patrol"].includes(sourceMatrix[c]?.[f])&&(sourceMatrix[c]?.[f]!=="Own Patrol"||childCodes.patrolActive))?"View":"None";
      else if(f==="reports"&&rule==="View All")level="View (linked Scout)";else if(f==="reports"&&rule==="Linked Scout")level="Edit (linked Scout)";else if(rule!=="None")level=f==="attendance"?"View (linked Scout)":f==="quartermaster"?"View (inventory summary)":"View";
      grants.push(level+" — Parent / "+child.name+(rule.startsWith("Inherit")?" (inherited)":""));
     }if(!ctx.linked.length)grants.push("None — Parent (no active linked Scouts)");
    }
    row.append(node("strong","",label),node("span","rp-detail",grants.join(" · ")||(m.roles.includes("admin")?"Separate Site Admin authority":!sourceMatrix?"Legacy or separate access":"No grant from selected roles/positions")));list.append(row);
   }
   if(m.roles.includes("unit_admin"))for(const [k,label] of Object.entries(R.labels)){const row=node("div","rp-row");row.append(node("strong","",label+" (delegation)"),node("span","rp-detail",(roles.permissions[k]?"Enabled":"Disabled")+" — "+getUnitAdminLabel()));list.append(row);}
   host.append(list);
  }
  async function loadPreview(id){
   const m=roster?.find(x=>x.id===id),n=++previewTicket;if(!m||previewContext.has(id))return;
   try{
    const linked=m.roles.includes("parent")?roster.filter(c=>c.type==="youth"&&familyLinks.some(f=>f.adult_member_id===m.id&&f.scout_member_id===c.id)):[];
    const people=[m,...linked].filter(p=>!assignments.has(p.id)),records=await Promise.all(people.map(readAssignments));
    if(!valid()||n!==previewTicket)return;people.forEach((p,i)=>assignments.set(p.id,records[i]));
    let consent="not applicable";if(m.type==="youth"&&m.linked&&m.roles.includes("scout")){try{consent=scoutConsentState(await rpc("list_toolbox_scout_consent",{p_scout_member_id:m.id,p_offset:0}));}catch{consent="unavailable";}}
    if(valid()&&n===previewTicket){previewContext.set(id,{linked,consent});draw();}
   }catch{if(valid()&&n===previewTicket){rosterError="Saved positions unavailable. Refresh to retry.";draw();}}
  }
  resetButton.addEventListener("click",()=>{if(!editable()||!root.confirm(views[tab]==="feature"?"Reset this feature to defaults for all positions or roles, including hidden rows?":"Reset only the selected role or position to defaults?"))return;for(const c of selectedCells())if(c.editable)setCell(c,c.baseline);draw();});
  cancel.addEventListener("click",()=>{if(!valid()||busy||!count()||!root.confirm("Discard all pending permission changes?"))return;draftRoles={...roles.permissions};draftMatrix=matrix?copy(matrix.matrix||L.defaults()):null;draftAdult=adult?{...adult.overrides}:null;activate=false;message(blocked?"Refresh to verify saved settings.":"Unsaved changes discarded.",blocked);draw();});
  refresh.addEventListener("click",()=>{if(!valid()||busy||count()&&!root.confirm("Refresh saved settings and discard remaining pending changes?"))return;reset();open();});
  save.addEventListener("click",()=>void commit());
  function canLeave(next){if(next==="roles-permissions-panel"||!valid())return true;if(writing){message("Permission changes are being saved.",true);return false;}return !count()||root.confirm("Discard unsaved Roles & Permissions changes?");}
  root.addEventListener("beforeunload",e=>{if(valid()&&(count()||writing)){e.preventDefault();e.returnValue="";}});
  return {open,reset,canLeave};
 }
 root.createBasecampRolesPermissionsEditor=create;
})(window);
