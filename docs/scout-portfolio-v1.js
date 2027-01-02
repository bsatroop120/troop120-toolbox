"use strict";
// The same rows feed the interactive reports and the local Letter renderer.
window.BasecampPortfolio=(()=>{
 const SB=window.BasecampScoutbookOverlay, editions=window.BasecampMeritBadgeEditions;
 const titles={home:"My Advancement",progress:"Rank Progress",rank:"Outstanding Rank Requirements",history:"Rank History",
  badges:"Merit Badges in Progress",badge:"Outstanding Merit Badge Requirements",eagle:"Eagle Merit Badge Progress",earned:"Earned Merit Badges",
  summary:"Attendance Summary",meetings:"Troop Meeting Attendance",activities:"Troop Activity Attendance"};
 const groups=[
  ["Rank Advancement","green",[["progress","award"],["rank","list"],["history","calendar"]]],
  ["Merit Badges","blue",[["badges","book"],["badge","list"],["eagle","tent"],["earned","award"]]],
  ["Attendance","gold",[["summary","calendar"],["meetings","people"],["activities","tent"]]],
  ["Sites & Resources","purple",[]]
 ];
 const pct=n=>Number.isFinite(n)?n+"%":"—";
 const ratio=(n,d)=>d?Math.round(100*n/d):null;
 const alpha=(a,b)=>a.title.localeCompare(b.title);
 const byDate=(a,b,sign=1)=>a.started&&b.started?sign*a.started.localeCompare(b.started)||alpha(a,b):Number(!a.started)-Number(!b.started)||alpha(a,b);
 const age=(start,end)=>{
  if(!start||!end||start>end)return "—";
  const days=(Date.parse(end)-Date.parse(start))/86400000;
  return days+(days===1?" day":" days");
 };
 function attendanceType(r,defs,calendar=BasecampAnnualModel){
  const key=calendar.classify(r,defs);
  // New projections already share the server's eligibility/classification.
  // Retain the prior fallback for older deployments and fixture data.
  if(typeof r.meeting!=="boolean"&&(["noMeeting","leadership"].includes(key)||calendar.isCancellationTitle(r)))return null;
  const meeting=typeof r.meeting==="boolean"?r.meeting:r.code==="troop-meeting"||key==="meeting";
  const type=r.matched||r.override_type?key:"sheet:"+r.code;
  return {...r,meeting,type,name:defs[type]?.label||r.name};
 }
 function attendance(data,period,today,calendar=BasecampAnnualModel){
  if(!data||!Array.isArray(data.rows)||!Array.isArray(data.types))return null;
  const range=window.BasecampPeriods.periodRequest(period,today),defs=calendar.catalogMap(data);
  const rows=[],types=new Map();
  for(const r of data.rows){
   if(!["present","absent"].includes(r.status)||r.date>today||r.date<range.day||
    (range.period==="month"&&r.date.slice(0,7)!==range.day.slice(0,7)))continue;
   const item=attendanceType(r,defs,calendar);
   if(!item)continue;
   const {meeting,type,name}=item;
   rows.push(item);
   if(!meeting){
    if(!types.has(type))types.set(type,{name,rows:[]});
    types.get(type).rows.push(item);
   }
  }
  return {rows,types,meetings:rows.filter(x=>x.meeting),activities:rows.filter(x=>!x.meeting)};
 }
 function stats(rows){
  const count=rows.filter(x=>x.status==="present").length,total=rows.length;
  return {count,total,value:ratio(count,total)};
 }
 function badgeDetails(b,library){
  const d=editions.select(library.current,library.history,b,b.id,SB.key);
  const states=SB.requirementStates(b,d?.effective_from,d?.requirements);
  const rows=(d?.requirements||[]).filter(q=>["incomplete","choice"].includes(states.get(q.id)));
  const known=d?.requirements?.length&&states.size===d.requirements.length&&![...states.values()].includes("choice");
  return {rows,completed:known?(states.size-rows.length)+" of "+states.size:"—"};
 }
 function eagleSlots(official){
  if(!official)return [];
  const earned=SB.rankBadgeCredit(official,"Eagle").required;
  return SB.groups.map(ids=>{
   const first=earned.find(b=>ids.includes(b.id));
   const active=ids.map(id=>official.badges.get(id)).filter(b=>b&&!b.earned);
   return {ids,first,active,status:first?"Earned":active.length?"In Progress":"Not Started"};
  });
 }
 const label=(text,sub="",target=null)=>({text:String(text),sub,target});
 const meter=n=>({text:pct(n),percent:n});
 const block=(heading,headers,rows,empty="No records available.")=>({heading,headers,rows,empty});
 function report(ctx,view,state,portfolio=false){
  const {official:m,catalog,rankPercent,workbooks,library,att,today}=ctx;
  const sections=[],all=[...(m?.badges.values()||[])],partial=all.filter(b=>!b.earned).sort(byDate);
  const earned=all.filter(b=>b.earned).sort(alpha),slots=eagleSlots(m);
  const credits=new Set(slots.map(x=>x.first?.id).filter(Boolean));
  const required=b=>b.earned?credits.has(b.id):SB.eagle(b.id);
  const workbook=b=>!b.earned||workbooks.some(w=>SB.key(w.badge_key)===b.id)?"mb:"+b.id:null;
  const badge=b=>label(b.title,required(b)?"Eagle-required":"Elective",workbook(b));
  const ranks=SB.ranks,remaining=m?ranks.slice(ranks.indexOf(m.highest)+1):[];
  const date=window.BasecampPeriods.formatDay;
  const rankData=r=>m.rankData.get(r);
  const recorded=r=>rankData(r)?.earned;
  const done=m?ranks.filter(recorded):[];
  const hasRanks=m&&ranks.some(r=>recorded(r)||rankData(r).rows.size);
  const codes=b=>(b.remainingReports||[]).map(x=>x.year+(x.stale?" (previous)":"")+" · "+(x.remaining||"No codes reported")).join(" / ")||"Not reported";
  const unavailable="Scoutbook data unavailable.";
  if(portfolio||view==="progress"){
   const list=state.completed&&!portfolio?ranks:remaining;
   sections.push(block("Rank Advancement",["Rank","Progress","Requirements"],hasRanks?list.map(r=>{
    const p=SB.rankProgress(m,r),d=recorded(r);
    return [label(r,d?"Earned "+d.label:p.total?p.done+" of "+p.total+" completion items":"Not reported",r),
     meter(rankPercent(m,r)),d?"Complete":{...label("Outstanding requirements","","av/rank"),rank:r}];
   }):[],hasRanks?"All ranks earned.":unavailable));
  }
  if(portfolio||view==="rank"){
   const selection=portfolio?m?.next:state.rank;
   for(const r of remaining.filter(r=>selection==="all"||r===selection)){
    const rows=[],badges=SB.rankBadgeCredit(m,r);
    const byId=new Map(catalog[r].map(([id,name,hint])=>[id,name+" — "+hint]));
    const reported=rankData(r).rows;
    if(hasRanks)for(const q of SB.rankRequirementRows(m,r)){
     if(q.date||q.id.startsWith("3.")&&badges)continue;
     rows.push([q.id,byId.get(q.id)||q.label||"Check workbook"]);
    }
    if(hasRanks&&badges&&!reported.get("3")?.date){
     const req=badges.requiredTotal-badges.required.length,other=badges.otherTotal-badges.other.length;
     if(req||other)rows.splice(Math.min(rows.filter(x=>parseInt(x[0])<3).length,rows.length),0,["3",byId.get("3")+" · "+req+" Eagle-required and "+other+" other badges remaining"]);
    }
    const part=block("Outstanding Requirements — "+r,["No.","Requirement"],rows,reported.size?"No outstanding items reported.":"No requirement rows reported.");
    part.workbook=r;part.percent=rankPercent(m,r);sections.push(part);
   }
   if(!remaining.length)sections.push(block("Outstanding Requirements",[],[],m?"All ranks earned.":unavailable));
  }
  if(portfolio||view==="badges"){
   const sort={newest:(a,b)=>byDate(a,b,-1),alpha,eagle:(a,b)=>Number(required(b))-Number(required(a))||alpha(a,b),
    high:(a,b)=>(b.percent??-1)-(a.percent??-1)||alpha(a,b),low:(a,b)=>(a.percent??101)-(b.percent??101)||alpha(a,b)};
   const rows=partial.slice().sort(sort[state.sort]||byDate).map(b=>{
    const info=badgeDetails(b,library);
    const row=[badge(b),date(b.started)||"—",info.completed,meter(b.percent)];
    if(portfolio)row.push(codes(b));
    return row;
   });
   sections.push(block("Merit Badges in Progress",["Merit badge","Started","Completed","Progress",...(portfolio?["Outstanding codes"]:[])],rows,m?"No in-progress badges reported.":unavailable));
  }
  if(view==="badge"){
   const b=partial.find(b=>b.id===state.badge);
   const part=block(b?.title||"Merit Badges",["No.","Requirement"],b?badgeDetails(b,library).rows.map(q=>[q.number,q.description||q.hint]):[],b?"No matching requirement text available. Refer to the Scoutbook codes.":m?"No badges in progress.":unavailable);
   if(b){part.note="Scoutbook · "+codes(b);part.workbook=workbook(b);part.percent=b.percent;}
   sections.push(part);
  }
  if(portfolio||view==="eagle"){
   for(const status of ["In Progress","Not Started","Earned"]){
    const rows=slots.filter(x=>x.status===status).map(({ids,first,active})=>{
     const badges=first?[first]:active;
     const rest=ids.filter(id=>!badges.some(b=>b.id===id));
     const choices=badges.map(b=>label(b.title,"Eagle-required",workbook(b)));
     if(rest.length)choices.push(label((badges.length?"Alternative · ":"")+rest.map(SB.title).join(" / "),badges.length?"":"Eagle-required"));
     return [choices,first?first.earned.label:active.length?active.map(b=>meter(b.percent)):"Not started"];
    });
    sections.push(block((portfolio?"Eagle Merit Badges · ":"")+status,["Merit badge","Status"],rows,m?"None":unavailable));
   }
   if(portfolio&&m)sections.at(-3).note=m.required+" of "+slots.length+" required slots earned.";
  }
  if(portfolio||["summary","meetings","activities"].includes(view)){
   const summary=portfolio||view==="summary",activity=view==="activities";
   const period=window.BasecampPeriods.periodLabels[state.period];
   const statRow=(name,rows)=>{
    const {count,total,value}=stats(rows);
    return [name,total?count+" of "+total+" events":"No records",meter(value)];
   };
   const missing=att?"No recorded attendance in this period.":"Attendance unavailable.";
   if(summary)sections.push(block("Attendance · "+period,["Type","Events Attended","Rate"],att?.rows.length?
    [statRow("Troop Meetings",att.meetings),statRow("Troop Activities",att.activities),statRow("Combined",att.rows)]:[],missing));
   else{
    if(activity)sections.push(block("Attendance by Activity Type",["Activity type","Events Attended","Rate"],
     [...(att?.types||[])].map(([key,t])=>statRow({text:t.name,filter:key},t.rows)),missing));
    const list=att?.[view]||[];
    sections.push(block((activity?"Activity Details":"Meeting Details")+" · "+period,["Date",activity?"Activity":"Meeting",...(activity?["Type"]:[]),"Status"],
     list.filter(r=>!activity||!state.type||r.type===state.type).map(r=>[date(r.date),r.title,...(activity?[r.name]:[]),r.status==="present"?"Attended":"Absent"]),missing));
   }
  }
  if(portfolio||view==="earned")sections.push(block("Earned Merit Badges",["Merit badge","Date earned"],earned.map(b=>[badge(b),b.earned.label]),m?"No earned merit badges reported.":unavailable));
  if(portfolio||view==="history"){
   sections.push(block("Rank History",["Rank","Date earned","Time in rank"],done.map(r=>{
    const next=ranks[ranks.indexOf(r)+1],d=recorded(r);
    return [label(r,"",r),d.label,age(d.iso,r===m.highest?today:next&&recorded(next)?.iso)];
   }),m?"No rank dates reported.":unavailable));
  }
  if(portfolio)sections.push({heading:"Conference Notes",notes:true,rows:[]});
  return sections;
 }
 const node=(tag,cls="",text)=>{
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text!==undefined)el.textContent=text;
  return el;
 };
 function button(text,handler,cls="av-link"){
  const b=node("button",cls,text);b.type="button";b.addEventListener("click",handler);return b;
 }
 function bar(value,name){
  const p=node("progress","av-meter");p.max=100;p.value=value;p.setAttribute("aria-label",name);return p;
 }
 function metric(name,value,n){
  const b=node("div","av-metric");b.append(node("small","",name),node("strong","",value));
  if(Number.isFinite(n))b.append(bar(n,name));return b;
 }
 function metrics(...items){
  const b=node("div","av-metrics");b.append(...items.map(x=>metric(...x)));return b;
 }
 function participation(name,rows){
  if(!rows)return metric(name,"Unavailable");
  const {count,total,value}=stats(rows);
  return metric(name,total?count+" of "+total+" events — "+pct(value):"No records",value);
 }
 function picker(name,items,value,change){
  const select=node("select","av-picker");select.setAttribute("aria-label",name);
  for(const [id,label] of items)select.add(new Option(label,id));
  select.value=value;select.addEventListener("change",()=>change(select.value));return select;
 }
 function close(){
  const panel=document.getElementById("advancement-panel");
  panel?.classList.remove("av-full");
  window.BasecampPortfolioOutput.clear();
 }
 function mount(context){
  const {holder,scout,official:m,view,go,back,client,unit,el,icon,workbooks,rankPercent,getCatalog,getHistoricalCatalog,getStudy,pageState}=context;
  const home=view==="home",panel=el("advancement-panel"),choice=el("advancement-review-choice");
  const screen=node("div","av-screen"),body=node("div","av-body"),actions=node("div","av-actions");
  const key="portfolio:"+scout.scout_id+":"+view;
  const state={period:"last-12",sort:"oldest",completed:false,type:"",...pageState?.get(key)};
  const periods=window.BasecampPeriods,today=periods.easternToday();
  const remaining=m?SB.ranks.slice(SB.ranks.indexOf(m.highest)+1):SB.ranks;
  const active=[...(m?.badges.values()||[])].filter(b=>!b.earned).sort(byDate);
  if(!remaining.includes(state.rank)&&state.rank!=="all")state.rank=m?.next;
  if(!active.some(b=>b.id===state.badge))state.badge=active[0]?.id;
  let data,library={},printing=false,parts=[],attendanceBox,unitLabel=el("access-loading-unit")?.textContent||"";
  const live=()=>context.current()&&holder.contains(screen);
  const date=stamp=>stamp?new Date(stamp).toLocaleDateString("en-US",{timeZone:"America/New_York",dateStyle:"medium"}):"Unavailable";
  const source="Advancement source: Scoutbook · Last Scoutbook import · "+date(m?.uploaded)+(m?.stale?" (previous report)":"")+(m?.mbUploaded?" · Merit badges · "+date(m.mbUploaded):"");
  const signoff=["summary","meetings","activities"].includes(view)?"Attendance · BASE C.A.M.P.":source;
  const header=node("div","av-person"),identity=node("div","av-identity");
  const avatar=node("span","av-avatar",scout.display_name.split(/\s+/).map(s=>s[0]).slice(0,2).join("").toUpperCase());
  avatar.setAttribute("aria-hidden","true");
  // The header exposes only the authenticated account’s existing Google picture.
  // Never reuse it for a different Scout selected by a parent or leader.
  if(context.ownPhoto){
   const img=node("img");img.alt="";img.referrerPolicy="no-referrer";
   img.addEventListener("load",()=>{if(live())avatar.replaceChildren(img);},{once:true});
   img.src=context.ownPhoto;
  }
  const status=node("div","av-current",m?.highest?(m.highest==="Scout"?"Scout":m.highest+" Scout"):m?"No rank earned":"Rank unavailable");
  if(m?.next)status.append(" · Next Rank: ",button(m.next,()=>go(m.next)));
  identity.append(node("strong","av-name",scout.display_name),status);
  header.append(avatar,identity,choice);
  const tool=(name,run,symbol)=>{
   const b=button("",run,"av-tool");b.title=name;b.setAttribute("aria-label",name);
   const svg=icon("list");svg.querySelector("path").setAttribute("d",symbol);b.append(svg);return b;
  };
  function setFull(on){
   panel.classList.toggle("av-full",on);
   full.title=on?"Exit Full Screen":"Full Screen";full.setAttribute("aria-label",full.title);
   full.setAttribute("aria-pressed",String(on));
  }
  const full=tool("Full Screen",()=>setFull(!panel.classList.contains("av-full")),"M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6");
  const print=tool("Print",()=>output(false),"M6 9V3h12v6 M6 17H3V9h18v8h-3 M6 14h12v7H6z");
  const pdf=tool("Download PDF",()=>output(true),"M12 3v12 M7 10l5 5 5-5 M3 16v5h18v-5");
  actions.append(print,pdf);
  holder.append(screen);
  if(!home){
   const toolbar=node("div","av-toolbar");
   toolbar.append(button("← Back",back,"av-back"),node("h2","",titles[view]),actions);
   actions.append(full);screen.append(toolbar);
   screen.addEventListener("keydown",e=>{if(e.key==="Escape")setFull(false);});
  }
  const top=node("div","av-top");top.append(header);screen.append(top,body);
  if(m?.reported&&m.reported!==m.highest)top.append(node("small","","Reported rank differs from earned dates. Verify in Scoutbook."));
  const save=()=>pageState?.set(key,state);
  function change(prop,value){
   state[prop]=value;if(prop==="period")state.type="";
   save();draw();
   body.querySelector('[data-control="'+prop+'"]')?.focus({preventScroll:true});
  }
  function filter(parent,prop,name,options){
   const control=picker(name,options,state[prop],value=>change(prop,value));control.dataset.control=prop;parent.append(control);
  }
  function draws(rows){
   attendanceBox.replaceChildren();
   if(rows===undefined){attendanceBox.append(node("small","","Loading attendance…"));return;}
   attendanceBox.append(node("small","","Last 12 Months"),participation("Troop Meetings",rows?.meetings),participation("Troop Activities",rows?.activities));
  }
  function landing(){
   if(m?.highest==="Eagle")top.append(metric("Eagle Scout earned "+m.rankData.get("Eagle").earned.label,"All ranks completed · 100%"));
   else{
    const strip=node("div","av-strip");strip.classList.toggle("av-many",remaining.length>4);
    for(const r of remaining){
     const n=m?rankPercent(m,r):null,b=button("",()=>go(r),"av-tile");
     const name=node("span","av-rank-label");
     b.setAttribute("aria-label",r+" workbook · "+(n===null?"Progress unavailable":pct(n)));
     const short={Scout:"Scout",Tenderfoot:"TF","Second Class":"SC","First Class":"FC",Star:"Star",Life:"Life",Eagle:"Eagle"};
     const narrow={Scout:"S",Tenderfoot:"TF","Second Class":"SC","First Class":"FC",Star:"St",Life:"L",Eagle:"E"};
     name.append(node("span","av-full-name",r),node("span","av-abbreviation",short[r]),node("span","av-narrow",narrow[r]));
     b.append(name,node("strong","",pct(n)));
     const meter=n!==null?bar(n,r):node("span","av-meter");
     if(n===null)meter.setAttribute("aria-hidden","true");
     b.append(meter);
     b.title="Open "+r+" workbook";strip.append(b);
    }
    top.append(strip);
   }
   const grid=node("div","av-grid");body.append(grid);
   for(const [title,tone,items] of groups){
    const card=node("section","av-card av-"+tone),h=node("h3","",title);
    card.append(h);grid.append(card);
    const summary=node("div","av-card-summary");
    if(tone==="green")summary.append(metric("Highest rank earned",m?.highest||(m?"None recorded":"Unavailable")));
    if(tone==="blue"){
     const count=SB.groups.length,n=m?ratio(m.required,count):null;
     summary.append(metrics(["In progress",m?active.length:"—"],["Earned",m?.earned??"—"]),
      metric("Eagle-required badges",m?m.required+" of "+count+" · "+pct(n):"Unavailable",n));
    }
    if(tone==="gold"){attendanceBox=node("div","av-stack");summary.append(attendanceBox);draws(undefined);}
    if(tone==="purple"){
     const nav=el("advancement-resource-links");h.dataset.advancementResourcesHeading="";h.textContent=nav.getAttribute("aria-label")||title;card.append(nav);
     continue;
    }
    card.append(summary);
    const stack=node("div","av-stack av-links");
    for(const [id,symbol] of items){
     const b=button("",()=>go("av/"+id),"av-resource");
     const mark=node("span","av-icon");mark.append(icon(symbol));
     b.append(mark,node("span","",["rank","badge"].includes(id)?"Outstanding Requirements":titles[id]));stack.append(b);
    }
    card.append(stack);
   }
   const footer=node("div","av-portfolio"),copy=node("div","av-stack");
   copy.append(node("strong","","Complete Scout Portfolio"),node("small","","Advancement, merit badges and attendance"));
   print.append("Print");pdf.append("PDF");footer.append(icon("folder"),copy,actions);
   body.append(footer);
  }
  function cell(target,v){
   if(Array.isArray(v)){for(const c of v)cell(target,c);return;}
   if(!v||typeof v!=="object"){target.append(String(v??"—"));return;}
   const area=node("div","av-cell");
   if(v.target)area.append(button(v.text,()=>{
    if(v.rank)pageState?.set("portfolio:"+scout.scout_id+":rank",{rank:v.rank});
    go(v.target);
   }));
   else if(v.filter)area.append(button(v.text,()=>{change("type",v.filter);body.querySelector('[data-control="type"]')?.scrollIntoView({block:"nearest"});}));
   else area.append(node("span","",v.text));
   if(v.sub)area.append(node("small",v.sub==="Eagle-required"?"av-required":"",v.sub));
   if(Number.isFinite(v.percent))area.append(bar(v.percent,v.text));
   target.append(area);
  }
  function table(part,att){
   const section=node("section","av-block"),head=node("div","av-line");
   head.append(node("h3","",part.heading));section.append(head);
   if(part.workbook){
    if(Number.isFinite(part.percent))head.append(node("strong","",pct(part.percent)));
    head.append(button("Open Workbook",()=>go(part.workbook),"av-back"));
   }
   if(view==="activities"&&part===parts.at(-1))filter(head,"type","Activity type",[["","All Activities"],...[...(att?.types||[])].map(([k,t])=>[k,t.name])]);
   if(part.note)section.append(node("p","",part.note));
   if(part.rows.length){
    const wrap=node("div","av-table"),t=node("table"),tr=t.createTHead().insertRow();
    for(const h of part.headers)tr.append(node("th","",h));
    const tb=t.createTBody();
    for(const row of part.rows){
     const line=tb.insertRow();row.forEach(v=>cell(line.insertCell(),v));
    }
    wrap.append(t);section.append(wrap);
   }else section.append(node("p","",part.empty));
   return section;
  }
  function draw(){
   if(!live())return;
   const att=attendance(data,state.period,today);
   if(home){draws(att);return;}
   if(!att?.types.has(state.type))state.type="";
   const line=node("div","av-line"),ctx={...context,library,att,today};
   body.replaceChildren();
   if(view==="progress"){
    body.append(metrics(["Ranks earned",m?SB.ranks.filter(r=>m.rankData.get(r)?.earned).length+" of "+SB.ranks.length:"—"],["Current rank",m?.highest||"—"],["Next rank progress",m?.next?pct(rankPercent(m,m.next)):"—"]));
    const label=node("label","av-check"),check=node("input");check.type="checkbox";check.checked=state.completed;check.dataset.control="completed";
    check.onchange=()=>change("completed",check.checked);label.append(check," Show Completed Ranks");line.append(label);
   }
   if(view==="rank"&&remaining.length&&m)filter(line,"rank","Show requirements for",[...remaining.map(r=>[r,r]),["all","All remaining ranks"]]);
   if(view==="badges"){
    const count=active.filter(b=>SB.eagle(b.id)).length;
    body.append(metrics(["In progress",m?active.length:"—"],["Eagle-required",m?count:"—"],["Electives",m?active.length-count:"—"]));
    line.append(button("Merit Badge Catalog & Guidelines",()=>go("mb-overview"),"av-back"));
    filter(line,"sort","Sort badges",[["oldest","Oldest Started"],["newest","Newest Started"],["alpha","Alphabetical"],["eagle","Eagle-required First"],["high","Progress · High First"],["low","Progress · Low First"]]);
   }
   if(view==="badge"&&active.length)filter(line,"badge","Merit badge",active.map(b=>[b.id,b.title]));
   if(view==="eagle"&&m){
    const slots=eagleSlots(m),n=ratio(m.required,slots.length);
    body.append(metric("Eagle-required merit badges",m.required+" of "+slots.length+" · "+pct(n),n),metrics(...["In Progress","Not Started","Earned"].map(s=>[s,slots.filter(x=>x.status===s).length])));
   }
   if(["summary","meetings","activities"].includes(view)){
    line.append(node("strong","","Attendance Overview"));
    filter(line,"period","Reporting period",Object.entries(periods.periodLabels));
   }
   if(line.childElementCount)body.append(line);
   if(att){
    if(view==="summary"){
     const grid=node("div","av-metrics");
     for(const [name,list] of [["Troop Meetings",att.meetings],["Troop Activities",att.activities]]){
      const info=participation(name,list),s=stats(list);
      info.append(node("small","","Absent · "+(s.total-s.count)));grid.append(info);
     }
     body.append(grid,participation("Combined Attendance",att.rows));
    }else body.append(participation(view==="meetings"?"Overall Meeting Attendance":"Overall Activity Attendance",att[view]));
   }
   parts=report(ctx,view,state);
   if(view!=="summary"||!att)for(const part of parts)body.append(table(part,att));
   if(view==="history"){
    const summary=node("aside","av-history"),dates=SB.ranks.map(r=>m?.rankData.get(r).earned).filter(Boolean);
    summary.append(node("h3","","Advancement Summary"),metric("Ranks earned",m?dates.length+" of "+SB.ranks.length:"—"),
     node("h3","","At a Glance"),metric("Current rank",m?.highest||"—"),metric("Time in current rank",age(dates.at(-1)?.iso,today)));
    if(m?.next)summary.append(button("Next Rank · "+m.next,()=>go(m.next)));
    body.append(summary);
   }
   if(view==="badges")body.append(node("small","","Missing dates sort last, alphabetically. Counts reflect matching workbook items. Scoutbook percentages are shown separately."));
   if(view==="progress")body.append(node("small","","Progress is estimated from recorded requirements and qualifying earned badge slots. Notes do not award credit."));
  }
  if(home)landing();
  screen.append(node("small","av-source",home?source+" · Attendance source: BASE C.A.M.P.":signoff));
  const read=async()=>{try{
   const res=await client.rpc("get_toolbox_scout_portfolio_attendance",{p_unit_id:unit,p_scout_id:scout.scout_id});
   return res.error?null:res.data;
  }catch{return null;}};
  const catalog=async()=>{
   if(!active.length)return {};
   const current=await getCatalog().catch(()=>null);
   const needHistory=active.some(b=>b.remainingReports?.length&&!editions.select(current,[],b,b.id,SB.key));
   const history=needHistory?await getHistoricalCatalog().catch(()=>null):[];
   const study=view==="badge"?await getStudy():null;
   const withText=items=>study?items?.map(b=>editions.study(b,study)):items;
   return {current:withText(current),history:withText(history)};
  };
  const needsAttendance=home||["summary","meetings","activities"].includes(view);
  const ready=needsAttendance?read().then(result=>{data=result;}):["badges","badge"].includes(view)?catalog().then(result=>{library=result;}):Promise.resolve();
  if(!home)body.append(node("small","","Loading report…"));
  print.disabled=pdf.disabled=true;
  ready.then(()=>{if(live()){draw();print.disabled=pdf.disabled=false;}});
  async function output(download){
   if(printing||!live())return;
   printing=print.disabled=pdf.disabled=true;
   try{
    let sections=parts;
    if(home){
     const [lib,place]=await Promise.all([catalog(),client.rpc("get_toolbox_unit_location",{p_unit_id:unit}).then(x=>x.data,()=>null)]);
     if(!live())return;
     if(place)unitLabel=[place.unit_name,[place.city,place.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
     sections=report({...context,library:lib,att:attendance(data,"last-12",today),today},view,{period:"last-12"},true);
    }
    const title=home?"Scout Advancement Portfolio":titles[view];
    const intro=[scout.display_name,unitLabel,periods.formatDay(today),status.textContent].filter(Boolean).join("  ·  ");
    window.BasecampPortfolioOutput.render({title,intro,sections,source:home?source+" · Attendance source: BASE C.A.M.P.":signoff},download);
   }catch{if(live())el("advancement-status").textContent="Unable to prepare this report. Please try again.";}
   finally{printing=false;print.disabled=pdf.disabled=false;}
  }
 }
 return {titles,mount,close,attendance,attendanceType,stats,eagleSlots,report,badgeDetails,byDate,age};
})();
