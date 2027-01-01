"use strict";
// The Learning Center is informational and uses fictional practice data only.
// No live troop actions, database access or changes to permissions.
(function(root){
 const paths=[
  {id:"scout",title:"Scout",description:"Explore Basecamp and prepare for your next adventure.",tours:[
   ["getting-started","Getting Started","Sign in, navigate the Dashboard and find Quick Access.","3 min"],
   ["advancement","My Advancement","Track your rank and merit badge progress.","5 min"],
   ["events","Events & Campouts","Find an event, review details and practice an RSVP.","3 min",[
    {title:"Find an upcoming event",text:"From the Dashboard, open Upcoming Events. In this practice, choose the sample event list.",button:"Upcoming Events"},
    {title:"Explore the campout",text:"Select the fictional Winter Campout to review the meeting time, destination and equipment information.",button:"Winter Campout — sample event"},
    {title:"Respond to the event",text:"Read the details before responding. Choose Going to practice an RSVP. This will not register you for any real outing.",button:"Going — practice RSVP"},
    {title:"Check your preparations",text:"Look for attached trip plans and packing lists when a leader makes them available. Review your gear before departure.",button:"Review sample packing list"}
   ]],
   ["packing","Packing & Preparation","Use packing lists and event checklists.","3 min"],
   ["patrol","My Patrol","Find your patrol and its leaders.","2 min"],
   ["communication","Staying Connected","Read announcements, posts and supervised chats.","3 min"],
   ["resources","Resources & Reference","Find troop-provided sites and resources.","3 min"],
   ["settings","Make It Yours","Set your appearance, colors and preferences.","2 min"]
  ]},
  {id:"youth",title:"Youth Leadership",description:"Learn tools for your assigned leadership responsibilities.",tours:[
   ["patrol-leadership","Patrol Leadership","Explore patrol leadership responsibilities.","3 min",null,"patrol"],
   ["menu","Menu Planning","Plan meals, duties and shopping lists.","4 min",null,"menu"],
   ["reports","Leadership Reports","Prepare and submit position reports.","4 min",null,"reports"],
   ["plc","PLC","Learn how the Patrol Leaders' Council works in Basecamp.","4 min",null,"plc"],
   ["equipment","Quartermaster","Learn inventory, checkouts and returns.","4 min",null,"equipment"]
  ]},
  {id:"parent",title:"Parent & Guardian",description:"Stay informed and support your Scout.",tours:[
   ["getting-started","Getting Started","Find your Dashboard and linked Scout.","3 min"],
   ["advancement","My Scouts & Advancement","Review progress and support requirement notes.","4 min"],
   ["events","Events & RSVP","Review events and respond for eligible family members.","4 min"],
   ["packing","Packing & Preparation","Help your Scout prepare for campouts.","3 min"],
   ["communication","Staying Connected","Explore announcements and supervised communication.","3 min"],
   ["settings","My Settings","Customize your Basecamp experience.","2 min"]
  ]},
  {id:"adult",title:"Adult Leadership",description:"Learn the tools used in your troop responsibilities.",tours:[
   ["getting-started","Getting Started","Navigate Basecamp and find your tools.","3 min"],
   ["events","Events & Trips","Review calendar events and trip planning.","4 min"],
   ["reports","Leadership Reports","Find and review leadership reports.","4 min",null,"reports"],
   ["plc","PLC & Meeting Plans","Explore the applicable leadership meeting tools.","4 min",null,"plc"],
   ["attendance","Attendance","Review and record attendance as authorized.","4 min",null,"attendance"],
   ["equipment","Quartermaster","Explore equipment management as authorized.","4 min",null,"equipment"],
   ["advancement","Advancement","Explore advancement tools available to adult leaders.","4 min",null,"advancement"]
  ]},
  {id:"admin",title:"Administration",description:"Learn the administrative tools assigned to your account.",tours:[
   ["members","Accounts & Members","Manage account and membership records.","4 min",null,"members"],
   ["permissions","Roles & Permissions","Understand delegated access and responsibilities.","4 min",null,"permissions"],
   ["resources","Resource Management","Organize sections, cards and checklists.","4 min",null,"resources"],
   ["events","Calendar & Events","Learn calendar and event administration.","4 min",null,"events"],
   ["communication","Posts & Chats","Manage communication settings.","4 min",null,"communication"],
   ["health","System Health","Review capacity and system warnings.","3 min",null,"health"],
   ["settings","Troop Settings","Manage branding and troop preferences.","3 min",null,"settings"]
  ]}
 ];
 function canPreview(scope){
  return !!scope?.actor&&!!scope.unit&&scope.memberType==="adult"&&Array.isArray(scope.roles)&&(scope.roles.includes("admin")||(scope.roles.includes("unit_admin")&&scope.verifiedAdmin===true));
 }
 function visiblePaths(scope,preview=false){
  if(!scope?.actor||!scope.unit||!Array.isArray(scope.roles))return [];
  if(preview&&canPreview(scope))return paths;
  const roles=scope.roles,features=scope.features||{},youth=scope.memberType==="youth"&&roles.includes("scout"),adult=scope.memberType==="adult";
  const admin=canPreview(scope);
  const ids=new Set();
  if(youth)ids.add("scout");
  if(youth&&scope.youthLeadership===true)ids.add("youth");
  if(adult&&roles.includes("parent"))ids.add("parent");
  if(adult&&roles.includes("leader"))ids.add("adult");
  if(admin)ids.add("admin");
  return paths.filter(p=>ids.has(p.id)).map(p=>({...p,tours:p.tours.filter(t=>!t[5]||features[p.id+":"+t[5]]===true)})).filter(p=>p.tours.length);
 }
 const keyFor=scope=>"basecamp:learning:v1:"+encodeURIComponent(scope.unit)+":"+encodeURIComponent(scope.actor);
 const tourKey=(path,tour)=>path.id+":"+tour[0];
 function normalizeProgress(raw,available){
  const out={};
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return out;
  for(const p of available)for(const t of p.tours){
   const key=tourKey(p,t),value=raw[key],steps=t[4];
   if(steps&&Number.isInteger(value)&&value>=0&&value<=steps.length)out[key]=value;
  }
  return out;
 }
 function createTours({el,icon,closeAccount,getScope}){
  const dialog=el("learning-center-dialog"),body=el("learning-center-body"),close=el("learning-center-close");
  let context=null,pathId=null,active=null,progress={},storageFailed=false,revision=0,preview=false;
  const node=(tag,cls,content)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(content!==undefined)n.textContent=content;return n;};
  const button=(label,fn,cls="secondary")=>{const b=node("button",cls,label);b.type="button";b.addEventListener("click",fn);return b;};
  function current(){const s=getScope();return !!context&&s?.actor===context.actor&&s.unit===context.unit&&s.generation===context.generation;}
  function store(){if(preview||!current())return;try{root.localStorage.setItem(keyFor(context),JSON.stringify(progress));}catch{storageFailed=true;}}
  function load(){try{progress=normalizeProgress(JSON.parse(root.localStorage.getItem(keyFor(context))||"{}"),paths);}catch{progress={};storageFailed=true;}}
  function reset(){revision++;context=null;pathId=null;active=null;preview=false;progress={};storageFailed=false;body.replaceChildren();if(dialog.open)dialog.close();el("account-learning-center")?.remove();}
  function addMenu(){
   if(el("account-learning-center")||!getScope()?.actor)return;
   const nav=el("account-navigation"),b=node("button","");b.id="account-learning-center";b.type="button";b.setAttribute("aria-haspopup","dialog");b.setAttribute("aria-controls","learning-center-dialog");
   b.append(icon("book"),node("span","","Learning Center"));
   b.addEventListener("click",()=>void open());
   const settings=nav.querySelector('button[data-panel="my-settings-panel"]');nav.insertBefore(b,settings||null);
  }
  async function open(){
   if(dialog.open)return;
   const s=getScope();if(!s?.actor||!s.unit)return;
   const ticket=++revision;context=s;pathId=null;active=null;preview=false;storageFailed=false;
   load();closeAccount();body.replaceChildren(node("p","","Loading your learning paths…"));dialog.showModal();close.focus();
   let resolved;
   try{resolved=await s.resolve();}catch{if(ticket===revision&&dialog.open)body.replaceChildren(node("p","","Unable to verify your learning paths. Close and try again."));return;}
   if(ticket!==revision||!dialog.open)return;
   context=resolved;
   if(!current()){dialog.close();return;}
   render();
  }
  function available(){return visiblePaths(context,preview);}
  function togglePreview(){
   if(!current()||!canPreview(context))return;
   preview=!preview;active=null;pathId=null;storageFailed=false;
   if(preview)progress={};else load();
   render();body.querySelector("[data-lc-preview]")?.focus();
  }
  function go(path,tour,restart=false){
   if(!current()||!available().some(p=>p.id===path.id&&p.tours.some(t=>t[0]===tour[0])))return;
   const key=tourKey(path,tour),steps=tour[4];if(!steps)return;
   active={path,tour,index:restart?0:Math.min(progress[key]||0,steps.length-1)};
   if(restart||!Object.hasOwn(progress,key)){progress[key]=0;store();}
   render();
  }
  function render(){
   if(!current()){if(dialog.open)dialog.close();return;}
   body.replaceChildren();
   if(preview&&!canPreview(context)){preview=false;active=null;pathId=null;storageFailed=false;load();}
   const list=available();
   if(!active&&canPreview(context)){
    const control=node("section","lc-summary");
    const toggle=button(preview?"Exit preview":"Preview All Learning Paths",togglePreview,preview?"lc-primary":"secondary");
    toggle.setAttribute("data-lc-preview","");toggle.setAttribute("aria-pressed",String(preview));
    control.append(node("h3","",preview?"Administrator preview":"Administrator tools"),node("p","lc-muted",preview?"Browse the same practice lessons used by members. All tour topics are shown for review; actual leadership access varies by role and position. Preview progress is not saved.":"Review Scout, youth leadership, parent, adult and administration lessons without changing your account permissions or training progress."),toggle);
    body.append(control);
   }
   if(!list.length){body.append(node("p","","No learning paths are available for your current role."));return;}
   if(active){
    const {path,tour,index}=active,steps=tour[4],key=tourKey(path,tour);
    body.append(button("← Back to Learning Center",()=>{active=null;render();},"secondary basecamp-back-button"));
    const card=node("section","lc-tour"),done=index===steps.length;
    card.append(node("p","lc-kicker",preview?"Administrator preview · Practice mode · Fictional data":"Practice mode · Fictional data"),node("h3","",tour[1]));
    const meter=node("progress","lc-progress");meter.max=steps.length;meter.value=index;meter.setAttribute("aria-label","Tour progress");card.append(meter,node("p","lc-muted",index+" of "+steps.length+" steps complete"));
    if(done){card.append(node("h4","","Tour complete!"),node("p","","You practiced finding a campout and reviewing its details. No real RSVP or troop record was changed."),button("Return to Learning Center",()=>{active=null;render();},"lc-primary"));}
    else{
     const step=steps[index];card.append(node("h4","",step.title),node("p","",step.text));
     card.append(button(step.button,()=>{if(!current()||!active||active.index!==index)return;active.index++;progress[key]=Math.max(progress[key]||0,active.index);store();render();},"lc-primary lc-target"));
     if(index>0)card.append(button("Previous step",()=>{active.index--;render();}));
    }
    body.append(card);if(storageFailed)body.append(node("p","lc-muted","Progress could not be saved on this device."));return;
   }
   if(!list.some(p=>p.id===pathId))pathId=list[0].id;
   const all=list.flatMap(p=>p.tours.filter(t=>t[4]).map(t=>({p,t,key:tourKey(p,t)})));
   const completed=all.filter(({t,key})=>progress[key]===t[4].length).length;
   const summary=node("section","lc-summary");summary.append(node("h3","",preview?"Preview learning journey":"Your learning journey"),node("p","",completed+" of "+all.length+" available tours completed"));
   const meter=node("progress","lc-progress");meter.max=Math.max(1,all.length);meter.value=completed;meter.setAttribute("aria-label","Completed available tours");summary.append(meter);
   const next=all.find(({key,t})=>Object.hasOwn(progress,key)&&progress[key]<t[4].length);
   if(next)summary.append(button("Continue learning: "+next.t[1],()=>{pathId=next.p.id;go(next.p,next.t);},"lc-primary"));
   summary.append(node("p","lc-muted",preview?"Preview progress is temporary and will be discarded when you exit preview. Practice never changes troop records.":storageFailed?"Progress could not be saved on this device.":"Progress is saved for your account on this browser. Practice never changes troop records."));
   body.append(summary);
   const nav=node("nav","lc-paths");nav.setAttribute("aria-label","Learning paths");
   for(const p of list){const b=button(p.title,()=>{pathId=p.id;render();body.querySelector('[aria-pressed="true"]')?.focus();});b.setAttribute("aria-pressed",String(p.id===pathId));nav.append(b);}body.append(nav);
   const path=list.find(p=>p.id===pathId);body.append(node("h3","",path.title),node("p","lc-muted",path.description));
   const grid=node("div","lc-grid");
   for(const t of path.tours){
    const key=tourKey(path,t),steps=t[4],value=progress[key],done=steps&&value===steps.length;
    const card=node("article","lc-card"),status=!steps?"Coming Soon":done?"Completed":Object.hasOwn(progress,key)?"In Progress":"Not Started";
    card.append(node("span","lc-status",status),node("h4","",t[1]),node("p","",t[2]),node("p","lc-muted",t[3]+" · "+(steps?"Practice tour":"Planned tour")));
    if(steps){const b=button(done?"Repeat tour":Object.hasOwn(progress,key)?"Resume tour":"Start tour",()=>go(path,t,done),"lc-primary");b.setAttribute("aria-label",b.textContent+": "+t[1]);card.append(b);}
    grid.append(card);
   }
   body.append(grid);
  }
  close.addEventListener("click",()=>dialog.close());
  dialog.addEventListener("close",()=>{revision++;context=null;active=null;preview=false;progress={};body.replaceChildren();if(!el("account-control").hidden)el("account-toggle").focus();});
  return {addMenu,reset};
 }

 const permissions=new Map([
  ["Unit & Members","members"],["Troop Settings","settings"],["Navigation & Resources","resources"],
  ["Roles & Permissions","permissions"],["Integrations","permissions"],["Calendar & Events","events"],
  ["Communication & Moderation","communication"],["System Health","health"]
 ]);
 function catalog(markdown,scope){
  if(!scope?.actor||!scope.unit)return [];
  const groups=[];
  for(const block of markdown.replace(/\r/g,"").split(/^# /m).filter(Boolean)){
   const [name,...entries]=block.split(/^## /m),title=name.trim();
   const topics=[];
   for(const entry of entries){
    const [label,...lines]=entry.split("\n"),text=lines.join("\n").trim();
    if(title==="Administration"&&(!canPreview(scope)||!permissions.has(label)||scope.features?.["admin:"+permissions.get(label)]!==true))continue;
    if(text)topics.push({label,text});
   }
   if(title==="Help & Support")topics.push({label:"What's New",action:"news",text:"Release notes and updates"},{label:"Report a Problem",action:"report",text:"Contact administrators about an issue or error"});
   if(topics.length)groups.push({title,topics});
  }
  return groups;
 }
 const matches=(group,topic,query)=>{
  const haystack=(group.title+" "+topic.label+" "+topic.text).toLowerCase();
  return haystack.replace(/\s+/g," ").includes(query.toLowerCase().trim().replace(/\s+/g," "));
 };
 // This is the original platform guide shortcut. Other unit folders keep their own destinations.
 const isGuideButton=b=>b?.id==="a2a6556a-e6fb-46cf-a0b0-481ba275a8d4"&&b.kind==="google-folder"&&b.label==="User Guides";
 const isGuidePage=item=>item?.id==="6f16b568-6f4e-402f-9373-764611b663b8"&&item.label==="User Guide"&&item.sections.length===1&&item.sections[0].buttons.length===1&&isGuideButton(item.sections[0].buttons[0]);
 function create({el,icon,closeAccount,getScope,reportProblem,getCache=()=>null}){
  const dialog=el("learning-center-dialog"),body=el("learning-center-body"),close=el("learning-center-close");
  const node=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n;};
  const button=(label,fn,cls="secondary")=>{const b=node("button",cls,label);b.type="button";b.addEventListener("click",fn);return b;};
  let revision=0,reader=null,opener=null;
  function clear(){
   revision++;
   if(reader)root.BasecampDocumentFullscreen?.close(reader);
   reader=null;body.replaceChildren();
  }
  function reset(){opener=null;clear();if(dialog.open)dialog.close();el("account-learning-center")?.remove();}
  function addMenu(){
   if(el("account-learning-center")||!getScope()?.actor)return;
   const nav=el("account-navigation"),b=button("",()=>void open(),"");
   b.id="account-learning-center";b.setAttribute("aria-haspopup","dialog");b.setAttribute("aria-controls",dialog.id);
   b.append(icon("book"),node("span","","Learning Center"));
   nav.insertBefore(b,nav.querySelector('button[data-panel="my-settings-panel"]')||null);
  }
  function read(topic,home,trigger){
   const scroll=body.scrollTop;
   reader=node("section","structured-document-page lc-reader");
   reader.setAttribute("aria-label",topic.label);
   const back=button("← Back",()=>{
    root.BasecampDocumentFullscreen?.close(reader);reader.remove();reader=null;
    home.hidden=false;body.scrollTop=scroll;trigger.focus({preventScroll:true});
   },"secondary resource-back-button");
   const header=node("header","structured-document-header"),heading=node("h2","",topic.label),actions=node("div","structured-document-actions");
   header.append(heading,actions);
   const field=node("label","field structured-document-search","Search document"),search=node("input");
   search.type="search";field.append(search);
   const count=node("p","small"),layout=node("div","structured-document-layout"),toc=node("nav","structured-document-toc"),content=node("article","structured-document-content");
   count.setAttribute("role","status");toc.setAttribute("aria-label",topic.label+" table of contents");
   layout.append(toc,content);reader.append(back,header,field,count,layout);
   const draw=()=>root.BasecampStructuredDocumentViewer.render({document,toc,content,search,count,text:topic.text,format:"markdown",prefix:"learning-guide"});
   search.addEventListener("input",draw);draw();
   home.hidden=true;body.append(reader);root.BasecampDocumentFullscreen.attach(reader,layout,actions);
   body.scrollTop=0;back.focus({preventScroll:true});
  }
  async function open(){
   const scope=getScope();if(!scope?.actor||!scope.unit||dialog.open)return false;
   const ticket=++revision;
   const current=()=>{const now=getScope();return dialog.open&&ticket===revision&&now?.actor===scope.actor&&now.unit===scope.unit&&now.generation===scope.generation;};
   opener=el("account-navigation").contains(document.activeElement)?el("account-toggle"):document.activeElement;
   closeAccount();body.replaceChildren(node("p","","Loading guides…"));dialog.showModal();close.focus();
   try{
    const load=()=>root.fetch("./learning-center-v1.md?v=19").then(r=>{if(!r.ok)throw Error();return r.text();});
    const cache=getCache(),library=cache?cache.read("learning:library:v11",load):load().then(value=>({value}));
    const [entry,resolved]=await Promise.all([library,scope.resolve()]);
    const markdown=entry.value;
    if(!current())return false;
    const groups=catalog(markdown,resolved);
    if(!groups.some(g=>g.title==="User Guides"))throw Error();
    const home=node("div","lc-home"),search=node("input","lc-search"),results=node("div","lc-results"),status=node("p","lc-muted");
    search.type="search";search.placeholder="Search guides and help topics…";search.setAttribute("aria-label","Search guides and help topics");
    status.setAttribute("role","status");home.append(search,status,results);
    function filter(){
     results.replaceChildren();let total=0;
     for(const group of groups){
      const section=node("section","lc-section"),row=node("div","lc-links");
      section.dataset.group=group.title;
      section.append(node("h3","",group.title),row);
      for(const topic of group.topics){
       if(!matches(group,topic,search.value))continue;
       const b=button("",()=>{
        if(!current())return;
        if(topic.action==="news")el("header-whats-new").click();
        else if(topic.action==="report")reportProblem();
        else read(topic,home,b);
       },"secondary lc-link");
       b.append(icon(topic.action==="report"?"message":"book"),node("span","",topic.label));
       row.append(b);total++;
      }
      if(row.childElementCount)results.append(section);
     }
     status.textContent=!total?"No matching topics. Try a shorter search.":search.value.trim()?total+" matching topic"+(total===1?"":"s"):"";
    }
    search.addEventListener("input",filter);filter();body.replaceChildren(home);body.scrollTop=0;return true;
   }catch{if(current())body.replaceChildren(node("p","","Unable to load the guides. Close the Learning Center and try again."));return false;}
  }
  close.addEventListener("click",()=>dialog.close());
  dialog.addEventListener("close",()=>{if(dialog.open)return;clear();if(opener?.isConnected)opener.focus();opener=null;});
  return {open,reset,addMenu};
 }
 const api={paths,canPreview,visiblePaths,keyFor,normalizeProgress,createTours,create,catalog,matches,isGuideButton,isGuidePage};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
 else {root.createBasecampLearningCenter=create;root.BasecampLearningLinks={isGuideButton,isGuidePage};}
})(typeof window!=="undefined"?window:globalThis);

