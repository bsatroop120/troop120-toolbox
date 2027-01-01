"use strict";
// RSVP is independent of external calendar feeds and recorded attendance.
window.BasecampRSVPRules=(()=>{
 function key(e){
  if(e?.source==="google"||e?.source==="scoutbook")return e.event_key||"";
  if(!e?.starts_at||!e?.title)return "";
  return "band:"+(e.event_url||e.starts_at+"|"+e.title);
 }
 function groups(rows){
  return {going:rows.filter(r=>r.status==="going"),notGoing:rows.filter(r=>r.status==="not-going"),pending:rows.filter(r=>!r.status)};
 }
 const memberLabel=r=>r.name;
 const rosterNames=rows=>rows.map(memberLabel).join(", ");
 function roleGroups(rows){
  const sections=[{label:"Adults",rows:rows.filter(r=>r.kind!=="Scout"&&r.kind!=="External")},{label:"Scouts",rows:rows.filter(r=>r.kind==="Scout")}];
  const external=rows.filter(r=>r.kind==="External");if(external.length)sections.push({label:"External Members",rows:external});
  return sections;
 }
 return {key,groups,memberLabel,roleGroups,rosterNames};
})();
window.createBasecampRSVP=function({client,el,getUnit,getGeneration,eventWhen}){
 const rules=window.BasecampRSVPRules,dialog=el("rsvp-dialog"),body=el("rsvp-body"),notice=el("rsvp-status");
 let snapshot=new Map(),unit=null,generation=null,overviewSeq=0,dialogSeq=0,current=null,state=null,busy=false,manageMember=null,externalOpen=false,externalName="",externalStatus="";
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 function status(text,error=false){notice.textContent=text;notice.dataset.error=String(error);}
 function same(u,g){return !!u&&getUnit()===u&&getGeneration()===g;}
 function paint(btn){
  const entry=same(unit,generation)?snapshot.get(btn.dataset.rsvpKey):null;
  btn.hidden=!entry;btn.disabled=!!entry?.conflict;
  btn.textContent=entry?.conflict?"RSVP conflict":entry?.enabled?"RSVP · "+entry.going+" going":"RSVP setup";
  btn.title=entry?.conflict?"Conflicting RSVP histories require administrator review":entry?.enabled?"View or change responses":"Enable RSVP for this event";
 }
 function paintAll(){document.querySelectorAll("[data-rsvp-key]").forEach(paint);}
 function button(e){
  const key=rules.key(e),b=node("button","secondary rsvp-event-button","RSVP");b.type="button";b.dataset.rsvpKey=key;b.hidden=true;
  b.addEventListener("click",()=>void open(e));paint(b);return b;
 }
 async function refresh(){
  const u=getUnit(),g=getGeneration(),seq=++overviewSeq;
  if(!same(unit,generation)||unit!==u){snapshot=new Map();paintAll();}
  if(!u)return;
  try{
   const {data,error}=await client.rpc("list_toolbox_rsvp_events",{p_unit_id:u});
   if(seq!==overviewSeq||!same(u,g))return;
   if(error||!Array.isArray(data?.events))throw Error("Unavailable");
   unit=u;generation=g;snapshot=new Map(data.events.filter(e=>typeof e.key==="string"&&(e.enabled||e.conflict||data.can_manage)).map(e=>[e.key,e]));paintAll();
  }catch{if(seq===overviewSeq&&same(u,g)){snapshot=new Map();paintAll();}}
 }
 function reset(){
  overviewSeq++;dialogSeq++;unit=null;generation=null;snapshot=new Map();state=null;current=null;busy=false;manageMember=null;externalOpen=false;externalName="";externalStatus="";
  if(dialog.open)dialog.close();body.replaceChildren();status("");paintAll();
 }
 function valid(seq,u,g){return seq===dialogSeq&&same(u,g)&&dialog.open;}
 function buttonAction(text,cls,action){const b=node("button",cls,text);b.type="button";b.disabled=busy;b.addEventListener("click",action);return b;}
 const safeErrors=new Set(["Response changed; refresh before saving","RSVP deadline has passed","RSVP is not enabled","Calendar event unavailable","RSVP deadline must be on or before the event ends","Conflicting RSVP histories; administrator review required","RSVP setup is hidden for this calendar","Calendar is hidden","Administrator access required","Invalid external member","External member already listed","Use the existing troop member response","External response changed; reopen RSVP","External member limit reached"]);
 function errorMessage(error,fallback){return safeErrors.has(error?.message)?error.message:fallback;}
 function responseRow(r){
  const row=node("div","rsvp-response-row"),identity=node("div","rsvp-person");
  identity.append(node("strong","",rules.memberLabel(r)));if(r.self)identity.append(node("small","","My attendance"));
  const actions=node("div","rsvp-response-actions");
  for(const [value,label] of [["going","Going"],["not-going","Not Going"]]){
   const b=buttonAction(label,"rsvp-choice secondary",()=>void save(r,value));b.dataset.choice=value;b.setAttribute("aria-pressed",String(r.status===value));b.disabled=busy||!r.editable||r.status===value;actions.append(b);
  }
  row.append(identity,actions);return row;
 }
 function rosterCard(title,rows,type){
  const card=node("section","rsvp-roster-card");card.dataset.group=type;card.append(node("h4","",title+" ("+rows.length+")"));
  if(!rows.length){card.append(node("p","small","No responses"));return card;}
  for(const group of rules.roleGroups(rows)){
   const section=node("div","rsvp-roster-section"),heading=node("h5","rsvp-roster-subheading");
   heading.append(node("span","rsvp-roster-label",group.label),node("span","rsvp-roster-group-count"," ("+group.rows.length+")"));section.append(heading);
   if(group.rows.length)section.append(node("div","rsvp-roster-name",rules.rosterNames(group.rows)));
   if(!group.rows.length)section.append(node("div","rsvp-roster-name rsvp-roster-none","None"));
   card.append(section);
  }
  return card;
 }
 function externalSection(guests){
  const details=node("details","rsvp-settings rsvp-external");details.open=externalOpen;
  details.append(node("summary","","External Members ("+guests.length+")"));
  details.addEventListener("toggle",()=>{if(details.isConnected)externalOpen=details.open;});
  const form=node("form","rsvp-external-form"),nameLabel=node("label","rsvp-external-label","Name"),name=node("input");
  name.type="text";name.maxLength=160;name.required=true;name.placeholder="Enter full name";name.value=externalName;name.disabled=busy;name.autocomplete="off";name.addEventListener("input",()=>{externalName=name.value;});
  nameLabel.append(name);
  const statusLabel=node("label","rsvp-external-label","Response"),choice=node("select");choice.required=true;choice.disabled=busy;
  choice.append(new Option("Select response",""),new Option("Going","going"),new Option("Not Going","not-going"));
  choice.value=externalStatus;choice.addEventListener("change",()=>{externalStatus=choice.value;});statusLabel.append(choice);
  const add=node("button","secondary","Add");add.type="submit";add.disabled=busy;
  form.append(nameLabel,statusLabel,add);
  form.addEventListener("submit",e=>{
   e.preventDefault();if(busy||!state?.can_manage_external)return;
   externalOpen=true;externalName=name.value;externalStatus=choice.value;
   if(!externalName.trim()||!["going","not-going"].includes(externalStatus)){status("Enter a name and select a response.",true);return;}
   void change("save_toolbox_external_rsvp",{p_external_id:null,p_name:externalName.trim(),p_status:externalStatus,p_expected_version:0});
  });
  details.append(form);
  for(const r of guests){
   const row=node("div","rsvp-response-row rsvp-external-row"),identity=node("div","rsvp-person");
   identity.append(node("strong","",r.name));const actions=node("div","rsvp-response-actions");
   for(const [value,label] of [["going","Going"],["not-going","Not Going"]]){
    const b=buttonAction(label,"rsvp-choice secondary",()=>{externalOpen=true;void change("save_toolbox_external_rsvp",{p_external_id:r.id,p_name:r.name,p_status:value,p_expected_version:r.version});});
    b.dataset.choice=value;b.setAttribute("aria-pressed",String(r.status===value));b.disabled=busy||!r.id||r.status===value;actions.append(b);
   }
   const remove=buttonAction("Remove","secondary rsvp-external-remove",()=>{
    if(!window.confirm("Remove "+r.name+" from this event's RSVP list?"))return;
    externalOpen=true;void change("remove_toolbox_external_rsvp",{p_external_id:r.id,p_expected_version:r.version});
   });remove.disabled=busy||!r.id;actions.append(remove);
   row.append(identity,actions);details.append(row);
  }
  if(!guests.length)details.append(node("p","small","No external members added."));
  return details;
 }
 function render(){
  body.replaceChildren();if(!state)return;
  const rows=Array.isArray(state.roster)?state.roster:[],personal=rows.filter(r=>r.personal);
  const guests=Array.isArray(state.external_members)?state.external_members:[];
  const g=rules.groups([...rows,...guests.map(r=>({...r,kind:"External"}))]);
  if(state.can_manage){
   const settings=node("details","rsvp-settings");settings.open=!state.enabled;
   settings.append(node("summary","","RSVP settings · "+(state.enabled?"Enabled":"Not enabled")));
   const form=node("div","rsvp-settings-fields"),label=node("label","rsvp-toggle"),enabled=node("input");enabled.type="checkbox";enabled.checked=state.enabled;enabled.disabled=busy;label.append(enabled,node("span","","Enable RSVP for this event"));
   const dateLabel=node("label","rsvp-date-label","Response deadline (optional, Eastern time)"),date=node("input");date.type="date";date.value=state.deadline_date||"";date.disabled=busy;dateLabel.append(date);
   form.append(label,dateLabel,buttonAction("Save settings","secondary",()=>{if(state.enabled&&!enabled.checked&&!window.confirm("Disable RSVP? Existing responses will be retained."))return;void configure(enabled.checked,date.value||null);}));settings.append(form);body.append(settings);
  }
  if(!state.enabled){body.append(node("p","small","RSVP is not enabled for this event."));return;}
  if(state.deadline_date)body.append(node("p","rsvp-deadline","Respond by "+state.deadline_date+(state.accepting?"":" · Responses closed")));
  if(!state.accepting&&!state.can_manage)body.append(node("p","small","The response deadline has passed. Contact an adult leader to make changes."));
  const my=node("section","rsvp-my");my.append(node("h4","","Your RSVP"));
  for(const r of personal.sort((a,b)=>Number(a.self)-Number(b.self)||a.name.localeCompare(b.name)))my.append(responseRow(r));
  if(!personal.length)my.append(node("p","small","No linked member records available."));
  body.append(my);
  const cards=node("div","rsvp-roster-grid");cards.append(rosterCard("Going",g.going,"going"),rosterCard("Not Going",g.notGoing,"not-going"));body.append(cards);
  const kinds=["Scout","Adult Leader","Parent / Adult"];if(guests.length)kinds.push("External");
  const summary=kinds.map(kind=>g.going.filter(r=>r.kind===kind).length+" "+({Scout:"Scouts","Adult Leader":"Adult Leaders","Parent / Adult":"Parents / Adults",External:"External Members"}[kind])).join(" · ");
  body.append(node("p","rsvp-counts","Attending: "+summary));
  const pending=node("details","rsvp-pending"),scouts=g.pending.filter(r=>r.kind==="Scout"),adults=g.pending.filter(r=>r.kind!=="Scout");
  pending.append(node("summary","","Awaiting Response ("+scouts.length+" Scouts · "+adults.length+" adults)"));
  if(scouts.length)pending.append(node("p","","Scouts: "+scouts.map(r=>r.name).join(", ")));
  if(adults.length)pending.append(node("p","","Adults (optional): "+adults.map(r=>r.name).join(", ")));
  if(!g.pending.length)pending.append(node("p","","Everyone has responded."));body.append(pending);
  if(state.can_manage){
   const details=node("details","rsvp-settings");details.open=!!manageMember;details.append(node("summary","","Manage other members' responses"));
   const other=rows.filter(r=>!r.personal&&r.member_id),select=node("select");select.setAttribute("aria-label","Select troop member");select.disabled=busy;select.append(new Option("Choose a member",""));
   for(const r of other)select.append(new Option(rules.memberLabel(r),r.member_id));
   select.value=manageMember||"";select.addEventListener("change",()=>{manageMember=select.value||null;render();});details.append(select);
   const selected=other.find(r=>r.member_id===manageMember);if(selected)details.append(responseRow(selected));body.append(details);
  }
  if(state.can_manage_external===true)body.append(externalSection(guests));
 }
 async function open(e){
  if(dialog.open)return;
  const key=rules.key(e),u=getUnit(),g=getGeneration(),seq=++dialogSeq;
  if(!key||!u)return;
  current={key,u,g,seq};state=null;busy=true;manageMember=null;externalOpen=false;externalName="";externalStatus="";body.replaceChildren();
  el("rsvp-title").textContent=e.title;el("rsvp-when").textContent=eventWhen(e);status("Loading RSVP…");dialog.showModal();
  try{const {data,error}=await client.rpc("get_toolbox_rsvp",{p_unit_id:u,p_event_key:key});if(!valid(seq,u,g))return;if(error||!data)throw error||Error();state=data;status("");}
  catch(error){if(valid(seq,u,g))status(errorMessage(error,"RSVP is unavailable. Refresh and try again."),true);}
  finally{if(valid(seq,u,g)){busy=false;render();}}
 }
 async function change(rpc,args){
  if(!current||busy)return;
  const {u,g,key,seq}=current;if(!valid(seq,u,g))return;
  busy=true;render();status("Saving…");
  try{
   const {data,error}=await client.rpc(rpc,{p_unit_id:u,p_event_key:key,...args});if(!valid(seq,u,g))return;
   if(error||!data)throw error||Error();state=data;
   if(rpc==="save_toolbox_external_rsvp"&&args.p_external_id===null){externalName="";externalStatus="";}
   status("Saved");void refresh();
  }catch(error){
   if(valid(seq,u,g)){
    status(errorMessage(error,"Unable to save RSVP. Please try again."),true);
    // Reload on conflict so an old parent/Scout response cannot overwrite the newer one.
    if(error?.message==="Response changed; refresh before saving"||error?.message==="External response changed; reopen RSVP"){
     try{const r=await client.rpc("get_toolbox_rsvp",{p_unit_id:u,p_event_key:key});if(valid(seq,u,g)&&!r.error&&r.data)state=r.data;}catch{}
    }
   }
  }finally{if(valid(seq,u,g)){busy=false;render();}}
 }
 function save(r,value){if(!r.editable||!r.member_id)return;return change("save_toolbox_rsvp",{p_member_id:r.member_id,p_status:value,p_expected_version:r.version});}
 function configure(enabled,deadline){return change("configure_toolbox_rsvp",{p_enabled:enabled,p_deadline_date:deadline});}
 el("rsvp-close").addEventListener("click",()=>dialog.close());
 dialog.addEventListener("close",()=>{if(dialog.open)return;dialogSeq++;current=null;state=null;busy=false;manageMember=null;externalOpen=false;externalName="";externalStatus="";body.replaceChildren();status("");void refresh();});
 return {button,refresh,reset};
};
