"use strict";
// All data comes from the same authorized, recorded-attendance projection.
window.createBasecampPatrolAttendance=function({client,el,icon,getUnit,getGeneration,go,pageState}){
 const P=window.BasecampPortfolio,periods=window.BasecampPeriods;
 const panel=el("patrol-center-panel"),home=el("patrol-home-grid"),report=el("patrol-attendance-report"),summary=el("patrol-attendance-summary"),links=el("patrol-attendance-links");
 const titles={summary:"Attendance Summary",meetings:"Troop Meeting Attendance",activities:"Troop Activity Attendance"};
 const source="Source: recorded troop attendance. Eligible unmarked Scouts count as absent; excused, unrecorded and ineligible opportunities are excluded. Historical patrol assignments are used when available.";
 let serial=0;
 const node=(tag,cls="",value)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n;};
 const button=(value,fn,cls="av-back")=>{const b=node("button",cls,value);b.type="button";b.addEventListener("click",fn);return b;};
 const tally=(rows,historical=false)=>rows.reduce((a,r)=>({count:a.count+(historical?Number(r.attended):Number(r.status==="present")),total:a.total+(historical?Number(r.total):1)}),{count:0,total:0});
 const rate=t=>t.total?Math.round(1000*t.count/t.total)/10:null;
 const percent=t=>t.total?rate(t)+"%":"No records";
 const format=t=>t.total?percent(t)+" · "+t.count+" of "+t.total:"No records";
 function metric(name,t){
  const n=node("div","av-metric");n.append(node("small","",name),node("strong","",format(t)));
  if(t.total){const bar=node("progress","av-meter");bar.max=100;bar.value=rate(t);bar.setAttribute("aria-label",name);n.append(bar);}
  return n;
 }
 function close(){serial++;panel.classList.remove("av-full");report.replaceChildren();report.hidden=true;home.hidden=false;summary.replaceChildren();links.replaceChildren();}
 function bounds(key){
  const today=periods.easternToday(),r=periods.periodRequest(key,today);
  const [y,m]=r.day.split("-").map(Number);
  return [r.day,r.period==="month"?[today,new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)].sort()[0]:today];
 }
 async function open(patrol,label,tool){
  close();const request=serial,unit=getUnit(),generation=getGeneration();
  const view=typeof tool==="string"&&tool.startsWith("attendance:")?tool.slice(11):"home";
  const isHome=!titles[view],key="patrol-attendance:"+patrol+":"+view;
  const state={period:"last-12",sort:"name",type:"",scout:"",...(!isHome?pageState?.get(key):{})};
  let data=null;
  const live=()=>request===serial&&unit===getUnit()&&generation===getGeneration()&&!panel.hidden;
  const active=()=>request===serial&&unit===getUnit()&&generation===getGeneration();
  const save=()=>pageState?.set(key,{...state});
  function change(prop,value){state[prop]=value;if(prop==="period")state.type="";save();if(prop==="period")void open(patrol,label,tool);else render();}
  if(isHome){
   for(const [id,title] of Object.entries(titles)){
    const b=button("",()=>go(id,patrol),"av-resource"),i=node("span","av-icon");i.append(icon(id==="summary"?"calendar":id==="meetings"?"people":"tent"));b.append(i,node("span","",title));links.append(b);
   }
   summary.append(node("small","","Last 12 Months"),node("p","","Loading attendance…"));
  }else{home.hidden=true;report.hidden=false;render();}
  if(!unit||!patrol){if(isHome)summary.replaceChildren(node("small","","Attendance unavailable."));return;}
  try{
   const [first,last]=bounds(state.period);
   const result=await client.rpc("get_toolbox_patrol_attendance_report",{p_unit_id:unit,p_patrol_id:patrol,p_first:first,p_last:last});
   if(!active())return;
   if(result.error)throw result.error;
   data=result.data;
   if(!data||!Array.isArray(data.history)||!Array.isArray(data.members)||!Array.isArray(data.rows))throw Error("Invalid attendance response");
   const defs=window.BasecampAnnualModel.catalogMap(data);
   data.history=data.history.map(r=>P.attendanceType(r,defs)).filter(Boolean);
   data.rows=data.rows.map(r=>P.attendanceType(r,defs)).filter(Boolean);
   if(isHome){
    summary.replaceChildren(node("small","","Last 12 Months"),metric("Troop Meetings",tally(data.history.filter(r=>r.meeting),true)),metric("Troop Activities",tally(data.history.filter(r=>!r.meeting),true)));
   }else render();
  }catch(error){if(active()){const msg=node("p","","Attendance unavailable. Please try again.");msg.setAttribute("role","status");if(isHome)summary.replaceChildren(msg);else report.append(msg);}}
  function render(){
   if(!active())return;
   const full=panel.classList.contains("av-full");
   report.replaceChildren();
   const toolbar=node("div","av-toolbar"),actions=node("div","av-actions");
   const fullscreen=button(full?"Exit Full Screen":"Full Screen",()=>{panel.classList.toggle("av-full");render();});fullscreen.setAttribute("aria-pressed",String(full));
   const print=button("Print",()=>output(false)),pdf=button("PDF",()=>output(true));
   print.disabled=pdf.disabled=!data;
   actions.append(print,pdf,fullscreen);toolbar.append(button("← Back",()=>go("home",patrol)),node("h2","",titles[view]),actions);report.append(toolbar);
   const top=node("div","av-top"),controls=node("div","patrol-report-controls");top.append(node("strong","av-name",label),controls);report.append(top);
   function picker(name,options,value,fn){
    const l=node("label","",name),s=node("select","av-picker");s.setAttribute("aria-label",name);
    for(const [id,text] of options)s.add(new Option(text,id));s.value=value;if(s.selectedIndex<0)s.selectedIndex=0;s.addEventListener("change",()=>fn(s.value));l.append(s);controls.append(l);
   }
   picker("Reporting Period",Object.entries(periods.periodLabels),state.period,v=>change("period",v));
   if(!data){report.append(node("p","","Loading attendance…"));return;}
   const selected=r=>view==="summary"||r.meeting===(view==="meetings");
   const historical=data.history.filter(selected),individual=data.rows.filter(selected);
   const types=new Map();for(const r of [...historical,...individual])if(!r.meeting)types.set(r.type,r.name||r.code);
   if(view==="activities")picker("Activity Type",[["","All Activity Types"],...[...types].sort((a,b)=>a[1].localeCompare(b[1]))],state.type,v=>change("type",v));
   picker("Scout",[["","All Scouts"],...data.members.map(m=>[m.id,m.name])],state.scout,v=>change("scout",v));
   const filtered=r=>view!=="activities"||!state.type||r.type===state.type;
   const hist=historical.filter(filtered),rows=individual.filter(filtered),shown=data.members.filter(m=>!state.scout||m.id===state.scout);
   const totals=node("div","av-metrics av-gold");if(view!=="activities")totals.append(metric("Troop Meetings",tally(hist.filter(r=>r.meeting),true)));if(view!=="meetings")totals.append(metric("Troop Activities",tally(hist.filter(r=>!r.meeting),true)));report.append(totals);
   const sections=[], add=(heading,headers,body,empty="No recorded attendance.")=>{
    sections.push({heading,headers,rows:body,empty});
    const block=node("section","av-block"),wrap=node("div","av-table"),table=node("table","patrol-detail-table"),thead=node("thead"),tr=node("tr"),tbody=node("tbody");
    block.append(node("h3","",heading));
    if(!body.length){block.append(node("p","",empty));report.append(block);return;}
    for(const h of headers){const th=node("th","",h);th.scope="col";tr.append(th);}thead.append(tr);table.append(thead,tbody);
    for(const row of body){const tr=node("tr");for(const cell of row)tr.append(node("td","",cell));tbody.append(tr);}
    wrap.append(table);block.append(wrap);report.append(block);
   };
   add("Patrol Attendance",["Category","Attended","Total","Rate"],[...(view!=="activities"?[["Troop Meetings",tally(hist.filter(r=>r.meeting),true)]]:[]),...(view!=="meetings"?[["Troop Activities",tally(hist.filter(r=>!r.meeting),true)]]:[])].map(([name,t])=>[name,t.count,t.total,percent(t)]));
   if(view!=="meetings")add("Activity Breakdown",["Activity Type","Attended","Total","Rate"],[...types].filter(([id])=>!state.type||id===state.type).sort((a,b)=>a[1].localeCompare(b[1])).map(([id,name])=>{const t=tally(hist.filter(r=>!r.meeting&&r.type===id),true);return [name,t.count,t.total,percent(t)];}));
   const scouts=shown.map(m=>{const own=rows.filter(r=>r.member_id===m.id);return {m,meeting:tally(own.filter(r=>r.meeting)),activity:tally(own.filter(r=>!r.meeting)),total:tally(own)};});
   const sortOptions=[["name","Scout name"],["high","Highest attendance"],["low","Lowest attendance"]];
   picker("Sort Scouts",sortOptions,state.sort,v=>change("sort",v));
   scouts.sort((a,b)=>{const ar=rate(a.total),br=rate(b.total);return (state.sort==="name"?0:ar===null?Number(br!==null):br===null?-1:state.sort==="high"?br-ar:ar-br)||a.m.name.localeCompare(b.m.name);});
   add("Scout Attendance",["Scout",...(view!=="activities"?["Troop Meetings"]:[]),...(view!=="meetings"?["Troop Activities"]:[])],scouts.map(s=>[s.m.name,...(view!=="activities"?[format(s.meeting)]:[]),...(view!=="meetings"?[format(s.activity)]:[])]),"No Scouts in this patrol.");
   add("Historical Patrol Events",["Date","Event","Attended","Total","Rate"],hist.map(r=>[periods.formatDay(r.date),r.title,r.attended,r.total,percent(tally([r],true))]));
   const nameMap=new Map(shown.map(m=>[m.id,m.name]));
   add("Individual Event Attendance",["Date","Event","Scout","Status"],rows.filter(r=>nameMap.has(r.member_id)).map(r=>[periods.formatDay(r.date),r.title,nameMap.get(r.member_id),r.status==="present"?"Present":"Absent"]));
   report.append(node("p","patrol-attendance-source",source+" Scouts’ individual history follows them when they change patrols. Missing roster entries are not assumed eligible."));
   function output(download){if(live())window.BasecampPortfolioOutput.render({title:label+" — "+titles[view],intro:periods.periodLabels[state.period],sections,source},download);}
  }
 }
 panel.addEventListener("keydown",e=>{if(e.key==="Escape"&&panel.classList.contains("av-full"))report.querySelector('[aria-pressed="true"]')?.click();});
 return {open,close};
};
