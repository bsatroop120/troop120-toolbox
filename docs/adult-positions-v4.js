"use strict";
// Scouting America unit positions and local functional committee assignments.
// Assignments describe service in Basecamp only: never alter account roles or official registration.
window.createBasecampAdultPositions=function({client,el,getUnit,getAdminUnit,getGeneration,getOwnAdultId,adminReady,onOwnPositionChanged=()=>{}}){
 const primary=new Map([["scoutmaster","Scoutmaster"],["assistant-scoutmaster","Assistant Scoutmaster"],["chartered-organization-representative","Chartered Organization Representative"],["executive-officer","Principal / Executive Officer"],["committee-chair","Troop Committee Chair"],["committee-member","Troop Committee Member"],["new-member-coordinator","New Member Coordinator"],["unit-chaplain","Unit Chaplain"],["unit-religious-emblems-coordinator","Unit Religious Emblems Coordinator"],["unit-scouter-reserve","Unit Scouter Reserve"],["unit-college-scouter-reserve","Unit College Scouter Reserve"]]);
 const committee=new Map([["secretary","Secretary"],["treasurer","Treasurer"],["advancement","Advancement Coordinator"],["outdoor-activities","Outdoor / Activities Coordinator"],["equipment","Equipment Coordinator"],["training","Training Coordinator"],["membership","Membership Coordinator"],["fundraising","Fundraising Coordinator"],["communications","Communications / Publicity Coordinator"],["merit-badge-coordinator","Merit Badge Coordinator"],["life-to-eagle","Life to Eagle Coordinator"],["youth-protection","Safeguarding Youth / Youth Protection Coordinator"],["transportation","Transportation Coordinator"],["key-3-delegate","Key 3 Delegate"],["cor-delegate","Chartered Organization Representative Delegate"]]);
 const node=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x};
 const names=codes=>[...committee].filter(([code])=>codes.includes(code)).map(([,label])=>label);
 const unitCodes=row=>Array.isArray(row?.unit_positions)?row.unit_positions:(row?.unit_position?[row.unit_position]:[]);
 const unitNames=row=>unitCodes(row).map(code=>primary.get(code)).filter(Boolean);
 function normalize(row){
  if(!row||!Number.isInteger(row.version)||row.version<0||typeof row.can_manage!=="boolean"||!Array.isArray(row.committee_positions)||(row.unit_position!==null&&!primary.has(row.unit_position))||row.committee_positions.some(x=>!committee.has(x))||(row.unit_positions!==undefined&&(!Array.isArray(row.unit_positions)||row.unit_positions.some(x=>!primary.has(x))||new Set(row.unit_positions).size!==row.unit_positions.length)))return null;
  return row;
 }
 async function read(unit,id){
  try{
   const {data,error}=await client.rpc("get_toolbox_adult_positions",{p_unit_id:unit,p_member_id:id});
   return error?null:normalize(data);
  }catch{return null}
 }
 let seq=0;
 function reset(){
  seq++;el("profile-adult-positions-card").hidden=true;el("profile-adult-positions-primary").textContent="";el("profile-adult-positions-committee").textContent="";
 }
 async function loadOwn(ticket){
  const unit=getUnit(),id=getOwnAdultId(),call=++seq;
  const card=el("profile-adult-positions-card"),out=el("profile-adult-positions-primary"),extra=el("profile-adult-positions-committee");
  card.hidden=!unit||!id;out.textContent="";extra.textContent="";
  if(!unit||!id)return;
  out.textContent="Loading…";
  const row=await read(unit,id);
  if(call!==seq||ticket!==getGeneration()||unit!==getUnit()||id!==getOwnAdultId()||el("profile-panel").hidden)return;
  out.textContent=row?(unitNames(row).join(" · ")||"No troop positions assigned"):"Adult positions unavailable.";
  extra.textContent=row?"Committee & functional assignments: "+(names(row.committee_positions).join(" · ")||"None assigned"):"";
 }
 function control(member,ticket){
  const unit=getAdminUnit(),section=node("section","responsibility-control adult-position-control");
  const heading=node("h3","","Adult Positions");
  const note=node("p","small","Record troop positions and committee assignments. Effective Basecamp permissions combine the assigned positions with account-level access. These assignments do not change official Scouting America registration.");
  const status=node("p","status");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
  const field=node("fieldset","member-position-options"),label=node("legend","","Troop Positions");
  const primaryGrid=node("div","adult-committee-grid"),primaryChecks=new Map();
  for(const [code,name] of primary){
   const wrap=node("label","adult-committee-choice"),check=node("input");check.type="checkbox";check.value=code;check.disabled=true;
   wrap.append(check,node("span","",name));primaryGrid.append(wrap);primaryChecks.set(code,check);
  }
  field.append(label,primaryGrid);
  const group=node("fieldset","adult-committee-options"),legend=node("legend","","Troop Committee & Functional Assignments");
  group.append(legend);
  const checkGrid=node("div","adult-committee-grid"),checks=new Map();
  for(const [code,name] of committee){
   const wrap=node("label","adult-committee-choice"),check=node("input");
   check.type="checkbox";check.value=code;check.disabled=true;
   wrap.append(check,node("span","",name));checkGrid.append(wrap);checks.set(code,check);
  }
  group.append(checkGrid);
  const actions=node("div","manage-compact-actions"),reload=node("button","secondary","Refresh positions"),save=node("button","","Save Adult Positions");
  reload.type=save.type="button";actions.append(reload,save);
  const refs=node("p","small adult-positions-source"),link=node("a","","Scouting America troop positions");
  link.href="https://troopleader.scouting.org/general-troop-information/troop-structure/";link.target="_blank";link.rel="noopener noreferrer";refs.append(link);
  section.append(heading,note,status,field,group,actions,refs);
  let record=null,loading=false,saving=false,callSeq=0;
  const connected=()=>ticket===getGeneration()&&unit===getAdminUnit()&&section.isConnected&&el("manage-dialog").open;
  const selected=()=>[...checks].filter(([,check])=>check.checked).map(([code])=>code).sort();
  const selectedPrimary=()=>[...primaryChecks].filter(([,check])=>check.checked).map(([code])=>code).sort();
  const dirty=()=>!!record&&(JSON.stringify(selectedPrimary())!==JSON.stringify([...unitCodes(record)].sort())||JSON.stringify(selected())!==JSON.stringify([...record.committee_positions].sort()));
  const say=(s,error=false)=>{status.textContent=s;status.dataset.error=String(error)};
  function sync(){
   const allowed=!!record?.can_manage&&Array.isArray(record.unit_positions)&&member.active&&!loading&&!saving;
   for(const check of [...primaryChecks.values(),...checks.values()])check.disabled=!allowed;
   save.disabled=!allowed||!dirty();reload.disabled=loading||saving;
  }
  function draw(row){
   record=row;const codes=unitCodes(row);for(const [code,check] of primaryChecks)check.checked=codes.includes(code);
   for(const [code,check] of checks)check.checked=!!row?.committee_positions.includes(code);
   sync();
  }
  async function load(){
   if(saving||!connected())return;
   const call=++callSeq;loading=true;record=null;sync();say("Loading adult positions…");
   const row=await read(unit,member.id);
   if(!connected()||call!==callSeq)return;
   loading=false;draw(row);say(row?(row.can_manage?(Array.isArray(row.unit_positions)?"":"Multiple-position database update is pending. Positions are read-only until it is installed."):(member.active?"Read-only assignments — contact the Site Admin for administrator position changes.":"Inactive adult — assignments are read-only.")):"Adult positions could not be loaded. Refresh after the database update.",!row);
  }
  for(const check of [...primaryChecks.values(),...checks.values()])check.addEventListener("change",sync);
  reload.addEventListener("click",()=>{if(!dirty()||window.confirm("Discard unsaved adult position changes?"))void load()});
  save.addEventListener("click",async()=>{
   if(!connected()||!adminReady()||!record?.can_manage||!Array.isArray(record.unit_positions)||!member.active||loading||saving||!dirty())return;
   const next=selectedPrimary(),assignments=selected();
   if(next.some(code=>!primary.has(code)))return;
   saving=true;sync();say("Saving adult positions…");
   try{
    const {data,error}=await client.rpc("save_toolbox_adult_position_list",{p_unit_id:unit,p_member_id:member.id,p_expected_version:record.version,p_unit_positions:next,p_committee_positions:assignments});
    if(!connected())return;
    const row=normalize(data);if(error||!row)throw error||Error("Invalid response");
    draw(row);say("Adult positions saved.");
    if(member.id===getOwnAdultId())onOwnPositionChanged();
   }catch(e){if(connected())say(e?.code==="23505"&&String(e.message).includes("toolbox_adult_positions_one_scoutmaster_per_unit")?"Only one Scoutmaster may be assigned. Remove the Scoutmaster position from the current holder before assigning another.":e?.message==="Adult positions changed; refresh before saving"?"Another administrator changed these positions. Refresh before saving.":"Unable to save adult positions. Refresh and verify administrator access.",true);}
   finally{if(connected()){saving=false;sync();}}
  });
  sync();queueMicrotask(()=>{if(connected())void load()});
  return section;
 }
 async function ownPositionLabel(){
  const unit=getUnit(),id=getOwnAdultId();if(!unit||!id)return "";
  const row=await read(unit,id);if(!row)return "";
  return [...unitNames(row),...names(row.committee_positions)].join(" · ");
 }
 return {reset,loadOwn,control,ownPositionLabel};
};
