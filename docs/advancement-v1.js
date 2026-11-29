window.createBasecampAdvancement=function({client,el,message,getUnit,getGeneration}){
"use strict";
const catalog={"Scout":[["1a","Oath, Law, motto and slogan"],["1b","Scout spirit"],["1c","Sign, salute and handshake"],["1d","First Class badge symbolism"],["1e","Outdoor ethics"],["1f","Pledge of Allegiance"],["2a","Youth-led troop"],["2b","Advancement process"],["2c","Ranks"],["2d","Merit badges"],["3a","Patrol method"],["3b","Patrol identity"],["4a","Three basic knots"],["4b","Rope care"],["5","Pocketknife responsibility"],["6a","Parent safety exercises"],["6b","Safety videos"],["7","Scoutmaster conference"]],"Tenderfoot":[["1a","Camping equipment"],["1b","Overnight camping"],["1c","Outdoor ethics"],["2a","Meal preparation"],["2b","Dishwashing"],["2c","Patrol meals"],["3a","Square knot"],["3b","Two half-hitches"],["3c","Taut-line hitch"],["3d","Tool care and use"],["4a","Basic first aid"],["4b","Hazardous plants"],["4c","Injury prevention"],["4d","Personal first-aid kit"],["5a","Buddy system"],["5b","Lost outdoors"],["5c","Hiking safety"],["5d","Durable surfaces"],["6a","Fitness starting measurements"],["6b","Fitness practice plan"],["6c","Fitness improvement"],["7a","Flag handling"],["7b","Service"],["8","Teaching EDGE"],["9","Scout spirit"],["10","Scoutmaster conference"],["11","Board of review"]],"Second Class":[["1a","Outdoor activity log"],["1b","Leave No Trace"],["1c","Campsite selection"],["2a","Appropriate fire use"],["2b","Firewood preparation"],["2c","Building and extinguishing fires"],["2d","Camp stove operation"],["2e","Camp cooking and nutrition"],["2f","Sheet bend"],["2g","Bowline"],["3a","Compass and map symbols"],["3b","Navigation outing"],["3c","Hiking hazards"],["3d","Natural navigation"],["4","Wildlife identification"],["5a","Swimming safety"],["5b","Beginner swim test"],["5c","Reach and throw rescues"],["5d","Rescue precautions"],["6a","First-aid scenarios"],["6b","Urgent first aid"],["6c","Outdoor injury prevention"],["6d","Emergency response"],["6e","Road accident response"],["7a","Activity log"],["7b","Fitness reflection"],["7c","Substance safety education"],["8a","Flag ceremony"],["8b","Flag respect"],["8c","Earning plan"],["8d","Price comparison"],["8e","Service"],["9a","Personal safety principles"],["9b","Responding to bullying"],["10","Scout spirit"],["11","Scoutmaster conference"],["12","Board of review"]],"First Class":[["1a","Outdoor activity log"],["1b","Camping impacts"],["2a","Camp menu"],["2b","Food budget and quantities"],["2c","Cooking equipment"],["2d","Food and waste safety"],["2e","Patrol cook leadership"],["3a","Lashing uses"],["3b","Timber and clove hitches"],["3c","Three lashings"],["3d","Camp structure"],["4a","Orienteering course"],["4b","GPS navigation"],["5a","Native plants"],["5b","Weather forecasting"],["5c","Severe weather signs"],["5d","Extreme weather planning"],["6a","Swimmer test"],["6b","Boating safety"],["6c","Boat and paddle parts"],["6d","Watercraft positioning"],["6e","Line rescue"],["7a","Bandaging"],["7b","Moving an injured person"],["7c","Heart attack and CPR"],["7d","Utility hazards"],["7e","Household emergency planning"],["7f","Emergency drinking water"],["8a","Activity log"],["8b","Fitness goals"],["9a","Citizenship discussion"],["9b","Community environmental issue"],["9c","Waste reduction"],["9d","Service"],["10","Scouting invitation"],["11","Scout spirit"],["12","Scoutmaster conference"],["13","Board of review"]]};
const pages={"Scout":8,"Tenderfoot":10,"Second Class":12,"First Class":15};
const holder=el("advancement-workbooks"),selector=el("advancement-scout"),retry=el("advancement-retry"),reload=el("advancement-reload");
let active=false,seq=0,rank="Scout",scouts=[],staff=false,selected="",fields=[],groups=[],timer=null,writing=false,loading=false,paused=false;
function status(text,error=false){message("advancement-status",text,error);}
const key=(scout,id)=>scout+"|"+id;
const dirty=()=>fields.some(f=>f.input.value!==f.saved);
const valid=(call,unit,ticket)=>active&&call===seq&&unit===getUnit()&&ticket===getGeneration();
function controls(){
  selector.disabled=loading||writing;
  for(const b of el("advancement-navigation").querySelectorAll("[data-rank]"))b.disabled=loading||writing;
  reload.disabled=loading||writing;
  retry.hidden=!paused;
  retry.disabled=writing||loading;
}
function clearFields(){fields=[];groups=[];holder.replaceChildren();}
function reset(){
  seq++;active=false;clearTimeout(timer);timer=null;writing=false;loading=false;paused=false;scouts=[];staff=false;selected="";
  clearFields();selector.replaceChildren(new Option("Select Scout",""));el("advancement-review-choice").hidden=true;status("");controls();
}
function showRank(next){
  rank=next;el("advancement-rank-title").textContent=rank;
  el("advancement-source").href="https://www.scouting.org/wp-content/uploads/2026/02/3321625-Scouts-BSA-Requirements.pdf#page="+pages[rank];
  for(const b of el("advancement-navigation").querySelectorAll("[data-rank]")){if(b.dataset.rank===rank)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");}
}
function counts(){
  for(const group of groups){const total=group.fields.length,n=group.fields.filter(f=>f.input.value.trim()!=="").length;group.count.textContent=n+" of "+total+" with notes";}
}
function fieldStatus(f,text,error=false){f.note.textContent=text;f.note.dataset.error=String(error);}
function updateSummary(){
  counts();
  if(writing)status("Saving changes...");
  else if(paused)status("Some changes are not saved. Retry or reload after copying your notes.",true);
  else if(dirty())status("Unsaved changes...");
  else status(staff?"Review only — answers cannot be edited.":"All changes saved.");
  controls();
}
function schedule(){
  clearTimeout(timer);timer=null;
  if(active&&!paused&&!writing&&dirty())timer=setTimeout(()=>{timer=null;void flush();},800);
}
function canLeave(){
  if(!active)return true;
  if(writing||dirty()){
    if(paused){status("Copy your unsaved notes, then Retry Save or Reload before leaving.",true);return false;}
    clearTimeout(timer);timer=null;if(!writing)void flush();
    status("Saving changes. Switch pages once saved.");return false;
  }
  return true;
}
function render(rows,targets){
  clearFields();
  const byKey=new Map(rows.map(r=>[key(r.scout_id,r.requirement_id),r]));
  for(const scout of targets){
    const section=document.createElement("section");section.className="advancement-workbook";
    const head=document.createElement("div");head.className="advancement-workbook-head";
    const title=document.createElement("h3");title.textContent=scout.display_name;
    const count=document.createElement("span");count.className="small";head.append(title,count);section.append(head);
    const group={fields:[],count};groups.push(group);
    for(const [id,label] of catalog[rank]){
      const row=document.createElement("div");row.className="advancement-requirement";
      const title=document.createElement("label"),input=document.createElement("textarea"),note=document.createElement("span");
      input.id="advancement-answer-"+scout.scout_id+"-"+id;title.htmlFor=input.id;title.textContent=id+". "+label;
      input.rows=3;input.maxLength=6000;input.readOnly=staff||scout.can_edit!==true;
      input.placeholder=input.readOnly?"No notes entered":"Enter optional notes or dates here...";
      const existing=byKey.get(key(scout.scout_id,id));input.value=existing?.answer||"";
      note.className="advancement-field-status";
      const f={scout:scout.scout_id,id,input,note,version:existing?.version||0,saved:input.value};fields.push(f);group.fields.push(f);
      if(input.readOnly)fieldStatus(f,"Review only");
      else{fieldStatus(f,input.value?"Saved":"");input.addEventListener("input",()=>{fieldStatus(f,input.value===f.saved?"Saved":"Unsaved");updateSummary();schedule();});}
      row.append(title,input,note);section.append(row);
    }
    holder.append(section);
  }
  counts();
}
async function loadRank(){
  const unit=getUnit(),ticket=getGeneration(),call=++seq;clearFields();paused=false;loading=true;controls();status("Loading workbook...");
  const targets=staff?scouts.filter(s=>s.scout_id===selected):scouts;
  if(!targets.length){loading=false;controls();status(staff?"Select a Scout to review.":"No linked active Scout workbook is available.");return;}
  try{
    // Load one Scout at a time to avoid row-limit truncation for a large family.
    const results=await Promise.all(targets.map(s=>client.from("toolbox_advancement_answers").select("scout_id,requirement_id,answer,version").eq("unit_id",unit).eq("scout_id",s.scout_id).eq("rank_name",rank).eq("requirement_edition",2025)));
    if(!valid(call,unit,ticket))return;
    const failure=results.find(r=>r.error);if(failure)throw failure.error;
    render(results.flatMap(r=>r.data||[]),targets);updateSummary();
  }catch(e){if(valid(call,unit,ticket))status("Unable to load workbook. Reload to try again.",true);}
  finally{if(valid(call,unit,ticket)){loading=false;controls();}}
}
async function open(next="Scout",preserve=""){
  reset();active=true;showRank(next);const unit=getUnit(),ticket=getGeneration(),call=++seq;
  if(!unit)return;loading=true;controls();status("Checking workbook access...");
  try{
    const {data,error}=await client.rpc("get_toolbox_advancement_access",{p_unit_id:unit});
    if(!valid(call,unit,ticket))return;if(error||!data)throw error||Error("Missing scope");
    staff=data.staff===true;scouts=Array.isArray(data.scouts)?data.scouts:[];
    if(staff){el("advancement-review-choice").hidden=false;selector.replaceChildren(new Option("Select Scout",""),...scouts.map(s=>new Option(s.display_name,s.scout_id)));selected=scouts.some(s=>s.scout_id===preserve)?preserve:"";selector.value=selected;}
    loading=false;await loadRank();
  }catch(e){if(valid(call,unit,ticket))status("Workbook is not available yet. Reload after the database update.",true);}
  finally{if(valid(call,unit,ticket)){loading=false;controls();}}
}
async function changeRank(next){
  if(!active||loading||!catalog[next]||next===rank||!canLeave())return;
  showRank(next);await loadRank();
}
async function flush(){
  if(!active||writing||paused||loading||staff)return;
  clearTimeout(timer);timer=null;
  const unit=getUnit(),ticket=getGeneration(),call=seq;writing=true;updateSummary();
  try{
    while(valid(call,unit,ticket)){
      const f=fields.find(f=>!f.input.readOnly&&f.input.value!==f.saved);
      if(!f)break;
      const value=f.input.value;fieldStatus(f,"Saving...");
      const {data,error}=await client.rpc("save_toolbox_advancement_answer",{p_unit_id:unit,p_scout_id:f.scout,p_rank_name:rank,p_requirement_id:f.id,p_answer:value,p_expected_version:f.version});
      if(!valid(call,unit,ticket))return;
      if(error||!Number.isInteger(data?.version)){
        paused=true;
        fieldStatus(f,error?.message==="Workbook answer changed; reload before saving"?"Changed by another user. Copy your notes before reloading.":"Save failed — your notes remain here.",true);
        break;
      }
      f.version=data.version;f.saved=value;fieldStatus(f,f.input.value===value?"Saved":"Unsaved");
    }
  }catch(e){if(valid(call,unit,ticket))paused=true;}
  finally{if(valid(call,unit,ticket)){writing=false;updateSummary();schedule();}}
}
selector.addEventListener("change",()=>{if(!staff||!canLeave()){selector.value=selected;return;}selected=selector.value;void loadRank();});
retry.addEventListener("click",()=>{if(active&&!staff){paused=false;void flush();}});
reload.addEventListener("click",()=>{if(writing)return;if(dirty()&&!window.confirm("Discard unsaved changes? Copy any notes you want to keep before reloading."))return;void open(rank,selected);});
window.addEventListener("beforeunload",e=>{if(active&&(writing||dirty())){e.preventDefault();e.returnValue="";}});
reset();return{open,changeRank,reset,canLeave};
};
