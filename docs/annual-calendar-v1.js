"use strict";
window.createBasecampAnnualCalendar=function({client,el,getUnit,getActor,getGeneration}){
 const model=window.BasecampAnnualModel,labels={scoutbook:"Scoutbook",band:"BAND",google:"Google Calendar"};
 const keys=Object.keys(labels),selected={},types={};let seq=0,events=[],visibility=null,coverage={},unitContext=null,actorContext=null,loaded=false;
 const panel=()=>el("annual-calendar-panel"),sheet=()=>el("annual-calendar-sheet"),yearSelect=()=>el("annual-calendar-year");
 const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const message=(s,error=false)=>{const n=el("annual-calendar-status");n.textContent=s;n.dataset.error=String(error);};
 const valid=(ticket,u,a,g)=>ticket===seq&&u===getUnit()&&a===getActor()&&g===getGeneration()&&!panel().hidden;
 function clearPrint(){document.body.classList.remove("annual-print-mode");el("annual-calendar-print-root").replaceChildren();}
 function reset(){seq++;events=[];visibility=null;coverage={};loaded=false;unitContext=null;actorContext=null;sheet().replaceChildren();el("annual-calendar-filters").replaceChildren();yearSelect().replaceChildren();el("annual-calendar-print").disabled=true;message("");clearPrint();}
 function checkbox(parent,label,key,store){const wrap=make("label","annual-filter");const box=make("input");box.type="checkbox";box.checked=store[key]!==false;box.addEventListener("change",()=>{store[key]=box.checked;render();});wrap.append(box,document.createTextNode(label));parent.append(wrap);}
 function filters(){
   const target=el("annual-calendar-filters");target.replaceChildren();
   const sources=make("fieldset"),sourceTitle=make("legend","","Calendar sources");sources.append(sourceTitle);
   for(const k of keys)if(visibility[k])checkbox(sources,labels[k],k,selected);
   if(!keys.some(k=>visibility[k]))sources.append(make("span","","All sources are disabled by troop administration."));
   const categories=make("fieldset");categories.append(make("legend","","Event types"));
   for(const [k,t] of Object.entries(model.types))checkbox(categories,t.label,k,types);
   target.append(sources,categories);
 }
 function colorCell(cell,keys){
   const colors=keys.map(k=>model.types[k]?.color).filter(c=>c&&c!=="#ffffff");
   if(colors.length===1)cell.style.backgroundColor=colors[0];
   if(colors.length>1)cell.style.backgroundImage="linear-gradient(90deg,"+colors.map((c,i)=>c+" "+(i*100/colors.length)+"% "+((i+1)*100/colors.length)+"%").join(",")+")";
   if(keys.length)cell.title=keys.map(k=>model.types[k].label).join(", ");
 }
 function render(){
   sheet().replaceChildren();if(!loaded||!visibility||panel().hidden)return;
   const year=+yearSelect().value;if(!year)return;
   const shown=Object.fromEntries(keys.map(k=>[k,visibility[k]&&selected[k]!==false]));
   const months=model.buildYear(year,events,shown,types);
   const title=make("h3","annual-sheet-title","Troop 120 • "+year+"–"+(year+1)+" Annual Calendar");
   const incomplete=keys.filter(k=>shown[k]&&(!coverage[k]||coverage[k].window_start>year+"-08-01"||coverage[k].window_end<(year+1)+"-08-01"));
   const archived=keys.filter(k=>shown[k]).reduce((sum,k)=>sum+(coverage[k]?.archive_count||0),0);
   const warning=make("p","annual-sheet-warning","PREVIEW — history starts when feeds are captured; earlier dates may be missing."+(incomplete.length?" Incomplete source coverage: "+incomplete.map(k=>labels[k]).join(", ")+".":"")+(archived?" Includes "+archived+" archived Scoutbook event(s) no longer supplied by the feed.":""));
   const grid=make("div","annual-month-grid");
   for(const subset of [months.slice(0,6),months.slice(6)]){
     const column=make("div","annual-month-column");
     for(const month of subset){
       const card=make("section","annual-month"),heading=make("h4","",month.heading),body=make("div","annual-month-body");
       const table=make("table","annual-days");table.setAttribute("aria-label",month.heading+" dates");
       const head=table.createTHead().insertRow();
       for(const s of ["Su","M","Tu","W","Th","F","Sa"]){const th=make("th","",s);th.scope="col";head.append(th);}
       const tbody=table.createTBody();
       for(let i=0;i<42;i+=7){
         const tr=tbody.insertRow();for(const d of month.days.slice(i,i+7)){const td=tr.insertCell();if(d){td.textContent=d.number;colorCell(td,d.types);}}
       }
       const agenda=make("div","annual-agenda");
       const meeting=make("p","annual-meetings","Troop Meetings: "+(month.meetings.length?month.meetings.join(", "):"—"));agenda.append(meeting);
       for(const e of month.agenda){const row=make("div","annual-event");row.style.backgroundColor=model.types[e.type].color;row.append(make("span","annual-event-date",e.dates),make("span","annual-event-name",e.title+(e.continuesBefore?" (cont.)":"")+(e.continuesAfter?" →":"")));agenda.append(row);}
       body.append(table,agenda);card.append(heading,body);column.append(card);
     }
     grid.append(column);
   }
   const legend=make("div","annual-legend");for(const [k,t] of Object.entries(model.types)){if(types[k]===false)continue;const item=make("span","",t.label);item.style.backgroundColor=t.color;legend.append(item);}
   sheet().append(title,warning,grid,legend);
   el("annual-calendar-print").disabled=false;
 }
 async function open(){
   const u=getUnit(),a=getActor(),g=getGeneration(),ticket=++seq;
   if(!u||!a||panel().hidden)return;
   if(u!==unitContext||a!==actorContext){for(const k of keys)selected[k]=true;for(const k of Object.keys(model.types))types[k]=true;unitContext=u;actorContext=a;}
   loaded=false;visibility=null;events=[];sheet().replaceChildren();el("annual-calendar-filters").replaceChildren();el("annual-calendar-print").disabled=true;message("Loading saved calendar events…");
   try{
     const v=await window.BasecampEventSources.readVisibility(client,u);
     if(!valid(ticket,u,a,g))return;if(!v)throw Error("visibility");
     const current=model.currentYear(),previous=+yearSelect().value;
     const retention=await client.rpc("get_toolbox_annual_calendar_retention",{p_unit_id:u});
     if(!valid(ticket,u,a,g))return;
     const count=!retention.error&&Number.isInteger(retention.data)&&retention.data>=1&&retention.data<=5?retention.data:5;
     const chosen=previous>=current-count&&previous<=current+1?previous:current;
     const results=await Promise.all(keys.filter(k=>v[k]).map(async k=>{
       try{
       if(k!=="band"){
         const annual=await client.rpc("get_toolbox_annual_calendar_year",{p_unit_id:u,p_source:k,p_year:chosen});
         if(!annual.error&&annual.data&&Array.isArray(annual.data.events)&&typeof annual.data.window_start==="string"&&typeof annual.data.window_end==="string")return {k,data:annual.data,annual:true};
       }
       const {data,error}=await client.from(k==="band"?"toolbox_band_events":"toolbox_"+k+"_calendar_events").select(k==="band"?"events,refreshed_at":"enabled,events,refreshed_at").eq("unit_id",u).maybeSingle();
       return {k,data:!error&&data&&Array.isArray(data.events)&&(k==="band"||data.enabled===true)?data:null};}catch{return {k,data:null};}
     }));
     if(!valid(ticket,u,a,g))return;
     visibility=v;coverage=Object.fromEntries(results.filter(r=>r.annual).map(r=>[r.k,r.data]));events=results.flatMap(({k,data})=>(data?.events||[]).map(e=>({...e,source:k})));
     yearSelect().replaceChildren(...Array.from({length:count+2},(_,i)=>current-count+i).map(y=>new Option(y+"–"+(y+1),String(y))));
     yearSelect().value=String(chosen);
     loaded=true;filters();render();
     message(results.length?results.map(({k,data,annual})=>labels[k]+": "+(data&&Number.isFinite(Date.parse(data.refreshed_at))?(annual?"annual snapshot / archive ":"upcoming-only snapshot ")+new Date(data.refreshed_at).toLocaleString():"no saved snapshot available")).join(" • "):"No calendar sources enabled.",results.some(r=>!r.data));
   }catch{if(valid(ticket,u,a,g))message("Calendar access could not be verified. Reopen or reload to retry.",true);}
 }
 yearSelect().addEventListener("change",()=>void open());el("annual-calendar-reload").addEventListener("click",()=>void open());
 el("annual-calendar-print").addEventListener("click",()=>{
   if(!loaded||panel().hidden||getUnit()!==unitContext||getActor()!==actorContext)return;
   const root=el("annual-calendar-print-root");root.replaceChildren(sheet().cloneNode(true));root.firstElementChild.removeAttribute("id");document.body.classList.add("annual-print-mode");
   try{window.print();}finally{clearPrint();}
 });
 window.addEventListener("afterprint",clearPrint);
 return {open,reset};
};
