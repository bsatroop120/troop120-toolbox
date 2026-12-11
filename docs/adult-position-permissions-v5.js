"use strict";
(function(root){
 const positions=Object.freeze([["scoutmaster","Scoutmaster"],["assistant-scoutmaster","Assistant Scoutmaster"],["chartered-organization-representative","Chartered Organization Representative"],["executive-officer","Principal / Executive Officer"],["committee-chair","Troop Committee Chair"],["committee-member","Troop Committee Member"],["new-member-coordinator","New Member Coordinator"],["unit-chaplain","Unit Chaplain"],["unit-religious-emblems-coordinator","Unit Religious Emblems Coordinator"],["unit-scouter-reserve","Unit Scouter Reserve"],["unit-college-scouter-reserve","Unit College Scouter Reserve"],["secretary","Secretary"],["treasurer","Treasurer"],["advancement","Advancement Coordinator"],["outdoor-activities","Outdoor / Activities Coordinator"],["equipment","Equipment Coordinator"],["training","Training Coordinator"],["membership","Membership Coordinator"],["fundraising","Fundraising Coordinator"],["communications","Communications / Publicity Coordinator"],["merit-badge-coordinator","Merit Badge Coordinator"],["life-to-eagle","Life to Eagle Coordinator"],["youth-protection","Safeguarding Youth / Youth Protection Coordinator"],["transportation","Transportation Coordinator"],["key-3-delegate","Key 3 Delegate"],["cor-delegate","Chartered Organization Representative Delegate"]]);
 const features=Object.freeze([["plc-minutes","PLC Minutes"],["plc-agendas","PLC Agendas"],["reports","Leadership Reports"],["committee-minutes","Committee Minutes"],["attendance","Attendance"],["quartermaster","Quartermaster"],["advancement","Advancement"],["events","Events"],["meeting-plans","Meeting Plans"],["announcements","Announcements"]]);
 const values=["None","View","Create","Edit","Manage"],codes=new Set(positions.map(p=>p[0]));
 const documents=["plc-agendas","committee-minutes","meeting-plans"],baseFeatures=["plc-minutes",...documents],enforced=[...baseFeatures,"reports","attendance","quartermaster","announcements","events","advancement"];
 const cellKey=(code,feature)=>feature==="plc-minutes"?code:feature+":"+code;
 const choices=feature=>feature==="plc-minutes"?values:feature==="advancement"?["None","View","Manage"]:["attendance","quartermaster","announcements","events"].includes(feature)?["None","View","Edit","Manage"]:documents.includes(feature)||feature==="reports"?["None","View"]:[];
 const allowed=new Map(positions.flatMap(([code])=>enforced.map(feature=>[cellKey(code,feature),choices(feature)])));
 const defaults=(code,feature)=>feature!=="plc-minutes"?"Existing access":code==="scoutmaster"?"Scoutmaster access":code==="assistant-scoutmaster"||code==="treasurer"?"Create":"None";
 function normalize(data){
  if(!data||!Number.isSafeInteger(data.revision)||data.revision<0||!data.overrides||Array.isArray(data.overrides)||typeof data.overrides!=="object"||!Array.isArray(data.enforced_features)||!baseFeatures.every(f=>data.enforced_features.includes(f))||data.enforced_features.some(f=>!enforced.includes(f))||new Set(data.enforced_features).size!==data.enforced_features.length)return null;
  if(Object.entries(data.overrides).some(([k,v])=>!allowed.get(k)?.includes(v)||!data.enforced_features.includes(k.includes(":")?k.split(":")[0]:"plc-minutes")))return null;
  return {revision:data.revision,overrides:{...data.overrides},enforced_features:[...data.enforced_features]};
 }
 const equal=(a,b)=>[...allowed.keys()].every(key=>a[key]===b[key]);
 function create({el,client,getScope}){
  const panel=el("adult-position-permissions"),head=el("adult-permission-head"),body=el("adult-permission-body"),save=el("adult-permission-save"),resetButton=el("adult-permission-reset"),cancel=el("adult-permission-cancel"),status=el("adult-permission-status"),summary=el("adult-permission-summary");
  const search=el("adult-permission-search"),featureFilter=el("adult-permission-feature"),filterStatus=el("adult-permission-filter-status"),reload=el("adult-permission-reload");
  let generation=0,scope=null,record=null,draft={},fields=[],busy=false,writing=false,needsReload=false;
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
   for(const [key,input,feature] of fields){const available=record?.enforced_features.includes(feature);input.disabled=!enabled||!available;input.title=record&&!available?"Enable the feature in existing Leadership Permissions first":"";input.value=draft[key]||"Default";}
   summary.textContent=busy?(writing?"Saving…":"Loading…"):needsReload?"Reload required":record?(dirty()?"Unsaved changes":"No unsaved changes"):"";
  }
  function reset(){generation++;scope=null;record=null;draft={};fields=[];busy=false;writing=false;needsReload=false;search.value="";featureFilter.value="";head.replaceChildren();body.replaceChildren();filterStatus.textContent="";message("");sync();}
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
      for(const value of ["Default",...options]){const option=doc.createElement("option");option.value=value;option.textContent=value==="Default"?(feature==="plc-minutes"?"Use existing ("+defaults(code,feature)+")":"Use existing"):value;input.append(option);}
      fields.push([key,input,feature]);input.addEventListener("change",()=>{if(!active()||busy||needsReload||!record?.enforced_features.includes(feature)){sync();return;}if(input.value==="Default")delete draft[key];else if(options.includes(input.value))draft[key]=input.value;message("");sync();});td.append(input);
     }else{const note=doc.createElement("span");note.className="adult-permission-unavailable";note.textContent="Not configured here";note.setAttribute("aria-label",name+" — existing permissions unchanged");td.append(note);}
     tr.append(td);
    }
    body.append(tr);
   }
   filter();busy=true;sync();
   try{const response=await client.rpc("get_toolbox_adult_position_permissions",{p_unit_id:scope.unit});if(ticket!==generation||!active())return false;record=response.error?null:normalize(response.data);if(!record)throw Error("Invalid settings");draft={...record.overrides};}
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
 if(typeof module!=="undefined"&&module.exports)module.exports={positions,features,enforced,normalize};
 else root.createBasecampAdultPositionPermissions=create;
})(typeof window!=="undefined"?window:globalThis);
