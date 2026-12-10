(function(root){
"use strict";
const hiker='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13" cy="4" r="2" fill="currentColor" stroke="none"/><path d="m6 22 5-9 4 3 1 5m-5-8 2-6 4 5 3 1m0-4v13M10 7 6 8l-2 6 4 1"/></svg>';
function formatDay(s){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s||""))return "";
  return new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(s+"T12:00:00Z"));
}
function lanePercent(count,max){return max>0?7+85*Math.max(0,Math.min(1,count/max)):7;}
function historyNote(data){const start=data.tracking_start;if(!start)return "One count per new authenticated session. Eastern Time.";return data.start<=start?"Historical totals are incomplete (retained sessions only before tracking began "+formatDay(start)+"). Eastern Time.":"One count per new authenticated session. Eastern Time.";}
function create({client,el,getUnit,getActor,getGeneration}){
  const card=el("dashboard-login-race"),dialog=el("login-race-dialog"),week=el("login-race-week"),month=el("login-race-month"),day=el("login-race-day"),lanes=el("login-race-lanes"),personal=el("login-race-personal");
  let mode="week",weekSerial=0,raceSerial=0,recording=null,active=false;
  const scope=()=>({unit:getUnit(),actor:getActor(),generation:getGeneration()});
  const valid=s=>active&&s.unit&&s.actor&&s.unit===getUnit()&&s.actor===getActor()&&s.generation===getGeneration();
  function clearRace(){lanes.replaceChildren();personal.hidden=true;el("login-race-period").textContent="";el("login-race-status").textContent="";}
  function close(){raceSerial++;if(dialog.open)dialog.close();clearRace();}
  function reset(){active=false;weekSerial++;close();recording=null;card.hidden=true;el("login-race-week-rank").textContent="—";el("login-race-card-label").textContent="View race →";day.value="";day.removeAttribute("max");day.removeAttribute("min");mode="week";}
  function setFilters(){week.setAttribute("aria-pressed",String(mode==="week"));month.setAttribute("aria-pressed",String(mode==="month"));day.parentElement.classList.toggle("selected",mode==="day");el("login-race-date-label").textContent=mode==="day"?formatDay(day.value):"Pick a day";}
  function configureDate(data){if(data?.today)day.max=data.today;day.removeAttribute("min");}
  function rankLabel(mine){return mine?.rank?"#"+mine.rank:"—";}
  function updateCard(data){configureDate(data);el("login-race-week-rank").textContent=rankLabel(data.mine);el("login-race-card-label").textContent=data.mine?"This week · View race →":"View scout race →";}
  async function query(s,period,date){return client.rpc("get_toolbox_login_race",{p_unit_id:s.unit,p_period:period,p_day:period==="day"?date:null});}
  async function refreshWeek(){
    if(!active)return;
    const s=scope(),request=++weekSerial;
    try{
      if(recording)await recording;
      if(!valid(s)||request!==weekSerial)return;
      const {data,error}=await query(s,"week",null);
      if(!valid(s)||request!==weekSerial)return;
      if(error||!data){el("login-race-card-label").textContent="View race →";return;}
      updateCard(data);
    }catch{/* Optional dashboard feature must not disrupt sign-in. */}
  }
  function start(){
    const s=scope();if(!s.unit||!s.actor)return;
    active=true;card.hidden=false;
    // The server verifies the JWT session and uses its creation time; refreshes
    // and repeated workspace loads never earn another login.
    recording=Promise.resolve().then(()=>client.rpc("record_toolbox_login_race",{p_unit_id:s.unit})).catch(()=>null);
    void refreshWeek();
  }
  function element(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=String(text);return node;}
  function render(data){
    configureDate(data);
    el("login-race-period").textContent=data.start===data.end?formatDay(data.start):formatDay(data.start)+" – "+formatDay(data.end);
    const rows=Array.isArray(data.rows)?data.rows:[], max=Math.max(0,...rows.map(r=>Number(r.count)||0));
    lanes.replaceChildren();
    for(const r of rows){
      const row=element("div","login-race-lane"+(r.self?" is-self":""));
      const who=element("div","login-race-who"),rank=element("span","login-race-rank"+(r.rank===1?" first":""),r.rank);
      const name=element("div","login-race-name",r.name);if(r.self)name.append(element("small","","You"));
      who.append(rank,name);
      const track=element("div","login-race-track");track.setAttribute("aria-hidden","true");
      const progress=element("span","login-race-progress"),runner=element("span","login-race-runner"),finish=element("span","login-race-finish");
      const pos=lanePercent(Number(r.count)||0,max);progress.style.width=pos+"%";runner.style.left=pos+"%";runner.innerHTML=hiker;
      track.append(progress,finish,runner);
      row.append(who,track,element("strong","login-race-count",r.count));lanes.append(row);
    }
    if(!rows.length)lanes.append(element("p","login-race-empty",data.tracking_start&&data.start<=data.tracking_start?"No retained login records for this period. Older history may be incomplete.":"No recorded scout logins for this period yet."));
    personal.hidden=!data.mine;
    if(data.mine){const count=Number(data.mine.count)||0;el("login-race-personal-count").textContent=count+" "+(count===1?"login":"logins")+" in this period";el("login-race-personal-rank").textContent=rankLabel(data.mine);}
    el("login-race-status").textContent=historyNote(data);
    if(mode==="week")updateCard(data);
  }
  async function load(){
    const s=scope(),request=++raceSerial,period=mode,date=day.value;
    clearRace();setFilters();el("login-race-status").textContent="Loading race…";
    try{
      if(recording)await recording;
      if(!valid(s)||request!==raceSerial||!dialog.open)return;
      const {data,error}=await query(s,period,date);
      if(!valid(s)||request!==raceSerial||!dialog.open)return;
      if(error||!data)throw Error("unavailable");
      render(data);
    }catch{if(valid(s)&&request===raceSerial&&dialog.open)el("login-race-status").textContent="Login Race is not available yet. Try again later.";}
  }
  function select(p){mode=p;if(p!=="day")day.value="";void load();}
  card.addEventListener("click",()=>{if(!active)return;if(dialog.open){close();return;}mode="week";day.value="";dialog.showModal();void load();});
  el("login-race-close").addEventListener("click",close);
  dialog.addEventListener("close",()=>{raceSerial++;clearRace();if(!card.hidden&&!el("dashboard-panel").hidden)card.focus();});
  week.addEventListener("click",()=>select("week"));month.addEventListener("click",()=>select("month"));
  day.addEventListener("change",()=>select(day.value?"day":"week"));
  day.addEventListener("click",()=>{try{day.showPicker?.();}catch{/* native control remains available */}});
  return {start,refreshWeek,close,reset};
}
if(typeof module!=="undefined"&&module.exports)module.exports={formatDay,lanePercent,historyNote};
else root.createBasecampLoginRace=create;
})(typeof globalThis!=="undefined"?globalThis:this);
