(function(root){
"use strict";
const hiker='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13" cy="4" r="2" fill="currentColor" stroke="none"/><path d="m6 22 5-9 4 3 1 5m-5-8 2-6 4 5 3 1m0-4v13M10 7 6 8l-2 6 4 1"/></svg>';
function formatDay(s){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s||""))return "";
 return new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(s+"T12:00:00Z"));
}
function lanePercent(count,max){return max>0?7+85*Math.max(0,Math.min(1,count/max)):7;}
function historyNote(data){const start=data.tracking_start;if(!start)return "One count per new authenticated session. Eastern Time.";return data.start<=start?"Historical totals are incomplete (retained sessions only before tracking began "+formatDay(start)+"). Eastern Time.":"One count per new authenticated session. Eastern Time.";}
function attendanceNote(data,patrol){const recorded=data.eligibility_rule==="recorded-status";const skipped=Number(data.skipped_sheets)||0;return (patrol?(data.patrol_rate_rule==="snapshot-opportunities"?"Patrol attendance percentage across eligible Scouts and recorded events. Unmarked eligible Scouts count as absent. Excused entries are excluded.":"Present ÷ (present + absent). Excused and unmarked entries are excluded."):recorded&&data.metric==="meetings"?"One point per troop meeting marked present.":recorded?"One point per activity marked present. Troop meetings and PLC meetings are excluded.":"One point per recorded activity attended.")+(skipped?" "+skipped+(recorded?" "+(skipped===1?"sheet had":"sheets had")+" no present or absent entries.":" incomplete or unverified "+(skipped===1?"sheet was":"sheets were")+" excluded."):"")+" Eastern Time.";}
const periodLabels={"last-12":"Last 12 Months","this-month":"This Month","previous-month":"Previous Month","last-3":"Last 3 Months","last-6":"Last 6 Months","last-24":"Last 24 Months","lifetime":"Lifetime"};
function easternToday(){const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());return ["year","month","day"].map(k=>p.find(x=>x.type===k).value).join("-");}
function monthKey(year,index){return String(year).padStart(4,"0")+"-"+String(index+1).padStart(2,"0")+"-01";}
function previousMonth(today){const y=Number(today.slice(0,4)),m=Number(today.slice(5,7));return m===1?monthKey(y-1,11):monthKey(y,m-2);}
function shiftMonths(date,delta){
 const [year,month,day]=date.split("-").map(Number),index=year*12+(month-1)+delta,targetYear=Math.floor(index/12),targetMonth=((index%12)+12)%12+1;
 const lastDay=new Date(Date.UTC(targetYear,targetMonth,0)).getUTCDate();
 return String(targetYear).padStart(4,"0")+"-"+String(targetMonth).padStart(2,"0")+"-"+String(Math.min(day,lastDay)).padStart(2,"0");
}
function periodRequest(key,today){
 if(key==="this-month")return {period:"month",day:today.slice(0,7)+"-01"};
 if(key==="previous-month")return {period:"month",day:previousMonth(today)};
 if(key==="lifetime")return {period:"since",day:"1900-01-01"};
 const months={"last-3":3,"last-6":6,"last-12":12,"last-24":24}[key]||12;
 return {period:"since",day:shiftMonths(today,-months)};
}
function periodDescription(key,data){
 if(key==="lifetime")return "Lifetime · all available history through "+formatDay(data.end);
 return (periodLabels[key]||periodLabels["last-12"])+" · "+formatDay(data.start)+" – "+formatDay(data.end);
}
function racePosition(rect,viewportWidth,viewportHeight,mobile=viewportWidth<=650){
 const width=Math.min(680,Math.max(0,viewportWidth-16));
 const left=Math.max(8,Math.min(rect.left+rect.width/2-width/2,viewportWidth-width-8));
 const anchor=mobile?rect.bottom+8:rect.top-56;
 const top=Math.max(8,Math.min(anchor,viewportHeight-180));
 return {left,top,width,maxHeight:Math.max(0,viewportHeight-top-8)};
}
function create({client,el,getUnit,getActor,getGeneration,getCache=()=>null}){
 const card=el("dashboard-login-race"),dialog=el("login-race-dialog"),lanes=el("login-race-lanes"),personal=el("login-race-personal"),adults=el("login-race-adults"),metric=el("login-race-metric"),periodSelect=el("login-race-period-select");
 let weekSerial=0,raceSerial=0,recording=null,active=false,today=easternToday();
 function scope(){return {unit:getUnit(),actor:getActor(),generation:getGeneration()};}
 const valid=s=>active&&s.unit&&s.actor&&s.unit===getUnit()&&s.actor===getActor()&&s.generation===getGeneration();
 const isLogin=()=>metric.value==="logins";
 const boardLabel=()=>metric.value==="meetings"?"Troop Meetings":metric.value==="activities"?"Troop Activities":"Logins";
 function resetBoard(){metric.value="activities";periodSelect.value="last-12";adults.checked=false;adults.closest("label").hidden=true;}
 function clearRace(){lanes.replaceChildren();personal.hidden=true;el("login-race-period").textContent="";el("login-race-status").textContent="";}
 function positionDialog(){const r=racePosition(card.getBoundingClientRect(),window.innerWidth,window.innerHeight,document.body.classList.contains("mobile-basecamp")||window.innerWidth<=650);Object.assign(dialog.style,{left:r.left+"px",top:r.top+"px",right:"auto",bottom:"auto",width:r.width+"px",maxHeight:r.maxHeight+"px"});}
 function close(){raceSerial++;if(dialog.open)dialog.close();clearRace();}
 function reset(){active=false;weekSerial++;close();recording=null;card.hidden=true;el("login-race-week-rank").textContent="—";el("login-race-card-label").textContent="View leaderboard →";resetBoard();}
 function setFilters(){
  adults.closest("label").hidden=!isLogin();
  el("login-race-subtitle").textContent=boardLabel()+" · "+(periodLabels[periodSelect.value]||periodLabels["last-12"]);
  el("login-race-personal-title").textContent="Your Scout position";
 }
 function configureDate(data){if(data?.today)today=data.today;}
 function rankLabel(mine){return mine?.rank?"#"+mine.rank:"—";}
 function updateCard(data){configureDate(data);el("login-race-week-rank").textContent=rankLabel(data.mine);el("login-race-card-label").textContent=data.mine?"Logins · This week":"View leaderboard →";}
 async function query(s,period,date,includeAdults=false){
  const args={p_unit_id:s.unit,p_period:period,p_day:period==="since"||period==="month"?date:null};
  const result=await client.rpc("get_toolbox_login_race_v2",{...args,p_include_adults:includeAdults});
  if(period!=="since"&&!includeAdults&&!(period==="month"&&date)&&["PGRST202","42883"].includes(result.error?.code))return client.rpc("get_toolbox_login_race",args);
  return result;
 }
 async function refreshWeek(force=false){
  if(!active)return;
  const s=scope(),request=++weekSerial;
  try{
   if(recording)await recording;
   if(!valid(s)||request!==weekSerial)return;
   const cache=getCache(),key="dashboard:login-week";
   const load=async()=>{const {data,error}=await query(s,"week",null);if(error||!data)throw error||Error();return {today:data.today,mine:data.mine};};
   const data=cache?(await cache.read(key,load,{force:force||!cache.isFresh(key)})).value:await load();
   if(!valid(s)||request!==weekSerial)return;
   if(!data){el("login-race-card-label").textContent="View leaderboard →";return;}
   updateCard(data);
  }catch{/* Optional dashboard feature must not disrupt sign-in. */}
 }
 function start(){
  const s=scope();if(!s.unit||!s.actor)return;
  active=true;card.hidden=false;
  recording=Promise.resolve().then(()=>client.rpc("record_toolbox_login_race",{p_unit_id:s.unit})).catch(()=>null);
  void refreshWeek();
 }
 function element(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=String(text);return node;}
 function scoreLabel(n,groupName){
  const value=Number(n)||0;
  if(groupName==="patrols"&&metric.value!=="logins")return value.toFixed(1)+"%";
  if(groupName==="patrols"&&metric.value==="logins")return value.toFixed(1);
  return String(value);
 }
 function metricHeading(groupName){
  if(isLogin())return groupName==="patrols"?"AVG. LOGINS / SCOUT":adults.checked?"LOGINS · SCOUTS + ADULTS":"LOGINS · SCOUTS";
  return groupName==="patrols"?"PARTICIPATION RATE":"ATTENDED";
 }
 function renderBoard(title,data,groupName){
  const section=element("section","login-race-board");section.id="login-race-board-"+groupName;const heading=element("header","login-race-board-heading"),name=element("h3","",title),measure=element("span","",metricHeading(groupName));
  heading.append(name,measure);section.append(heading);
  const rows=Array.isArray(data?.rows)?data.rows:[];
  const max=groupName==="patrols"&&metric.value!=="logins"?100:Math.max(0,...rows.map(r=>Number(r.count)||0));
  const list=element("div","login-race-board-rows");
  for(const r of rows){
   const row=element("div","login-race-lane"+(r.self?" is-self":""));
   const who=element("div","login-race-who"),rank=element("span","login-race-rank"+(r.rank===1?" first":""),r.rank);
   const person=element("div","login-race-name",r.name);
   if(r.self||r.member_type==="adult")person.append(element("small","",r.self&&r.member_type==="adult"?"You · Adult":r.self?(groupName==="patrols"?"Your patrol":"You"):r.member_type==="adult"?"Adult":"Your patrol"));
   who.append(rank,person);
   const track=element("div","login-race-track");track.setAttribute("aria-hidden","true");
   const progress=element("span","login-race-progress"),runner=element("span","login-race-runner"),finish=element("span","login-race-finish");
   const pos=lanePercent(Number(r.count)||0,max);progress.style.width=pos+"%";runner.style.left=pos+"%";runner.innerHTML=hiker;
   track.append(progress,finish,runner);
   row.append(who,track,element("strong","login-race-count",scoreLabel(r.count,groupName)));list.append(row);
  }
  if(!rows.length)list.append(element("p","login-race-empty",isLogin()?"No retained login records for this period. Older history may be incomplete.":"No recorded participation for this period yet."));
  section.append(list);return section;
 }
 function updatePersonal(scoutData,patrolData){
  const scoutMine=scoutData?.mine,patrolMine=patrolData?.mine;
  personal.hidden=!scoutMine&&!patrolMine;
  el("login-race-personal-title").textContent=isLogin()?"Your login position":"Your Scout position";
  el("login-race-personal-count").textContent=scoutMine?(isLogin()?Number(scoutMine.count||0)+" logins in this period":Number(scoutMine.count||0)+" "+(metric.value==="meetings"?"meetings":"activities")+" attended in this period"):"";
  el("login-race-personal-rank").textContent=rankLabel(scoutMine);
  el("login-race-patrol-personal").hidden=!patrolMine;
  el("login-race-patrol-personal-count").textContent=patrolMine?scoreLabel(patrolMine.count,"patrols")+(isLogin()?" average logins per Scout":" participation rate"):"";
  el("login-race-patrol-personal-rank").textContent=rankLabel(patrolMine);
 }
 function render(scoutData,patrolData,selection){
  configureDate(scoutData);
  el("login-race-period").textContent=periodDescription(periodSelect.value,scoutData);
  const grid=element("div","login-race-board-grid");
  grid.append(renderBoard(adults.checked&&isLogin()?"Scouts & Adults":"Scouts",scoutData,"scouts"),renderBoard("Patrols",patrolData,"patrols"));
  lanes.replaceChildren(grid);
  updatePersonal(scoutData,patrolData);
  if(isLogin())el("login-race-status").textContent=historyNote(scoutData)+(Number(scoutData.unattributed_events)>0?" Some retained sessions cannot be linked to a historical member.":"")+" Patrol averages use current active patrol assignments.";
  else el("login-race-status").textContent="Scouts: "+attendanceNote(scoutData,false)+" Patrols: "+attendanceNote(patrolData,true);
  if(isLogin()&&selection.period==="week"&&!adults.checked)updateCard(scoutData);
 }
 async function load(){
  const s=scope(),request=++raceSerial,key=periodSelect.value,selection=periodRequest(key,today),includeAdults=adults.checked,board=metric.value;
  clearRace();setFilters();el("login-race-status").textContent="Loading leaderboard…";
  try{
   if(recording)await recording;
   if(!valid(s)||request!==raceSerial||!dialog.open)return;
   let scoutResult,patrolResult;
   if(board==="logins"){
    [scoutResult,patrolResult]=await Promise.all([
     query(s,selection.period,selection.day,includeAdults),
     client.rpc("get_toolbox_login_patrol_leaderboard",{p_unit_id:s.unit,p_period:selection.period,p_day:selection.day})
    ]);
   }else{
    [scoutResult,patrolResult]=await Promise.all(["scouts","patrols"].map(group=>client.rpc("get_toolbox_attendance_leaderboard",{p_unit_id:s.unit,p_metric:board,p_group:group,p_period:selection.period,p_day:selection.day})));
   }
   if(!valid(s)||request!==raceSerial||!dialog.open)return;
   if(scoutResult.error||patrolResult.error||!scoutResult.data||!patrolResult.data)throw Error("unavailable");
   if(selection.period==="month"&&selection.day&&scoutResult.data.start!==selection.day)throw Error("unavailable");
   render(scoutResult.data,patrolResult.data,selection);
  }catch{if(valid(s)&&request===raceSerial&&dialog.open)el("login-race-status").textContent="Leaderboard is not available yet. Try again later.";}
 }
 card.addEventListener("click",()=>{
  if(!active)return;if(dialog.open){close();return;}
  resetBoard();if(card.getBoundingClientRect().bottom>window.innerHeight-200)card.scrollIntoView({block:"start",inline:"nearest",behavior:"instant"});
  positionDialog();dialog.showModal();positionDialog();void load();
 });
 el("login-race-close").addEventListener("click",close);
 dialog.addEventListener("close",()=>{raceSerial++;clearRace();if(!card.hidden&&!el("dashboard-panel").hidden)card.focus();});
 adults.addEventListener("change",()=>void load());
 metric.addEventListener("change",()=>void load());
 periodSelect.addEventListener("change",()=>void load());
 window.addEventListener("resize",()=>{if(dialog.open)positionDialog();});
 return {start,refreshWeek,close,reset};
}
if(typeof module!=="undefined"&&module.exports)module.exports={formatDay,lanePercent,historyNote,racePosition,attendanceNote,monthKey,previousMonth,shiftMonths,periodRequest,periodDescription};
else {root.BasecampPeriods={periodRequest,periodLabels,easternToday,formatDay};root.createBasecampLoginRace=create;}
})(typeof globalThis!=="undefined"?globalThis:this);
