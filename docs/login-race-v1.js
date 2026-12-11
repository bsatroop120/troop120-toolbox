(function(root){
"use strict";
const hiker='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13" cy="4" r="2" fill="currentColor" stroke="none"/><path d="m6 22 5-9 4 3 1 5m-5-8 2-6 4 5 3 1m0-4v13M10 7 6 8l-2 6 4 1"/></svg>';
function formatDay(s){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s||""))return "";
  return new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(s+"T12:00:00Z"));
}
function lanePercent(count,max){return max>0?7+85*Math.max(0,Math.min(1,count/max)):7;}
function historyNote(data){const start=data.tracking_start;if(!start)return "One count per new authenticated session. Eastern Time.";return data.start<=start?"Historical totals are incomplete (retained sessions only before tracking began "+formatDay(start)+"). Eastern Time.":"One count per new authenticated session. Eastern Time.";}
function attendanceNote(data,patrol){const recorded=data.eligibility_rule==="recorded-status";const skipped=Number(data.skipped_sheets)||0;return (patrol?(data.patrol_rate_rule==="snapshot-opportunities"?"Recorded participation: present ÷ (present + absent + unmarked). Excused entries are excluded.":"Present ÷ (present + absent). Excused and unmarked entries are excluded."):recorded?"One point per activity marked present. Troop meetings and PLC meetings are excluded.":"One point per recorded activity attended.")+(skipped?" "+skipped+(recorded?" "+(skipped===1?"sheet had":"sheets had")+" no present or absent entries.":" incomplete or unverified "+(skipped===1?"sheet was":"sheets were")+" excluded."):"")+" Eastern Time.";}
const monthNames=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function easternToday(){const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());return ["year","month","day"].map(k=>p.find(x=>x.type===k).value).join("-");}
function monthKey(year,index){return String(year).padStart(4,"0")+"-"+String(index+1).padStart(2,"0")+"-01";}
function monthLabel(key){return monthNames[Number(key.slice(5,7))-1]+" "+key.slice(0,4);}
function racePosition(rect,viewportWidth,viewportHeight,mobile=viewportWidth<=650){
  const width=Math.min(520,Math.max(0,viewportWidth-16));
  const left=Math.max(8,Math.min(rect.left+rect.width/2-width/2,viewportWidth-width-8));
  // Desktop opens near the announcement row; installed/mobile layouts stay below the card.
  const anchor=mobile?rect.bottom+8:rect.top-56;
  const top=Math.max(8,Math.min(anchor,viewportHeight-180));
  return {left,top,width,maxHeight:Math.max(0,viewportHeight-top-8)};
}
function create({client,el,getUnit,getActor,getGeneration}){
  const card=el("dashboard-login-race"),dialog=el("login-race-dialog"),week=el("login-race-week"),month=el("login-race-month"),day=el("login-race-day"),lanes=el("login-race-lanes"),personal=el("login-race-personal"),adults=el("login-race-adults"),metric=el("login-race-metric"),group=el("login-race-group");
  const monthPicker=el("login-race-month-picker"),monthGrid=el("login-race-month-grid"),prevYear=el("login-race-prev-year"),nextYear=el("login-race-next-year"),yearLabel=el("login-race-month-year");
  let mode="week",weekSerial=0,raceSerial=0,recording=null,active=false,selectedMonth="",today=easternToday(),pickerYear=Number(today.slice(0,4));
  function hideMonthPicker(focus=false){monthPicker.hidden=true;month.setAttribute("aria-expanded","false");if(focus)month.focus();}
  function paintMonthPicker(focusMonth=false){
    yearLabel.textContent=String(pickerYear);
    prevYear.disabled=pickerYear<=2000;nextYear.disabled=pickerYear>=Number(today.slice(0,4));
    monthGrid.replaceChildren();
    monthNames.forEach((label,index)=>{
      const key=monthKey(pickerYear,index),button=element("button","login-race-month-choice",label);
      button.type="button";button.dataset.month=key;button.disabled=key>today;
      button.setAttribute("aria-label",monthLabel(key));button.setAttribute("aria-pressed",String(key===selectedMonth));
      button.addEventListener("click",()=>{selectedMonth=key;hideMonthPicker(true);select("month");});
      monthGrid.append(button);
    });
    if(focusMonth)(monthGrid.querySelector('[aria-pressed="true"]:not(:disabled)')||monthGrid.querySelector('button:not(:disabled)'))?.focus();
  }
  function toggleMonthPicker(){if(!monthPicker.hidden){hideMonthPicker(true);return;}pickerYear=Number((selectedMonth||today).slice(0,4));monthPicker.hidden=false;month.setAttribute("aria-expanded","true");paintMonthPicker(true);}
  prevYear.addEventListener("click",()=>{if(!prevYear.disabled){pickerYear--;paintMonthPicker();}});
  nextYear.addEventListener("click",()=>{if(!nextYear.disabled){pickerYear++;paintMonthPicker();}});
  dialog.addEventListener("cancel",event=>{if(!monthPicker.hidden){event.preventDefault();hideMonthPicker(true);}});
  dialog.addEventListener("click",event=>{if(!monthPicker.hidden&&!monthPicker.contains(event.target)&&!month.contains(event.target))hideMonthPicker();});
  const scope=()=>({unit:getUnit(),actor:getActor(),generation:getGeneration()});
  const valid=s=>active&&s.unit&&s.actor&&s.unit===getUnit()&&s.actor===getActor()&&s.generation===getGeneration();
  const isLogin=()=>metric.value==="logins";
  const isPatrol=()=>!isLogin()&&group.value==="patrols";
  const boardLabel=()=>metric.value==="meetings"?"Troop Meetings":"Troop Activities";
  const scoreLabel=n=>isPatrol()?String(Number(n))+"%":String(n);
  function resetBoard(){metric.value="logins";group.value="scouts";group.hidden=true;adults.closest("label").hidden=false;}
  function clearRace(){lanes.replaceChildren();personal.hidden=true;el("login-race-period").textContent="";el("login-race-status").textContent="";}
  function positionDialog(){const r=racePosition(card.getBoundingClientRect(),window.innerWidth,window.innerHeight,document.body.classList.contains("mobile-basecamp")||window.innerWidth<=650);Object.assign(dialog.style,{left:r.left+"px",top:r.top+"px",right:"auto",bottom:"auto",width:r.width+"px",maxHeight:r.maxHeight+"px"});}
  function close(){raceSerial++;hideMonthPicker();if(dialog.open)dialog.close();clearRace();}
  function reset(){active=false;weekSerial++;close();recording=null;card.hidden=true;el("login-race-week-rank").textContent="—";el("login-race-card-label").textContent="View leaderboard →";day.value="";day.removeAttribute("max");day.removeAttribute("min");adults.checked=false;mode="week";selectedMonth="";today=easternToday();resetBoard();}
  function setFilters(){week.setAttribute("aria-pressed",String(mode==="week"));month.setAttribute("aria-pressed",String(mode==="month"));month.textContent=mode==="month"&&selectedMonth?monthLabel(selectedMonth):"Month";day.parentElement.classList.toggle("selected",mode==="since");el("login-race-date-label").textContent=mode==="since"?"Since "+formatDay(day.value):"Since";group.hidden=isLogin();adults.closest("label").hidden=!isLogin();el("login-race-subtitle").textContent=isLogin()?(adults.checked?"Scout & Adult Logins":"Scout Logins"):(isPatrol()?"Patrol · ":"Scout · ")+boardLabel();el("login-race-column-name").textContent=isLogin()?(adults.checked?"MEMBER":"SCOUT"):isPatrol()?"PATROL":"SCOUT";el("login-race-column-count").textContent=isLogin()?"LOGINS":isPatrol()?"RATE":"COUNT";el("login-race-personal-title").textContent=isPatrol()?"Your patrol’s position":"Your position";}
  function configureDate(data){if(data?.today){today=data.today;day.max=today;if(!monthPicker.hidden)paintMonthPicker();}day.removeAttribute("min");}
  function rankLabel(mine){return mine?.rank?"#"+mine.rank:"—";}
  function updateCard(data){configureDate(data);el("login-race-week-rank").textContent=rankLabel(data.mine);el("login-race-card-label").textContent=data.mine?"Logins · This week":"View leaderboard →";}
  async function query(s,period,date,includeAdults=false){
    const args={p_unit_id:s.unit,p_period:period,p_day:period==="since"||period==="month"?date:null};
    const result=await client.rpc("get_toolbox_login_race_v2",{...args,p_include_adults:includeAdults});
    if(period!=="since"&&!includeAdults&&!(period==="month"&&date)&&["PGRST202","42883"].includes(result.error?.code))return client.rpc("get_toolbox_login_race",args);
    return result;
  }
  async function refreshWeek(){
    if(!active)return;
    const s=scope(),request=++weekSerial;
    try{
      if(recording)await recording;
      if(!valid(s)||request!==weekSerial)return;
      const {data,error}=await query(s,"week",null);
      if(!valid(s)||request!==weekSerial)return;
      if(error||!data){el("login-race-card-label").textContent="View leaderboard →";return;}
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
    const rows=Array.isArray(data.rows)?data.rows:[], max=isPatrol()?100:Math.max(0,...rows.map(r=>Number(r.count)||0));
    lanes.replaceChildren();
    for(const r of rows){
      const row=element("div","login-race-lane"+(r.self?" is-self":""));
      const who=element("div","login-race-who"),rank=element("span","login-race-rank"+(r.rank===1?" first":""),r.rank);
      const name=element("div","login-race-name",r.name);if(r.self||r.member_type==="adult")name.append(element("small","",r.self&&r.member_type==="adult"?"You · Adult":r.self?(isPatrol()?"Your patrol":"You"):"Adult"));
      who.append(rank,name);
      const track=element("div","login-race-track");track.setAttribute("aria-hidden","true");
      const progress=element("span","login-race-progress"),runner=element("span","login-race-runner"),finish=element("span","login-race-finish");
      const pos=lanePercent(Number(r.count)||0,max);progress.style.width=pos+"%";runner.style.left=pos+"%";runner.innerHTML=hiker;
      track.append(progress,finish,runner);
      row.append(who,track,element("strong","login-race-count",scoreLabel(r.count)));lanes.append(row);
    }
    if(!rows.length)lanes.append(element("p","login-race-empty",isLogin()?(data.tracking_start&&data.start<=data.tracking_start?"No retained login records for this period. Older history may be incomplete.":"No recorded "+(adults.checked?"member":"scout")+" logins for this period yet."):data.skipped_sheets&&data.eligibility_rule!=="recorded-status"?"No eligible attendance standings yet. Incomplete sheets are not counted.":"No recorded participation for this period yet."));
    personal.hidden=!data.mine;
    if(data.mine){const count=Number(data.mine.count)||0;el("login-race-personal-count").textContent=isLogin()?count+" "+(count===1?"login":"logins")+" in this period":isPatrol()?scoreLabel(count)+(data.patrol_rate_rule==="snapshot-opportunities"?" recorded participation in this period":" attendance in this period"):count+" "+(count===1?"activity":"activities")+" attended in this period";el("login-race-personal-rank").textContent=rankLabel(data.mine);}
    el("login-race-status").textContent=isLogin()?historyNote(data)+(Number(data.unattributed_events)>0?" Some retained sessions cannot be linked to a historical member.":""):attendanceNote(data,isPatrol());
    if(isLogin()){if(mode==="week"&&!adults.checked)updateCard(data);}
  }
  async function load(){
    const s=scope(),request=++raceSerial,period=mode,date=period==="month"?selectedMonth:day.value,includeAdults=adults.checked,board=metric.value,grouping=group.value;
    clearRace();setFilters();el("login-race-status").textContent="Loading race…";
    try{
      if(recording)await recording;
      if(!valid(s)||request!==raceSerial||!dialog.open)return;
      const {data,error}=await (board==="logins"?query(s,period,date,includeAdults):client.rpc("get_toolbox_attendance_leaderboard",{p_unit_id:s.unit,p_metric:board,p_group:grouping,p_period:period,p_day:period==="since"||period==="month"?date:null}));
      if(!valid(s)||request!==raceSerial||!dialog.open)return;
      if(error||!data||(period==="month"&&date&&data.start!==date))throw Error("unavailable");
      render(data);
    }catch{if(valid(s)&&request===raceSerial&&dialog.open)el("login-race-status").textContent="Leaderboard is not available yet. Try again later.";}
  }
  function select(p){mode=p;hideMonthPicker();if(p!=="since")day.value="";void load();}
  card.addEventListener("click",()=>{if(!active)return;if(dialog.open){close();return;}mode="week";selectedMonth="";day.value="";resetBoard();adults.checked=false;if(card.getBoundingClientRect().bottom>window.innerHeight-200)card.scrollIntoView({block:"start",inline:"nearest",behavior:"instant"});positionDialog();dialog.showModal();positionDialog();void load();});
  el("login-race-close").addEventListener("click",close);
  dialog.addEventListener("close",()=>{raceSerial++;hideMonthPicker();clearRace();if(!card.hidden&&!el("dashboard-panel").hidden)card.focus();});
  adults.addEventListener("change",()=>void load());
  metric.addEventListener("change",()=>void load());group.addEventListener("change",()=>void load());
  window.addEventListener("resize",()=>{if(dialog.open)positionDialog();});
  week.addEventListener("click",()=>select("week"));month.addEventListener("click",toggleMonthPicker);
  day.addEventListener("change",()=>select(day.value?"since":"week"));
  day.addEventListener("click",()=>{try{day.showPicker?.();}catch{/* native control remains available */}});
  return {start,refreshWeek,close,reset};
}
if(typeof module!=="undefined"&&module.exports)module.exports={formatDay,lanePercent,historyNote,racePosition,attendanceNote,monthKey,monthLabel};
else root.createBasecampLoginRace=create;
})(typeof globalThis!=="undefined"?globalThis:this);
