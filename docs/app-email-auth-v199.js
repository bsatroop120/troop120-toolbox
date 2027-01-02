"use strict";
const SUPABASE_URL = "https://vionsmadqxigjmygqtoe.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_JNtssN1rIQknWgW4oQhxNA_yMWPlH5Y";
// Only these explicitly approved hosting origins may receive the OAuth callback.
const REDIRECT_URL = ["https://basecamp-76q.pages.dev","https://troop120b.org"].includes(globalThis.location?.origin) ? globalThis.location.origin + "/" : "https://bsatroop120.github.io/troop120-toolbox/";
const el = id => document.getElementById(id);
let unitAdminLabel="Troop Admin";
const label = code => ({admin:"Site Admin",unit_admin:unitAdminLabel,leader:"Adult Leader",parent:"Parent / Guardian",scout:"Scout"}[code] || code);
function message(id, text, error = false) {
  el(id).textContent = text;
  el(id).dataset.error = String(error);
  if (["admin-message","lifecycle-message","member-message"].includes(id) && el("manage-dialog")?.open) {
    el("manage-message").textContent = text;
    el("manage-message").dataset.error = String(error);
  }
}
function setAccessLoading(active) {
  const loader=el("access-loading");
  if(!loader)return;
  loader.hidden=!active;
  el("main").inert=active;
  const header=document.querySelector("body > .site-header");
  if(header)header.inert=active;
}
function accessLoadingStage(value) {
  const loader=el("access-loading"),progress=el("access-loading-progress");
  if(!loader||!progress)return;
  loader.dataset.stage=String(value);
  progress.setAttribute("aria-valuenow",String(value));
}
function showRequests(id, rows, empty) {
  const list = el(id);
  list.replaceChildren();
  if (!rows.length) {
    const li = document.createElement("li");
    li.textContent = empty;
    list.append(li);
  }
  for (const row of rows) {
    const li = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = "Access request — " + row.status + (row.assigned_role ? " (role at approval: " + label(row.assigned_role) + ")" : "");
    const detail = document.createElement("span");
    detail.textContent = "Requested " + new Date(row.requested_at).toLocaleString();
    li.append(title, detail);
    list.append(li);
  }
}

function normalizeNavigationOrder(saved, defaults){
  const allowed=new Set(defaults), seen=new Set(), result=[];
  for(const key of [...(Array.isArray(saved)?saved:[]),...defaults]){
    if(allowed.has(key)&&!seen.has(key)){seen.add(key);result.push(key);}
  }
  return result;
}
function moveNavigationItem(order,from,to){
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=order.length||to>=order.length||from===to)return order.slice();
  const next=order.slice();next.splice(to,0,next.splice(from,1)[0]);return next;
}

async function start() {
  if (!window.supabase?.createClient) {
    message("status", "Authentication library could not load. Refresh and try again.", true);
    return;
  }
  // Cover initial session restoration, not just the subsequent access queries.
  accessLoadingStage(8);
  setAccessLoading(true);
  const authStorage=window.createBasecampMobileAuthStorage(window,document);
  const client = window.supabase.createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: {flowType:"pkce",storage:authStorage.storage,storageKey:authStorage.storageKey,
      persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}
  });
  let generation = 0;
  const browserHistory=window.createBasecampBrowserHistory(window,(...args)=>openPanel(...args));
  const pageState=browserHistory.pageState;
  let currentUser = null;
  const applicationCache=window.createBasecampApplicationCache();
  let cacheScope=null;
  function clearApplicationCache(){applicationCache.clear();cacheScope=null;pageState.clear();}
  const dashboardCache=()=>cacheScope?.matches(currentUser,mealUnit)?cacheScope:null;
  async function dashboardRead(key,loader,force=false,refreshes=null){
    const cache=dashboardCache();
    if(!cache)return loader();
    const full="dashboard:"+key;
    const result=await cache.read(full,loader,{force:force||(!refreshes&&!cache.isFresh(full))});
    if(result.refresh&&refreshes)refreshes.push(result.refresh);
    return result.value;
  }
  let sessionActor=null,accessRetry=false,rendering=false,startingSession=true,sessionCheck=null,signingOut=false,sessionRevision=0,sessionRecheck=false;
  let postsChatsAvailable=false,managedChatAvailable=false,communicationTab=null;
  const postsChats=window.createBasecampPostsChats({client,el,getUnit:()=>mealUnit,getGeneration:()=>generation});
  const managedChat=window.createBasecampManagedChat({client,el,getUnit:()=>mealUnit,getGeneration:()=>generation,onAvailability:setManagedChatNavigation,onRoomSelection:selectCommunicationRoom,pageState});
  const communicationRealtime=window.createBasecampCommunicationRealtime({client,getActor:()=>currentUser,getUnit:()=>mealUnit,getGeneration:()=>generation,
    reconcile:()=>{postsChats.reconcile();managedChat.reconcile();}});
  const chatAdmin=window.createBasecampChatAdmin({client,el,getUnit:()=>adminUnit,getGeneration:()=>generation,onSaved:()=>void managedChat.refresh()});
  function setManagedChatNavigation(available){
    managedChatAvailable=available===true;
    const current=el("navigation").querySelector('button[data-panel="posts-chats-panel"]');
    if((postsChatsAvailable||managedChatAvailable)&&!current){
      const label=postsChatsAvailable?"Posts & Chats":"Chats";
      addNav("posts-chats-panel",label,"navigation","chat");
      addNav("posts-chats-panel",label,"account-navigation","chat");
      el("account-navigation").querySelector('button[data-panel="posts-chats-panel"]').classList.add("posts-chats-mobile-link");
    }else if(!postsChatsAvailable&&!managedChatAvailable&&current){
      if(!el("posts-chats-panel").hidden){closeCommunication();el("posts-chats-panel").hidden=true;openPanel("dashboard-panel");}
      for(const root of [el("navigation"),el("account-navigation")])root.querySelector('button[data-panel="posts-chats-panel"]')?.remove();
      allowedPanels.delete("posts-chats-panel");
    }
  }
  function closeCommunication(){
    communicationTab=null;
    postsChats.close();managedChat.close();
    for(const id of ["pc-feed","chat-rooms-panel","pc-chat","pc-status"])el(id).hidden=true;
  }
  function showCommunicationTab(kind,roomId=null){
    if(!postsChatsAvailable)kind="chat";
    if(kind===communicationTab){
      if(kind==="chat"&&roomId!==null)managedChat.selectRoom(roomId);
      return;
    }
    communicationTab=kind;pageState.set("communication-tab",kind);
    el("posts-chats-title").textContent=postsChatsAvailable?"Posts & Chats":"Chats";
    el("pc-tab-post").hidden=!postsChatsAvailable;
    el("pc-tabs").hidden=false;
    el("pc-feed").hidden=kind!=="post";
    el("chat-rooms-panel").hidden=kind!=="chat";
    el("pc-tab-post").setAttribute("aria-pressed",String(kind==="post"));
    if(kind==="post")el("pc-tab-post").setAttribute("aria-current","page");
    else el("pc-tab-post").removeAttribute("aria-current");
    el("pc-chat").hidden=true;el("pc-status").hidden=kind!=="post";
    postsChats.close();
    if(kind==="post"){managedChat.close();postsChats.open("post");}
    else managedChat.open(roomId??pageState.get("chat-room")??null);
  }
  function selectCommunicationRoom(roomId){
    if(el("posts-chats-panel").hidden)return;
    if(communicationTab==="chat"){managedChat.selectRoom(roomId);return;}
    if(!postsChats.canSwitch()||!managedChat.canSwitch())return;
    showCommunicationTab("chat",roomId);
  }
  el("pc-tab-post").addEventListener("click",()=>{
    if(el("posts-chats-panel").hidden||communicationTab==="post"||!postsChatsAvailable)return;
    if(!postsChats.canSwitch()||!managedChat.canSwitch())return;
    showCommunicationTab("post");
  });
  const emailAuth=window.createBasecampEmailAuth({client,el,message,getGeneration:()=>generation,getCurrentUser:()=>currentUser,onSignedIn:(session,registrationName)=>render(session,registrationName),onLoginBusy:busy=>busy?authStorage.lockChoice():authStorage.unlockChoice()});
  let busy = false;
  let adminUnit = null;
  let siteAdminMode=false,rolePermissionState=null;
  let systemAccountsLoad=0;
  const roleModel=window.BasecampUnitRoles;
  const canDelegate=code=>siteAdminMode||rolePermissionState?.permissions[code]===true;
  const canAssignUnitAdmin=()=>siteAdminMode&&rolePermissionState?.can_edit===true;
  const siteAdminUnit=()=>siteAdminMode?adminUnit:null;
  const historianSettings=window.createBasecampGoogleFeatureFolder({client,panel:el("historian-settings-panel"),getScope:()=>siteAdminMode&&adminUnit?{unit:adminUnit,generation}:null});
  const unitAdminRoute=panel=>roleModel.allows(rolePermissionState,siteAdminMode?"admin":"unit_admin",panel);
  const permissionsEditor=window.createBasecampRolesPermissionsEditor({el,client,getUnitAdminLabel:()=>unitAdminLabel,getScope:()=>adminUnit&&currentUser&&rolePermissionState?{unit:adminUnit,actor:currentUser,edit:siteAdminMode&&rolePermissionState.can_edit===true}:null,onRoleState:state=>{rolePermissionState=state;},scoutConsentState});
  const mbLibrary=window.createBasecampMeritLibrary({client,el,getScope:()=>adminUnit&&currentUser&&unitAdminRoute("merit-badge-library-panel")?{unit:adminUnit,actor:currentUser,generation,readOnly:!siteAdminMode||rolePermissionState?.can_edit!==true}:null});
  const backups = window.createBasecampBackups({client, el, getUnit:siteAdminUnit});
  let systemHealthUnit=null;
  const openSystemHealth=()=>openPanel("system-health-panel",null,adminUnit&&unitAdminRoute("system-health-panel")?"admin":"troop");
  const systemHealth=window.createBasecampSystemHealth({client,el,getScope:()=>systemHealthUnit&&currentUser?{unit:systemHealthUnit,actor:currentUser,generation}:null,
    onBadgeChanged:syncAccountBadgeLabel,onDenied:()=>{
      systemHealthUnit=null;allowedPanels.delete("system-health-panel");
      for(const root of [el("admin-navigation"),el("account-navigation")])root.querySelectorAll('button[data-panel="system-health-panel"]').forEach(b=>b.remove());
      if(!el("system-health-panel").hidden)openPanel("dashboard-panel",null,"troop");
    }});
  let ownScoutId=null,ownAdultId=null;
  const rolePreview=window.createBasecampRolePreview({client,el,getGeneration:()=>generation,getActor:()=>currentUser,closeAccount});
  const personalDashboardLabel=()=>ownScoutId?"My Scouting Trail":"My Scouts";
  let headerMemberName="",headerPosition="",headerPositionSeq=0;
  function renderHeaderIdentity(){
    const target=el("brand-member-subtitle");
    target.textContent=[headerMemberName,headerPosition].filter(Boolean).join(" — ");
    target.title=target.textContent;target.hidden=!headerMemberName;
  }
  function clearHeaderIdentity(){headerPositionSeq++;headerMemberName="";headerPosition="";renderHeaderIdentity();}
  async function loadHeaderPosition(ticket){
    const unit=mealUnit,id=ownScoutId||ownAdultId,call=++headerPositionSeq;
    if(!unit||!id)return;
    let position="";
    if(ownScoutId){const row=await readResponsibility(unit,id);position=row?responsibilityLabels(row).join(" · "):"";}
    else position=await adultPositions.ownPositionLabel();
    if(ticket!==generation||call!==headerPositionSeq||unit!==mealUnit||id!==(ownScoutId||ownAdultId)||!currentUser)return;
    headerPosition=position;renderHeaderIdentity();
  }
  const responsibilityPositions=new Map([["senior-patrol-leader","Senior Patrol Leader"],["assistant-senior-patrol-leader","Assistant Senior Patrol Leader"],["troop-guide","Troop Guide"],["quartermaster","Quartermaster"],["scribe","Scribe"],["historian","Historian"],["librarian","Librarian"],["chaplain-aide","Chaplain's Aide"],["instructor","Instructor"],["den-chief","Den Chief"],["outdoor-ethics","Outdoor Ethics Guide"],["webmaster","Webmaster"],["bugler","Bugler"],["oa-representative","Order of the Arrow Representative"],["junior-assistant-scoutmaster","Junior Assistant Scoutmaster"]]);
  const patrolResponsibilityPositions=new Map([["patrol-leader","Patrol Leader"],["assistant-patrol-leader","Assistant Patrol Leader"]]);
  const resources=window.createToolboxResources({client,el,message,icon,getCache:dashboardCache,getUnit:()=>mealUnit,getAdminUnit:()=>canDelegate("resources")?adminUnit:null,getGeneration:()=>generation,getLegacyUnit:()=>resourceLegacyUnit});
  const administrationVisibility=window.createBasecampAdministrationVisibility({
    client, getUnit:()=>mealUnit, getAdminUnit:()=>canDelegate("resources")?adminUnit:null,
    getGeneration:()=>generation, editor:el("administration-visibility"), nav:el("navigation")
  });
  const administrationTool=(label,panel,tool=null,permitted=()=>true)=>({
    label, allowed:button=>allowedPanels.has(panel)&&permitted(button),
    open:()=>openPanel(panel,tool,"troop")===true
  });
  const leadershipDestination=(label,tool)=>administrationTool(
    label,"leadership-reports-panel",tool,button=>leadershipSectionAllowed(tool)
      && (button?.native||!document.querySelector('[data-leadership-card="'+tool+'"]')?.hasAttribute("data-administration-hidden"))
  );
  const googleDestinationViewer=window.createBasecampGoogleDestinationViewer({
    dialog:el("administration-resource-dialog"),container:el("administration-resource-content"),client,getUnit:()=>mealUnit,getGeneration:()=>generation,recordFolder:browserHistory.recordFolder,backFolder:browserHistory.backFolder
  });
  el("administration-resource-dialog").addEventListener("close",()=>{if(el("administration-resource-dialog").querySelector(".structured-document-page"))window.BasecampStructuredDocumentViewer?.close();});
  const isGuideButton=button=>resourceLegacyUnit&&window.BasecampLearningLinks.isGuideButton(button);
  const administrationLayout=window.createBasecampAdministrationLayout({
    isGuideButton,isGuidePage:item=>resourceLegacyUnit&&window.BasecampLearningLinks.isGuidePage(item),openGuides:()=>learningCenter.open(),
    client, icon, getPatrol:()=>activePatrolId, getCache:dashboardCache, getUnit:()=>mealUnit, getAdminUnit:()=>canDelegate("resources")?adminUnit:null, getActor:()=>currentUser,
    readNavOrder:async()=>{if(!canDelegate("settings"))return null;const {data,error}=await client.from("toolbox_navigation_order").select("item_order").eq("unit_id",mealUnit).maybeSingle();if(error)throw error;return data?.item_order||appearanceDefaults;},
    writeNavOrder:async order=>{const unit=mealUnit,ticket=generation;if(!unit||unit!==adminUnit||!canDelegate("settings"))throw Error("Settings permission required");const {error}=await client.rpc("save_toolbox_navigation_order",{p_unit_id:unit,p_item_order:order});if(error)throw error;if(ticket!==generation||unit!==mealUnit)throw Error("Unit changed");appearanceSaved=order.slice();appearanceReady=true;appearanceLoadSerial++;appearanceLoading=false;applyAppearanceOrder();},
    afterNavRender:()=>{if(appearanceReady)applyAppearanceOrder();},
    getGeneration:()=>generation, editor:el("administration-layout"), nav:el("navigation"), panel:el("custom-navigation-panel"),
    enter:itemId=>{
      if(!mealUnit||!allowedPanels.has("dashboard-panel"))return false;
      allowedPanels.add("custom-navigation-panel");
      return openPanel("custom-navigation-panel",itemId,"troop")===true;
    },
    tools:{
      "annual-calendar":administrationTool("Annual Calendar","annual-calendar-panel",null,button=>annualReleaseAvailable&&(button?.native||!el("resources-annual-calendar-nav").hasAttribute("data-administration-hidden"))),
      "eagles-nest":administrationTool("Eagles Nest","eagles-panel",null,button=>button?.native||!el("resources-eagles-nav").hasAttribute("data-administration-hidden")),
      "trip-planner":{label:"Trip Planner",allowed:()=>allowedPanels.has("trip-planner-panel"),open:({item}={})=>{const target=item&&!item.anchor?{panel:"custom-navigation-panel",tool:item.id,label:item.label}:item?.anchor==="desk"?{panel:"resource-center-panel",label:item.label}:null;return openPanel("trip-planner-panel",null,"troop",null,null,null,null,target)===true;}},
      "electronic-use-policy":administrationTool("Electronic Use Policy","electronic-policy-panel"),
      "camping-gear":administrationTool("Camping Gear","resource-library-panel","camping-gear"),
      "trail-to-eagle":administrationTool("Trail to Eagle","eagle-resources-panel"),
      venmo:administrationTool("Venmo","venmo-panel"),
      reports:leadershipDestination("Reports","reports"),
      attendance:leadershipDestination("Attendance","attendance"),
      quartermaster:leadershipDestination("Quartermaster","quartermaster"),
      historian:leadershipDestination("Historian","historian"),
      "plc-agendas":leadershipDestination("PLC Agendas","plc"),
      "plc-minutes":leadershipDestination("PLC Minutes","minutes"),
      "committee-minutes":leadershipDestination("Troop Committee Minutes","committee-minutes"),
      "position-of-responsibility":administrationTool("Position of Responsibility","resource-library-panel","leadership-resources"),
      "meeting-plans":leadershipDestination("Meeting Plans","meetings"),
      "advancement-planning":leadershipDestination("Advancement Planning","advancement-planning"),
      "themed-modules":{label:"Themed Modules",allowed:()=>allowedPanels.has("leadership-reports-panel"),open:()=>{window.open("https://troopleader.scouting.org/program-features/","_blank","noopener,noreferrer");return true;}},
      "trip-archive":{label:"Troop History",allowed:()=>allowedPanels.has("resource-center-panel")&&!el("trip-archive-open").hidden,open:()=>{el("trip-archive-open").click();return true;}},
      "certificate-builder":{label:"Troop Certificate Builder",allowed:()=>allowedPanels.has("resource-center-panel")&&resourceLegacyUnit,open:()=>{window.open("https://bsatroop120.github.io/scout-certificate/","_blank","noopener,noreferrer");return true;}},
      "patrol-menu":{label:"Menu Planning",allowed:()=>!!activePatrolId&&allowedPanels.has("patrol-center-panel")&&!el("patrol-center-panel").hidden,open:()=>{el("patrol-menu-planning").click();return true;}},
      "patrol-roster":{label:"Patrol Roster",allowed:()=>!!activePatrolId&&allowedPanels.has("patrol-center-panel")&&!el("patrol-center-panel").hidden,open:()=>{el("patrol-roster-nav").click();return true;}},
      "patrol-chuck-box":{label:"Chuck Box Checklist",allowed:()=>false,open:()=>false},
      "packing-lists":{label:"Packing Lists",allowed:()=>allowedPanels.has("packing-panel"),open:({item}={})=>{if(item?.anchor==="packing")return false;const target=item&&!item.anchor?{panel:"custom-navigation-panel",tool:item.id,label:item.label}:item?.anchor==="leadership"?{panel:"leadership-reports-panel",label:item.label}:null;return openPanel("packing-panel",null,"troop",null,null,null,null,target)===true;}},
      welcome:administrationTool("Welcome","welcome-panel"),
      orientation:administrationTool("Orientation Slideshow","orientation-panel"),
      "first-campout":administrationTool("First Campout Gear","first-campout-panel")
    },
    listResources:async()=>{
      const {data,error}=await client.from("toolbox_resources").select("id,title,card_type,category,hidden,url,visible_roles,body,version,description,card_icon")
        .eq("unit_id",mealUnit).order("title").limit(200);
      if(error)throw error;
      return data||[];
    },
    listPacking:async()=>[],
    listPlacements:()=>resources.listConfiguredPlacements(),
    openGoogle:(button,isCurrent,restore)=>googleDestinationViewer.open(button,isCurrent,restore),
    manageDocuments:(title,resume)=>{
      const unit=adminUnit,ticket=generation;
      if(!unit||unit!==mealUnit||!canDelegate("resources"))return false;
      if(openPanel("resource-admin-panel",null,"admin",null,{kind:"native-upload",title})!==true)return false;
      const header=el("resource-admin-panel").querySelector(".resource-heading");
      const back=document.createElement("button");back.type="button";back.className="secondary";back.textContent="Return to button";
      const cleanup=()=>{back.remove();el("administration-workspace").removeEventListener("administration-route-changing",cleanup);};
      header.append(back);
      el("administration-workspace").addEventListener("administration-route-changing",cleanup,{once:true});
      back.addEventListener("click",()=>{
        if(ticket!==generation||unit!==adminUnit||unit!==mealUnit||!canDelegate("resources")){cleanup();return;}
        if(openPanel("admin-panel","administration-home","admin")!==true)return;
        cleanup();
        el("administration-workspace").querySelector('[data-admin-tab="navigation"]')?.click();
        resume();
      });
      return true;
    },
    openResource:(id,structured=false)=>{
      const dialog=el("administration-resource-dialog");
      dialog.showModal();
      void resources.openConfiguredResource(id,el("administration-resource-content"),structured);
    },
  });
  const electronicPolicy=window.createBasecampElectronicPolicy({client,el,message,getUnit:()=>mealUnit,getAdminUnit:siteAdminUnit,getGeneration:()=>generation});
  const orientation=window.createBasecampOrientation();
  const parentHandbook=window.createBasecampParentHandbook({client,el,message,getUnit:()=>mealUnit,getAdminUnit:siteAdminUnit,getGeneration:()=>generation});
  const venmo=window.createBasecampVenmo({client,el,message,getUnit:()=>mealUnit,getAdminUnit:siteAdminUnit,getGeneration:()=>generation});
  const eagleResources=window.createBasecampEagleResources({client,el,message,getUnit:()=>mealUnit,getAdminUnit:siteAdminUnit,getGeneration:()=>generation});
  let resourceLegacyUnit=false;
  let mealUnit = null, patrolNavRows=[],activePatrolId=null,patrolNavLoad=0,patrolNavRoles=[],patrolNavMemberType=null,ownPatrolId=null;
  const patrolAttendance=window.createBasecampPatrolAttendance({client,el,icon,getUnit:()=>mealUnit,getGeneration:()=>generation,
    go:(view,patrol)=>openPanel("patrol-center-panel",view==="home"?null:"attendance:"+view,"troop",patrol),
    pageState});

  window.addEventListener("basecamp-scoutbook-reports-published",()=>{dashboardCache()?.invalidatePrefix("dashboard:personal-rank:");dashboardCache()?.invalidatePrefix("advancement:official:");});
  const scoutbookUpload=window.createBasecampScoutbookUpload({client,el,message,onReportChanged:()=>{dashboard.invalidate("report-dates");dashboardCache()?.invalidatePrefix("dashboard:personal-rank:");dashboardCache()?.invalidatePrefix("advancement:official:");},getAdminUnit:()=>canDelegate("advancement")?adminUnit:null,getActor:()=>currentUser,getGeneration:()=>generation});
  const scoutbookMBUpload=window.createBasecampScoutbookMBUpload({client,el,message,onReportChanged:()=>{dashboard.invalidate("report-dates");dashboardCache()?.invalidatePrefix("dashboard:personal-rank:");dashboardCache()?.invalidatePrefix("advancement:official:");},getAdminUnit:()=>canDelegate("advancement")?adminUnit:null,getActor:()=>currentUser,getGeneration:()=>generation});
  const issues=window.createToolboxIssues({client,el,message,icon,closeAccount,getUnit:()=>mealUnit,getAdminUnit:siteAdminUnit,getGeneration:()=>generation});
  el("mb-report-discrepancy").addEventListener("click",()=>{if(adminUnit&&unitAdminRoute("merit-badge-library-panel"))issues.openReport("Merit badge catalog discrepancy");});
  let rosterViewSeq=0,rosterViewRecord=null,rosterViewBusy=false;
  const mealPlanning=window.createToolboxMealPlanning({client,getUnit:()=>adminUnit,getMealUnit:()=>mealUnit,getGeneration:()=>generation,el,message,icon,
    onPatrolAccess:rows=>{patrolNavLoad++;setPatrolNavigation(rows)},
    onPatrolChanged:()=>{patrolAccessSignature=null;dashboardCache()?.invalidatePrefix("patrol:");void loadPatrolNavigation(generation);},
    onEventBack:()=>openPanel("overview-panel",null,"troop")
  });
  let appearanceUnit=null,appearanceReady=false,appearanceLoading=false,appearanceSaved=[],appearanceLoadSerial=0;
  const branding=window.createBasecampBranding({client,el,message,getUnit:()=>appearanceUnit,getAdminUnit:()=>canDelegate("settings")?adminUnit:null,getGeneration:()=>generation});
  void branding.refreshPublic();
  let leadershipUnit=null,leadershipSectionAccess=null,advancementPlanningAllowed=false,historianAllowed=false,historyAttendanceEvent=null;
  const advancementPlanning=window.createBasecampAdvancementPlanning({client,el,getUnit:()=>leadershipUnit,getGeneration:()=>generation});
  const tripPlanner=window.createBasecampTripPlanner({client,el,message,getUnit:()=>mealUnit,getAdminUnit:siteAdminUnit,getGeneration:()=>generation,todayKey:()=>bandLocalDateKey(Date.now())});
  const leadershipReports=window.createBasecampLeadershipReports({client,el,message,getUnit:()=>leadershipUnit,getGeneration:()=>generation,todayKey:()=>bandLocalDateKey(Date.now())});
  const plcAgendas=window.createBasecampPlcAgendas({client,el,message,getUnit:()=>leadershipUnit,getAdminUnit:siteAdminUnit,getGeneration:()=>generation});
  const meetingPlans=window.createBasecampMeetingPlans({client,el,message,getUnit:()=>leadershipUnit,getAdminUnit:siteAdminUnit,getGeneration:()=>generation});
  const plcMinutes=window.createBasecampPlcMinutes({client,el,message,getUnit:()=>leadershipUnit,getGeneration:()=>generation,todayKey:()=>bandLocalDateKey(Date.now()),returnToReports:()=>showLeadershipSection("reports")});
  el("leadership-structured-reports").addEventListener("click",()=>showLeadershipSection("structured-reports"));
   let plcReminderRequest=0;
   function clearPlcReminders(){plcReminderRequest++;el("dashboard-plc-reminders").hidden=true;el("dashboard-plc-reminder-items").replaceChildren();}
   async function refreshPlcReminders(){
     clearPlcReminders();
     if(!ownScoutId||!leadershipUnit||!allowedPanels.has("leadership-reports-panel")||!leadershipSectionAllowed("structured-reports"))return;
     const request=plcReminderRequest,unit=leadershipUnit,ticket=generation;
     try{
       const {data,error}=await client.rpc("list_plc_report_meetings",{p_unit_id:unit});
       if(error||!Array.isArray(data)||request!==plcReminderRequest||ticket!==generation||unit!==leadershipUnit||el("dashboard-panel").hidden)return;
       const today=bandLocalDateKey(Date.now()),list=el("dashboard-plc-reminder-items");
       for(const meeting of data){
         if(meeting.status==="approved"||!meeting.due_on||!Array.isArray(meeting.missing_expected)||!meeting.missing_expected.length)continue;
         const days=(Date.parse(meeting.due_on)-Date.parse(today))/86400000;
         if(!Number.isFinite(days)||days>Number(meeting.reminder_days??2))continue;
         const item=document.createElement("li");
         item.textContent=(days<0?"Overdue":days===0?"Due today":"Due soon")+" · "+meeting.missing_expected.map(p=>p.replaceAll("-"," ")).join(", ")+" · "+meeting.due_on;
         list.append(item);
       }
       el("dashboard-plc-reminders").hidden=!list.children.length;
     }catch{/* An unrelated Scout or a temporary connection problem should not interrupt the dashboard. */}
   }
   el("dashboard-plc-reminder-open").addEventListener("click",()=>openPanel("leadership-reports-panel","structured-reports","troop"));
  const attendance=window.createBasecampAttendance({client,el,message,getUnit:()=>leadershipUnit,getGeneration:()=>generation,todayKey:()=>bandLocalDateKey(Date.now()),pageState,onSaved:data=>{const unit=leadershipUnit;void client.functions.invoke("resource-document-sources",{body:{action:"historian-sync-attendance",unit_id:unit,record_id:data.id}}).catch(()=>{});if(historian.resumeAttendance(data.id)){showLeadershipSection("historian",true);browserHistory.record(["leadership-reports-panel","historian","troop"]);}}});
  const historian=window.createBasecampHistorian({client,container:el("leadership-historian-content"),getUnit:()=>leadershipUnit,getGeneration:()=>generation,getActor:()=>currentUser,pageState,getCalendarEvents:()=>window.BasecampAttendanceRules.readCalendarEvents(client,leadershipUnit,window.BasecampEventSources),canTakeAttendance:()=>leadershipSectionAllowed("attendance"),takeAttendance:event=>{if(!leadershipSectionAllowed("attendance"))return false;historyAttendanceEvent={title:event.title,date:window.BasecampHistorianModel.dateKey(event.starts_at)};showLeadershipSection("attendance");return !el("leadership-attendance-content").hidden;}});
  const attendanceAdmin=window.createBasecampAttendanceAdmin({client,el,message,getUnit:()=>canDelegate("attendance")?adminUnit:null,getGeneration:()=>generation,pageState});
  const quartermaster=window.createBasecampQuartermaster({client,el,message,getUnit:()=>leadershipUnit,getGeneration:()=>generation,admin:false,manage:()=>openPanel("quartermaster-admin-panel")});
  const quartermasterAdmin=window.createBasecampQuartermaster({client,el,message,getUnit:()=>adminUnit||leadershipUnit,getGeneration:()=>generation,admin:true});
  el("qma-back").addEventListener("click",()=>{if(!quartermasterAdmin.handleBack())openPanel("leadership-reports-panel","quartermaster","troop");});
  const advancement=window.createBasecampAdvancement({client,el,message,icon,
    navigate:(view,scout)=>openPanel("advancement-panel",view,"troop",null,null,null,scout),
    goBack:browserHistory.backAdvancement,getUnit:()=>leadershipUnit,getGeneration:()=>generation,getActor:()=>currentUser,getOwnScoutId:()=>ownScoutId,pageState,getCache:dashboardCache});
  let eagleUnit=null,eagleLoad=0,eagleRows=[];
  let eagleCanManage=false,eagleAdminLoad=0,eagleAdminRows=[],eagleAdminReady=false,eagleAdminBusy=false,eagleEditing=null;
  let announcementUnit=null,announcementCanView=false,announcementCanManage=false,announcementCanRemove=false,announcementReady=false,announcementBusy=false,announcementLoad=0,announcementRows=[],announcementEdit=null,announcementExpiryTimer=null,announcementLoginReady=false,announcementRichReady=false;
  const announcementEditor=window.BasecampAnnouncementRich.createEditor(el);
  const announcementRules=window.BasecampAnnouncementRules;
  const loginAnnouncements=window.createBasecampLoginAnnouncements({client,el,getUnit:()=>announcementUnit,getGeneration:()=>generation});
  let bandUnit=null,bandCanRefresh=false,bandBusy=false,bandLoad=0,bandMonthOverride="",bandHomeSnapshot=null;
  const scoutbookSubscription=window.createScoutbookSubscription({client,getUnit:()=>bandUnit,getGeneration:()=>generation});
  let calendarUnit=null;
  let adminBusy = false;
  let adminLoaded = false;
  const adultPositions=window.createBasecampAdultPositions({client,el,getUnit:()=>mealUnit,getAdminUnit:()=>adminUnit,getGeneration:()=>generation,getOwnAdultId:()=>ownAdultId,adminReady:()=>adminLoaded&&!adminBusy,onOwnPositionChanged:()=>void loadHeaderPosition(generation)});
  let familyUnit = null;
  let familyLoad = 0;
  let directoryRows = [];
  let directoryRoster = [];
  let directoryLinked = new Set();
  let directoryPermanentAdmin=null,directoryAdminProtectionReady=false,directoryAdminProtectionAvailable=false;
  let directoryFamilies = [];
  const expandedScoutFamilies = new Set();
  let inactiveScoutFamiliesExpanded = false;
  let inactiveAdultFamiliesExpanded = false;
  let directoryMemberMap = new Map();
  let directoryConsent = new Map();
  const filterIds = ["directory-search","directory-role","directory-type","directory-status","directory-link","directory-request","directory-family"];

  let profileAdultDetailsSeq=0;
  function clearProfileAdultDetails(){
    profileAdultDetailsSeq++;
    el("profile-adult-details").hidden=true;
    el("profile-adult-details-content").replaceChildren();
  }
  function openProfileAdultDetails(){
    clearProfileAdultDetails();
    const unit=mealUnit, memberId=ownAdultId, ticket=generation, actor=currentUser, seq=profileAdultDetailsSeq;
    if(!unit||!memberId||!actor)return;
    const isCurrent=()=>seq===profileAdultDetailsSeq&&ticket===generation&&unit===mealUnit&&memberId===ownAdultId&&actor===currentUser&&!el("profile-panel").hidden;
    const details=window.createBasecampAdultTripDetails({client,unit,member:{id:memberId},isCurrent});
    el("profile-adult-details-content").append(details.form);
    el("profile-adult-details").hidden=false;
    void details.load();
  }

  function clearWorkspace() {
    clearApplicationCache();
    browserHistory.clear();
    clearGoogleDriveAdmin();
    historianSettings.close();
    clearProfileAdultDetails();
    setAccessLoading(false);
    emailAuth.clearProfile();
    currentUser = null;
    postsChatsAvailable=false;
    ownScoutId=null;ownAdultId=null;adultPositions.reset();tripArchive.reset();el("profile-responsibility-card").hidden=true;el("profile-responsibility").textContent="";
    clearMyScouts(true);
    busy = false;
    adminUnit = null;siteAdminMode=false;rolePermissionState=null;unitAdminLabel="Troop Admin";
    mealUnit = null;resourceLegacyUnit=false;
    adminBusy = false;
    adminLoaded = false;
    el("member-form").reset();
    el("member-create").disabled = false;
    el("admin-refresh").disabled = false;
    clearDirectory(true);
    for (const id of ["admin-message","member-message","lifecycle-message"]) el(id).textContent = "";
    clearNavigation();
    clearIdentity();
    for (const id of ["account-email","role-status","workspace-status","request-message","own-requests"]) el(id).textContent = "";
    for (const id of [...panelIds,"workspace"]) el(id).hidden = true;
    el("request-form").reset();
    el("request-submit").disabled = false;
  }
  function signedOut(text, error = false) {
    browserHistory.forgetResume();
    sessionActor=null;accessRetry=false;rendering=false;sessionRevision++;
    generation++;
    clearWorkspace();
    el("main").classList.remove("workspace");
    el("login-card").hidden = false;
    el("signed-out").hidden = false;
    el("google-sign-in").disabled = false;
    emailAuth.resetLogin();authStorage.unlockChoice();
    message("status", text, error);
  }
  const panelIds=["merit-badge-library-panel","system-accounts-panel","roles-permissions-panel","access-panel","dashboard-panel","overview-panel","event-details-panel","my-scouts-panel","admin-panel","backups-panel","system-health-panel","profile-panel","advancement-panel","planned-panel","posts-chats-panel","chat-admin-panel","photos-panel","electronic-policy-panel","welcome-panel","parent-handbook-panel","orientation-panel","first-campout-panel","venmo-panel","eagle-resources-panel","eagle-resources-admin-panel","annual-calendar-panel","trip-planner-panel","trip-drive-admin-panel","band-admin-panel","google-calendar-admin-panel","google-drive-admin-panel","calendar-sources-admin-panel","announcements-admin-panel","eagles-panel","eagle-admin-panel","leadership-reports-panel","appearance-panel","my-settings-panel","patrol-admin-panel","patrol-center-panel","meal-planning-panel","patrol-roster-panel","resource-center-panel","resource-library-panel","resource-admin-panel","issue-admin-panel","scoutbook-admin-panel","scoutbook-calendar-admin-panel","attendance-admin-panel","quartermaster-admin-panel","packing-panel"];
  panelIds.push("all-patrols-panel","historian-settings-panel");
  const allowedPanels=new Set();
  const annualCalendarBackLabels={"overview-panel":"Upcoming Events","resource-center-panel":"Troop Desk","dashboard-panel":"Dashboard"};
  function annualCalendarReturnTarget(tool,previous,returning,fromDashboard){
    if(Number.isInteger(tool)&&returning&&Object.hasOwn(annualCalendarBackLabels,previous))return previous;
    if(Object.hasOwn(annualCalendarBackLabels,tool?.annualBack))return tool.annualBack;
    return fromDashboard?"dashboard-panel":"resource-center-panel";
  }
  let annualCalendarBackPanel="resource-center-panel";
  let annualReleaseAvailable=false;
  function setAnnualReleaseAvailable(available){
    annualReleaseAvailable=available===true;
    window.BasecampAnnualCalendarRelease?.setControls(document,annualReleaseAvailable);
    if(!annualReleaseAvailable){
      annualCalendarBackPanel="resource-center-panel";
      allowedPanels.delete("annual-calendar-panel");
      allowedPanels.delete("calendar-sources-admin-panel");
      for(const node of document.querySelectorAll("[data-annual-release]"))node.hidden=true;
    }
  }
  const troopTools=[
    ["pictures","Pictures & Albums","Browse event albums in a visual gallery.","image"],
    ["menus","Patrols","Patrol-specific tools, including Menu Planning and Patrol Roster.","people"],
    ["packing","Packing Lists","Prepare personal and patrol gear lists for outings.","pack"],
    ["leadership-reports","PLC & Leadership","Leadership reports, attendance, quartermaster, PLC agendas and minutes, and troop meeting planning.","list"],
    ["advancement","My Advancement","Troop advancement tools; Scoutbook remains the official record.","award"],
    ["resources","Troop Desk","Troop bylaws, policies and useful references.","book"],
    ["new-scouts-parents","New Scouts & Parents","Getting started with your troop, information and resources for new Scouts and parents.","people"]
  ];
  const appearanceCatalog=[["overview-panel","Upcoming Events","calendar"],...troopTools.map(t=>[t[0],t[1],t[3]]),["my-scouts-panel","My Scouts","people"]];
  Object.defineProperty(appearanceCatalog[appearanceCatalog.length-1],"1",{get:personalDashboardLabel});
  const appearanceDefaults=appearanceCatalog.map(t=>t[0]);
  const mySettings=window.createBasecampMySettings({client,el,message,getCache:()=>cacheScope?.matches(currentUser,mealUnit)?cacheScope:null,getUnit:()=>appearanceUnit||mealUnit,getActor:()=>currentUser,getGeneration:()=>generation,canManageTheme:()=>!!adminUnit&&adminUnit===mealUnit&&canDelegate("settings"),setTickerVisible:show=>dashboard.setTickerVisible(show)});
  const personalTools=[
    ["calendar","Calendar & RSVP","View activities and responses when BAND integration is available.","calendar"],
    ["tasks","My Tasks","Personal and family action items and reminders.","list"],
    ["events","My Events","Activities and outings relevant to your account and family.","tent"],
    ["my-advancement","My Advancement","Personal or linked Scout advancement information, subject to Scoutbook access.","award"],
    ["my-attendance","Attendance","Personal or linked Scout attendance and camping history when available.","calendar"]
  ];
  // Locally rendered vector icons; no remote icon requests or HTML injection.
  const paths={
    home:"M3 10l9-7 9 7v10h-6v-6H9v6H3z",
    online:"M8 17a6 6 0 1 1 8 0 M12 8v.01 M12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4 M12 16v5 M4 5a11 11 0 0 0 0 14 M20 5a11 11 0 0 1 0 14",
    people:"M16 21v-3a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v3 M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-3a4 4 0 0 0-3-4 M16 2a4 4 0 0 1 0 8",
    image:"M3 3h18v18H3z M7 8h.01 M3 17l6-6 4 4 3-3 5 5",
    menu:"M4 3v6a3 3 0 0 0 6 0V3 M7 3v18 M20 3c-4 3-5 7-5 11h5 M20 3v18",
    box:"M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10",
    pack:"M6 7h12l2 14H4z M9 7V5a3 3 0 0 1 6 0v2 M8 13h8v5H8z",
    meeting:"M3 4h18v12H9l-6 5z M7 8h10 M7 12h6",
    list:"M5 3h14v18H5z M9 7h6 M9 11h6 M9 15h6",
    file:"M5 3h10l4 4v14H5z M15 3v5h4 M8 12h8 M8 16h8",
    checklist:"M5 3h14v18H5z M8 8l1 1 2-2 M13 8h3 M8 12l1 1 2-2 M13 12h3 M8 16l1 1 2-2 M13 16h3",
    link:"M10 13l4-4 M9 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0 M15 8l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0",
    folder:"M3 7V5h6l2 2h10v12H3z",
    tent:"M2 21L12 3l10 18z M8 21l4-8 4 8",
    award:"M12 3a6 6 0 1 0 0 12 6 6 0 0 0 0-12 M8 14l-2 7 6-3 6 3-2-7",
    book:"M3 4h5a4 4 0 0 1 4 4v13a5 5 0 0 0-4-2H3z M12 8a4 4 0 0 1 4-4h5v15h-5a5 5 0 0 0-4 2",
    chat:"M3 4h18v13H9l-6 4z M7 9h10 M7 13h7",
    calendar:"M3 6h18v15H3z M7 3v6 M17 3v6 M3 11h18",
    profile:"M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M4 21v-3a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v3",
    shield:"M12 2l9 4v6c0 5-9 10-9 10S3 17 3 12V6z M8 12l3 3 5-6",
    settings:"M4 6h16 M4 12h16 M4 18h16 M8 3v6 M15 9v6 M10 15v6",
    payment:"M3 5h18v14H3z M3 10h18 M7 15h4",
    globe:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M3 12h18 M12 3c-4 4-4 14 0 18 M12 3c4 4 4 14 0 18",
    trash:"M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7"
  };
  function icon(name){
    const ns="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");svg.classList.add("nav-icon");
    const p=document.createElementNS(ns,"path");p.setAttribute("d",paths[name]||paths.list);
    p.setAttribute("fill","none");p.setAttribute("stroke","currentColor");p.setAttribute("stroke-width","1.7");p.setAttribute("stroke-linejoin","round");p.setAttribute("stroke-linecap","round");svg.append(p);return svg;
  }
  const rsvp=window.createBasecampRSVP({client,el,getUnit:()=>bandUnit,getGeneration:()=>generation,eventWhen:bandEventWhen});
  const rsvpSourceSettings=window.createBasecampRSVPSourceSettings({client,el,getAdminUnit:siteAdminUnit,getGeneration:()=>generation,onSaved:()=>void rsvp.refresh()});
  const eventChat=window.createBasecampEventChat({client,navigate:(e,b)=>{showEventDetails(e,b.closest("#dashboard-events")?"dashboard-panel":"overview-panel");if(!el("event-details-panel").hidden)eventChat.jump();},getUnit:()=>bandUnit,getGeneration:()=>generation,getActor:()=>currentUser});
  const tripArchive=window.createBasecampTripDetailsArchive({client,el,getUnit:()=>mealUnit,getGeneration:()=>generation});
  const eventDetails=window.createBasecampEventDetails({client,el,eventChat:eventChat.setDetail,getUnit:()=>bandUnit,getGeneration:()=>generation,eventWhen:bandEventWhen,eventLink:verifiedBandEventLink,rsvp,personalDashboardLabel,openTripPlan:context=>{
    if(!bandUnit||bandUnit!==mealUnit||context.unit!==bandUnit||context.generation!==generation)return;
    openPanel("trip-planner-panel",{eventKey:context.key,annualYear:context.annualYear,back:()=>{
      if(context.unit!==bandUnit||context.generation!==generation)return;
      openPanel("event-details-panel",{event:context.event,back:context.back,annualYear:context.annualYear,sourceName:context.options?.sourceName},"troop");
    }},"troop");
  },canOpenMeal:(context,patrolId)=>!!bandUnit&&bandUnit===mealUnit&&context.unit===bandUnit&&context.generation===generation&&allowedPanels.has("meal-planning-panel")&&patrolNavRows.some(p=>p.id===patrolId),
  openMealPlan:(context,plan)=>{
    if(!bandUnit||bandUnit!==mealUnit||context.unit!==bandUnit||context.generation!==generation)return;
    openPanel("meal-planning-panel",{mealPlanId:plan.id},"troop",plan.patrol_id);
  },goBack:(panel,year)=>openPanel(panel,year),openPackingDocument:(button,ctx)=>{if(ctx.unit===mealUnit&&ctx.generation===generation&&!el("event-details-panel").hidden)googleDestinationViewer.open({...button,eventKey:ctx.key},()=>ctx.unit===mealUnit&&ctx.generation===generation&&eventDetails.isCurrent(ctx)&&!el("event-details-panel").hidden);},openPacking:(category,listId,context)=>{if(bandUnit&&bandUnit===mealUnit){openPanel("packing-panel",category,"troop",null,null,listId,null,context?{panel:"event-details-panel",label:"Event",tool:{event:context.event,back:context.back,annualYear:context.annualYear,sourceName:context.options?.sourceName}}:null);if(!el("packing-panel").hidden)document.dispatchEvent(new CustomEvent("basecamp:dashboard-destination",{detail:{panel:"packing-panel",tool:category}}));}}});
  function showEventDetails(e,back,annualYear=null,sourceName=null){
    const annual=back==="annual-calendar-panel"&&Number.isInteger(annualYear);
    if(window.BasecampSupplementalEvents.isEvent(e)&&!annual)return;
    if(!bandUnit||!allowedPanels.has("event-details-panel")||(annual&&(!annualReleaseAvailable||calendarUnit!==bandUnit||el("annual-calendar-panel").hidden)))return;
    openPanel("event-details-panel",{event:e,back,annualYear,sourceName},"troop");
  }
  const dashboard=window.createBasecampDashboard({isGuideButton,client,el,icon,getCache:dashboardCache,getUnit:()=>mealUnit,getGeneration:()=>generation,canOpen:panel=>allowedPanels.has(panel),navigate:(panel,tool=null)=>openPanel(panel,tool,panel==="scoutbook-admin-panel"?"admin":"troop"),dateKey:bandLocalDateKey,eventWhen:bandEventWhen,eventLink:verifiedBandEventLink,rsvpButton:rsvp.button,eventUnread:eventChat.trigger,eventOpen:e=>showEventDetails(e,"dashboard-panel"),openAssignment:button=>administrationLayout.openAssignment(button),openDashboardFile:(button,file)=>administrationLayout.openDashboardFile(button,file),assignmentAvailable:button=>administrationLayout.assignmentAvailable(button),openResource:id=>{
    const dialog=el("administration-resource-dialog"),content=el("administration-resource-content");content.dataset.resourceViewerSource="";dialog.showModal();void resources.openConfiguredResource(id,content,true);return true;
  }});
  const loginRace=window.createBasecampLoginRace({client,el,getCache:dashboardCache,getUnit:()=>mealUnit,getActor:()=>currentUser,getGeneration:()=>generation});
  const personalDashboard=window.createBasecampPersonalDashboard({client,el,getCache:dashboardCache,pageState,getUnit:()=>mealUnit,getActor:()=>currentUser,getGeneration:()=>generation,getOwnScoutId:()=>ownScoutId,getOwnAdultId:()=>ownAdultId,canOpen:panel=>allowedPanels.has(panel),navigate:(panel,tool,scoutId)=>{openPanel(panel,tool,"troop",null,null,null,scoutId);if(!el(panel).hidden&&document.documentElement.dataset.mobilePreview==="true")document.dispatchEvent(new CustomEvent("basecamp:dashboard-destination",{detail:{panel,tool}}));},openEvent:showEventDetails,openPacking:(category,id)=>{openPanel("packing-panel",category,"troop",null,null,id);if(!el("packing-panel").hidden)document.dispatchEvent(new CustomEvent("basecamp:dashboard-destination",{detail:{panel:"packing-panel",tool:category}}));},eventWhen:bandEventWhen,dateKey:bandLocalDateKey,readResponsibility,responsibilityText,positionName:code=>responsibilityPositions.get(code)||patrolResponsibilityPositions.get(code)||code});
  const annualCalendar=window.createBasecampAnnualCalendar({client,el,getUnit:()=>calendarUnit,getActor:()=>currentUser,getGeneration:()=>generation,canAdmin:()=>canDelegate("events")&&!!adminUnit&&adminUnit===calendarUnit,pageState,getCache:dashboardCache,openEvent:(e,year,sourceName)=>showEventDetails(e,"annual-calendar-panel",year,sourceName)});
  const calendarSourcesAdmin=window.createBasecampCalendarSourcesAdmin({client,el,getUnit:siteAdminUnit,getActor:()=>currentUser,getGeneration:()=>generation,navigate:panel=>openPanel(panel,null,"admin")});
  const quickAccess=window.createBasecampQuickAccess({client,el,message,icon,personalDashboardLabel,getUnit:()=>appearanceUnit,getActor:()=>currentUser,getGeneration:()=>generation,canOpen:panel=>allowedPanels.has(panel),canAdmin:()=>siteAdminMode&&!!adminUnit&&adminUnit===appearanceUnit,canAction:id=>{const b=el(id);return !!b&&!b.hidden&&(id!=="profile-message-send"&&id!=="profile-message-read"||!el("profile-message-actions").hidden);},invokeAction:id=>el(id)?.click(),navigate:(panel,tool=null,mode="troop",patrolId=null)=>openPanel(panel,tool,mode,patrolId)});
  const presence=window.createBasecampPresence({client,el,getUnit:()=>mealUnit,getActor:()=>currentUser,getGeneration:()=>generation});
  const whatsNew=window.createBasecampWhatsNew({el,icon,canOpen:()=>!!currentUser&&!!mealUnit&&allowedPanels.has("profile-panel"),closeAccount});
  let learningIdentity=null;
  const learningCenter=window.createBasecampLearningCenter({el,icon,closeAccount,getCache:dashboardCache,reportProblem:()=>issueMessages.openCompose(),getScope:()=>{
    const identity=learningIdentity;
    if(!identity||!currentUser||!mealUnit||identity.actor!==currentUser||identity.unit!==mealUnit||identity.generation!==generation)return null;
    return {...identity,resolve:async()=>{
      const responsibility=identity.memberType==="youth"?await readResponsibility(identity.unit,identity.memberId):null;
      const positions=troopPositionCodes(responsibility),patrol=patrolResponsibilityPositions.has(responsibility?.patrol_position);
      const youthLeadership=positions.length>0||patrol;
      const senior=positions.includes("senior-patrol-leader")||positions.includes("assistant-senior-patrol-leader");
      const has=section=>allowedPanels.has("leadership-reports-panel")&&leadershipSectionAllowed(section);
      const features={
        "youth:patrol":patrol||senior,"youth:menu":patrol||senior,
        "youth:reports":youthLeadership&&has("reports"),"youth:plc":youthLeadership&&has("plc"),
        "youth:equipment":(senior||positions.includes("quartermaster"))&&has("quartermaster"),
        "adult:reports":has("reports"),"adult:plc":has("plc")||has("meetings"),"adult:attendance":has("attendance"),
        "adult:equipment":has("quartermaster"),"adult:advancement":allowedPanels.has("advancement-panel"),
        "admin:members":canDelegate("members"),"admin:permissions":siteAdminMode,
        "admin:resources":canDelegate("resources"),"admin:events":canDelegate("events"),
        "admin:communication":canDelegate("communications"),"admin:health":!!systemHealthUnit,
        "admin:settings":canDelegate("settings")
      };
      return {...identity,verifiedAdmin:!!rolePermissionState,youthLeadership,features};
    }};
  }});
  const nextOuting=window.createBasecampNextOuting({client,el,getUnit:()=>bandUnit,getEventKey:e=>window.BasecampRSVPRules.key(e),dateKey:bandLocalDateKey,eventWhen:bandEventWhen,eventLink:verifiedBandEventLink,rsvpButton:rsvp.button,eventOpen:e=>showEventDetails(e,el("dashboard-panel").hidden?"overview-panel":"dashboard-panel")});
  function syncAccountBadgeLabel(){
    const badge=el("message-unread-badge");
    const messages=(Number(badge.dataset.scoutmasterCount)||0)+(Number(el("issue-message-unread-badge").dataset.count)||0),pending=Number(el("pending-account-badge").dataset.count)||0;
    badge.dataset.count=String(messages);badge.hidden=messages===0;badge.textContent=messages>99?"99+":String(messages||"");
    const parts=["Account menu"];
    if(messages)parts.push(messages+" unread message"+(messages===1?"":"s"));
    if(pending)parts.push(pending+" pending account request"+(pending===1?"":"s"));
    const healthBadge=el("system-health-badge");if(healthBadge&&!healthBadge.hidden)parts.push(healthBadge.title||"System health warning");
    el("account-toggle").setAttribute("aria-label",parts.join(", "));
  }
  const scoutmasterMessages=window.createBasecampScoutmasterMessages({client,el,icon,closeAccount,onCountChanged:syncAccountBadgeLabel,getUnit:()=>mealUnit,getActor:()=>currentUser,getGeneration:()=>generation});
  const issueMessages=window.createBasecampIssueMessages({client,el,icon,closeAccount,onCountChanged:syncAccountBadgeLabel,getUnit:()=>mealUnit,getActor:()=>currentUser,getGeneration:()=>generation});
  // Query only the count, using existing RLS for administrator-only access.
  let pendingTimer=null,pendingSeq=0,pendingBusy=false;
  function drawPendingAccounts(value){
    const count=Number.isSafeInteger(value)&&value>=0?value:null,shown=!!adminUnit&&count!==null&&count>0;
    const badge=el("pending-account-badge"),label=count>99?"99+":String(count||"");
    badge.dataset.count=shown?String(count):"0";badge.textContent=shown?label:"";badge.hidden=!shown;
    for(const destination of ["account-navigation","admin-navigation"]){
      const button=el(destination).querySelector('button[data-panel="admin-panel"]');
      if(!button)continue;
      let marker=button.querySelector(".pending-nav-count");
      if(shown&&!marker){
        marker=document.createElement("span");marker.className="pending-nav-count";button.append(marker);
      }
      if(marker){marker.textContent=shown?label:"";marker.hidden=!shown;marker.setAttribute("aria-label",shown?count+" pending account requests":"");}
      if(shown)button.title=count+" pending account request"+(count===1?"":"s");
      else button.removeAttribute("title");
    }
    window.BasecampAdminNavigation.pending(el("admin-navigation"),shown?count:0);
    const notice=el("pending-account-notice");
    notice.hidden=!shown;el("pending-account-summary").textContent=shown?count+" account request"+(count===1?" is":"s are")+" awaiting approval.":"";
    el("pending-account-review").disabled=!shown;
    syncAccountBadgeLabel();
  }
  function resetPendingAccounts(){
    pendingSeq++;pendingBusy=false;
    if(pendingTimer!==null){clearInterval(pendingTimer);pendingTimer=null;}
    drawPendingAccounts(0);
  }
  async function refreshPendingAccounts(force=false){
    const unit=adminUnit,ticket=generation;
    if(!unit||!currentUser||pendingBusy&&!force)return;
    const seq=++pendingSeq;pendingBusy=true;
    const valid=()=>seq===pendingSeq&&ticket===generation&&unit===adminUnit&&!!currentUser;
    try{
      const {count,error}=await client.from("access_requests").select("id",{count:"exact",head:true}).eq("unit_id",unit).eq("status","pending");
      if(valid())drawPendingAccounts(error?null:count);
    }catch{if(valid())drawPendingAccounts(null);}
    finally{if(valid())pendingBusy=false;}
  }
  function startPendingAccounts(){
    resetPendingAccounts();if(!adminUnit)return;
    void refreshPendingAccounts();
    pendingTimer=setInterval(()=>{if(!document.hidden)void refreshPendingAccounts();},45000);
  }
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refreshPendingAccounts();});
  el("pending-account-review").addEventListener("click",()=>{
    if(!adminUnit||el("admin-panel").hidden||adminBusy)return;
    for(const id of filterIds)el(id).value="";
    el("directory-request").value="pending";el("directory-view").value="flat";
    renderDirectory();el("admin-refresh").click();
  });
  function closeAccount(){
    el("account-menu").hidden=true;el("account-toggle").setAttribute("aria-expanded","false");
  }
  el("account-toggle").addEventListener("click",event=>{
    if(event.target.closest("#system-health-badge")&&systemHealthUnit){openSystemHealth();return;}
    const open=el("account-menu").hidden;el("account-menu").hidden=!open;
    el("account-toggle").setAttribute("aria-expanded",String(open));
    if(open){void scoutmasterMessages.refreshCount();void issueMessages.refreshCount();void refreshPendingAccounts();}
  });
  document.addEventListener("click",e=>{if(!el("account-control").contains(e.target))closeAccount();});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!el("account-menu").hidden){closeAccount();el("account-toggle").focus();}});
  function setSidebarMode(mode){
    const admin=mode==="admin"&&!!adminUnit;
    el("sidebar-heading").hidden=!admin;
    el("navigation").hidden=admin&&el("admin-navigation").dataset.administrationWorkspace!=="true";
    el("admin-navigation").hidden=!admin;
    el("admin-back").hidden=!admin;
    syncPhotoHeaderActions();
  }
  el("admin-back").addEventListener("click",()=>openPanel("dashboard-panel"));
  el("brand-home").addEventListener("click",()=>openPanel("dashboard-panel"));
  function clearNavigation(){
    administrationVisibility.reset();
    administrationLayout.reset();
    googleDestinationViewer.reset();
    if(el("administration-resource-dialog").open)el("administration-resource-dialog").close();
    el("administration-resource-content").replaceChildren();
    systemHealthUnit=null;systemHealth.reset();
    permissionsEditor.reset();
    resetSystemAccounts();
    setAnnualReleaseAvailable(false);
    rolePreview.reset();learningIdentity=null;learningCenter.reset();
    communicationRealtime.reset();closeCommunication();postsChats.reset();managedChat.reset();chatAdmin.reset();postsChatsAvailable=false;managedChatAvailable=false;rsvpSourceSettings.reset();eventDetails.reset();
    el("resources-navigation").hidden=true;el("new-parents-navigation").hidden=true;el("resource-admin-navigation").hidden=true;el("google-integrations-navigation").hidden=true;el("packing-navigation").hidden=true;resources.reset();electronicPolicy.reset();parentHandbook.reset();orientation.close();venmo.close();eagleResources.reset();issues.reset();scoutbookUpload.reset();scoutbookMBUpload.reset();clearScoutbookCalendarAdmin();
    el("my-settings-navigation").hidden=true;
    el("advancement-navigation").hidden=true;advancement.reset();
    el("leadership-navigation").hidden=true;plcAgendas.reset();meetingPlans.reset();
    el("patrol-navigation").hidden=true;el("patrol-navigation-title").textContent="Patrol";patrolNavRows=[];patrolNavRoles=[];patrolNavMemberType=null;ownPatrolId=null;activePatrolId=null;patrolAttendance.close();patrolNavLoad++;patrolAccessSignature=null;patrolRenderedAt=0;resetRosterView();clearPatrolAreaPatches();el("all-patrols-grid").replaceChildren();
    setSidebarMode("troop");
    resetPhotos();
    calendarUnit=null;annualCalendar.reset();calendarSourcesAdmin.reset();
    dashboard.reset();personalDashboard.reset();presence.reset();loginRace.reset();
    resetBand();
    resetAnnouncements();
    resetEagles();
    tripPlanner.reset();leadershipReports.reset();plcMinutes.reset();attendance.reset();attendanceAdmin.reset();quartermaster.reset();quartermasterAdmin.reset();leadershipUnit=null;leadershipSectionAccess=null;advancementPlanningAllowed=false;historianAllowed=false;historyAttendanceEvent=null;historian.reset();advancementPlanning.close();clearPlcReminders();syncLeadershipSectionAccess();
    branding.close();resetAppearance();mySettings.reset();quickAccess.reset();whatsNew.reset();scoutmasterMessages.reset();issueMessages.reset();resetPendingAccounts();
    mealPlanning.reset();
    el("photos-add").hidden=true;
    allowedPanels.clear();
    el("brand-home").disabled=true;
    for(const id of ["navigation","admin-navigation","account-navigation","dashboard-tools"])el(id).replaceChildren();
    el("troop-sidebar").hidden=true;
    closeAccount();
  }
  function clearIdentity(){
    clearHeaderIdentity();
    el("account-control").hidden=true;el("preview-tag").hidden=false;
    el("google-avatar").hidden=true;el("google-avatar").removeAttribute("src");
    el("avatar-initial").hidden=false;el("avatar-initial").textContent="?";
    el("google-name").textContent="Your account";
    for(const id of ["profile-name","profile-email","profile-roles","profile-account-uid","profile-member-uid"])el(id).textContent="";
  }
  el("google-avatar").addEventListener("error",()=>{
    el("google-avatar").hidden=true;el("avatar-initial").hidden=false;
  });
  function showIdentity(user){
    const meta=user.user_metadata||{};
    const name=(typeof meta.full_name==="string"&&meta.full_name.trim())||
      (typeof meta.name==="string"&&meta.name.trim())||user.email||"Your account";
    el("google-name").textContent=name;el("profile-name").textContent=name;
    el("profile-email").textContent=user.email||"Verified account";
    el("profile-account-uid").textContent=user.id;el("profile-member-uid").textContent="Not linked";
    el("avatar-initial").textContent=Array.from(name)[0]?.toUpperCase()||"?";
    const picture=meta.avatar_url||meta.picture;
    if(typeof picture==="string"){
      try{
        const url=new URL(picture);
        if(url.protocol==="https:"&&!url.username&&!url.password&&["lh3.googleusercontent.com","lh4.googleusercontent.com","lh5.googleusercontent.com","lh6.googleusercontent.com"].includes(url.host)){
          el("google-avatar").src=url.href;el("google-avatar").hidden=false;el("avatar-initial").hidden=true;
        }
      }catch{}
    }
  }
  // The desktop submenu layout uses the content pane as its own scroll region.
  function resetWorkspaceContentScroll(){
    if(!window.matchMedia("(min-width:901px)").matches)return;
    const panel=el("workspace").querySelector(":scope > .panel");
    if(panel){panel.scrollTop=0;panel.scrollLeft=0;}
  }
  const subpageParents={"packing-panel":{panel:"resource-center-panel",label:"Troop Desk"},"trip-planner-panel":{panel:"leadership-reports-panel",label:"PLC & Leadership"}};
  let activeSubpageParent=null;
  function openPanel(id,tool=null,mode=null,patrolId=null,resourceDraft=null,packingListId=null,scoutTarget=null,subpageParent=null,folderDetail=null){
    if(id==="leadership-permissions-panel"){id="roles-permissions-panel";tool=null;mode="admin";}
    if(id==="custom-navigation-panel"&&!administrationLayout.canOpenMemberPage(tool))return;
    if(id==="custom-navigation-panel"&&administrationLayout.isGuideRoute(tool)){void learningCenter.open();return;}
    if(id==="event-details-panel"){
      if(!bandUnit||!tool?.event||!allowedPanels.has(id))return;
      const annual=tool.back==="annual-calendar-panel"&&Number.isInteger(tool.annualYear);
      if(annual&&(!annualReleaseAvailable||calendarUnit!==bandUnit))return;
      if(window.BasecampSupplementalEvents.isEvent(tool.event)&&!annual)return;
    }
    if(["google-drive-admin-panel","historian-settings-panel"].includes(id)&&(mode!=="admin"||!siteAdminMode||!adminUnit))return;
    if(id==="system-health-panel"&&!systemHealthUnit)return;
    if(!systemHealth.canLeave(id))return;
    const routeGeneration=generation;
    if(!resourceDraft&&!administrationLayout.canLeave(()=>{if(routeGeneration===generation)openPanel(id,tool,mode,patrolId,resourceDraft,packingListId,scoutTarget,subpageParent,folderDetail);}))return;
    if(mode==="admin"&&(!adminUnit||!unitAdminRoute(id)))return;
    if(!siteAdminMode&&mode==="admin"&&id==="resource-admin-panel"&&tool&&tool!=="leadership-resources")return;
    if(id==="roles-permissions-panel"&&(!adminUnit||!rolePermissionState))return;
    if(id==="merit-badge-library-panel"&&(mode!=="admin"||!adminUnit||!unitAdminRoute(id)))return;
    if(id==="system-accounts-panel"&&(mode!=="admin"||!adminUnit||!siteAdminMode||rolePermissionState?.can_edit!==true))return;
    if(id==="all-patrols-panel"&&!(patrolNavMemberType==="adult"&&patrolNavRoles.some(r=>r==="admin"||r==="leader")))return;
    if(!annualReleaseAvailable&&["annual-calendar-panel","calendar-sources-admin-panel"].includes(id))return;
    if(id==="chat-rooms-panel")id="posts-chats-panel";
    if(id==="posts-chats-panel"&&!postsChatsAvailable&&!managedChatAvailable)return;
    if(id==="chat-admin-panel"&&(!adminUnit||mode!=="admin"))return;
    if(id==="resource-library-panel"&&Array.isArray(tool))tool=tool[0];
    if(id==="announcements-admin-panel"&&!announcementCanView)return;
    if(id==="trip-drive-admin-panel"&&(!adminUnit||mode!=="admin"))return;
    if(id==="quartermaster-admin-panel"){
      // Equipment-specific delegation; never grant general Admin access.
      if(!leadershipUnit||(!adminUnit&&!quartermaster.canManageCatalog()))return;
      mode=adminUnit?"admin":"troop";
    }else if(!allowedPanels.has(id)|| ((id==="admin-panel"||id==="band-admin-panel"||id==="google-calendar-admin-panel"||id==="calendar-sources-admin-panel"||id==="eagle-admin-panel"||id==="appearance-panel"||id==="patrol-admin-panel"||id==="resource-admin-panel"||id==="eagle-resources-admin-panel"||id==="issue-admin-panel"||id==="scoutbook-admin-panel"||id==="scoutbook-calendar-admin-panel"||id==="attendance-admin-panel"||mode==="admin")&&!adminUnit))return;
    if(id==="google-integrations-panel"){
      if(adminUnit&&mode==="admin")el("google-integrations-navigation").querySelector("nav button")?.click();
      return;
    }
    const packingPanel=id==="packing-panel",packingCategory=packingPanel&&typeof tool==="string"?tool:null;
    const packingHome=packingPanel&&packingCategory===null;
    const parent=subpageParents[id];
    if(parent&&!subpageParent)subpageParent=!el(id).hidden&&activeSubpageParent?activeSubpageParent:parent;
    if(packingPanel&&!packingHome)return;
    if(packingHome&&(packingListId||patrolId))return;
    const patrolChecklist=false;
    const patrolPanel=id==="patrol-center-panel"||id==="meal-planning-panel"||id==="patrol-roster-panel"||patrolChecklist;
    const googleAdminPanel=!!adminUnit&&mode==="admin"&&(["electronic-policy-panel","parent-handbook-panel","eagle-resources-admin-panel","trip-drive-admin-panel","google-calendar-admin-panel"].includes(id)||(id==="resource-admin-panel"&&["camping-gear","eagle-source"].includes(tool))||(id==="leadership-reports-panel"&&["plc","meetings"].includes(tool)));
    const resourceAdminPanel=!!adminUnit&&!googleAdminPanel&&(id==="resource-admin-panel"||(mode==="admin"&&id==="venmo-panel"));
    const newParentsPanel=(id==="welcome-panel"||id==="parent-handbook-panel"||id==="orientation-panel"||id==="first-campout-panel")&&!resourceAdminPanel&&mode!=="admin";
    const resourcesPanel=!resourceAdminPanel&&!newParentsPanel&&mode!=="admin"&&(id==="resource-center-panel"||id==="annual-calendar-panel"||id==="eagles-panel"||id==="electronic-policy-panel"||id==="eagle-resources-panel"||id==="resource-library-panel"||id==="venmo-panel");
    if(id==="resource-library-panel"&&!resources.hasCategory(tool))return;
    if(id==="resource-admin-panel"&&!resources.isAdminScope(tool))return;
    if(patrolPanel&&!patrolNavRows.some(p=>p.id===patrolId))return;
    if(!calendarSourcesAdmin.canLeave(id)||!tripPlanner.canLeave(id)||!branding.canLeave(id)||!quickAccess.canLeave(id)||!mySettings.canLeave(id)||!issues.canLeave(id)||!resources.canLeave(id,tool)||!eagleResources.canLeave(id)||!leadershipReports.canLeave()||!plcMinutes.canLeave()||!attendance.canLeave()||!attendanceAdmin.canLeave()||!quartermaster.canLeave()||!quartermasterAdmin.canLeave()||!advancement.canLeave()||!canLeaveRosterView(id,patrolId)||!mealPlanning.canLeave(id,patrolId)||!eventDetails.canLeave()||!eventChat.canLeave()||!chatAdmin.canLeave())return;
    // The top-level Administration entry is a directory, not a request to
    // open Accounts & Members. Keep the existing admin-panel authorization.
    const administrationHome=id==="admin-panel"&&mode==="admin"&&tool==="administration-home";
    if(!permissionsEditor.canLeave(id))return;
    if(id!=="historian-settings-panel"&&!historianSettings.canLeave())return;
    if(!historian.canLeave(id==="leadership-reports-panel"?tool:null))return;
    if(id!=="posts-chats-panel"&&communicationTab!==null&&(!postsChats.canSwitch()||!managedChat.canSwitch()))return;
    pageState.leave();
    googleDestinationViewer.resetFolder();
    // Restore a mounted admin photo panel before switching to another route,
    // including the ordinary member Pictures & Albums view.
    el("administration-workspace").dispatchEvent(new CustomEvent("administration-route-changing"));
    administrationLayout.closeMember();
    activeSubpageParent=parent?subpageParent:null;
    if(parent){el(id==="trip-planner-panel"?"trip-planner-parent-back":"packing-parent-back").textContent="Back to "+subpageParent.label;}
    if(id==="annual-calendar-panel"){
      annualCalendarBackPanel=annualCalendarReturnTarget(tool,annualCalendarBackPanel,!el("event-details-panel").hidden||!el("annual-calendar-panel").hidden,!el("dashboard-panel").hidden);
      el("annual-calendar-back-label").textContent="Back to "+annualCalendarBackLabels[annualCalendarBackPanel];
    }
    if(id!=="patrol-roster-panel"||activePatrolId!==patrolId)resetRosterView();
    activePatrolId=patrolPanel?patrolId:null;
    setSidebarMode(mode||((id==="admin-panel"||id==="appearance-panel"||id==="patrol-admin-panel"||id==="resource-admin-panel"||id==="eagle-resources-admin-panel"||id==="issue-admin-panel"||id==="scoutbook-admin-panel"||id==="attendance-admin-panel"||id==="quartermaster-admin-panel")?"admin":"troop"));
    closeAccount();
    const pane=el("workspace").querySelector(":scope > .panel");
    if(id==="overview-panel"&&el("overview-panel").hidden){redrawBandHome();}
    for(const p of panelIds)el(p).hidden=administrationHome||p!==id;
    personalDashboard.reset();
    if(id==="posts-chats-panel"){if(communicationTab===null)showCommunicationTab(pageState.get("communication-tab")||(postsChatsAvailable?"post":"chat"));}else closeCommunication();
    if(id==="chat-admin-panel")void chatAdmin.open();else chatAdmin.reset();
    if(id==="roles-permissions-panel")permissionsEditor.open();else permissionsEditor.reset();
    if(id==="system-accounts-panel")void loadSystemAccounts();else resetSystemAccounts();
    if(id==="merit-badge-library-panel")void mbLibrary.open();else mbLibrary.reset();
    if(id==="backups-panel")void backups.open();else backups.close();
    if(id==="system-health-panel")void systemHealth.open();else systemHealth.close();
    if(id!=="event-details-panel")eventDetails.reset();
    resetWorkspaceContentScroll();
    if(id!=="dashboard-panel"){dashboard.close();loginRace.close();}
    el("my-settings-navigation").hidden=id!=="my-settings-panel"||mode==="admin";
    el("advancement-navigation").hidden=id!=="advancement-panel";
    if(id==="resource-center-panel")void resources.openDesk();else resources.closeDesk();
    resources.closeAdditionalArea();
    if(newParentsPanel)void resources.openAdditionalArea("new-scouts-parents",id);
    // The normal Packing Lists route is a section-and-button directory.
    // Explicit category/list routes continue to use the existing checklist reader.
    el("packing-center").hidden=!packingHome;
    el("troop-desk-packing").hidden=!allowedPanels.has("packing-panel");
    el("packing-reader").hidden=!packingPanel||packingHome;
    if(packingHome)void resources.openAdditionalArea("packing-lists");
    if(id==="advancement-panel")void advancement.open(advancement.supports?.(tool)||["rank-overview","Scout","Tenderfoot","Second Class","First Class","Star","Life","Eagle","mb-overview"].includes(tool)?tool:"rank-overview",scoutTarget||"",(tool==null||Array.isArray(tool))&&!scoutTarget);else advancement.reset();
    el("leadership-navigation").hidden=true;
    if(id!=="trip-planner-panel"&&id!=="trip-drive-admin-panel")tripPlanner.close();
    if(id!=="leadership-reports-panel"){historian.close();historyAttendanceEvent=null;advancementPlanning.close();leadershipReports.close();plcAgendas.close();meetingPlans.close();plcMinutes.close();attendance.close();quartermaster.reset();}
    el("patrol-navigation").hidden=true;
    for(const back of document.querySelectorAll(".patrol-center-back")){back.hidden=!patrolPanel||id==="patrol-center-panel"||back.parentElement.id!==id;if(patrolPanel)back.querySelector(".patrol-back-label").textContent="Back to "+patrolNavLabel(patrolNavRows.find(p=>p.id===activePatrolId));}
    if(patrolPanel)el("patrol-center-title").textContent=patrolNavLabel(patrolNavRows.find(p=>p.id===activePatrolId));
    refreshPatrolAreaPatch();
    if(id==="patrol-center-panel")void patrolAttendance.open(activePatrolId,patrolNavLabel(patrolNavRows.find(p=>p.id===activePatrolId)),tool);
    else patrolAttendance.close();
    if(id!=="all-patrols-panel")el("all-patrols-grid").replaceChildren();
    el("resources-navigation").hidden=true;
    for(const back of document.querySelectorAll(".resource-back-button:not(#leadership-center-back):not(#packing-parent-back):not(#trip-planner-parent-back)"))back.hidden=!resourcesPanel||id==="resource-center-panel"||back.parentElement.id!==id;
    el("trip-planner-parent-back").hidden=id!=="trip-planner-panel"||!!tool?.eventKey;
    el("new-parents-navigation").hidden=!newParentsPanel;
    el("campout-packing-link").hidden=!allowedPanels.has("packing-panel");
    for(const [button,panel] of [["welcome-nav","welcome-panel"],["parent-handbook-nav","parent-handbook-panel"],["orientation-nav","orientation-panel"],["first-campout-nav","first-campout-panel"]]){if(newParentsPanel&&id===panel)el(button).setAttribute("aria-current","page");else el(button).removeAttribute("aria-current");}
    if(id==="orientation-panel")orientation.open(resourceLegacyUnit);else orientation.close();
    el("packing-navigation").hidden=!packingPanel||packingHome||patrolChecklist||!!packingListId;
    el("packing-center-back").hidden=!packingPanel||packingHome||patrolChecklist;
    if(packingPanel&&!packingHome)el("packing-center-back").textContent=subpageParent?.panel==="event-details-panel"?"Back to Event":"Back to Packing Lists";
    if(id!=="electronic-policy-panel")electronicPolicy.close();
    if(id!=="parent-handbook-panel")parentHandbook.close();
    if(id!=="venmo-panel")venmo.close();
    if(id!=="eagle-resources-panel")eagleResources.closeReader();
    if(id!=="resource-library-panel")resources.closeReader();
    if(id!=="eagle-resources-admin-panel")eagleResources.closeAdmin();
    for(const b of el("packing-navigation").querySelectorAll("[data-packing-category]")){if(packingPanel&&b.dataset.packingCategory===packingCategory)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");}
    // These old submenu nodes retain their internal route handlers, not visible navigation.
    el("resource-admin-navigation").hidden=true;
    for(const [button,panel] of [["resource-admin-library-nav","resource-admin-panel"],["resource-admin-venmo-nav","venmo-panel"]]){if(resourceAdminPanel&&id===panel&&(id!=="resource-admin-panel"||tool===null))el(button).setAttribute("aria-current","page");else el(button).removeAttribute("aria-current");}
    el("google-integrations-navigation").hidden=true;
    for(const [button,selected] of [
      ["google-admin-camping-nav",id==="resource-admin-panel"&&tool==="camping-gear"],
      ["resource-admin-policy-nav",id==="electronic-policy-panel"],
      ["google-admin-meetings-nav",id==="leadership-reports-panel"&&tool==="meetings"],
      ["resource-admin-handbook-nav",id==="parent-handbook-panel"],
      ["google-admin-plc-nav",id==="leadership-reports-panel"&&tool==="plc"],
      ["resource-admin-road-eagle-nav",id==="eagle-resources-admin-panel"||(id==="resource-admin-panel"&&tool==="eagle-source")],
      ["google-admin-trip-nav",id==="trip-drive-admin-panel"],
       ["google-admin-calendar-nav",id==="google-calendar-admin-panel"]
    ]){if(googleAdminPanel&&selected)el(button).setAttribute("aria-current","page");else el(button).removeAttribute("aria-current");}
    for(const b of el("resource-admin-navigation").querySelectorAll("[data-admin-resource-category]")){if(resourceAdminPanel&&id==="resource-admin-panel"&&b.dataset.adminResourceCategory===tool)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");}
    if(resourcesPanel&&id==="resource-center-panel")el("resources-center-nav").setAttribute("aria-current","page");else el("resources-center-nav").removeAttribute("aria-current");
    if(resourcesPanel&&id==="electronic-policy-panel")el("resources-policy-nav").setAttribute("aria-current","page");else el("resources-policy-nav").removeAttribute("aria-current");
    if(resourcesPanel&&id==="eagle-resources-panel")el("resources-road-eagle-nav").setAttribute("aria-current","page");else el("resources-road-eagle-nav").removeAttribute("aria-current");
    if(resourcesPanel&&id==="venmo-panel")el("resources-venmo-nav").setAttribute("aria-current","page");else el("resources-venmo-nav").removeAttribute("aria-current");
    for(const b of el("resources-navigation").querySelectorAll("[data-resource-category]")){if(resourcesPanel&&id==="resource-library-panel"&&b.dataset.resourceCategory===tool)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");}
    for(const [button,panel] of [["patrol-menu-planning","meal-planning-panel"],["patrol-roster-nav","patrol-roster-panel"]]){if(id===panel)el(button).setAttribute("aria-current","page");else el(button).removeAttribute("aria-current");}
    if(patrolChecklist)el("patrol-chuck-box-nav").setAttribute("aria-current","page");else el("patrol-chuck-box-nav").removeAttribute("aria-current");
    if(activePatrolId)el("patrol-navigation-title").textContent=patrolNavLabel(patrolNavRows.find(p=>p.id===activePatrolId));
    if(id==="leadership-reports-panel"&&typeof tool==="string"&&!leadershipSectionAllowed(tool))tool="home";
    if(id==="leadership-reports-panel")showLeadershipSection(["plc","meetings","reports","structured-reports","minutes","committee-minutes","quartermaster","attendance","advancement-planning","historian"].includes(tool)?tool:"home",true,googleAdminPanel);
    if(id==="photos-panel"){renderPhotos();void loadPhotoRecords(generation);void photoUpload.load(); }
    if(id==="electronic-policy-panel")void electronicPolicy.open(googleAdminPanel);
    if(id==="parent-handbook-panel")void parentHandbook.open(googleAdminPanel,resourceDraft);
    if(id==="venmo-panel")void venmo.open(resourceAdminPanel);
    if(id==="eagle-resources-panel")void eagleResources.open(tool==="official-workbook");
    if(id==="eagle-resources-admin-panel")void eagleResources.openAdmin();
    if(id==="resource-library-panel")void resources.open(tool);
    if(id==="resource-admin-panel")void resources.openAdmin(tool,false,resourceDraft);
    if(id==="issue-admin-panel")void issues.openAdmin();
    if(id==="admin-panel")dashboard.invalidate("counts");
    if(id==="scoutbook-admin-panel"){void scoutbookUpload.open();void scoutbookMBUpload.open();}else{scoutbookUpload.reset();scoutbookMBUpload.reset();}
    if(id==="scoutbook-calendar-admin-panel"){dashboardCache()?.invalidatePrefix("annual:scoutbook:");dashboard.invalidate("scoutbook-calendar");void loadScoutbookCalendarAdmin(generation);}else clearScoutbookCalendarAdmin();
    if(id==="attendance-admin-panel")void attendanceAdmin.open();else attendanceAdmin.reset();
    if(id==="quartermaster-admin-panel")void quartermasterAdmin.open();else quartermasterAdmin.reset();
    if(id==="trip-planner-panel")void tripPlanner.open(tool?.eventKey?tool:null);
    if(id==="trip-drive-admin-panel")void tripPlanner.openAdmin();
    if(id==="annual-calendar-panel")void annualCalendar.open(true,Number.isInteger(tool)?tool:pageState.get("annual-year")??null);else annualCalendar.reset();
    if(id==="calendar-sources-admin-panel"){dashboardCache()?.invalidatePrefix("annual:");dashboard.invalidate("band","google-calendar","scoutbook-calendar");void calendarSourcesAdmin.open(tool);}else calendarSourcesAdmin.reset();
    const refreshDashboard=id==="dashboard-panel"&&dashboard.takeManualRefresh();
    if(id==="dashboard-panel"){quickAccess.renderDashboard();dashboard.open(refreshDashboard);loginRace.refreshWeek(refreshDashboard);personalDashboard.openHome(ownScoutId,headerMemberName,!!familyUnit,refreshDashboard);void presence.heartbeat();void refreshPlcReminders();if(announcementReady)syncAnnouncementExpiry();}else clearPlcReminders();
    if(id!=="dashboard-panel"&&id!=="overview-panel"){
      if(bandHomeSnapshot)bandHomeSnapshot={...bandHomeSnapshot,events:bandHomeSnapshot.events.filter(e=>!window.BasecampSupplementalEvents.isEvent(e))};
      for(const view of ["band-home-events","dashboard-events"])for(const row of el(view).querySelectorAll("[data-supplemental-event]"))row.remove();
    }
    if(id==="overview-panel")void scoutbookSubscription.open();else scoutbookSubscription.reset();
    if(id==="dashboard-panel"||id==="overview-panel"||id==="band-admin-panel")void loadBand(generation,true,refreshDashboard);
    if(id==="google-calendar-admin-panel"){dashboardCache()?.invalidatePrefix("annual:google:");dashboard.invalidate("google-calendar");void loadGoogleCalendarAdmin(generation);}else clearGoogleCalendarAdmin();
    if(id==="google-drive-admin-panel")void loadGoogleDriveAdmin();else clearGoogleDriveAdmin();
    if(id==="historian-settings-panel")void historianSettings.open();else historianSettings.close();
    void rsvpSourceSettings.open(id);
    if(id==="eagles-panel")void loadEagles(generation);
    if(id==="eagle-admin-panel"&&!eagleAdminBusy){clearEagleEdit();void loadEagleAdmin(generation); }
    if((id==="dashboard-panel"||id==="overview-panel"||id==="announcements-admin-panel")&&!announcementBusy)void loadAnnouncements(generation,false,refreshDashboard);
    if(id==="patrol-admin-panel"){dashboard.invalidate("counts");void mealPlanning.openPatrol();}
    if(id==="all-patrols-panel")void renderAllPatrols();
    if(id==="meal-planning-panel")void mealPlanning.open(patrolId,tool?.mealPlanId||null,!!tool?.mealPlanId);
    if(id==="patrol-roster-panel"&&(!rosterViewRecord||rosterViewRecord.patrol_id!==patrolId))void loadRosterView(patrolId);
    if(id==="appearance-panel"){void branding.open();void branding.openLocation();}else{branding.close();branding.closeLocation();}
    if(id==="my-settings-panel"){mySettings.open(tool,mode==="admin");quickAccess.open();}
    if(id==="profile-panel"){void loadOwnResponsibility(generation);void adultPositions.loadOwn(generation);void loadHeaderPosition(generation);openProfileAdultDetails();}else clearProfileAdultDetails();
    if(id==="my-scouts-panel")void loadMyScouts(generation,scoutTarget??pageState.get("family-scout")??null);
    else clearMyScouts(false);
    if(id==="planned-panel"&&tool){
      el("planned-title").textContent=tool[1];el("planned-description").textContent=tool[2];
      el("planned-category").textContent=personalTools.includes(tool)?"Personal & family":"Troop tools";
    }
    for(const navId of ["navigation","admin-navigation","account-navigation"]){
      for(const b of el(navId).querySelectorAll("button")){
        if(navId==="admin-navigation"?window.BasecampAdminNavigation.selected(b,id,tool,annualReleaseAvailable):(packingPanel||id==="trip-planner-panel")&&subpageParent?.panel==="custom-navigation-panel"&&b.dataset.administrationNavItem===subpageParent.tool?true:b.dataset.navKey==="resources"?resourcesPanel||(packingPanel&&!patrolChecklist||id==="trip-planner-panel")&&subpageParent?.panel==="resource-center-panel":b.dataset.navKey==="new-scouts-parents"?newParentsPanel:b.dataset.navKey==="packing"?packingPanel&&!patrolChecklist:b.dataset.patrolId?patrolPanel&&b.dataset.patrolId===activePatrolId:(b.dataset.panel===id||(packingPanel&&!patrolChecklist||id==="trip-planner-panel")&&b.dataset.panel===subpageParent?.panel)&&(id!=="planned-panel"||b.dataset.tool===tool?.[0]))b.setAttribute("aria-current","page");
        else b.removeAttribute("aria-current");
      }
    }
    window.BasecampAdminNavigation.reveal(el("admin-navigation"));
    if(administrationHome)el("administration-workspace").dispatchEvent(new CustomEvent("administration-home"));
    if(administrationHome)administrationLayout.renderExtension("administration-workspace",null);
    else if(mode!=="admin"&&!patrolChecklist&&id!=="leadership-reports-panel")administrationLayout.renderExtension(id,tool);
    if(id==="event-details-panel"){
      const {event,back,annualYear,sourceName}=tool;
      const summaryOnly=back==="annual-calendar-panel"&&(event.archived===true||window.BasecampSupplementalEvents.isEvent(event));
      eventDetails.open(event,back,{annualYear,sourceName,summaryOnly});
    }
    if(id==="custom-navigation-panel")administrationLayout.showMemberPage(tool);
    // Distinguish independent subpages without retaining route payloads.
    const routeTool=id==="leadership-reports-panel"&&(!tool||Array.isArray(tool))?"home":typeof tool==="string"||Number.isInteger(tool)?tool:tool?.event?.event_key||tool?.event?.id||tool?.mealPlanId||null;
    const routeKey=JSON.stringify([id,mode==="admin"?"admin":"troop",patrolId,routeTool,packingListId,scoutTarget]);
    pageState.enter(routeKey,pane,administrationHome?el("administration-workspace"):el(id));
    browserHistory.record([id,tool,id==="dashboard-panel"?"troop":mode,patrolId,null,packingListId,scoutTarget,subpageParent,...(folderDetail?[folderDetail]:[])]);
    if(folderDetail)administrationLayout.restoreFolder(folderDetail);
    return true;
  }
  for(const b of el("packing-navigation").querySelectorAll("[data-packing-category]"))b.addEventListener("click",()=>openPanel("packing-panel",b.dataset.packingCategory,"troop"));
  el("resources-center-nav").addEventListener("click",()=>openPanel("resource-center-panel",null,"troop"));
  el("packing-parent-back").addEventListener("click",()=>{const p=activeSubpageParent||subpageParents["packing-panel"];openPanel(p.panel,p.tool||null,"troop");});
  el("troop-desk-packing").addEventListener("click",()=>openPanel("packing-panel",null,"troop"));
  el("packing-center-back").addEventListener("click",()=>{const p=activeSubpageParent;if(p?.panel==="event-details-panel")openPanel(p.panel,p.tool,"troop");else openPanel("packing-panel",null,"troop",null,null,null,null,p);});
  for(const back of document.querySelectorAll(".resource-back-button:not(#leadership-center-back):not(#annual-calendar-back):not(#packing-center-back):not(#packing-parent-back):not(#trip-planner-parent-back)"))back.addEventListener("click",()=>el("resources-center-nav").click());
  el("annual-calendar-back").addEventListener("click",()=>{if(!el("annual-calendar-panel").hidden)openPanel(annualCalendarBackPanel,null,"troop");});
  for(const card of el("resource-center-panel").querySelectorAll("[data-resource-target]"))card.addEventListener("click",()=>{if(!el("resource-center-panel").hidden&&allowedPanels.has("resource-center-panel"))el(card.dataset.resourceTarget).click();});
  el("resources-eagles-nav").addEventListener("click",()=>openPanel("eagles-panel",null,"troop"));
  el("resources-trip-nav").addEventListener("click",()=>openPanel("trip-planner-panel",null,"troop"));
  el("leadership-trip-planner").addEventListener("click",()=>el("resources-trip-nav").click());
  el("trip-planner-parent-back").addEventListener("click",()=>{const p=activeSubpageParent||subpageParents["trip-planner-panel"];openPanel(p.panel,p.tool||null,"troop");});
  el("resources-annual-calendar-nav").addEventListener("click",()=>openPanel("annual-calendar-panel",{annualBack:"resource-center-panel"},"troop"));
  el("band-home-annual-calendar").addEventListener("click",()=>{if(annualReleaseAvailable&&!el("overview-panel").hidden)openPanel("annual-calendar-panel",{annualBack:"overview-panel"},"troop");});
  el("resource-admin-library-nav").addEventListener("click",()=>openPanel("resource-admin-panel",null,"admin"));
  el("google-admin-trip-nav").addEventListener("click",()=>openPanel("trip-drive-admin-panel",null,"admin"));
  el("google-admin-calendar-nav").addEventListener("click",()=>openPanel("google-calendar-admin-panel",null,"admin"));
  el("resources-policy-nav").addEventListener("click",()=>openPanel("electronic-policy-panel",null,"troop"));
  el("welcome-nav").addEventListener("click",()=>openPanel("welcome-panel",null,"troop"));
  el("first-campout-nav").addEventListener("click",()=>openPanel("first-campout-panel",null,"troop"));
  el("welcome-campout-link").addEventListener("click",()=>openPanel("first-campout-panel",null,"troop"));
  el("campout-packing-link").addEventListener("click",()=>openPanel("packing-panel",null,"troop"));
  el("welcome-handbook-link").addEventListener("click",()=>window.open("https://www.scouting.org/programs/scouts-bsa/","_blank","noopener,noreferrer"));
  el("welcome-orientation-link").addEventListener("click",()=>openPanel("orientation-panel",null,"troop"));
  el("welcome-dashboard-link").addEventListener("click",()=>openPanel("dashboard-panel",null,"troop"));
  el("parent-handbook-nav").addEventListener("click",()=>openPanel("parent-handbook-panel",null,"troop"));
  el("orientation-nav").addEventListener("click",()=>openPanel("orientation-panel",null,"troop"));
  el("resource-admin-handbook-nav").addEventListener("click",()=>openPanel("parent-handbook-panel",null,"admin"));
  el("resources-venmo-nav").addEventListener("click",()=>openPanel("venmo-panel",null,"troop"));
  el("resource-admin-venmo-nav").addEventListener("click",()=>openPanel("venmo-panel",null,"admin"));
  el("resource-admin-policy-nav").addEventListener("click",()=>openPanel("electronic-policy-panel",null,"admin"));
  el("resources-road-eagle-nav").addEventListener("click",()=>openPanel("eagle-resources-panel",null,"troop"));
  el("resource-admin-road-eagle-nav").addEventListener("click",()=>openPanel("eagle-resources-admin-panel",null,"admin"));
  el("google-admin-eagle-links").addEventListener("click",()=>openPanel("resource-admin-panel","eagle-source","admin"));
  el("google-admin-camping-nav").addEventListener("click",()=>openPanel("resource-admin-panel","camping-gear","admin"));
  el("google-admin-plc-nav").addEventListener("click",()=>openPanel("leadership-reports-panel","plc","admin"));
  el("google-admin-meetings-nav").addEventListener("click",()=>openPanel("leadership-reports-panel","meetings","admin"));
  for(const b of el("resource-admin-navigation").querySelectorAll("[data-admin-resource-category]"))b.addEventListener("click",()=>openPanel("resource-admin-panel",b.dataset.adminResourceCategory,"admin"));
  for(const b of el("resources-navigation").querySelectorAll("[data-resource-category]"))b.addEventListener("click",()=>openPanel("resource-library-panel",b.dataset.resourceCategory,"troop"));
  function showAdvancementRank(rank){
    if(!allowedPanels.has("advancement-panel")||el("advancement-panel").hidden||!["rank-overview","Scout","Tenderfoot","Second Class","First Class","Star","Life","Eagle"].includes(rank))return;
    void advancement.changeRank(rank);
  }
  for(const button of el("advancement-navigation").querySelectorAll("[data-rank]"))button.addEventListener("click",()=>showAdvancementRank(button.dataset.rank));
  const leadershipSectionKeys=Object.freeze({reports:"reports","structured-reports":"reports",plc:"plc-agendas",minutes:"plc-minutes","committee-minutes":"committee-minutes",attendance:"attendance",quartermaster:"quartermaster",meetings:"meeting-plans"});
  function leadershipSectionAllowed(section){if(section==="historian")return historianAllowed;if(section==="advancement-planning")return advancementPlanningAllowed;return section==="home"||!leadershipSectionAccess||leadershipSectionAccess[leadershipSectionKeys[section]]===true;}
  function syncLeadershipSectionAccess(){
    for(const b of el("leadership-navigation").querySelectorAll("[data-section]"))b.hidden=!leadershipSectionAllowed(b.dataset.section);
    for(const b of el("leadership-center").querySelectorAll("[data-leadership-card]"))b.hidden=!leadershipSectionAllowed(b.dataset.leadershipCard);
    for(const [panel,section] of [["attendance-admin-panel","attendance"],["quartermaster-admin-panel","quartermaster"]]){
      for(const b of el("admin-navigation").querySelectorAll('button[data-panel="'+panel+'"]'))b.hidden=!leadershipSectionAllowed(section);
    }
  }
  // Only transport/service failures are retryable here. An explicit denial
  // or a successful response with no access still removes that access.
  function temporaryAccessFailure(error){
    const status=Number(error?.status||0);
    if(status===401||status===403||error?.code==="42501")return false;
    return status===0&&(error?.name==="TypeError"||error?.name==="AuthRetryableFetchError"||(!error?.code&&/fetch|network|connection|timeout|offline/i.test(error?.message||"")))||status===408||status===429||status>=500||["PGRST000","PGRST001","PGRST002","PGRST003","57014"].includes(error?.code);
  }
  async function refreshLeadershipSectionAccess(unit,ticket){
    try{
      const [{data,error},planning,history]=await Promise.all([client.rpc("get_toolbox_my_leadership_sections",{p_unit_id:unit}),client.rpc("can_read_toolbox_advancement_planning",{p_unit_id:unit}),client.rpc("get_toolbox_historian_access",{p_unit_id:unit})]);
      if(ticket!==generation||unit!==leadershipUnit)return;
      if(!temporaryAccessFailure(planning.error))advancementPlanningAllowed=!planning.error&&planning.data===true;
      if(!temporaryAccessFailure(history.error))historianAllowed=!history.error&&history.data?.can_view===true;
      if(!historianAllowed&&!el("leadership-historian-content").hidden)showLeadershipSection("home",true);
      if(!advancementPlanningAllowed&&!el("leadership-advancement-planning-content").hidden)showLeadershipSection("home",true);
      if(!error&&data?.enforced===true&&data.features&&Object.values(leadershipSectionKeys).every(k=>typeof data.features[k]==="boolean"))leadershipSectionAccess=data.features;
      else if(!error&&data?.enforced===false)leadershipSectionAccess=null;
      else if(error?.code==="PGRST202"||error?.code==="42883")leadershipSectionAccess=null;
      // Other failures retain the last verified navigation state; actual
      // feature data always remains subject to its server-side predicates.
    }catch(error){if(!temporaryAccessFailure(error)&&ticket===generation&&unit===leadershipUnit){advancementPlanningAllowed=false;historianAllowed=false;if(!el("leadership-historian-content").hidden)showLeadershipSection("home",true);if(!el("leadership-advancement-planning-content").hidden)showLeadershipSection("home",true);}}
    if(ticket===generation&&unit===leadershipUnit)syncLeadershipSectionAccess();
  }
  function showLeadershipSection(section,fromPanel=false,adminMode=false){
    if(!allowedPanels.has("leadership-reports-panel")||el("leadership-reports-panel").hidden||(!fromPanel&&(!el("admin-navigation").hidden||!leadershipReports.canLeave()||!plcMinutes.canLeave()||!attendance.canLeave()||!quartermaster.canLeave()||!historian.canLeave(section))))return;
    if(!leadershipSectionAllowed(section))section="home";
    if(!fromPanel){pageState.leave();googleDestinationViewer.resetFolder();}
    syncLeadershipSectionAccess();
    resetWorkspaceContentScroll();
    el("leadership-center").hidden=section!=="home";
    if(section==="home"&&!adminMode)void resources.openAdditionalArea("plc-leadership");else resources.closeAdditionalArea();
    el("leadership-center-back").hidden=section==="home"||adminMode;
    el("leadership-center-back-label").textContent="Back to PLC & Leadership";
    el("leadership-historian-content").hidden=section!=="historian";if(section==="historian")void historian.open();else historian.close(section==="attendance");
    el("leadership-advancement-planning-content").hidden=section!=="advancement-planning";
    if(section==="advancement-planning")void advancementPlanning.open();else advancementPlanning.close();
    el("leadership-report-content").hidden=section!=="reports";
    el("leadership-attendance-content").hidden=section!=="attendance";
    el("leadership-quartermaster-content").hidden=section!=="quartermaster";
    el("leadership-plc-content").hidden=section!=="plc";
    el("leadership-minutes-content").hidden=section!=="minutes"&&section!=="structured-reports";
    el("leadership-committee-minutes-content").hidden=section!=="committee-minutes";
    el("leadership-meetings-content").hidden=section!=="meetings";
    if(section!=="reports")leadershipReports.close();
    if(section==="reports")leadershipReports.open();
    if(section!=="plc")plcAgendas.close();
    if(section!=="meetings")meetingPlans.close();
    if(section==="plc")plcAgendas.open(adminMode);
    if(section==="meetings")meetingPlans.open(adminMode);
    if(section!=="minutes"&&section!=="structured-reports")plcMinutes.close();
    if(section==="minutes")plcMinutes.open();
    if(section==="structured-reports")void plcMinutes.openReports();
    if(section!=="attendance")attendance.close();
    if(section==="attendance"){const event=historyAttendanceEvent;historyAttendanceEvent=null;attendance.open(event);}
    if(section!=="quartermaster")quartermaster.reset();else void quartermaster.open();
    for(const b of el("leadership-navigation").querySelectorAll("button")){if(b.dataset.section===(section==="structured-reports"?"reports":section))b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");}
    // All leadership transitions (including in-page Back and history replay) own the directory render.
    if(!adminMode&&el("admin-navigation").hidden)administrationLayout.renderExtension("leadership-reports-panel",section);
    if(!fromPanel){
      pageState.enter(JSON.stringify(["leadership-reports-panel","troop",null,section,null,null]),el("workspace")?.querySelector(":scope > .panel"),el("leadership-reports-panel"));
      browserHistory.record(["leadership-reports-panel",section,"troop"]);
    }
  }
  for(const b of el("leadership-navigation").querySelectorAll("button"))b.addEventListener("click",()=>showLeadershipSection(b.dataset.section));
  for(const b of el("leadership-center").querySelectorAll("[data-leadership-card]"))b.addEventListener("click",()=>showLeadershipSection(b.dataset.leadershipCard));
  el("leadership-center-back").addEventListener("click",()=>{
    if(!el("leadership-quartermaster-content").hidden&&quartermaster.handleBack())return;
    if(!el("leadership-minutes-content").hidden&&plcMinutes.handleBack())return;
    if(!el("leadership-attendance-content").hidden&&historian.isHandoff()){if(attendance.canLeave())showLeadershipSection("historian");return;}
    if(!el("leadership-attendance-content").hidden&&attendance.handleBack())return;
    if(!el("leadership-report-content").hidden&&leadershipReports.handleBack())return;
    showLeadershipSection("home");
  });
  function addNav(id,title,destination="navigation",iconName="list",tool=null,mode=null){
    allowedPanels.add(id);
    const b=document.createElement("button");b.type="button";b.dataset.panel=id;
    if(tool)b.dataset.tool=Array.isArray(tool)?tool[0]:tool;
    if(destination==="navigation")b.dataset.navKey=tool?tool[0]:id;
    const caption=document.createElement("span");caption.textContent=title;
    b.append(icon(iconName),caption);
    b.addEventListener("click",()=>openPanel(id,tool,mode));
    el(destination).append(b);
  }
  // Mobile has five bottom tabs. Reuse approved routes for tools that would
  // otherwise depend on a customized dashboard shortcut. Never grant a panel
  // here: the approved membership/role navigation must already allow it.
  function addMobileAccountTools(){
    if(document.documentElement.dataset.mobilePreview!=="true")return;
    if(allowedPanels.has("resource-center-panel"))addNav("resource-center-panel","Troop Desk","account-navigation","book",null,"troop");
    if(allowedPanels.has("welcome-panel"))addNav("welcome-panel","New Scouts & Parents","account-navigation","people",null,"troop");
    if(allowedPanels.has("my-scouts-panel"))addNav("my-scouts-panel",personalDashboardLabel(),"account-navigation","people",null,"troop");
  }
  function patrolNavLabel(p){
  if(!p)return "Patrol";
  const name=p.name.trim();
  return (/\bpatrol$/i.test(name)?name:name+" Patrol")+(p.active?"":" (Archived)");
}
  function patrolSidebarLabel(p){
    if(!p)return "Patrol";
    const name=p.name.trim().replace(/\s+patrol$/i,"").trim()||"Patrol";
    return name+(p.active?"":" (Archived)");
  }
  // Do not cache the roster or its management access flag. Share concurrent
  // live reads, and retain only an aggregate count for currently allowed patrols.
  async function readPatrolRoster(unit,id){
    const loader=async()=>{let r=await client.rpc("get_toolbox_patrol_roster_positions",{p_unit_id:unit,p_patrol_id:id});
      if(r.error?.code==="PGRST202")r=await client.rpc("get_toolbox_patrol_roster",{p_unit_id:unit,p_patrol_id:id});
      return r;};
    const cache=dashboardCache();return cache?cache.share("patrol:live:"+id,loader):loader();
  }
  let patrolCountSeq=0,patrolAccessSignature=null,patrolRenderedAt=0;
  function setPatrolNavigation(rows,failed=false){
    patrolAccessSignature=null;
    const countCall=++patrolCountSeq,unit=mealUnit,ticket=generation;
    // The RPC is the authority; never derive access from visible roster rows.
    const model=window.BasecampPatrolNavigation.model(rows,patrolNavRoles,patrolNavMemberType,ownPatrolId);
    const changed=JSON.stringify(patrolNavRows.map(p=>p.id))!==JSON.stringify(model.patrols.map(p=>p.id));
    patrolNavRows=model.patrols;
    if(changed)void administrationLayout.refreshMembers();
    const group=el("navigation").querySelector('[data-nav-key="menus"]');
    if(!group)return;
    group.replaceChildren();group.hidden=!patrolNavRows.length&&!failed&&!model.staff;
    let list=group;
    if(!failed&&model.grouped){
      const key=window.BasecampPatrolNavigation.preferenceKey(unit,currentUser);
      let expanded=window.BasecampPatrolNavigation.readPreference(window.localStorage,key,model.defaultOpen);
      const toggle=document.createElement("button");toggle.type="button";toggle.className="patrol-nav-toggle";toggle.dataset.patrolToggle="true";
      const caption=document.createElement("span");caption.textContent=model.title+" ("+model.count+")";
      const arrow=document.createElement("span");arrow.className="patrol-nav-chevron";arrow.setAttribute("aria-hidden","true");arrow.textContent="▾";
      list=document.createElement("div");list.className="patrol-nav-items";list.id="patrol-nav-items";
      toggle.append(icon("people"),caption,arrow);toggle.setAttribute("aria-controls",list.id);
      const sync=()=>{list.hidden=!expanded;toggle.setAttribute("aria-expanded",String(expanded));};sync();
      toggle.addEventListener("click",()=>{expanded=!expanded;sync();window.BasecampPatrolNavigation.savePreference(window.localStorage,key,expanded);});
      group.append(toggle,list);
      if(model.staff){
        const overview=document.createElement("button");overview.type="button";overview.dataset.panel="all-patrols-panel";
        overview.append(icon("people"),document.createTextNode("View All Patrols"));
        overview.addEventListener("click",()=>openPanel("all-patrols-panel",null,"troop"));list.append(overview);
      }
    }
    if(failed){
      const retry=document.createElement("button");retry.type="button";retry.append(icon("people"),document.createTextNode("Reload patrols"));retry.addEventListener("click",()=>void loadPatrolNavigation(generation));group.append(retry);
    }else for(const p of patrolNavRows){
      const b=document.createElement("button");b.type="button";b.dataset.panel="patrol-center-panel";b.dataset.patrolId=p.id;
      const itemLabel=()=>patrolNavMemberType==="youth"&&(model.own?.id===p.id||patrolNavRows.length===1)?"My Patrol: "+patrolNavLabel(p):model.staff?patrolSidebarLabel(p):patrolNavLabel(p);
      const caption=document.createElement("span");caption.textContent=itemLabel();b.append(icon("people"),caption);
      // The authorized roster RPC counts active youth, even for read-only leaders.
      void (async()=>{try{
        const current=()=>countCall===patrolCountSeq&&ticket===generation&&unit===mealUnit&&b.isConnected&&patrolNavRows.some(row=>row.id===p.id);
        const loader=async()=>{const r=await readPatrolRoster(unit,p.id);
          if(r.error||r.data?.patrol_id!==p.id||!Array.isArray(r.data.members))throw Error("Count unavailable");return r.data.members.length;};
        const cache=dashboardCache(),result=cache?await cache.read("patrol:count:"+p.id,loader):{value:await loader()};
        if(current())caption.textContent=itemLabel()+" ("+result.value+")";
        if(result.refresh){try{const count=await result.refresh;if(current())caption.textContent=itemLabel()+" ("+count+")";}catch{if(current())caption.textContent=itemLabel();}}
      }catch{/* Do not display a misleading zero when a count is unavailable. */}})();
      if(activePatrolId===p.id)b.setAttribute("aria-current","page");
      b.addEventListener("click",()=>openPanel("patrol-center-panel",null,"troop",p.id));
      if(model.own?.id===p.id&&list!==group)group.insertBefore(b,group.firstChild);else list.append(b);
    }
    if(activePatrolId&&!patrolNavRows.some(p=>p.id===activePatrolId)){
      if(!el("packing-panel").hidden)openPanel("packing-panel","chuck-box","troop");
      else if(["patrol-center-panel","meal-planning-panel","patrol-roster-panel"].some(id=>!el(id).hidden))openPanel("dashboard-panel",null,"troop");
    }
    if(activePatrolId)el("patrol-navigation-title").textContent=patrolNavLabel(patrolNavRows.find(p=>p.id===activePatrolId));
    applyAppearanceOrder();
    quickAccess.setPatrols(patrolNavRows.map(p=>({id:p.id,label:patrolNavLabel(p)})));
    if(!el("all-patrols-panel").hidden&&model.staff)void renderAllPatrols();
    if(window.BasecampPatrolPatches)refreshPatrolAreaPatch();
  }
  async function loadPatrolNavigation(ticket){
    const unit=mealUnit,seq=++patrolNavLoad;
    if(!unit||ticket!==generation)return;
    try{
      const [{data,error},rolesResult,assignment]=await Promise.all([
        client.rpc("get_toolbox_meal_access",{p_unit_id:unit}),
        client.from("user_roles").select("role_code").eq("profile_id",currentUser).eq("unit_id",unit),
        ownScoutId?client.from("patrol_members").select("patrol_id").eq("unit_id",unit).eq("member_id",ownScoutId).maybeSingle():Promise.resolve({data:null})
      ]);
      if(seq!==patrolNavLoad||ticket!==generation||unit!==mealUnit)return;
      if(error||rolesResult.error)throw error||rolesResult.error;
      if(patrolAccessSignature!==null&&temporaryAccessFailure(assignment.error))return;
      if(!Array.isArray(data?.patrols))throw Error("Patrol access unavailable");
      patrolNavRoles=(rolesResult.data||[]).map(r=>r.role_code);
      ownPatrolId=assignment.error?null:assignment.data?.patrol_id||null;
      if(patrolNavMemberType==="adult"&&patrolNavRoles.some(r=>r==="admin"||r==="leader"))allowedPanels.add("all-patrols-panel");
      else {allowedPanels.delete("all-patrols-panel");if(!el("all-patrols-panel").hidden)openPanel("dashboard-panel",null,"troop");}
      const signature=JSON.stringify([data.patrols,patrolNavRoles,ownPatrolId]);
      // Live access is still checked on resume, but unchanged navigation
      // need not be rebuilt while its count cache is fresh.
      if(signature!==patrolAccessSignature||Date.now()-patrolRenderedAt>=300000){
        setPatrolNavigation(data.patrols);patrolAccessSignature=signature;patrolRenderedAt=Date.now();
      }
    }catch(error){if(seq===patrolNavLoad&&ticket===generation&&unit===mealUnit){
      if(patrolAccessSignature!==null&&temporaryAccessFailure(error))return;
      patrolNavRoles=[];allowedPanels.delete("all-patrols-panel");if(!el("all-patrols-panel").hidden)openPanel("dashboard-panel",null,"troop");setPatrolNavigation([],true);}}
  }
  let resumeAccessCheck=null;
  function resumeNavigationAccess(){
    if(document.hidden||rendering||!currentUser||resumeAccessCheck?.ticket===generation)return;
    const ticket=generation,check={ticket};
    resumeAccessCheck=check;
    void Promise.allSettled([mealUnit&&loadPatrolNavigation(ticket),leadershipUnit&&refreshLeadershipSectionAccess(leadershipUnit,ticket)]).finally(()=>{if(resumeAccessCheck===check)resumeAccessCheck=null;});
  }
  document.addEventListener("visibilitychange",resumeNavigationAccess);
  window.addEventListener("online",resumeNavigationAccess);
  window.addEventListener("pageshow",event=>{if(event.persisted)resumeNavigationAccess();});
  window.setInterval(()=>{if(!document.hidden&&mealUnit)void loadPatrolNavigation(generation);},60000);
  function patrolPatchTargets(){
    return [["patrol-center-panel","patrol-center-panel"],["patrol-roster-panel","patrol-roster-patch-header"],["meal-planning-panel","meal-patch-header"],["packing-panel","packing-patch-header"]];
  }
  function clearPatrolAreaPatches(){
    for(const [,headerId] of patrolPatchTargets()){
      const target=el(headerId);if(target){window.BasecampPatrolPatches?.clear(target);delete target.dataset.patchPatrol;}
    }
  }
  function refreshPatrolAreaPatch(){
    const patches=window.BasecampPatrolPatches;
    if(!patches)return;
    const unit=mealUnit,ticket=generation,patrolId=activePatrolId;
    const authorized=!!unit&&!!patrolId&&patrolNavRows.some(p=>p.id===patrolId);
    for(const [panelId,headerId] of patrolPatchTargets()){
      const panel=el(panelId),target=el(headerId);
      if(!target)continue;
      if(!authorized||!panel||panel.hidden){patches.clear(target);delete target.dataset.patchPatrol;continue;}
      void patches.paintCenter(client,unit,patrolId,target,()=>ticket===generation&&unit===mealUnit&&patrolId===activePatrolId&&!panel.hidden&&patrolNavRows.some(p=>p.id===patrolId));
    }
  }
  let allPatrolsRenderSeq=0;
  async function renderAllPatrols(){
    const unit=mealUnit,ticket=generation,countCall=patrolCountSeq,renderCall=++allPatrolsRenderSeq,rows=patrolNavRows.filter(p=>p.active),grid=el("all-patrols-grid");
    const valid=()=>unit===mealUnit&&ticket===generation&&countCall===patrolCountSeq&&renderCall===allPatrolsRenderSeq&&!el("all-patrols-panel").hidden;
    grid.replaceChildren();el("all-patrols-summary").textContent=rows.length+" active patrols · Loading scout counts…";
    let total=0,complete=true;
    await Promise.all(rows.map(async p=>{
      let result;
      try{
        result=await readPatrolRoster(unit,p.id);
      }catch{result={error:true};}
      return {p,result};
    })).then(results=>{
      if(!valid())return;
      for(const {p,result} of results){
        const members=!result.error&&result.data?.patrol_id===p.id&&Array.isArray(result.data.members)?result.data.members:null;
        if(members)total+=members.length;else complete=false;
        const card=document.createElement("button");card.type="button";card.className="resource-center-card all-patrol-card";card.dataset.patrolPatchId=p.id;
        const emblem=document.createElement("span");emblem.className="all-patrol-emblem";emblem.setAttribute("aria-hidden","true");emblem.textContent="⚑";card.append(emblem);
        const title=document.createElement("strong");title.textContent=patrolNavLabel(p);card.append(title);
        const add=value=>{const line=document.createElement("span");line.textContent=value;card.append(line);};
        add(members?members.length+" active scouts":"Scout count unavailable");
        for(const [code,label] of [["patrol-leader","Patrol Leader"],["assistant-patrol-leader","Assistant Patrol Leader"]])add(label+": "+(members?(members.find(m=>m.position===code)?.display_name||"Not assigned"):"Unavailable"));
        add("Adult leaders: Unavailable");
        card.addEventListener("click",()=>openPanel("patrol-center-panel",null,"troop",p.id));grid.append(card);
      }
      el("all-patrols-summary").textContent=rows.length+" active patrols · "+(complete?total+" active scouts":"Scout total unavailable");
      void window.BasecampPatrolPatches?.paintOverview(client,unit,grid,valid);
    });
  }
  for(const card of el("patrol-center-panel").querySelectorAll("[data-patrol-target]"))card.addEventListener("click",()=>{if(!el("patrol-center-panel").hidden&&activePatrolId)el(card.dataset.patrolTarget).click();});
  for(const back of document.querySelectorAll(".patrol-center-back"))back.addEventListener("click",()=>{if(activePatrolId)openPanel("patrol-center-panel",null,"troop",activePatrolId);});
  el("patrol-menu-planning").addEventListener("click",()=>{
    if(activePatrolId)openPanel("meal-planning-panel",null,"troop",activePatrolId);
  });
  el("patrol-roster-nav").addEventListener("click",()=>{
    if(activePatrolId)openPanel("patrol-roster-panel",null,"troop",activePatrolId);
  });
  el("patrol-chuck-box-nav").addEventListener("click",()=>{});
  // Patrol Roster: independently authorized server response, no contact data.
  function resetRosterView(){
    rosterViewSeq++;rosterViewRecord=null;rosterViewBusy=false;
    for(const id of ["roster-view-members","roster-view-name","roster-view-count","roster-view-pl","roster-view-apl"])el(id).replaceChildren();
    el("roster-view-form").hidden=true;el("roster-view-save").disabled=true;el("roster-view-refresh").disabled=false;
    message("roster-view-status","");
  }
  function rosterPositionId(code){
    return rosterViewRecord?.members.find(m=>m.position===code)?.member_id||"";
  }
  function rosterViewDirty(){
    return !!rosterViewRecord?.can_manage&&(el("roster-view-pl").value!==rosterPositionId("patrol-leader")||el("roster-view-apl").value!==rosterPositionId("assistant-patrol-leader"));
  }
  function canLeaveRosterView(id,patrolId=null){
    if(el("patrol-roster-panel").hidden||(id==="patrol-roster-panel"&&patrolId===activePatrolId))return true;
    if(rosterViewBusy){message("roster-view-status","Wait for the roster update to finish.");return false}
    return !rosterViewDirty()||window.confirm("Discard unsaved patrol leadership changes?");
  }
  function syncRosterControls(){
    const manage=!!adminUnit&&rosterViewRecord?.can_manage===true;
    el("roster-view-form").hidden=!manage;
    for(const id of ["roster-view-pl","roster-view-apl"])el(id).disabled=!manage||rosterViewBusy;
    el("roster-view-save").disabled=!manage||rosterViewBusy||!rosterViewDirty();
    el("roster-view-refresh").disabled=rosterViewBusy;
  }
  function renderRosterView(data){
    rosterViewRecord=data;
    el("roster-view-name").textContent=patrolNavLabel({name:data.name,active:data.active});
    el("roster-view-count").textContent=data.members.length+" Scout"+(data.members.length===1?"":"s");
    const box=el("roster-view-members");box.replaceChildren();
    if(!data.members.length){const p=document.createElement("p");p.className="small";p.textContent="No active Scouts assigned to this patrol.";box.append(p);}
    else{
      const table=document.createElement("table");table.className="roster-view-table";
      const head=table.createTHead().insertRow();
      for(const label of ["Scout","Patrol Position","Troop Position"]){const th=document.createElement("th");th.scope="col";th.textContent=label;head.append(th);}
      const body=table.createTBody();
      for(const m of data.members){
        const row=body.insertRow();row.insertCell().textContent=m.display_name;
        row.insertCell().textContent=m.position==="patrol-leader"?"Patrol Leader":m.position==="assistant-patrol-leader"?"Assistant Patrol Leader":"Patrol Member";
        row.insertCell().textContent=Array.isArray(m.troop_positions)||Object.hasOwn(m,"troop_position")?(troopPositionCodes(m).map(code=>responsibilityPositions.get(code)).join(", ")||"Troop Member"):"Unavailable";
      }
      box.append(table);
    }
    for(const [id,code] of [["roster-view-pl","patrol-leader"],["roster-view-apl","assistant-patrol-leader"]]){
      const select=el(id);select.replaceChildren(new Option("Unassigned",""));
      if(data.can_manage)for(const m of data.members)select.append(new Option(m.display_name,m.member_id));
      select.value=rosterPositionId(code);
    }
    syncRosterControls();
  }
  async function loadRosterView(patrolId){
    const unit=mealUnit,ticket=generation;resetRosterView();const seq=rosterViewSeq;
    const valid=()=>ticket===generation&&unit===mealUnit&&seq===rosterViewSeq&&patrolId===activePatrolId&&!el("patrol-roster-panel").hidden;
    if(!unit||!patrolNavRows.some(p=>p.id===patrolId))return;
    el("roster-view-name").textContent=patrolNavLabel(patrolNavRows.find(p=>p.id===patrolId));
    message("roster-view-status","Loading patrol roster…");
    try{
      let {data,error}=await client.rpc("get_toolbox_patrol_roster_positions",{p_unit_id:unit,p_patrol_id:patrolId});
      if(!valid())return;
      let legacy=false;
      if(error?.code==="PGRST202"){
        legacy=true;({data,error}=await client.rpc("get_toolbox_patrol_roster",{p_unit_id:unit,p_patrol_id:patrolId}));
      }
      if(!valid())return;
      if(error||data?.patrol_id!==patrolId||!Array.isArray(data?.members))throw Error("Roster unavailable");
      // The older authorized roster returns member UIDs only to managing admins.
      // Reuse the already deployed responsibility RPC for those exact UIDs.
      // Never associate by display name or reveal IDs to other roles.
      if(legacy&&data.can_manage===true&&adminUnit===unit){
        const members=data.members.map(m=>({...m}));
        for(let start=0;start<members.length;start+=6){
          if(!valid())return;
          await Promise.all(members.slice(start,start+6).map(async m=>{
            if(typeof m.member_id!=="string"||!m.member_id)return;
            const position=await readResponsibility(unit,m.member_id);
            if(position&&Object.hasOwn(position,"troop_position")){m.troop_position=position.troop_position;m.troop_positions=troopPositionCodes(position);}
          }));
        }
        if(!valid())return;
        data={...data,members};
      }
      const incomplete=data.members.some(m=>!Object.hasOwn(m,"troop_position"));
      renderRosterView(data);
      message("roster-view-status",incomplete?(legacy?"Some troop positions could not be loaded. The roster update (migration 055) is still required for complete access.":"Some troop positions could not be loaded. Refresh to retry."):"");
    }catch{if(valid())message("roster-view-status","Patrol roster is unavailable. Confirm migration 027 is installed or check your patrol access.",true)}
  }
  el("roster-view-refresh").addEventListener("click",()=>{
    if(!activePatrolId||rosterViewBusy||rosterViewDirty()&&!window.confirm("Discard unsaved patrol leadership changes?"))return;
    void loadRosterView(activePatrolId);
  });
  for(const id of ["roster-view-pl","roster-view-apl"])el(id).addEventListener("change",syncRosterControls);
  el("roster-view-form").addEventListener("submit",async e=>{
    e.preventDefault();
    const unit=mealUnit,patrolId=activePatrolId,ticket=generation,seq=rosterViewSeq;
    if(!unit||adminUnit!==unit||!patrolId||rosterViewBusy||!rosterViewRecord?.can_manage||!rosterViewDirty())return;
    const pl=el("roster-view-pl").value||null,apl=el("roster-view-apl").value||null;
    if(pl&&pl===apl){message("roster-view-status","Choose different Scouts for Patrol Leader and Assistant Patrol Leader.",true);return}
    const valid=()=>ticket===generation&&unit===mealUnit&&seq===rosterViewSeq&&patrolId===activePatrolId&&!el("patrol-roster-panel").hidden;
    rosterViewBusy=true;syncRosterControls();message("roster-view-status","Saving patrol leadership…");
    try{
      const {error}=await client.rpc("save_toolbox_patrol_leadership",{p_unit_id:unit,p_patrol_id:patrolId,p_pl:pl,p_apl:apl,p_expected_pl:rosterPositionId("patrol-leader")||null,p_expected_apl:rosterPositionId("assistant-patrol-leader")||null});
      if(!valid())return;
      if(error)throw error;
      dashboardCache()?.invalidate("patrol:count:"+patrolId,"patrol:live:"+patrolId);rosterViewBusy=false;await loadRosterView(patrolId);
    }catch(e){if(valid())message("roster-view-status",e?.message==="Patrol leadership changed; refresh before saving"?"Leadership has changed. Refresh the roster before saving again.":"Unable to save leadership. Verify both Scouts are active members of this patrol.",true)}
    finally{if(valid()){rosterViewBusy=false;syncRosterControls()}}
  });
  function addPlanned(tool,destination){
    // Keep the original membership grant, but Packing Lists is now a built-in subpage.
    if(tool[0]==="packing"){allowedPanels.add("packing-panel");return;}
    if(tool[0]==="menus"&&destination==="navigation"){
      const group=document.createElement("div");group.className="patrol-nav-group";group.dataset.navKey="menus";group.hidden=true;
      allowedPanels.add("patrol-center-panel");allowedPanels.add("meal-planning-panel");allowedPanels.add("patrol-roster-panel");if(patrolNavMemberType==="adult"&&patrolNavRoles.some(r=>r==="admin"||r==="leader"))allowedPanels.add("all-patrols-panel");el(destination).append(group);return;
    }
    if(tool[0]==="new-scouts-parents"&&destination==="navigation"){allowedPanels.add("parent-handbook-panel");allowedPanels.add("orientation-panel");allowedPanels.add("first-campout-panel");}
    if(tool[0]==="resources"&&destination==="navigation"){allowedPanels.add("resource-center-panel");if(annualReleaseAvailable)allowedPanels.add("annual-calendar-panel");allowedPanels.add("eagles-panel");allowedPanels.add("resource-library-panel");allowedPanels.add("electronic-policy-panel");allowedPanels.add("eagle-resources-panel");allowedPanels.add("venmo-panel");}
    const panel=tool[0]==="pictures"?"photos-panel":tool[0]==="resources"?"resource-center-panel":tool[0]==="packing"?"packing-panel":tool[0]==="trip-planner"?"trip-planner-panel":tool[0]==="eagles"?"eagles-panel":tool[0]==="leadership-reports"?"leadership-reports-panel":(tool[0]==="advancement"||tool[0]==="my-advancement")?"advancement-panel":tool[0]==="menus"?"meal-planning-panel":tool[0]==="new-scouts-parents"?"welcome-panel":"planned-panel";
    addNav(panel,tool[1],destination,tool[3],tool);
    if(destination==="navigation"){
      const b=document.createElement("button");b.type="button";b.className="module tool-card";
      const title=document.createElement("strong");title.textContent=tool[1];
      const desc=document.createElement("span");desc.textContent=tool[2];
      const badge=document.createElement("span");badge.className="badge";badge.textContent=panel==="planned-panel"?"Planned":"Available";
      b.append(icon(tool[3]),title,desc,badge);
      b.addEventListener("click",()=>openPanel(panel,tool));el("dashboard-tools").append(b);
    }
  }

  // Unit-wide order only; never creates or grants access to navigation items.
  function resetAppearance(){appearanceLoadSerial++;appearanceUnit=null;branding.resetLocation();appearanceReady=false;appearanceLoading=false;appearanceSaved=appearanceDefaults.slice();}
  function applyAppearanceOrder(){
    const nav=el("navigation");
    const buttons=new Map(Array.from(nav.children).filter(b=>!b.dataset.administrationBranch).map(b=>[b.dataset.navKey,b]));
    const order=normalizeNavigationOrder(appearanceSaved,Array.from(buttons.keys()));
    for(const key of order)nav.append(buttons.get(key));
    const pinned=buttons.get("dashboard-panel");if(pinned)nav.prepend(pinned);
    const preview=buttons.get("posts-chats-panel");if(preview)nav.append(preview);
    administrationLayout.repositionBranches();
  }
  async function loadAppearance(ticket){
    const unit=appearanceUnit;
    if(!unit||ticket!==generation||appearanceLoading)return;
    const request=++appearanceLoadSerial;
    const valid=()=>ticket===generation&&unit===appearanceUnit&&request===appearanceLoadSerial;
    appearanceLoading=true;
    try{
      const {data,error}=await client.from("toolbox_navigation_order").select("item_order").eq("unit_id",unit).maybeSingle();
      if(!valid())return;
      if(error)throw error;
      appearanceSaved=normalizeNavigationOrder(data?.item_order,[...appearanceDefaults,...(data?.item_order||[]).filter(key=>/^administration-[a-f0-9-]{36}$/.test(key))]);
      appearanceReady=true;applyAppearanceOrder();
    }catch{ /* Keep the standard order if the unit-order read fails. */ }
    finally{if(valid())appearanceLoading=false;}
  }

  const publicAlbums=window.TROOP_PUBLIC_ALBUMS;
  let albums=[];
  let photosUnit=null, photosCanAdd=false, photosBackend=false, photosManageReady=false, photosMultiCategories=false, photosLoad=0;
  const photoUpload=window.createBasecampPhotoUpload({client,el,getUnit:()=>photosUnit,getGeneration:()=>generation,canManage:photoAdminMode});
  let photosLimit=24;
  let photosView="grid";
  const photoFields=["photos-search","photos-year","photos-category","photos-sort"];
  const defaultAlbumCategories=["Camping","Courts of Honor","Community Service","Summer Camp","Camporees","High Adventure","Special Events","Troop Meetings","Eagle Projects","Fundraising","Crossovers","Hiking & Backpacking","Water Activities","Winter Activities","Training & Skills"].sort();
  let albumCategories=defaultAlbumCategories.slice(),categoryCatalog=[],categoryCatalogReady=false;
  const approvedAlbumURL=/^https:\/\/(?:photos\.app\.goo\.gl\/[A-Za-z0-9_-]+|goo\.gl\/photos\/[A-Za-z0-9_-]+|photos\.google\.com\/share\/[A-Za-z0-9_-]+(?:\?key=[A-Za-z0-9_-]+)?)$/;
  const approvedCoverURL=/^https:\/\/lh[3-6]\.googleusercontent\.com\/[^\s]+$/;
  // Google Photos sharing titles often append a localized date range after a middle dot.
  // Preserve month-level precision; use the first month of an explicit range.
  function inferAlbumMonth(value){
    const text=String(value||"").replace(/\u00a0|\u202f/g," ");
    const suffix=text.includes("·")?text.slice(text.lastIndexOf("·")+1):text;
    const names="Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
    const months={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
    const number=m=>months[m.slice(0,3).toLowerCase()];
    const format=(y,m)=>y>=2000&&y<=2099?String(y)+"-"+String(m).padStart(2,"0"):"";
    const read=s=>{
      const ranges=new RegExp("\\b("+names+")\\.?\\s+(\\d{1,2})(?!\\d)(?:\\s*,?\\s*(20\\d{2}))?(?:\\s*[-–—−]\\s*(?:("+names+")\\.?\\s+)?(\\d{1,2})(?!\\d)(?:\\s*,?\\s*(20\\d{2}))?)?","gi");
      const dates=[...s.matchAll(ranges)];
      for(let i=dates.length-1;i>=0;i--){
        const d=dates[i],start=number(d[1]),end=d[4]?number(d[4]):start;
        if(Number(d[2])<1||Number(d[2])>31||(d[5]&&(Number(d[5])<1||Number(d[5])>31)))continue;
        if(d[3])return format(Number(d[3]),start);
        if(d[6])return format(Number(d[6])-(start>end?1:0),start);
      }
      const simple=[...s.matchAll(new RegExp("\\b("+names+")[,.]?\\s+(20\\d{2})\\b","gi"))].pop();
      if(simple)return format(Number(simple[2]),number(simple[1]));
      return "";
    };
    return read(suffix)||(suffix!==text?read(text):"");
  }
  function detectedAlbumMonth(data){
    return inferAlbumMonth(data.title)||(typeof data.event_month==="string"&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(data.event_month)?data.event_month:"");
  }
  function effectiveAlbumMonth(override,detected){return override||detected||null;}
  function refreshPhotoOptions(){
    const yr=el("photos-year"),cat=el("photos-category"),oldYear=yr.value,oldCat=cat.value;
    yr.replaceChildren(new Option("All years",""));
    for(const year of [...new Set(albums.map(a=>a.date.slice(0,4)).filter(Boolean))].sort().reverse())yr.append(new Option(year,year));
    cat.replaceChildren(new Option("All events",""));
    for(const category of albumCategories)cat.append(new Option(category,category));
    yr.value=[...yr.options].some(o=>o.value===oldYear)?oldYear:"";
    cat.value=[...cat.options].some(o=>o.value===oldCat)?oldCat:"";
  }
  refreshPhotoOptions();
  const coverForCategory=c=>({"Camping":"camp","Courts of Honor":"honor","Community Service":"service","Summer Camp":"camp","Camporees":"camporee","High Adventure":"camp","Troop Meetings":"trail","Eagle Projects":"service","Hiking & Backpacking":"trail","Water Activities":"paddle","Winter Activities":"trail","Training & Skills":"trail"}[c]||"honor");
  function photoAdminMode(){
    return !el("admin-navigation").hidden&&!!adminUnit&&photosCanAdd;
  }
  function syncPhotoHeaderActions(){
    const visible=photoAdminMode();
    el("photos-add").hidden=!visible;
    el("photos-add").disabled=!visible||!photosBackend;
    el("photos-categories").hidden=!(visible&&categoryCatalogReady);
    photoUpload.paint();
  }
  async function loadPhotoRecords(ticket){
    const unit=photosUnit, call=++photosLoad;
    const valid=()=>ticket===generation&&call===photosLoad&&unit===photosUnit&&!el("photos-panel").hidden;
    if(!unit||!valid())return;
    photosBackend=false;photosManageReady=false;photosMultiCategories=false;categoryCatalogReady=false;syncPhotoHeaderActions();
    try{
      // After migration, the database is authoritative, including removals.
      const columns="id,album_url,title,event_month,category,cover_url,created_at";
      let rows=[],legacy=false,multi=true,total=null;
      const page=(fields,offset)=>client.from("toolbox_albums").select(fields,{count:"exact"}).eq("unit_id",unit).order("id").range(offset,offset+249);
      for(let offset=0; ; offset+=250){
        let result=await page(columns+(legacy?"":",updated_at"+(multi?",categories":"")),offset);
        if(!valid())return;
        if(offset===0&&result.error?.code==="42703"){
          multi=false;
          result=await page(columns+",updated_at",0);
          if(!valid())return;
          if(result.error?.code==="42703"){
            legacy=true;
            result=await page(columns,0);
            if(!valid())return;
          }
        }
        if(result.error||!Array.isArray(result.data)||result.count===null)throw Error("Album records unavailable");
        if(total===null)total=result.count;
        if(result.count!==total)throw Error("Album records changed during load");
        rows.push(...result.data);
        if(rows.length>=total)break;
        if(result.data.length!==250||offset>=20000)throw Error("Album records incomplete");
      }
      if(rows.length!==total||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("Album records incomplete");
      const catalog=await client.from("toolbox_album_categories").select("id,name",{count:"exact"}).eq("unit_id",unit).order("name").limit(100);
      if(!valid())return;
      const missingCatalog=catalog.error&&["42P01","PGRST205"].includes(catalog.error.code);
      if(catalog.error&&!missingCatalog)throw Error("Category catalog unavailable");
      if(!missingCatalog&&(!Array.isArray(catalog.data)||catalog.count!==catalog.data.length||!catalog.data.length))throw Error("Category catalog incomplete");
      categoryCatalog=missingCatalog?[]:catalog.data;
      albumCategories=missingCatalog?defaultAlbumCategories.slice():categoryCatalog.map(c=>c.name).sort((a,b)=>a.localeCompare(b));
      if(new Set(albumCategories).size!==albumCategories.length)throw Error("Duplicate categories");
      categoryCatalogReady=!missingCatalog&&multi&&!legacy;
      const additional=rows.map(r=>({id:r.id,title:r.title,url:r.album_url,date:r.event_month||inferAlbumMonth(r.title),storedDate:r.event_month||"",added:r.created_at,updated:r.updated_at,category:r.category,categories:multi?r.categories:[r.category],cover:coverForCategory(r.category),cover_url:r.cover_url}));
      if(additional.some(a=>!approvedAlbumURL.test(a.url)||!albumCategories.includes(a.category)||!Array.isArray(a.categories)||!a.categories.length||a.categories.some(c=>!albumCategories.includes(c))||new Set(a.categories).size!==a.categories.length||a.categories[0]!==a.category))throw Error("Unexpected album record");
      const seen=new Set(publicAlbums.map(a=>a.url));
      albums=legacy?publicAlbums.concat(additional.filter(a=>!seen.has(a.url))):additional;
      photosBackend=true;photosManageReady=!legacy;photosMultiCategories=multi&&!legacy;
      syncPhotoHeaderActions();
      message("photos-message",photosCanAdd?(legacy?"Apply album management migration 016E to enable editing and removal.":!multi?"Apply migration 016H to assign multiple categories to albums.":!categoryCatalogReady?"Apply migration 016K to manage the category list.":""):"");
      refreshPhotoOptions();renderPhotos();
    }catch{
      if(valid()){
        photosBackend=false;photosManageReady=false;photosMultiCategories=false;categoryCatalogReady=false;categoryCatalog=[];albumCategories=defaultAlbumCategories.slice();syncPhotoHeaderActions();albums=[];refreshPhotoOptions();renderPhotos();
        message("photos-message","Album directory could not be loaded. Open Pictures & Albums again to retry.",true);
      }
    }
  }
  function photoDate(date){if(!date)return "Date not specified";return date.length===4?date:new Date(date+"-01T12:00:00").toLocaleDateString(undefined,{year:"numeric",month:"long"});}
  function resetPhotos(){
    photoUpload.reset();
    photosLoad++;photosUnit=null;photosCanAdd=false;photosBackend=false;photosManageReady=false;photosMultiCategories=false;categoryCatalogReady=false;categoryCatalog=[];albumCategories=defaultAlbumCategories.slice();syncPhotoHeaderActions();albums=[];refreshPhotoOptions();message("photos-message","");
    for(const id of photoFields)el(id).value=id==="photos-sort"?"newest":"";
    photosView="grid";photosLimit=24;el("photos-more").hidden=true;
    el("photos-grid-view").setAttribute("aria-pressed","true");el("photos-list-view").setAttribute("aria-pressed","false");
    el("photos-gallery").replaceChildren();el("photos-count").textContent="";
    if(el("photos-dialog").open)el("photos-dialog").close();
    el("photos-dialog-title").textContent="";el("photos-dialog-body").replaceChildren();
  }
  // Five verified public Google Photos sharing-preview image URLs.
  // These may not exactly match the selected cover and may expire.
  const coverTrial=new Map([["https://photos.app.goo.gl/cEyRZc5f5z4Acy1a7","https://lh3.googleusercontent.com/pw/AP1GczPEVivmJVq7_CWvEIi9fPPlqlxE367r-O-Myuxbbv9q4pTfaKD31UcKvjwzbaJTQhMvSNyoA6cVDLTYYrZP0I07fhD4E0rokbldRkx7PzPwyJfEuDej=w450-h315-p-k"],["https://photos.app.goo.gl/mpA3yjmxh4XA8nXbA","https://lh3.googleusercontent.com/pw/AP1GczOYIS5AWtsgWIIywwPZdPhTc7toIQuT-ErWEjuN79QzkPRwgatIysPEzmsgAdbmL_ZMYGFC6PW9r5Bwe5FwQAl0jErNbA8ORv1w6qcFf_fTRBMuthPm=w600-h315-p-k"],["https://photos.app.goo.gl/RKAgtjwdaWAhr9o17","https://lh3.googleusercontent.com/pw/AP1GczOB-03S_pyEGHbi5mQ0Wo6gj07YIcFJTjuyzMlR6Z5yHWHfphh4u28tmFXam9-aJ0Frsej5IXc42Oxj89RlLxQmqbNBa_mFWPf6bYGLrEEJah2f8W14=w600-h315-p-k"],["https://photos.app.goo.gl/UC21dogZdXi8yU1o7","https://lh3.googleusercontent.com/pw/AP1GczOB9I8zHQlj_UvERjOHCPE36DulLMYEay9HIreSnvvgfVjaPF3mYYB7B4grxDC9A-dMR4vF1K4MILMlmXFuDILpDLWAFoWmSdKs6NSBvKuBfHHO-BDS=w600-h315-p-k"],["https://photos.app.goo.gl/vnfQbJzzJ7d5btoV8","https://lh3.googleusercontent.com/pw/AP1GczOVV9z_670rKbs1WJbtKT9Awfg6QecJhiDWP3lo6qa8LxsePdNwiSTvlUVp7q3aa6urdR1jYCA4HGCE7vfjtLGRFhvWtCIo41a2nMX5zCgGIrsl9udl=w600-h315-p-k"]]);
  function coverImage(album){
    const img=document.createElement("img");
    const fallback="./album-preview-"+album.cover+".svg";
    const candidate=album.cover_url||window.TROOP_ALBUM_COVERS?.[album.url]||coverTrial.get(album.url);
    const remote=typeof candidate==="string"&&approvedCoverURL.test(candidate)?candidate:null;
    img.alt="";img.loading="lazy";img.width=640;img.height=360;
    img.referrerPolicy="no-referrer";
    if(remote)img.addEventListener("error",()=>{img.src=fallback;},{once:true});
    img.src=remote||fallback;
    return img;
  }
  function categoriesForAlbum(album){return Array.isArray(album.categories)?album.categories:[album.category];}
  function selectAlbums(search,year,category,sort){
    const q=search.trim().toLowerCase();
    return albums.filter(a=>(!year||a.date.startsWith(year))&&(!category||categoriesForAlbum(a).includes(category))&&
      (!q||[a.title,...categoriesForAlbum(a),a.date].join(" ").toLowerCase().includes(q)))
      .sort((a,b)=>sort==="name"?a.title.localeCompare(b.title):sort==="oldest"?(a.date||"9999").localeCompare(b.date||"9999"):(b.date||"").localeCompare(a.date||""));
  }
  function renderPhotos(){
    if(!allowedPanels.has("photos-panel")||el("photos-panel").hidden)return;
    const rows=selectAlbums(...photoFields.map(id=>el(id).value));
    const gallery=el("photos-gallery");gallery.classList.toggle("is-list",photosView==="list");gallery.replaceChildren();
    el("photos-count").textContent="Showing "+Math.min(photosLimit,rows.length)+" of "+rows.length+" matching albums ("+albums.length+" total)";
    el("photos-more").hidden=rows.length<=photosLimit;
    for(const album of rows.slice(0,photosLimit)){
      const card=document.createElement("a");card.className="album-card";
      card.href=album.url;card.target="_blank";card.rel="noopener noreferrer";
      card.setAttribute("aria-label","Open "+album.title+" in Google Photos (new tab)");
      const cover=document.createElement("div");cover.className="album-cover";cover.append(coverImage(album));
      if(album.featured){const featured=document.createElement("span");featured.className="album-featured";featured.textContent="Featured";cover.append(featured);}
      const content=document.createElement("div");content.className="album-content";
      const cat=document.createElement("div");cat.className="album-category-tags";
      for(const value of categoriesForAlbum(album)){const tag=document.createElement("span");tag.className="album-category";tag.textContent=value;cat.append(tag);}
      const title=document.createElement("strong");title.className="album-title";title.textContent=album.title;
      const date=document.createElement("span");date.className="album-meta";date.textContent=photoDate(album.date);
      content.append(cat,title,date);card.append(cover,content);
      if(photosCanAdd&&photosBackend&&photosManageReady&&album.id&&album.updated){
        const shell=document.createElement("div");shell.className="album-admin-shell";
        const manage=document.createElement("button");manage.type="button";manage.className="album-manage secondary";manage.title="Edit album";manage.setAttribute("aria-label","Edit album: "+album.title);
        const ns="http://www.w3.org/2000/svg",pencil=document.createElementNS(ns,"svg"),stroke=document.createElementNS(ns,"path");
        pencil.setAttribute("viewBox","0 0 24 24");pencil.setAttribute("aria-hidden","true");pencil.setAttribute("focusable","false");
        stroke.setAttribute("d","m15 5 4 4M4 20l4.5-1 12-12a2.8 2.8 0 0 0-4-4l-12 12L4 20Z");stroke.setAttribute("fill","none");stroke.setAttribute("stroke","currentColor");stroke.setAttribute("stroke-width","1.7");stroke.setAttribute("stroke-linejoin","round");stroke.setAttribute("stroke-linecap","round");pencil.append(stroke);manage.append(pencil);
        manage.addEventListener("click",()=>openAlbumEditor(album));shell.append(card,manage);gallery.append(shell);
      }else gallery.append(card);
    }
    if(!rows.length){const p=document.createElement("p");p.className="album-empty";p.textContent="No albums match your filters.";gallery.append(p);}
  }
  for(const id of photoFields)el(id).addEventListener(id==="photos-search"?"input":"change",()=>{photosLimit=24;renderPhotos();});
  el("photos-more").addEventListener("click",()=>{photosLimit+=24;renderPhotos();});
  el("photos-reset").addEventListener("click",()=>{photosLimit=24;for(const id of photoFields)el(id).value=id==="photos-sort"?"newest":"";renderPhotos();});
  for(const view of ["grid","list"])el("photos-"+view+"-view").addEventListener("click",()=>{
    photosView=view;for(const v of ["grid","list"])el("photos-"+v+"-view").setAttribute("aria-pressed",String(v===view));renderPhotos();
  });
  el("photos-close").addEventListener("click",()=>el("photos-dialog").close());
  el("photos-add").addEventListener("click",()=>openAlbumEditor());
  el("photos-categories").addEventListener("click",openCategoryManager);
  function openCategoryManager(){
    if(!photoAdminMode()||!photosBackend||!categoryCatalogReady||!photosUnit||el("photos-panel").hidden)return;
    const unit=photosUnit,ticket=generation,dialog=el("photos-dialog"),body=el("photos-dialog-body");
    el("photos-dialog-title").textContent="Manage Categories";body.replaceChildren();
    const box=document.createElement("div");box.className="category-manager";body.append(box);
    const valid=()=>ticket===generation&&unit===photosUnit&&photoAdminMode()&&dialog.open&&body.contains(box);
    const status=document.createElement("p");status.className="status";status.setAttribute("role","status");status.setAttribute("aria-live","polite");
    const note=document.createElement("p");note.textContent="Renaming a category updates all assigned albums.";
    const controls=[];
    let busy=false;
    const setStatus=(text,error=false)=>{status.textContent=text;status.dataset.error=String(error);};
    const setBusy=value=>{busy=value;for(const c of controls)c.disabled=value;};
    const run=async(rpc,args,success)=>{
      if(busy||!valid())return;
      setBusy(true);setStatus("Saving…");
      try{
        const {error}=await client.rpc(rpc,args);
        if(error){if(valid())setStatus(error.code==="23505"?"A category with that name already exists.":error.message==="Category changed or unavailable; refresh and try again"?"Category changed. Close and reopen Manage Categories.":"Unable to save category. Check the name and administrator access.",true);return;}
        if(ticket!==generation||unit!==photosUnit)return;
        await loadPhotoRecords(ticket);
        if(!valid())return;
        if(!categoryCatalogReady){dialog.close();return;}
        openCategoryManager();
        const result=el("photos-dialog-body").querySelector("[role=status]");
        if(result)result.textContent=success;
      }catch{if(valid())setStatus("Unable to save category. Try again.",true);}
      finally{if(valid())setBusy(false);}
    };
    const create=document.createElement("form");create.className="category-create";
    const createLabel=document.createElement("label");createLabel.htmlFor="category-new-name";createLabel.textContent="New category";
    const addInput=document.createElement("input");addInput.type="text";addInput.id=createLabel.htmlFor;addInput.required=true;addInput.maxLength=60;addInput.placeholder="Category name";
    const add=document.createElement("button");add.type="submit";add.textContent="Add Category";
    const addLine=document.createElement("div");addLine.className="category-edit-line";addLine.append(addInput,add);create.append(createLabel,addLine);
    controls.push(addInput,add);
    create.addEventListener("submit",e=>{e.preventDefault();const name=addInput.value.trim();if(!name){setStatus("Enter a category name.",true);return;}void run("create_toolbox_album_category",{p_unit_id:unit,p_name:name},"Category added.");});
    const list=document.createElement("div");list.className="category-manager-list";
    const heading=document.createElement("h3");heading.textContent="Existing categories ("+categoryCatalog.length+")";
    for(const row of [...categoryCatalog].sort((a,b)=>a.name.localeCompare(b.name))){
      const form=document.createElement("form");form.className="category-edit-row";
      const label=document.createElement("label");label.htmlFor="category-name-"+row.id;
      const count=albums.filter(a=>categoriesForAlbum(a).includes(row.name)).length;
      label.textContent=count+" album"+(count===1?"":"s");
      const input=document.createElement("input");input.type="text";input.id=label.htmlFor;input.value=row.name;input.maxLength=60;input.required=true;input.setAttribute("aria-label","Rename "+row.name);
      const button=document.createElement("button");button.type="submit";button.className="secondary";button.textContent="Rename";
      const line=document.createElement("div");line.className="category-edit-line";line.append(input,label,button);form.append(line);list.append(form);controls.push(input,button);
      form.addEventListener("submit",e=>{e.preventDefault();const name=input.value.trim();if(!name){setStatus("Enter a category name.",true);return;}if(name===row.name){setStatus("No change to save.");return;}if(!window.confirm("Rename "+row.name+" to "+name+"? All "+count+" assigned album listings will be updated."))return;void run("rename_toolbox_album_category",{p_unit_id:unit,p_category_id:row.id,p_expected_name:row.name,p_name:name},"Category renamed.");});
    }
    box.append(note,create,status,heading,list);
    if(!dialog.open)dialog.showModal();
    addInput.focus();
  }
  function openAlbumEditor(existing=null){
    if(!photosCanAdd||!photosBackend||!photosUnit||el("photos-panel").hidden||!allowedPanels.has("photos-panel"))return;
    if(!existing&&!photoAdminMode())return;
    if(existing&&(!photosManageReady||!existing.id||!existing.updated))return;
    const unit=photosUnit,ticket=generation,multi=photosMultiCategories;
    const valid=()=>ticket===generation&&unit===photosUnit&&photosCanAdd&&(!!existing||photoAdminMode())&&el("photos-dialog").open&&body.contains(form);
    el("photos-dialog-title").textContent=existing?"Edit Album":"Add Album";
    const body=el("photos-dialog-body");body.replaceChildren();
    const note=document.createElement("p");note.textContent=existing?"Edit the album details or refresh its Google Photos information. Removing an album only removes its Basecamp listing.":"Paste a Google Photos shared album link. Look up its title, date and cover, then review the details before adding it.";
    const form=document.createElement("form");
    const field=(label,type,id,required=false)=>{
      const wrap=document.createElement("div");wrap.className="field";
      const lab=document.createElement("label");lab.htmlFor=id;lab.textContent=label;
      const input=document.createElement("input");input.id=id;input.type=type;input.required=required;
      wrap.append(lab,input);return {wrap,input};
    };
    const url=field("Google Photos shared album URL","url","new-album-url",true);url.input.maxLength=2048;url.input.placeholder="https://photos.app.goo.gl/…";
    const lookup=document.createElement("button");lookup.type="button";lookup.className="secondary";lookup.textContent="Look up album";
    const title=field("Album title","text","new-album-title",true);title.input.maxLength=240;
    const detectedDate=document.createElement("p");detectedDate.className="album-meta";detectedDate.textContent="Google Photos date: not looked up yet";
    const month=field("Override event month (optional)","month","new-album-month");
    const dateHelp=document.createElement("p");dateHelp.className="album-meta";dateHelp.textContent="Leave blank to use the detected album month. Enter a month only to override it.";month.wrap.append(dateHelp);
    const catWrap=document.createElement("fieldset");catWrap.className="album-category-field";
    const catLabel=document.createElement("legend");catLabel.textContent=multi?"Event categories":"Event category";
    const options=document.createElement("div");options.className="album-category-options";
    const selected=existing?categoriesForAlbum(existing):multi?[]:["Special Events"];
    const categoryInputs=albumCategories.map(c=>{
      const label=document.createElement("label");label.className="album-category-option";
      const input=document.createElement("input");input.type=multi?"checkbox":"radio";input.name="new-album-category";input.value=c;input.checked=selected.includes(c);
      const caption=document.createElement("span");caption.textContent=c;label.append(input,caption);options.append(label);return input;
    });
    const chosenCategories=()=>{
      const checked=categoryInputs.filter(input=>input.checked).map(input=>input.value);
      return [...selected.filter(c=>checked.includes(c)),...checked.filter(c=>!selected.includes(c))];
    };
    const categoryHelp=document.createElement("p");categoryHelp.className="album-meta";categoryHelp.textContent=multi?"Select all categories that apply (up to 15).":"Select one category until the multiple-category database update is installed.";
    catWrap.append(catLabel,categoryHelp,options);
    const cover=document.createElement("img");cover.className="new-album-cover";cover.alt="Google Photos preview cover";cover.referrerPolicy="no-referrer";cover.hidden=true;
    const status=document.createElement("p");status.className="status";status.setAttribute("role","status");
    const consent=document.createElement("label");consent.className="album-share-confirm";
    const check=document.createElement("input");check.type="checkbox";check.required=true;
    const caption=document.createElement("span");caption.textContent="This is a public shared album approved for troop viewing.";
    consent.append(check,caption);
    const save=document.createElement("button");save.type="submit";save.textContent=existing?"Save Changes":"Add Album";
    let coverURL="",lookedUpURL="",albumMonth="",busy=false;
    const remove=document.createElement("button");remove.type="button";remove.className="album-remove secondary";remove.textContent="Remove Album";
    const duplicate=link=>albums.some(a=>a.url===link&&(!existing||a.id!==existing.id));
    if(existing){
      url.input.value=existing.url;title.input.value=existing.title;
      coverURL=existing.cover_url||"";lookedUpURL=existing.url;albumMonth=inferAlbumMonth(existing.title)||existing.date||"";
      if(/^20\d{2}-(0[1-9]|1[0-2])$/.test(existing.storedDate))month.input.value=existing.storedDate;
      detectedDate.textContent=albumMonth?"Detected or existing date: "+photoDate(albumMonth):"Google Photos date: not available.";
      cover.hidden=!coverURL;if(coverURL&&approvedCoverURL.test(coverURL))cover.src=coverURL;check.checked=true;
    }
    const setStatus=(text,error=false)=>{status.textContent=text;status.dataset.error=String(error);};
    const setBusy=value=>{busy=value;for(const c of [url.input,title.input,month.input,...categoryInputs,check,lookup,save,remove])c.disabled=value;};
    const normalized=()=>url.input.value.trim();
    url.input.addEventListener("input",()=>{coverURL="";lookedUpURL="";albumMonth="";detectedDate.textContent="Google Photos date: not looked up yet";cover.hidden=true;cover.removeAttribute("src");title.input.value="";month.input.value="";check.checked=false;});
    cover.addEventListener("error",()=>{cover.hidden=true;coverURL="";});
    lookup.addEventListener("click",async()=>{
      if(busy||!valid())return;
      const link=normalized();
      if(!approvedAlbumURL.test(link)){setStatus("Paste a valid public Google Photos album share link.",true);return;}
      if(duplicate(link)){setStatus("This exact album link is already in the directory.",true);return;}
      setBusy(true);setStatus("Looking up album details…");
      try{
        const {data,error}=await client.functions.invoke("album-preview",{body:{unit_id:unit,album_url:link}});
        if(!valid())return;
        if(error||!data||typeof data.title!=="string")throw Error("Lookup unavailable");
        lookedUpURL=link;
        if(data.title)title.input.value=data.title.slice(0,240);
        albumMonth=detectedAlbumMonth(data);
        detectedDate.textContent=albumMonth?"Google Photos date: "+photoDate(albumMonth):"Google Photos date: not available. Enter an override month if known.";
        coverURL=typeof data.cover_url==="string"&&approvedCoverURL.test(data.cover_url)?data.cover_url:"";
        cover.hidden=!coverURL;if(coverURL)cover.src=coverURL;
        setStatus("Review the album title, date and categories. "+(coverURL?"Google Photos preview found.":"No cover found; illustration will be used."));
      }catch{if(valid())setStatus("Automatic lookup is unavailable. Enter the title manually; the album can still be added.",true);}
      finally{if(valid())setBusy(false);}
    });
    form.addEventListener("submit",async e=>{
      e.preventDefault();if(busy||!valid())return;
      const link=normalized();
      if(!approvedAlbumURL.test(link)||!title.input.value.trim()||!check.checked){setStatus("A valid public album link, title and confirmation are required.",true);return;}
      if(duplicate(link)){setStatus("This exact album link is already in the directory.",true);return;}
      const categories=chosenCategories();
      if(!categories.length||categories.length>15||(!multi&&categories.length!==1)){setStatus(multi?"Select between one and 15 event categories.":"Select one event category.",true);categoryInputs[0]?.focus();return;}
      setBusy(true);setStatus(existing?"Saving album…":"Adding album…");
      try{
        const fields={p_unit_id:unit,p_album_url:link,p_title:title.input.value.trim(),p_event_month:effectiveAlbumMonth(month.input.value,lookedUpURL===link?albumMonth:""),...(multi?{p_categories:categories}:{p_category:categories[0]}),p_cover_url:lookedUpURL===link?coverURL||null:null};
        const {error}=existing?await client.rpc(multi?"update_toolbox_album_categories":"update_toolbox_album",{...fields,p_album_id:existing.id,p_expected_updated_at:existing.updated}):await client.rpc(multi?"add_toolbox_album_categories":"add_toolbox_album",fields);
        if(!valid())return;
        if(error){setStatus(error.code==="23505"?"This exact album link already exists.":"Unable to save album. Check the details, administrator access, or refresh if the album has changed.",true);return;}
        el("photos-dialog").close();
        for(const id of photoFields)el(id).value=id==="photos-sort"?"newest":"";
        photosLimit=24;await loadPhotoRecords(ticket);
      }catch{if(valid())setStatus("Unable to save album. Try again.",true);}
      finally{if(valid())setBusy(false);}
    });
    remove.addEventListener("click",async()=>{
      if(!existing||busy||!valid())return;
      if(!window.confirm("Remove \""+existing.title+"\" from Basecamp? The original Google Photos album and photos will not be deleted."))return;
      setBusy(true);setStatus("Removing album…");
      try{
        const {error}=await client.rpc("remove_toolbox_album",{p_unit_id:unit,p_album_id:existing.id,p_expected_updated_at:existing.updated});
        if(!valid())return;
        if(error){setStatus("Unable to remove album. Refresh the gallery and check administrator access.",true);return;}
        el("photos-dialog").close();await loadPhotoRecords(ticket);
      }catch{if(valid())setStatus("Unable to remove album. Try again.",true);}
      finally{if(valid())setBusy(false);}
    });
    const actions=document.createElement("div");actions.className="album-edit-actions";actions.append(save);if(existing)actions.append(remove);
    form.append(url.wrap,lookup,cover,title.wrap,detectedDate,month.wrap,catWrap,consent,status,actions);
    body.append(note,form);el("photos-dialog").showModal();(existing?title.input:url.input).focus();
  }

  function clearAnnouncementExpiryTimer(){
    if(announcementExpiryTimer!==null){clearTimeout(announcementExpiryTimer);announcementExpiryTimer=null;}
  }
  function syncAnnouncementExpiry(){
    clearAnnouncementExpiryTimer();
    if(!announcementUnit||!announcementReady)return;
    const now=Date.now(),unit=announcementUnit,ticket=generation;
    dashboard.announcements(announcementRules.active(announcementRows,now));
    const next=announcementRules.nextExpiry(announcementRows,now);
    if(next!==null)announcementExpiryTimer=setTimeout(()=>{
      announcementExpiryTimer=null;
      if(unit!==announcementUnit||ticket!==generation||!announcementReady)return;
      syncAnnouncementExpiry();renderAnnouncementList();
    },Math.min(2147483647,Math.max(1,next-now)));
  }
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden&&announcementReady&&announcementUnit){syncAnnouncementExpiry();renderAnnouncementList();}
  });
  function clearAnnouncementDraft(){
    announcementEdit=null;el("announcement-form").reset();announcementEditor.set(null);
    el("announcement-text-label").textContent="New announcement";el("announcement-add").textContent="Add";el("announcement-cancel").hidden=true;
  }
  function editAnnouncement(row){
    if(!announcementCanManage||!announcementReady||announcementBusy)return;
    announcementEdit={...row};
    announcementEditor.set(row);el("announcement-expiration").value=announcementRules.localValue(row.expires_at);el("announcement-login-important").checked=row.login_important===true;
    el("announcement-text-label").textContent="Edit announcement";el("announcement-add").textContent="Save";el("announcement-cancel").hidden=false;
    message("announcement-admin-status","");syncAnnouncementForm();announcementEditor.focus();
  }
  function resetAnnouncements(){
    loginAnnouncements.reset();announcementLoginReady=false;announcementRichReady=false;
    clearAnnouncementExpiryTimer();
    announcementLoad++;announcementUnit=null;announcementCanView=false;announcementCanManage=false;announcementCanRemove=false;announcementReady=false;announcementBusy=false;
    announcementRows=[];el("announcement-admin-list").replaceChildren();el("announcement-expired-list").replaceChildren();el("announcement-list-heading").textContent="Active Announcements";el("announcement-expired-heading").textContent="Expired Announcements";clearAnnouncementDraft();
    message("announcement-admin-status","");syncAnnouncementForm();
  }
  // The capability RPC checks the signed-in member's current troop position.
  // Youth managers get a dedicated account-menu route, never adminUnit.
  function applyAnnouncementAccess(granted){
    const access=typeof granted==="boolean"?{can_view:granted,can_edit:granted,can_manage:granted}:granted;
    announcementCanView=access?.can_view===true;
    announcementCanManage=announcementCanView&&access?.can_edit===true;
    announcementCanRemove=announcementCanManage&&access?.can_manage===true;
    const adultAdmin=!!adminUnit&&adminUnit===announcementUnit&&canDelegate("announcements");
    const existing=el("account-navigation").querySelector('button[data-panel="announcements-admin-panel"]');
    for(const b of el("admin-navigation").querySelectorAll('button[data-panel="announcements-admin-panel"]'))b.hidden=!announcementCanView;
    if(announcementCanView){
      allowedPanels.add("announcements-admin-panel");
      if(!adultAdmin&&!existing)addNav("announcements-admin-panel","Announcements","account-navigation","chat",null,"troop");
      if(adultAdmin)existing?.remove();
    }else{
      existing?.remove();allowedPanels.delete("announcements-admin-panel");clearAnnouncementDraft();
    }
    if(!announcementCanManage)clearAnnouncementDraft();
    syncAnnouncementForm();
  }
  async function fetchAnnouncementAccess(unit){
    // Keep the existing capability RPC for rolling deploy compatibility, but
    // once the structured RPC is present it controls View/Edit/Manage separately.
    // Supabase RPC builders are awaitable thenables, not native Promises.
    // Catch a failed legacy request without preventing the structured access check.
    let legacy={error:true};
    try{legacy=await client.rpc("can_manage_toolbox_announcements",{p_unit_id:unit});}catch{}
    try{
      const response=await client.rpc("get_toolbox_announcement_access",{p_unit_id:unit});
      const a=response.data;
      if(!response.error&&a&&["can_view","can_edit","can_manage","enforced"].every(k=>typeof a[k]==="boolean"))return a;
      if(response.error&&!["PGRST202","42883"].includes(response.error.code))return false;
    }catch{}
    return !legacy.error&&typeof legacy.data==="boolean"?legacy.data:siteAdminMode&&adminUnit===unit;
  }
  function syncAnnouncementForm(){
    const enabled=announcementCanManage&&announcementReady&&!announcementBusy;
    announcementEditor.sync(enabled,announcementRichReady);
    el("announcement-expiration").disabled=!enabled;
    el("announcement-login-important").disabled=!enabled||!announcementLoginReady;
    el("announcement-cancel").disabled=!enabled;
    el("announcement-add").disabled=!enabled||(!announcementEdit&&announcementRows.length>=300);
    el("announcement-form").hidden=announcementCanView&&!announcementCanManage;
    for(const id of ["announcement-admin-list","announcement-expired-list"])for(const button of el(id).querySelectorAll("button"))button.disabled=!enabled||(button.dataset.announcementAction==="remove"&&!announcementCanRemove);
  }
  el("announcement-cancel").addEventListener("click",()=>{if(announcementBusy)return;clearAnnouncementDraft();message("announcement-admin-status","");syncAnnouncementForm();});
  function renderAnnouncementList(){
    const activeList=el("announcement-admin-list"),expiredList=el("announcement-expired-list");
    activeList.replaceChildren();expiredList.replaceChildren();
    el("announcement-list-heading").textContent="Active Announcements";
    el("announcement-expired-heading").textContent="Expired Announcements";
    if(!announcementCanView)return;
    const now=Date.now(),activeRows=announcementRules.active(announcementRows,now),expiredRows=announcementRows.filter(row=>!announcementRules.isActive(row,now));
    for(const [heading,rows,list,headingId,emptyText] of [
      ["Active",activeRows,activeList,"announcement-list-heading","No active announcements."],
      ["Expired",expiredRows,expiredList,"announcement-expired-heading","No expired announcements."]
    ]){
      el(headingId).textContent=heading+" Announcements"+(announcementReady?" ("+rows.length+")":"");
      if(!rows.length){
        const empty=document.createElement("p");empty.className="small";empty.textContent=announcementReady?emptyText:"Announcements are unavailable.";list.append(empty);continue;
      }
      for(const row of rows){
      const item=document.createElement("div");item.className="announcement-list-item";item.dataset.expired=String(heading==="Expired");
      const content=document.createElement("div");
      const body=document.createElement("div");body.className="announcement-rich-content";window.BasecampAnnouncementRich.render(body,row);
      const date=document.createElement("small");date.textContent="Added "+new Date(row.created_at).toLocaleString("en-US",{timeZone:"America/New_York"})+" ET";
      const expiry=document.createElement("small");expiry.className="announcement-expiry-note";expiry.textContent=row.expires_at==null?"No expiration":(heading==="Expired"?"Expired: ":"Expires: ")+announcementRules.display(row.expires_at);
      content.append(body,date,expiry);
      if(row.login_important){const marker=document.createElement("small");marker.className="announcement-login-marker";marker.textContent="Important · Show at login";content.append(marker);}
      const edit=document.createElement("button");edit.type="button";edit.className="secondary";edit.textContent="Edit";edit.dataset.announcementAction="edit";edit.setAttribute("aria-label","Edit announcement: "+row.body);edit.addEventListener("click",()=>editAnnouncement(row));
      const actions=document.createElement("div");actions.className="announcement-row-actions";
      const remove=document.createElement("button");remove.type="button";remove.className="secondary";remove.textContent="Remove";remove.dataset.announcementAction="remove";remove.setAttribute("aria-label","Remove announcement: "+row.body);
      remove.addEventListener("click",()=>{if(window.confirm("Remove this announcement?"))void changeAnnouncement("remove",row.id);});
      if(announcementCanManage)actions.append(edit);if(announcementCanRemove)actions.append(remove);item.append(content);if(actions.childElementCount)item.append(actions);list.append(item);
      }
    }
    syncAnnouncementForm();
  }
  async function loadAnnouncements(ticket,afterWrite=false,force=false){
    const unit=announcementUnit,call=++announcementLoad;
    const valid=()=>ticket===generation&&unit===announcementUnit&&call===announcementLoad;
    if(!unit)return false;
    if(!afterWrite&&announcementBusy)return false;
    try{
      const fetchRows=async()=>{
        const read=columns=>client.from("toolbox_announcements").select(columns).eq("unit_id",unit).order("created_at",{ascending:false}).order("id",{ascending:true}).limit(300);
        let {data,error}=await read("id,body,created_at,expires_at,login_important,login_revision,rich_body");
        const richReady=!error;
        if(error&&["42703","PGRST204"].includes(error.code))({data,error}=await read("id,body,created_at,expires_at,login_important,login_revision"));
        const loginReady=!error;
        if(error&&["42703","PGRST204"].includes(error.code))({data,error}=await read("id,body,created_at,expires_at"));
        if(error||!Array.isArray(data))throw error||Error("Read failed");
        const rows=data.filter(row=>typeof row.id==="string"&&typeof row.body==="string"&&row.body.trim()&&row.body.length<=480&&Number.isFinite(Date.parse(row.created_at))&&(row.expires_at==null||Number.isFinite(Date.parse(row.expires_at))));
        return {rows,richReady,loginReady};
      };
      const [{rows,richReady,loginReady},access]=await Promise.all([
        dashboardRead("announcements",fetchRows,force||afterWrite||!el("announcements-admin-panel").hidden),
        fetchAnnouncementAccess(unit)
      ]);
      if(!valid())return false;
      announcementRichReady=richReady;announcementLoginReady=loginReady;
      applyAnnouncementAccess(access);
      announcementRows=rows;announcementReady=true;syncAnnouncementExpiry();
      renderAnnouncementList();
      if(!afterWrite&&announcementCanManage)message("announcement-admin-status","");
      if(!announcementCanView&&!el("announcements-admin-panel").hidden)message("announcement-admin-status","Announcement administration is no longer available to your account.",true);
      else if(announcementCanView&&!announcementCanManage)message("announcement-admin-status","Read-only announcement access.");
      return true;
    }catch{
      if(valid()){
        announcementReady=false;announcementLoginReady=false;announcementRichReady=false;announcementRows=[];clearAnnouncementExpiryTimer();dashboard.announcements(null);renderAnnouncementList();
        if(announcementCanManage)message("announcement-admin-status","Announcements could not be loaded. Install the database update or refresh and retry.",true);
      }
      return false;
    }finally{if(valid())syncAnnouncementForm();}
  }
  async function changeAnnouncement(operation,value){
    const unit=announcementUnit,ticket=generation;
    const valid=()=>ticket===generation&&unit===announcementUnit;
    if(!unit||(operation==="remove"?!announcementCanRemove:!announcementCanManage)||!announcementReady||announcementBusy||el("announcements-admin-panel").hidden)return;
    announcementBusy=true;announcementLoad++;syncAnnouncementForm();
    message("announcement-admin-status",operation==="remove"?"Removing announcement…":announcementEdit?"Saving announcement…":"Adding announcement…");
    try{
      const editing=operation==="save"?announcementEdit:null;
      const request=operation==="save"?{p_unit_id:unit,p_announcement_id:editing?.id??null,p_body:value.body,p_expires_local:value.expiry,p_expected_body:editing?.body??null,p_expected_expires_at:editing?.expires_at??null}:{p_unit_id:unit,p_announcement_id:value};
      const adultAdmin=adminUnit===unit&&canDelegate("announcements");
      if(operation==="save"&&announcementLoginReady){request.p_login_important=value.important;request.p_expected_revision=editing?.login_revision??null;}
      if(operation==="save"&&announcementRichReady)request.p_rich_body=value.rich_body;
      const rpc=operation==="save"?(announcementRichReady?"save_toolbox_announcement_rich":announcementLoginReady?"save_toolbox_announcement_with_login":"save_toolbox_announcement"):adultAdmin?"remove_toolbox_announcement":"remove_toolbox_leadership_announcement";
      const {data,error}=await client.rpc(rpc,request);
      if(!valid())return;
      if(error||!data)throw error||Error("Write failed");
      if(operation==="save"||announcementEdit?.id===value)clearAnnouncementDraft();
      dashboard.invalidate("announcements");
      const loaded=await loadAnnouncements(ticket,true);
      if(valid())message("announcement-admin-status",loaded?(operation==="save"?(editing?"Announcement updated.":"Announcement added."):"Announcement removed."):"Change saved, but the list could not be reloaded. Reopen this page.",!loaded);
    }catch(err){if(valid()){
      const access=await fetchAnnouncementAccess(unit);
      if(valid()){applyAnnouncementAccess(access);const known=new Set(["Choose a valid expiration date and time","That Eastern Time does not exist due to daylight saving time","Announcement changed; reload before editing","Maximum 30 active announcements","Announcement archive full; remove an old announcement (maximum 300)"]);message("announcement-admin-status",known.has(err?.message)?err.message:"Unable to save the announcement. Check your announcement management access and try again.",true);}
    }}
    finally{if(valid()){announcementBusy=false;syncAnnouncementForm();}}
  }
  el("announcement-form").addEventListener("submit",event=>{
    event.preventDefault();
    let draft;try{draft=announcementEditor.get();}catch{message("announcement-admin-status","Formatting is too complex. Simplify the announcement.",true);return;}
    const {body,rich_body}=draft;
    if(!body||Array.from(body).length>240){message("announcement-admin-status","Enter an announcement of 1 to 240 characters.",true);return;}
    const expiry=el("announcement-expiration").value||null;
    const important=announcementLoginReady&&el("announcement-login-important").checked;
    void changeAnnouncement("save",{body,rich_body,expiry,important});
  });

  function resetEagles(){
    eagleLoad++;eagleUnit=null;eagleRows=[];
    eagleAdminLoad++;eagleCanManage=false;eagleAdminRows=[];eagleAdminReady=false;eagleAdminBusy=false;
    clearEagleEdit();el("eagle-admin-search").value="";el("eagle-admin-list").replaceChildren();el("eagle-admin-count").textContent="";message("eagle-admin-status","");syncEagleAdminControls();
    el("eagle-search").value="";el("eagle-search").disabled=true;
    el("eagle-list").replaceChildren();message("eagle-status","");
  }
  const eagleEarnedDate=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"short",day:"numeric",year:"numeric"});
  function renderEagles(){
    const box=el("eagle-list"),search=el("eagle-search").value.trim().toLocaleLowerCase();
    box.replaceChildren();
    const rows=eagleRows.filter(row=>row.display_name.toLocaleLowerCase().includes(search));
    message("eagle-status",eagleRows.length?(search?rows.length+" of "+eagleRows.length+" Eagle Scouts":eagleRows.length+" Eagle Scouts"):"The historical honor roll has not been imported yet.");
    if(eagleRows.length&&!rows.length){message("eagle-status","No Eagle Scouts match your search.");return;}
    for(const row of rows){
      const item=document.createElement("article");item.className="eagle-honor-entry";
      const badge=document.createElement("img");badge.src="./eagle-medal.png";badge.alt="";badge.className="eagle-honor-medal";badge.width=18;badge.height=42;
      const detail=document.createElement("div");detail.className="eagle-honor-detail";
      const name=document.createElement("strong");name.textContent=row.display_name;
      detail.append(name);item.append(badge,detail);
      const earned=typeof row.earned_on==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(row.earned_on)?new Date(row.earned_on+"T00:00:00Z"):null;
      if(earned&&Number.isFinite(earned.getTime())||Number.isInteger(row.eagle_year)){
        const date=document.createElement("span");date.className="eagle-year";date.textContent=earned&&Number.isFinite(earned.getTime())?eagleEarnedDate.format(earned):String(row.eagle_year);detail.append(date);
      }
      box.append(item);
    }
  }
  el("eagle-search").addEventListener("input",renderEagles);
  async function loadEagles(ticket){
    const unit=eagleUnit,call=++eagleLoad;
    const valid=()=>ticket===generation&&unit===eagleUnit&&call===eagleLoad&&!el("eagles-panel").hidden;
    if(!unit||!valid())return;
    eagleRows=[];el("eagle-search").disabled=true;el("eagle-list").replaceChildren();
    message("eagle-status","Loading Eagle Scout honor roll…");
    try{
      const rows=[];
      for(let offset=0;offset<10000;offset+=500){
        const {data,error}=await client.from("toolbox_eagle_honor_roll").select("display_name,eagle_year,display_order,earned_on").eq("unit_id",unit).order("earned_on",{ascending:true,nullsFirst:false}).order("display_order",{ascending:true}).range(offset,offset+499);
        if(!valid())return;
        if(error||!Array.isArray(data))throw Error("Honor roll unavailable");
        rows.push(...data);
        if(data.length<500)break;
      }
      eagleRows=rows;el("eagle-search").disabled=!rows.length;renderEagles();
    }catch{if(valid())message("eagle-status","The Eagle Scout honor roll is not available yet.",true);}
  }
  function syncEagleAdminControls(){
    const enabled=eagleCanManage&&eagleAdminReady&&!eagleAdminBusy;
    for(const id of ["eagle-admin-name","eagle-admin-date","eagle-admin-save","eagle-admin-search","eagle-admin-cancel"])el(id).disabled=!enabled;
    el("eagle-admin-reload").disabled=!eagleCanManage||eagleAdminBusy;
    for(const button of el("eagle-admin-list").querySelectorAll("button"))button.disabled=!enabled;
  }
  function clearEagleEdit(){
    eagleEditing=null;el("eagle-admin-form").reset();
    el("eagle-admin-form-heading").textContent="Add Eagle Scout";
    el("eagle-admin-save").textContent="Add Eagle Scout";
    el("eagle-admin-cancel").hidden=true;
  }
  function editEagle(row){
    if(!eagleCanManage||!eagleAdminReady||eagleAdminBusy||el("eagle-admin-panel").hidden)return;
    eagleEditing={id:row.id,updated_at:row.updated_at};
    el("eagle-admin-name").value=row.display_name;
    el("eagle-admin-date").value=row.earned_on||"";
    el("eagle-admin-form-heading").textContent="Edit Eagle Scout";
    el("eagle-admin-save").textContent="Save Changes";
    el("eagle-admin-cancel").hidden=false;
    message("eagle-admin-status","");
    el("eagle-admin-name").focus();
  }
  function renderEagleAdmin(){
    const box=el("eagle-admin-list"),search=el("eagle-admin-search").value.trim().toLocaleLowerCase();
    box.replaceChildren();
    if(!eagleCanManage||!eagleAdminReady){el("eagle-admin-count").textContent="";return;}
    const rows=eagleAdminRows.filter(row=>row.display_name.toLocaleLowerCase().includes(search));
    el("eagle-admin-count").textContent=(search?rows.length+" of ":"")+eagleAdminRows.length+" Eagle Scouts";
    if(!rows.length){const p=document.createElement("p");p.className="small";p.textContent=search?"No matching names.":"No Eagle Scouts yet.";box.append(p);}
    for(const row of rows){
      const item=document.createElement("div");item.className="eagle-admin-row";
      const name=document.createElement("strong");name.textContent=row.display_name;
      const date=document.createElement("span");date.textContent=row.earned_on?eagleEarnedDate.format(new Date(row.earned_on+"T00:00:00Z")):row.eagle_year||"Date unknown";
      const edit=document.createElement("button");edit.type="button";edit.className="secondary";edit.textContent="Edit";edit.setAttribute("aria-label","Edit "+row.display_name);
      edit.addEventListener("click",()=>editEagle(row));item.append(name,date,edit);box.append(item);
    }
    syncEagleAdminControls();
  }
  async function loadEagleAdmin(ticket,afterSave=false){
    const unit=eagleUnit,call=++eagleAdminLoad;
    const valid=()=>ticket===generation&&unit===eagleUnit&&call===eagleAdminLoad&&eagleCanManage&&adminUnit===unit;
    if(!unit||!valid()||(!afterSave&&eagleAdminBusy))return false;
    eagleAdminReady=false;syncEagleAdminControls();
    if(!afterSave)message("eagle-admin-status","Loading honor roll…");
    try{
      const rows=[];
      for(let offset=0;offset<10000;offset+=500){
        const {data,error}=await client.from("toolbox_eagle_honor_roll").select("id,display_name,earned_on,eagle_year,display_order,updated_at").eq("unit_id",unit).order("earned_on",{ascending:true,nullsFirst:false}).order("display_order",{ascending:true}).range(offset,offset+499);
        if(!valid())return false;
        if(error||!Array.isArray(data))throw Error("Load failed");
        rows.push(...data);if(data.length<500)break;
      }
      eagleAdminRows=rows;eagleAdminReady=true;renderEagleAdmin();
      if(!afterSave)message("eagle-admin-status","");
      return true;
    }catch{
      if(valid()){eagleAdminRows=[];eagleAdminReady=false;renderEagleAdmin();message("eagle-admin-status","Unable to load management records. Complete the database update or refresh and retry.",true);}
      return false;
    }finally{if(valid())syncEagleAdminControls();}
  }
  el("eagle-admin-search").addEventListener("input",renderEagleAdmin);
  el("eagle-admin-cancel").addEventListener("click",()=>{clearEagleEdit();message("eagle-admin-status","");});
  el("eagle-admin-reload").addEventListener("click",()=>{if(!eagleAdminBusy){clearEagleEdit();void loadEagleAdmin(generation);}});
  el("eagle-admin-form").addEventListener("submit",async event=>{
    event.preventDefault();
    const unit=eagleUnit,ticket=generation,editing=eagleEditing;
    const valid=()=>ticket===generation&&unit===eagleUnit&&eagleCanManage&&adminUnit===unit;
    if(!unit||!valid()||!eagleAdminReady||eagleAdminBusy||el("eagle-admin-panel").hidden)return;
    const name=el("eagle-admin-name").value.trim(),date=el("eagle-admin-date").value;
    if(!name||name.length>160||/[\u0000-\u001f\u007f]/.test(name)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<"1912-01-01"||date>bandLocalDateKey(Date.now())){
      message("eagle-admin-status","Enter a name and a valid advancement date that is not in the future.",true);return;
    }
    eagleAdminBusy=true;syncEagleAdminControls();message("eagle-admin-status",editing?"Saving changes…":"Adding Eagle Scout…");
    try{
      const {data,error}=await client.rpc("save_toolbox_eagle_honor",{p_unit_id:unit,p_eagle_id:editing?.id??null,p_display_name:name,p_earned_on:date,p_expected_updated_at:editing?.updated_at??null});
      if(!valid())return;
      if(error||typeof data!=="string"){
        const known=["This name and date already exist","Record changed or unavailable; reload before editing","Administrator access required","Enter a valid past or current advancement date"];
        message("eagle-admin-status",known.includes(error?.message)?error.message:"Unable to save the record. Check the details and administrator access, or refresh and try again.",true);
        return;
      }
      clearEagleEdit();el("eagle-admin-search").value="";
      const loaded=await loadEagleAdmin(ticket,true);
      if(!valid())return;
      message("eagle-admin-status",loaded?(editing?"Eagle Scout updated.":"Eagle Scout added."):"Record saved, but the list could not be refreshed. Select Refresh.",!loaded);
      if(!el("eagles-panel").hidden)void loadEagles(ticket);
    }catch{if(valid())message("eagle-admin-status","Unable to confirm the save. Refresh the list before trying again.",true);}
    finally{if(valid()){eagleAdminBusy=false;syncEagleAdminControls();}}
  });

  function resetBand(){
    eventChat.reset();nextOuting.reset();rsvp.reset();scoutbookSubscription.reset();bandLoad++;bandUnit=null;bandCanRefresh=false;bandBusy=false;clearGoogleCalendarAdmin();
    bandMonthOverride="";bandHomeSnapshot=null;
    resetBandMeetingFilters();
    syncBandMonthChoices([]);
    for(const scope of ["home","admin"]){
      el("band-"+scope+"-events").replaceChildren();
      el("band-"+scope+"-synced").textContent="";
      message("band-"+scope+"-status","");
    }
    el("band-refresh").disabled=true;
  }
  const bandDate=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",month:"short",day:"numeric"});
  const bandDay=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short"});
  const bandTime=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit"});
  const bandKey=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
  // Calendar-month windows are measured by local dates in the troop's time zone.
  function bandLocalDateKey(value){
    const p=Object.fromEntries(bandKey.formatToParts(new Date(value)).filter(x=>["year","month","day"].includes(x.type)).map(x=>[x.type,x.value]));
    return p.year+"-"+p.month+"-"+p.day;
  }
  function upcomingBandEvents(events,now=Date.now()){
    if(!Array.isArray(events))throw Error("Invalid BAND snapshot");
    return events.filter(e=>e&&typeof e.title==="string"&&Number.isFinite(Date.parse(e.starts_at))&&Number.isFinite(Date.parse(e.ends_at)))
      .filter(e=>Date.parse(e.ends_at)>Date.parse(e.starts_at)?Date.parse(e.ends_at)>now:Date.parse(e.starts_at)>=now)
      .sort((a,b)=>a.starts_at.localeCompare(b.starts_at)||a.title.localeCompare(b.title));
  }
  const bandFullDate=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"long",month:"long",day:"numeric",year:"numeric"});
  // Scoutbook event dates use compact, punctuated month abbreviations.
  const scoutbookFullDate=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"long",month:"short",day:"numeric",year:"numeric"});
  function scoutbookEventDate(formatter,date){
    return formatter.formatToParts(date).map(part=>part.type==="month"&&part.value!=="May"&&!part.value.endsWith(".")?part.value+".":part.value).join("");
  }
  function bandEventWhen(e,full=false){
    const start=new Date(e.starts_at),end=new Date(e.ends_at);
    const last=e.all_day&&end>start?new Date(end.getTime()-1):end;
    const multi=bandKey.format(start)!==bandKey.format(last);
    const isScoutbook=e.source==="scoutbook";
    const dateFormat=full?(isScoutbook?scoutbookFullDate:bandFullDate):bandDate;
    const formatDate=date=>isScoutbook?scoutbookEventDate(dateFormat,date):dateFormat.format(date);
    if(e.all_day)return (full||multi?formatDate(start)+(multi?" – "+formatDate(last):"")+" • ":"")+"All day";
    if(multi)return formatDate(start)+" "+bandTime.format(start)+" – "+formatDate(end)+" "+bandTime.format(end)+" ET";
    return (full?formatDate(start)+" • ":"")+bandTime.format(start)+(end>start?" – "+bandTime.format(end):"")+" ET";
  }
  function verifiedBandEventLink(value){
    if(typeof value!=="string")return null;
    return /^https:\/\/band\.us\/band\/89924015\/schedule\/4%2F89924015%2F[0-9]{1,20}%2F[0-9]{8}$/.test(value)?value:null;
  }
  // Use Eastern calendar dates, including every month a multi-day event overlaps.
  function bandEventMonthBounds(e){
    const start=Date.parse(e.starts_at),end=Date.parse(e.ends_at);
    return [bandLocalDateKey(start).slice(0,7),bandLocalDateKey(end>start?end-1:start).slice(0,7)];
  }
  function bandMonthChoices(events,now=Date.now()){
    const current=bandLocalDateKey(now).slice(0,7),months=new Set();
    for(const event of events){
      const [first,last]=bandEventMonthBounds(event);
      const [year,month]=first.split("-").map(Number);
      const date=new Date(Date.UTC(year,month-1,1));
      for(let i=0;i<24;i++){
        const key=date.toISOString().slice(0,7);
        if(key>last)break;
        if(key>=current)months.add(key);
        date.setUTCMonth(date.getUTCMonth()+1);
      }
    }
    return [...months].sort();
  }
  const bandMonthLabel=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"long",year:"numeric"});
  function syncBandMonthChoices(events){
    const select=el("band-home-month"),months=bandMonthChoices(events);
    if(bandMonthOverride&&!months.includes(bandMonthOverride))bandMonthOverride="";
    const placeholder=document.createElement("option");
    placeholder.value="";placeholder.textContent=bandMonthOverride?"All Events":"Jump to Month";
    select.replaceChildren(placeholder);
    for(const month of months){
      const option=document.createElement("option");
      option.value=month;option.textContent=bandMonthLabel.format(new Date(month+"-01T00:00:00Z"));select.append(option);
    }
    select.value=bandMonthOverride;select.disabled=months.length===0;
  }
  function bandEventsInMonth(events,month){
    return events.filter(event=>{
      const [first,last]=bandEventMonthBounds(event);
      return first<=month&&last>=month;
    });
  }
  function isRegularTroopMeeting(event){
    return /^troop meetings?$/i.test(event.title.trim().replace(/\s+/g," "));
  }
  function isLeadershipMeeting(event){
    const title=event.title.trim().replace(/[’']/g,"").replace(/\s+/g," ");
    return /^(?:PLC|Patrol Leaders(?: Council)?)(?: Meetings?)?$/i.test(title)||
      /^Parents?(?: & | and |\/)?(?:Committee)?(?: Meetings?)?$/i.test(title)||
      /^Parents? Committee(?: Meetings?)?$/i.test(title)||
      /^Committee Meetings?$/i.test(title);
  }
  function resetBandMeetingFilters(){
    el("band-show-leadership").checked=false;
    el("band-show-troop-meetings").checked=false;
  }
  function bandHomeVisibleEvents(events,showLeadership,showTroopMeetings=false){
    return events.filter(e=>window.BasecampSupplementalEvents.isEvent(e)||((showTroopMeetings||!isRegularTroopMeeting(e))&&(showLeadership||!isLeadershipMeeting(e))));
  }
  function selectedBandHomeEvents(events){
    return bandHomeVisibleEvents(events,el("band-show-leadership").checked,el("band-show-troop-meetings").checked);
  }
  function renderBandEvents(scope,events,refreshed){
    const supplemental=window.BasecampSupplementalEvents;
    const troopEvents=events.filter(e=>!supplemental.isEvent(e));
    if(scope==="home")nextOuting.setEvents(troopEvents);
    const box=el("band-"+scope+"-events");box.replaceChildren();
    if(scope==="home"){
      bandHomeSnapshot={events,refreshed};eventChat.trackUpcoming?.(troopEvents);
      dashboard.events(bandHomeVisibleEvents(events,false));
      personalDashboard.setEvents(bandHomeVisibleEvents(troopEvents,false));
      events=selectedBandHomeEvents(events);
      syncBandMonthChoices(events);
    }
    const displayed=scope==="home"&&bandMonthOverride?bandEventsInMonth(events,bandMonthOverride):events;
    for(const e of displayed){
      const start=new Date(e.starts_at),readOnly=supplemental.isEvent(e);
      const card=document.createElement("article");card.className="band-event";
      if(readOnly)card.dataset.supplementalEvent="true";
      const badge=document.createElement(scope==="home"&&!readOnly?"a":"div");badge.className="band-event-date";
      badge.dataset.monthTone=Number(bandLocalDateKey(start).slice(5,7))%2===0?"even":"odd";
      const day=document.createElement("span");day.textContent=bandDay.format(start);
      const date=document.createElement("strong");date.textContent=e.source==="scoutbook"?scoutbookEventDate(bandDate,start):bandDate.format(start);
      badge.append(day,date);
      const title=document.createElement(scope==="home"&&!readOnly?"a":"strong");title.className="band-event-title";title.textContent=e.title;title.title=e.title;
      if(scope==="home"&&!readOnly)for(const link of [badge,title]){link.href="#";link.classList.add("event-detail-trigger");link.setAttribute("aria-label","View details for "+e.title);link.addEventListener("click",ev=>{ev.preventDefault();showEventDetails(e,el("dashboard-panel").hidden?"overview-panel":"dashboard-panel");});}
      const when=document.createElement("span");when.className="band-event-time";when.textContent=bandEventWhen(e);when.title=when.textContent;
      const location=document.createElement("span");location.className="band-location";location.textContent=e.location||"";location.title=e.location||"";
      const url=verifiedBandEventLink(e.event_url);
      const open=document.createElement("a");open.className="band-event-open";
      open.href=url||"https://band.us/band/89924015";
      open.target="_blank";open.rel="noopener noreferrer";
      open.textContent=url?"Open Event":"Open BAND";
      open.setAttribute("aria-label",url?"Open Event in BAND: "+e.title+" (new tab)":"Open troop BAND to find "+e.title+" (new tab; direct event link unavailable)");
      if(!url){open.title="Direct event link unavailable. Opens the troop BAND.";open.dataset.fallback="true";}
      const actions=document.createElement("span");actions.className="rsvp-event-actions";
      if(readOnly){
        const source=document.createElement("span");source.className="band-event-source";source.textContent=supplemental.label(e);source.title="Read-only calendar subscription";actions.append(source);
      }else if(window.BasecampEventSources.label(e)){
        const source=document.createElement("span");source.className="band-event-source";source.textContent=window.BasecampEventSources.label(e);source.title="Imported from "+source.textContent;
        actions.append(source);
      }else{open.title=open.title||"Imported from BAND";actions.append(open);}
      if(scope==="home"&&!readOnly){const chat=eventChat.trigger(e);if(chat){const group=document.createElement("span");group.className="event-title-with-chat";group.append(title,chat);card.append(badge,group);}actions.append(rsvp.button(e));}
      if(!card.contains(title))card.append(badge,title);card.append(when,location,actions);
      box.append(card);
    }
    if(scope==="home")void rsvp.refresh();
    if(!events.length)message("band-"+scope+"-status",scope==="admin"?"No upcoming events in the last synced BAND calendar.":"No upcoming events in the synced calendars.");
    else if(!displayed.length)message("band-"+scope+"-status","No events within the selected date range.");
    else message("band-"+scope+"-status","");
    el("band-"+scope+"-synced").textContent=(refreshed?"Latest snapshot: "+new Date(refreshed).toLocaleString("en-US",{timeZone:"America/New_York"})+" ET • ":"")+(scope==="home"?"Showing "+displayed.length+" of "+events.length+" upcoming events":events.length+" upcoming event"+(events.length===1?"":"s"));
  }
  function redrawBandHome(){
    if(bandHomeSnapshot){
      const status=el("band-home-status").textContent,isError=el("band-home-status").dataset.error==="true";
      renderBandEvents("home",upcomingBandEvents(bandHomeSnapshot.events),bandHomeSnapshot.refreshed);
      if(status&&/sync in progress|Unable to sync|refresh will retry|additional calendar|Additional calendar|Additional events|Troop calendar visibility|Troop event calendars/i.test(status))message("band-home-status",status,isError);
    }
  }
  el("band-show-leadership").addEventListener("change",redrawBandHome);
  el("band-show-troop-meetings").addEventListener("change",redrawBandHome);
  el("band-home-month").addEventListener("change",()=>{
    if(!bandUnit||!bandHomeSnapshot)return;
    const value=el("band-home-month").value;
    if(value&&!bandMonthChoices(selectedBandHomeEvents(upcomingBandEvents(bandHomeSnapshot.events))).includes(value))return;
    bandMonthOverride=value;redrawBandHome();
  });
  async function loadBand(ticket,allowAuto=true,force=false){
    const unit=bandUnit,call=++bandLoad,scope=el("band-admin-panel").hidden?"home":"admin";
    const refreshes=[];
    const sameSession=()=>ticket===generation&&call===bandLoad&&unit===bandUnit;
    const valid=()=>sameSession()&&(scope==="home"?(!el("overview-panel").hidden||!el("dashboard-panel").hidden||!el("my-scouts-panel").hidden):!el("band-admin-panel").hidden);
    if(!unit||!valid())return;
    el("band-refresh").disabled=!bandCanRefresh||bandBusy;
    if(scope==="admin"||!bandHomeSnapshot)message("band-"+scope+"-status","Loading upcoming events…");
    if(scope==="home"&&el("dashboard-panel").hidden){
      if(bandHomeSnapshot)bandHomeSnapshot={...bandHomeSnapshot,events:bandHomeSnapshot.events.filter(e=>!window.BasecampSupplementalEvents.isEvent(e))};
      for(const id of ["band-home-events","dashboard-events"])for(const row of el(id).querySelectorAll("[data-supplemental-event]"))row.remove();
    }
    try{
      const [band,initialGoogle,initialScoutbook,visibility]=await Promise.all([
        scope==="home"?dashboardRead("band",async()=>{
          const result=await client.from("toolbox_band_events").select("events,refreshed_at").eq("unit_id",unit).maybeSingle();
          if(result.error)throw result.error;
          return {data:result.data,error:null};
        },force,refreshes).catch(error=>({data:null,error})):client.from("toolbox_band_events").select("events,refreshed_at").eq("unit_id",unit).maybeSingle(),
        scope==="home"?dashboardRead("google-calendar",async()=>{const value=await window.BasecampEventSources.readGoogle(client,unit);if(!value)throw Error("Calendar unavailable");return value;},force,refreshes).catch(()=>null):Promise.resolve(null),
        scope==="home"?dashboardRead("scoutbook-calendar",async()=>{const value=await window.BasecampEventSources.readScoutbook(client,unit);if(!value)throw Error("Calendar unavailable");return value;},force,refreshes).catch(()=>null):Promise.resolve(null),
        scope==="home"?window.BasecampEventSources.readVisibility(client,unit):Promise.resolve(null)
      ]);
      const {data,error}=band;let google=initialGoogle,scoutbook=initialScoutbook,additional=null;
      const includeSupplemental=scope==="home"&&annualReleaseAvailable;
      let additionalChecked=!includeSupplemental;
      const overlays=window.BasecampSupplementalEvents;
      const additionalPromise=includeSupplemental?overlays.read(client,unit):Promise.resolve(null);
      if(!sameSession()||!valid())return;
      const display=bandData=>{
        if(scope==="home"){
          const sources=window.BasecampEventSources;
          if(!includeSupplemental){
            if(!visibility){
              renderBandEvents(scope,[],null);personalDashboard.setEvents(null);
              message("band-home-status","Calendar visibility is unavailable. Reopen Home to try again.",true);
            }else if(!Object.values(visibility).some(Boolean)){
              renderBandEvents(scope,[],null);
              message("band-home-status","All event calendars are hidden.");
            }else if((visibility.band&&bandData)||(visibility.google&&google)||(visibility.scoutbook&&scoutbook)){
              renderBandEvents(scope,upcomingBandEvents(sources.merge(bandData?.events,google?.events,scoutbook?.events,visibility)),sources.latest(visibility.band?bandData:null,visibility.google?google:null,visibility.scoutbook?scoutbook:null));
            }else{
              nextOuting.setEvents(null);eventChat.trackUpcoming?.([]);bandHomeSnapshot=null;personalDashboard.setEvents(null);syncBandMonthChoices([]);
              el("band-home-events").replaceChildren();el("band-home-synced").textContent="";
              message("band-home-status","Event calendars have not been synced yet.");
            }
            return;
          }
          const legacyReady=!!visibility&&!!((visibility.band&&bandData)||(visibility.google&&google)||(visibility.scoutbook&&scoutbook));
          const legacy=visibility?sources.merge(bandData?.events,google?.events,scoutbook?.events,visibility):[];
          const combined=overlays.merge(legacy,additional);
          const refreshed=sources.latest(visibility?.band?bandData:null,visibility?.google?google:null,visibility?.scoutbook?scoutbook:null,additional);
          if(legacyReady||additional?.source_count||additionalChecked){
            renderBandEvents(scope,combined,refreshed);
            if(!legacyReady&&(!visibility||Object.values(visibility).some(Boolean))){nextOuting.setEvents(null);personalDashboard.setEvents(null);}
          }else if(!visibility){renderBandEvents(scope,[],null);nextOuting.setEvents(null);personalDashboard.setEvents(null);}
          const notices=[];
          if(!visibility)notices.push("Troop calendar visibility is unavailable.");
          else if(!legacyReady&&Object.values(visibility).some(Boolean))notices.push("Troop event calendars have not been synced yet.");
          if(!additionalChecked)notices.push("Loading additional calendars…");
          else if(!additional)notices.push("Additional calendar access is unavailable.");
          else{
            if(additional.needs_sync)notices.push("Some additional calendars need synchronization; previous successful events are shown.");
            if(additional.truncated)notices.push("Additional events are limited to the next 500 entries; use Annual Calendar for the full year.");
          }
          if(notices.length)message("band-home-status",notices.join(" "),!visibility||(additionalChecked&&!additional));
          else if(!combined.length&&!Object.values(visibility||{}).some(Boolean)&&!additional?.source_count)message("band-home-status","All event calendars are hidden or disabled.");
        }else if(bandData)renderBandEvents(scope,upcomingBandEvents(bandData.events),bandData.refreshed_at);
        else{el("band-admin-events").replaceChildren();el("band-admin-synced").textContent="";message("band-admin-status","BAND events have not been synced yet.");}
      };
      // Do not momentarily remove already displayed additional events while
      // the live supplementary calendar visibility/read completes.
      if(!includeSupplemental||!bandHomeSnapshot||el("dashboard-panel").hidden)display(error?null:data);
      if(includeSupplemental){
        additional=await additionalPromise;
        if(!valid())return;
        additionalChecked=true;display(error?null:data);
        dashboard.eventNotice(el("band-home-status").textContent);
        if(allowAuto&&additional?.source_count){
          const refresh=await overlays.refreshDue(client,unit);
          if(!valid())return;
          if(refresh==="updated"||refresh==="unavailable"){
            additional=await overlays.read(client,unit);
            if(!valid())return;display(error?null:data);
            if(refresh==="unavailable")message("band-home-status",(el("band-home-status").textContent+" Automatic calendar refresh unavailable; showing authorized saved events.").trim(),true);
            dashboard.eventNotice(el("band-home-status").textContent);
          }
        }
      }
      if(scope==="home"&&!visibility)return;
      if(refreshes.length){
        // Present the authorized saved events first. A later successful
        // refresh repaints through the normal visibility-checked route.
        void Promise.all(refreshes).then(()=>{if(valid())void loadBand(ticket,allowAuto);}).catch(()=>{if(valid())message("band-home-status","Showing previous events; refresh will retry on the next visit.",true);});
        return;
      }
      if(scope==="home"&&allowAuto&&google&&(!google.refreshed_at||Date.now()-Date.parse(google.refreshed_at)>=15*60*1000)){
        try{
          const sync=await client.functions.invoke("google-calendar-refresh",{body:{unit_id:unit,mode:"auto"}});
          if(!valid())return;
          if(sync.error)throw Error("Google calendar sync unavailable");
          if(["updated","cached","disabled"].includes(sync.data?.status)){
            dashboard.invalidate("google-calendar");dashboardCache()?.invalidatePrefix("annual:google:");
            google=await window.BasecampEventSources.readGoogle(client,unit);
            if(!valid())return;display(error?null:data);
          }else if(sync.data?.status==="backoff"&&visibility.google)message("band-home-status","Google Calendar refresh will retry; showing available saved events.");
        }catch{if(valid()&&visibility.google)message("band-home-status","Unable to sync Google Calendar. Showing available saved events.",true);}
      }
      if(scope==="home"&&allowAuto&&scoutbook&&(!scoutbook.refreshed_at||Date.now()-Date.parse(scoutbook.refreshed_at)>=15*60*1000)){
        try{
          const sync=await client.functions.invoke("scoutbook-calendar-refresh",{body:{unit_id:unit,mode:"auto"}});
          if(!valid())return;
          if(sync.error)throw Error("Scoutbook calendar sync unavailable");
          if(["updated","cached","disabled"].includes(sync.data?.status)){
            dashboard.invalidate("scoutbook-calendar");dashboardCache()?.invalidatePrefix("annual:scoutbook:");
            scoutbook=await window.BasecampEventSources.readScoutbook(client,unit);
            if(!valid())return;display(error?null:data);
          }else if(sync.data?.status==="backoff"&&visibility.scoutbook)message("band-home-status","Scoutbook Calendar refresh will retry; showing available saved events.");
        }catch{if(valid()&&visibility.scoutbook)message("band-home-status","Unable to sync Scoutbook Calendar. Showing available saved events.",true);}
      }
      if(error){if(valid()&&(scope==="admin"||visibility?.band))message("band-"+scope+"-status","BAND is temporarily unavailable. Showing available saved events.",true);return;}
      if(scope==="home"&&allowAuto&&(!data||!Number.isFinite(Date.parse(data.refreshed_at))||Date.now()-Date.parse(data.refreshed_at)>=15*60*1000)){
        // Cached cards stay visible during the request; server enforces age and a shared lease.
        const previous=data?.refreshed_at??null;
        try{
          const {data:result,error:syncError}=await client.functions.invoke("band-events-refresh",{body:{unit_id:unit,mode:"auto"}});
          if(!valid())return;
          if(syncError)throw Error("Automatic sync failed");
          if(result?.status==="updated"||result?.status==="cached"){dashboard.invalidate("band");dashboardCache()?.invalidatePrefix("annual:band:");await loadBand(ticket,false,true);return;}
          if(result?.status==="busy"){
            for(let attempt=0;attempt<5;attempt++){
              await new Promise(resolve=>setTimeout(resolve,2000));
              if(!valid())return;
              const {data:latest,error:readError}=await client.from("toolbox_band_events").select("events,refreshed_at").eq("unit_id",unit).maybeSingle();
              if(!valid())return;
              if(readError)break;
              if(latest&&latest.refreshed_at!==previous){display(latest);return;}
            }
            if(valid()&&visibility.band)message("band-home-status",data?"Calendar sync in progress. Showing the last synced events.":"Calendar sync in progress. Reopen Home to check again.");
          }else if(result?.status==="backoff"){
            if(visibility.band)message("band-home-status",data?"Showing the last synced events; BAND refresh will retry on a later visit.":"BAND is temporarily unavailable. Reopen Home in a few minutes.");
          }else throw Error("Unexpected sync response");
        }catch{if(valid()&&visibility.band)message("band-home-status",data?"Unable to sync BAND right now. Showing the last synced events.":"Unable to retrieve upcoming events. Try reopening Home later.",true);}
      }
    }catch{if(sameSession())nextOuting.unavailable();if(valid()){if(scope==="home")personalDashboard.setEvents(null);message("band-"+scope+"-status","Upcoming events are currently unavailable.",true);}}
    finally{if(valid()&&scope==="home")dashboard.eventNotice(el("band-home-status").textContent);}
  }
  el("band-refresh").addEventListener("click",async()=>{
    if(!bandCanRefresh||!adminUnit||adminUnit!==bandUnit||bandBusy||el("band-admin-panel").hidden)return;
    const unit=bandUnit,ticket=generation,valid=()=>ticket===generation&&unit===bandUnit&&!el("band-admin-panel").hidden;
    bandBusy=true;el("band-refresh").disabled=true;
    message("band-admin-status","Syncing events from BAND…");
    try{
      const {data,error}=await client.functions.invoke("band-events-refresh",{body:{unit_id:unit,mode:"force"}});
      if(ticket!==generation||unit!==bandUnit)return;
      if(error){
        let reason="";
        try{reason=(await error.context?.json())?.error||"";}catch{}
        if(valid())message("band-admin-status",typeof reason==="string"&&reason.length<240&&reason?reason:"Unable to sync BAND events. Previous events are retained.",true);
        return;
      }
      if(data?.status==="busy"){if(valid())message("band-admin-status","A calendar sync is already in progress. Reopen this page or retry shortly.");return;}
      if(data?.status!=="updated"||!data?.refreshed_at)throw Error("Sync failed");
      if(valid()){dashboard.invalidate("band");dashboardCache()?.invalidatePrefix("annual:band:");await loadBand(ticket,false,true);}
    }catch{if(valid())message("band-admin-status","Unable to sync BAND events. Previous events are retained.",true);}
    finally{if(ticket===generation&&unit===bandUnit){bandBusy=false;el("band-refresh").disabled=!bandCanRefresh;}}
  });

  let googleCalendarAdminSeq=0,googleCalendarAdminBusy=false,googleCalendarAdminState=null;
  let googleDriveAdminSeq=0,googleDriveAdminBusy=false,googleDriveAdminState="unknown";
  const googleDriveStateLabels={
    missing_credentials:"Not configured — upload this unit's service-account JSON file.",
    unverified_unit:"Awaiting verification — click Verify Pending Credentials.",
    authentication_failed:"Connection error — Google authentication failed. Verify credentials or upload a replacement key.",
    connected:"Connected and verified — Google authentication succeeded. Test actual folder access separately.",
    connection_error:"Connection error — unable to check Google Drive. Try Check Connection again."
  };
  function googleDriveFeedback(text="",kind="neutral"){
    const node=el("google-drive-action-feedback");
    node.textContent=text;
    node.dataset.kind=kind;
  }
  function googleDriveSetState(status){
    if(!Object.hasOwn(googleDriveStateLabels,status))throw Error("Unknown Google Drive status");
    googleDriveAdminState=status;
    const node=el("google-drive-status");
    node.textContent=googleDriveStateLabels[status];
    node.dataset.state=status==="connected"?"connected":status==="unverified_unit"?"pending":status==="missing_credentials"?"unknown":"error";
  }
  function googleDriveUpdateButtons(){
    const authorized=siteAdminMode&&!!adminUnit&&!el("google-drive-admin-panel").hidden;
    const idle=authorized&&!googleDriveAdminBusy;
    el("google-drive-check").disabled=!idle;
    el("google-drive-credential-file").disabled=!idle;
    el("google-drive-credential-upload").disabled=!idle||!el("google-drive-credential-file").files?.length;
    el("google-drive-credential-verify").disabled=!idle||!["unverified_unit","authentication_failed"].includes(googleDriveAdminState);
    el("google-drive-email-copy").disabled=!authorized||!el("google-drive-email").textContent.endsWith(".iam.gserviceaccount.com");
  }
  function clearGoogleDriveAdmin(){
    googleDriveAdminSeq++;
    googleDriveAdminBusy=false;googleDriveAdminState="unknown";
    el("google-drive-email").textContent="";
    el("google-drive-status").textContent="";
    el("google-drive-status").dataset.state="unknown";
    googleDriveFeedback();
    el("google-drive-credential-file").value="";
    const guide=el("google-drive-setup-dialog");
    if(guide?.open)guide.close();
    for(const id of ["google-drive-check","google-drive-credential-file","google-drive-credential-upload","google-drive-credential-verify","google-drive-email-copy"])el(id).disabled=true;
  }
  async function loadGoogleDriveAdmin(fromButton=false){
    if(!siteAdminMode||!adminUnit||el("google-drive-admin-panel").hidden||googleDriveAdminBusy)return;
    const unit=adminUnit,ticket=generation,call=++googleDriveAdminSeq;
    const valid=()=>call===googleDriveAdminSeq&&ticket===generation&&unit===adminUnit&&siteAdminMode&&!el("google-drive-admin-panel").hidden;
    googleDriveAdminBusy=true;
    el("google-drive-email").textContent="";
    el("google-drive-status").textContent="Checking Google Drive connection...";
    el("google-drive-status").dataset.state="unknown";
    googleDriveFeedback();
    googleDriveUpdateButtons();
    try{
      const {data,error}=await client.functions.invoke("resource-document-sources",{body:{action:"drive-status",unit_id:unit}});
      if(!valid())return;
      if(error||!data)throw Error("Missing status");
      googleDriveSetState(data.status);
      el("google-drive-email").textContent=typeof data.service_account_email==="string"?data.service_account_email:"Not available until an account is configured.";
      if(fromButton)googleDriveFeedback("Connection check completed. Open a saved folder to confirm access.", "success");
    }catch{
      if(valid()){googleDriveSetState("connection_error");googleDriveFeedback("Unable to check the connection. Try again or contact the site operator.","error");}
    }finally{if(valid()){googleDriveAdminBusy=false;googleDriveUpdateButtons();}}
  }
  el("google-drive-check").addEventListener("click",()=>void loadGoogleDriveAdmin(true));
  el("google-drive-credential-file").addEventListener("change",()=>{
    googleDriveFeedback();googleDriveUpdateButtons();
  });
  el("google-drive-email-copy").addEventListener("click",async()=>{
    const email=el("google-drive-email").textContent;
    if(!siteAdminMode||!adminUnit||!email.endsWith(".iam.gserviceaccount.com"))return;
    try{
      if(!navigator.clipboard?.writeText)throw Error("Clipboard unavailable");
      await navigator.clipboard.writeText(email);
      googleDriveFeedback("Service account email copied.","success");
    }catch{googleDriveFeedback("Unable to copy automatically. Select the email text and copy it.","error");}
  });
  el("google-drive-credential-upload").addEventListener("click",async()=>{
    if(!siteAdminMode||!adminUnit||googleDriveAdminBusy||el("google-drive-admin-panel").hidden)return;
    const unit=adminUnit,ticket=generation,call=googleDriveAdminSeq,file=el("google-drive-credential-file").files?.[0];
    const valid=()=>unit===adminUnit&&ticket===generation&&call===googleDriveAdminSeq&&siteAdminMode&&!el("google-drive-admin-panel").hidden;
    if(!file||file.size>3500||!/\.json$/i.test(file.name)){googleDriveFeedback("Choose a service-account JSON file under 3.5 KB.","error");return;}
    googleDriveAdminBusy=true;
    googleDriveFeedback("Encrypting and saving credentials...");
    googleDriveUpdateButtons();
    try{
      const credentialJson=await file.text();
      if(!valid())return;
      const {data,error}=await client.functions.invoke("resource-document-sources",{body:{action:"credential-upload",unit_id:unit,credential_json:credentialJson}});
      if(!valid())return;
      if(error||data?.status!=="unverified_unit"||typeof data.service_account_email!=="string")throw Error("Upload failed");
      el("google-drive-email").textContent=data.service_account_email;
      googleDriveSetState("unverified_unit");
      el("google-drive-credential-file").value="";
      googleDriveFeedback("JSON credentials uploaded successfully. Click Verify Pending Credentials.","success");
    }catch{if(valid())googleDriveFeedback("Unable to save credentials. Check the JSON file and try again.","error");}
    finally{if(valid()){googleDriveAdminBusy=false;googleDriveUpdateButtons();}}
  });
  el("google-drive-credential-verify").addEventListener("click",async()=>{
    if(!siteAdminMode||!adminUnit||googleDriveAdminBusy||!["unverified_unit","authentication_failed"].includes(googleDriveAdminState)||el("google-drive-admin-panel").hidden)return;
    const unit=adminUnit,ticket=generation,call=googleDriveAdminSeq;
    const valid=()=>unit===adminUnit&&ticket===generation&&call===googleDriveAdminSeq&&siteAdminMode&&!el("google-drive-admin-panel").hidden;
    googleDriveAdminBusy=true;
    googleDriveFeedback("Verifying Google authentication...");
    googleDriveUpdateButtons();
    try{
      const {data,error}=await client.functions.invoke("resource-document-sources",{body:{action:"credential-verify",unit_id:unit}});
      if(!valid())return;
      if(error||!["connected","authentication_failed"].includes(data?.status))throw Error("Verification failed");
      el("google-drive-email").textContent=typeof data.service_account_email==="string"?data.service_account_email:"";
      googleDriveSetState(data.status);
      if(data.status==="connected"){
        el("google-drive-credential-file").value="";
        googleDriveFeedback("Google credentials verified and enabled for this unit. Test folder access next.","success");
      }else googleDriveFeedback("Google authentication failed. Check the service account and key, then retry.","error");
    }catch{if(valid())googleDriveFeedback("Unable to verify the uploaded credentials. Try again.","error");}
    finally{if(valid()){googleDriveAdminBusy=false;googleDriveUpdateButtons();}}
  });
  function clearGoogleCalendarAdmin(){
    googleCalendarAdminSeq++;googleCalendarAdminBusy=false;googleCalendarAdminState=null;
    el("google-calendar-url").value="";el("google-calendar-enabled").checked=false;
    el("google-calendar-summary").textContent="";message("google-calendar-status","");
    for(const id of ["google-calendar-url","google-calendar-enabled","google-calendar-save","google-calendar-sync"])el(id).disabled=true;
  }
  function googleCalendarAdminValid(ticket,unit,call){return ticket===generation&&unit===adminUnit&&call===googleCalendarAdminSeq&&!el("google-calendar-admin-panel").hidden;}
  function renderGoogleCalendarAdmin(){
    const s=googleCalendarAdminState,ready=!!s&&!googleCalendarAdminBusy;
    el("google-calendar-enabled").checked=!!s?.enabled||!!s&&!s.configured;
    el("google-calendar-url").placeholder=s?.configured?"A private address is saved (leave blank to retain it)":"Paste the private iCal address";
    el("google-calendar-summary").textContent=s?(s.configured?(s.enabled?"Enabled":"Disabled"):"Not configured")+" · "+(s.refreshed_at?"Last synced "+new Date(s.refreshed_at).toLocaleString("en-US",{timeZone:"America/New_York"})+" ET · "+s.event_count+" cached events":"Not synced yet"):"";
    for(const id of ["google-calendar-url","google-calendar-enabled","google-calendar-save"])el(id).disabled=!ready;
    el("google-calendar-sync").disabled=!ready||!s?.enabled;
  }
  async function loadGoogleCalendarAdmin(ticket){
    clearGoogleCalendarAdmin();const unit=adminUnit,call=googleCalendarAdminSeq;
    if(!unit||el("google-calendar-admin-panel").hidden)return;
    message("google-calendar-status","Loading calendar settings…");
    try{
      const {data,error}=await client.rpc("get_toolbox_google_calendar_settings",{p_unit_id:unit});
      if(!googleCalendarAdminValid(ticket,unit,call))return;
      if(error||typeof data?.configured!=="boolean"||typeof data?.enabled!=="boolean")throw Error();
      googleCalendarAdminState=data;message("google-calendar-status","");
    }catch{if(googleCalendarAdminValid(ticket,unit,call))message("google-calendar-status","Calendar settings are unavailable. Confirm the database migration is deployed.",true);}
    finally{if(googleCalendarAdminValid(ticket,unit,call))renderGoogleCalendarAdmin();}
  }
  el("google-calendar-save").addEventListener("click",async()=>{
    const s=googleCalendarAdminState,unit=adminUnit,ticket=generation,call=googleCalendarAdminSeq;
    if(!s||googleCalendarAdminBusy||!unit||!googleCalendarAdminValid(ticket,unit,call))return;
    const url=el("google-calendar-url").value.trim(),enabled=el("google-calendar-enabled").checked;
    if((enabled&&!s.configured&&!url)||(url&&!/^https:\/\/calendar\.google\.com\/calendar\/ical\/[A-Za-z0-9_@.+%~-]+\/private-[A-Za-z0-9_-]{16,128}\/basic\.ics$/.test(url))){message("google-calendar-status","Enter the Secret address in iCal format from the troop Google Calendar.",true);return;}
    if(s.configured&&(url||enabled!==s.enabled)&&!window.confirm("Change the Google Calendar settings? The Google event cache will be cleared if the source or enabled state changes. BAND and saved meal plans will remain."))return;
    googleCalendarAdminBusy=true;el("google-calendar-url").value="";renderGoogleCalendarAdmin();message("google-calendar-status","Saving settings…");
    try{
      const {data,error}=await client.rpc("save_toolbox_google_calendar_settings",{p_unit_id:unit,p_feed_url:url||null,p_enabled:enabled});
      if(!googleCalendarAdminValid(ticket,unit,call))return;
      if(error||typeof data?.configured!=="boolean")throw Error();
      dashboard.invalidate("google-calendar");dashboardCache()?.invalidatePrefix("annual:google:");googleCalendarAdminState=data;message("google-calendar-status",data.enabled?"Settings saved. Select Sync Now to import events.":"Google Calendar disabled. BAND remains active.");
    }catch{if(googleCalendarAdminValid(ticket,unit,call))message("google-calendar-status","Could not save settings. Check the private address and administrator access.",true);}
    finally{if(googleCalendarAdminValid(ticket,unit,call)){googleCalendarAdminBusy=false;renderGoogleCalendarAdmin();}}
  });
  el("google-calendar-sync").addEventListener("click",async()=>{
    const unit=adminUnit,ticket=generation,call=googleCalendarAdminSeq;
    if(!googleCalendarAdminState?.enabled||googleCalendarAdminBusy||!googleCalendarAdminValid(ticket,unit,call))return;
    googleCalendarAdminBusy=true;renderGoogleCalendarAdmin();message("google-calendar-status","Syncing Google Calendar…");
    try{
      const {data,error}=await client.functions.invoke("google-calendar-refresh",{body:{unit_id:unit,mode:"force"}});
      if(!googleCalendarAdminValid(ticket,unit,call))return;
      if(error)throw Error();
      if(data?.status==="busy"){message("google-calendar-status","A sync is already in progress. Retry shortly.");return;}
      if(data?.status!=="updated")throw Error();
      const result=await client.rpc("get_toolbox_google_calendar_settings",{p_unit_id:unit});
      if(!googleCalendarAdminValid(ticket,unit,call))return;
      if(result.error)throw Error();
      dashboard.invalidate("google-calendar");dashboardCache()?.invalidatePrefix("annual:google:");googleCalendarAdminState=result.data;message("google-calendar-status","Imported "+data.event_count+" Google Calendar events.");
    }catch{if(googleCalendarAdminValid(ticket,unit,call))message("google-calendar-status","Sync failed. Check that the Google Calendar Edge Function is deployed and the private address is valid. Previous events are retained.",true);}
    finally{if(googleCalendarAdminValid(ticket,unit,call)){googleCalendarAdminBusy=false;renderGoogleCalendarAdmin();}}
  });

  let scoutbookCalendarAdminSeq=0,scoutbookCalendarAdminBusy=false,scoutbookCalendarAdminState=null;
  function clearScoutbookCalendarAdmin(){
    scoutbookCalendarAdminSeq++;scoutbookCalendarAdminBusy=false;scoutbookCalendarAdminState=null;
    el("scoutbook-calendar-url").value="";el("scoutbook-calendar-enabled").checked=false;
    el("scoutbook-calendar-summary").textContent="";message("scoutbook-calendar-status","");
    for(const id of ["scoutbook-calendar-url","scoutbook-calendar-enabled","scoutbook-calendar-save","scoutbook-calendar-sync"])el(id).disabled=true;
  }
  function scoutbookCalendarAdminValid(ticket,unit,call){return ticket===generation&&unit===adminUnit&&call===scoutbookCalendarAdminSeq&&!el("scoutbook-calendar-admin-panel").hidden;}
  function renderScoutbookCalendarAdmin(){
    const s=scoutbookCalendarAdminState,ready=!!s&&!scoutbookCalendarAdminBusy;
    el("scoutbook-calendar-enabled").checked=!!s?.enabled||!!s&&!s.configured;
    el("scoutbook-calendar-url").placeholder=s?.configured?"A subscription address is saved (leave blank to retain it)":"Paste the Scoutbook calendar URL";
    el("scoutbook-calendar-summary").textContent=s?(s.configured?(s.enabled?"Enabled":"Disabled"):"Not configured")+" · "+(s.refreshed_at?"Last synced "+new Date(s.refreshed_at).toLocaleString("en-US",{timeZone:"America/New_York"})+" ET · "+s.event_count+" cached events":"Not synced yet"):"";
    for(const id of ["scoutbook-calendar-url","scoutbook-calendar-enabled","scoutbook-calendar-save"])el(id).disabled=!ready;
    el("scoutbook-calendar-sync").disabled=!ready||!s?.enabled;
  }
  async function loadScoutbookCalendarAdmin(ticket){
    clearScoutbookCalendarAdmin();const unit=adminUnit,call=scoutbookCalendarAdminSeq;
    if(!unit||el("scoutbook-calendar-admin-panel").hidden)return;
    message("scoutbook-calendar-status","Loading calendar settings…");
    try{
      const {data,error}=await client.rpc("get_toolbox_scoutbook_calendar_settings",{p_unit_id:unit});
      if(!scoutbookCalendarAdminValid(ticket,unit,call))return;
      if(error||typeof data?.configured!=="boolean"||typeof data?.enabled!=="boolean")throw Error();
      scoutbookCalendarAdminState=data;message("scoutbook-calendar-status","");
    }catch{if(scoutbookCalendarAdminValid(ticket,unit,call))message("scoutbook-calendar-status","Calendar settings are unavailable. Confirm the database migration is deployed.",true);}
    finally{if(scoutbookCalendarAdminValid(ticket,unit,call))renderScoutbookCalendarAdmin();}
  }
  el("scoutbook-calendar-save").addEventListener("click",async()=>{
    const s=scoutbookCalendarAdminState,unit=adminUnit,ticket=generation,call=scoutbookCalendarAdminSeq;
    if(!s||scoutbookCalendarAdminBusy||!unit||!scoutbookCalendarAdminValid(ticket,unit,call))return;
    const url=el("scoutbook-calendar-url").value.trim(),enabled=el("scoutbook-calendar-enabled").checked;
    if((enabled&&!s.configured&&!url)||(url&&!/^https:\/\/api\.scouting\.org\/advancements\/events\/calendar\/[0-9]{1,20}$/.test(url))){message("scoutbook-calendar-status","Enter the Scoutbook calendar subscription URL.",true);return;}
    if(s.configured&&(url||enabled!==s.enabled)&&!window.confirm("Change the Scoutbook Calendar settings? The Scoutbook event cache will be cleared if the source or enabled state changes. BAND, Google Calendar and saved meal plans will remain."))return;
    scoutbookCalendarAdminBusy=true;el("scoutbook-calendar-url").value="";renderScoutbookCalendarAdmin();message("scoutbook-calendar-status","Saving settings…");
    try{
      const {data,error}=await client.rpc("save_toolbox_scoutbook_calendar_settings",{p_unit_id:unit,p_feed_url:url||null,p_enabled:enabled});
      if(!scoutbookCalendarAdminValid(ticket,unit,call))return;
      if(error||typeof data?.configured!=="boolean")throw Error();
      dashboard.invalidate("scoutbook-calendar");dashboardCache()?.invalidatePrefix("annual:scoutbook:");scoutbookCalendarAdminState=data;message("scoutbook-calendar-status",data.enabled?"Settings saved. Select Sync Now to import events.":"Scoutbook Calendar disabled. Other calendars remain active.");
    }catch{if(scoutbookCalendarAdminValid(ticket,unit,call))message("scoutbook-calendar-status","Could not save settings. Check the subscription address and administrator access.",true);}
    finally{if(scoutbookCalendarAdminValid(ticket,unit,call)){scoutbookCalendarAdminBusy=false;renderScoutbookCalendarAdmin();}}
  });
  el("scoutbook-calendar-sync").addEventListener("click",async()=>{
    const unit=adminUnit,ticket=generation,call=scoutbookCalendarAdminSeq;
    if(!scoutbookCalendarAdminState?.enabled||scoutbookCalendarAdminBusy||!scoutbookCalendarAdminValid(ticket,unit,call))return;
    scoutbookCalendarAdminBusy=true;renderScoutbookCalendarAdmin();message("scoutbook-calendar-status","Syncing Scoutbook Calendar…");
    try{
      const {data,error}=await client.functions.invoke("scoutbook-calendar-refresh",{body:{unit_id:unit,mode:"force"}});
      if(!scoutbookCalendarAdminValid(ticket,unit,call))return;
      if(error)throw Error();
      if(data?.status==="busy"){message("scoutbook-calendar-status","A sync is already in progress. Retry shortly.");return;}
      if(data?.status!=="updated")throw Error();
      const result=await client.rpc("get_toolbox_scoutbook_calendar_settings",{p_unit_id:unit});
      if(!scoutbookCalendarAdminValid(ticket,unit,call))return;
      if(result.error)throw Error();
      dashboard.invalidate("scoutbook-calendar");dashboardCache()?.invalidatePrefix("annual:scoutbook:");scoutbookCalendarAdminState=result.data;message("scoutbook-calendar-status","Imported "+data.event_count+" Scoutbook Calendar events.");
    }catch{if(scoutbookCalendarAdminValid(ticket,unit,call))message("scoutbook-calendar-status","Sync failed. Check that the Scoutbook Calendar Edge Function is deployed and the subscription address is valid. Previous events are retained.",true);}
    finally{if(scoutbookCalendarAdminValid(ticket,unit,call)){scoutbookCalendarAdminBusy=false;renderScoutbookCalendarAdmin();}}
  });

  for(const b of document.querySelectorAll("[data-admin-calendar-back]"))b.addEventListener("click",()=>openPanel("calendar-sources-admin-panel","sources","admin"));

  function clearMyScouts(resetUnit=false) {
    familyLoad++;
    if(resetUnit)familyUnit=null;
    personalDashboard.clearFamily();
    message("my-scouts-message","");
    el("my-scouts-refresh").disabled=false;
  }
  async function loadMyScouts(ticket,preferredScoutId=null) {
    clearMyScouts(false);
    const label=personalDashboardLabel();
    el("my-scouts-title").textContent=label;
    el("my-scouts-eyebrow").textContent=ownScoutId?"Personal dashboard":"Family dashboard";
    el("my-scouts-description").textContent=ownScoutId?"Your advancement, responsibilities and activity preparation.":"Parent Dashboard · Advancement, responsibilities and activity preparation for your linked Scouts.";
    el("family-personal-dashboard").setAttribute("aria-label",label);
    if(ownScoutId){
      if(ticket===generation&&mealUnit&&currentUser&&allowedPanels.has("my-scouts-panel")&&!el("my-scouts-panel").hidden){
        personalDashboard.openTrail(headerMemberName);
        void loadBand(ticket,false);
      }
      return;
    }
    const call=familyLoad, unit=familyUnit, user=currentUser;
    const valid=()=>ticket===generation && call===familyLoad && unit===familyUnit &&
      user===currentUser && !el("my-scouts-panel").hidden;
    if(!unit||!user||!valid())return;
    el("my-scouts-refresh").disabled=true;
    message("my-scouts-message","Checking family permissions...");
    try {
      // Recheck the current role even for adults who also have staff access.
      const [role,link]=await Promise.all([
        client.from("user_roles").select("role_code").eq("unit_id",unit).eq("profile_id",user).eq("role_code","parent").maybeSingle(),
        client.from("member_accounts").select("member_id").eq("unit_id",unit).eq("profile_id",user).maybeSingle()
      ]);
      if(!valid())return;
      if(role.error||link.error)throw Error("Permission check failed");
      if(!role.data||!link.data){
        message("my-scouts-message","Parent or guardian access is not currently assigned.",true);
        return;
      }
      const own=await client.from("members").select("id").eq("unit_id",unit).eq("id",link.data.member_id).eq("active",true).eq("member_type","adult").maybeSingle();
      if(!valid())return;
      if(own.error)throw Error("Member check failed");
      if(!own.data){message("my-scouts-message","Active adult membership could not be verified.",true);return;}
      // Explicitly filter to the signed-in adult's relationships. Staff RLS
      // may expose a larger roster, but it must never populate this view.
      const links=await client.from("family_relationships")
        .select("scout_member_id,relationship_type",{count:"exact"})
        .eq("unit_id",unit).eq("adult_member_id",own.data.id).in("relationship_type",["parent","guardian"]).limit(500);
      if(!valid())return;
      if(links.error||links.count!==(links.data||[]).length)throw Error("Family records incomplete");
      const relationMap=new Map((links.data||[]).map(r=>[r.scout_member_id,r.relationship_type]));
      if(!relationMap.size){message("my-scouts-message","No active linked Scouts found.");return;}
      const scouts=await client.from("members").select("id,display_name",{count:"exact"})
        .eq("unit_id",unit).eq("active",true).eq("member_type","youth")
        .in("id",[...relationMap.keys()]).order("display_name").limit(500);
      if(!valid())return;
      if(scouts.error||scouts.count!==(scouts.data||[]).length)throw Error("Scout records incomplete");
      const targets=window.BasecampPersonalDashboardRules.familyTargets(scouts.data||[],relationMap);
      if(targets.length!==(scouts.data||[]).length)throw Error("Unexpected Scout");
      personalDashboard.openFamily(targets,preferredScoutId);
      if(targets.length)void loadBand(ticket,false);
      const count=(scouts.data||[]).length;
      message("my-scouts-message",count?count+" active linked Scout"+(count===1?"":"s")+(preferredScoutId&&!targets.some(s=>s.id===preferredScoutId)?" · Previously selected Scout is no longer linked.":""):"No active linked Scouts found.");
    } catch {
      if(valid()){
        personalDashboard.clearFamily();
        message("my-scouts-message","Unable to verify family records. Refresh or contact an administrator.",true);
      }
    } finally {if(valid())el("my-scouts-refresh").disabled=false;}
  }
  el("my-scouts-refresh").addEventListener("click",()=>void loadMyScouts(generation));

  async function loadOwnRequests(userId, ticket) {
    const {data,error} = await client.from("access_requests")
      .select("assigned_role,status,requested_at").eq("profile_id",userId)
      .order("requested_at",{ascending:false}).limit(50);
    if (ticket !== generation) return;
    showRequests("own-requests", data || [], error ? "Unable to load requests." : "No requests submitted.");
  }
  function setAdminBusy(value) {
    adminBusy = value;
    el("member-create").disabled = value || !adminLoaded;
    el("admin-refresh").disabled = value;
    for (const control of el("admin-panel").querySelectorAll("button,select,input")) {
      control.disabled = value || control.dataset.unavailable === "true" || (control.id === "member-create" && !adminLoaded);
    }
  }

  function closeManage() {
    const dialog = el("manage-dialog");
    if (dialog.open) dialog.close();
    for (const id of ["manage-title","manage-email","manage-summary","manage-tabs","manage-message","manage-content"]) el(id).textContent = "";
  }
  function clearDirectory(resetFilters = false) {
    closeManage();
    directoryRows = [];
    directoryRoster = [];
    directoryLinked = new Set();
    directoryPermanentAdmin=null;directoryAdminProtectionReady=false;directoryAdminProtectionAvailable=false;
    directoryFamilies = [];
    directoryMemberMap = new Map();
    directoryConsent = new Map();
    el("directory-body").replaceChildren();
    el("inactive-directory-body").replaceChildren();
    el("family-directory").replaceChildren();
    el("inactive-family-directory").replaceChildren();
    el("inactive-adult-directory").replaceChildren();
    el("inactive-adult-directory").hidden=true;
    el("inactive-family-directory").hidden=true;
    el("directory-count").textContent = "No records loaded.";
    el("inactive-directory-count").textContent = "No records loaded.";
    if (resetFilters) {
      expandedScoutFamilies.clear();
      inactiveScoutFamiliesExpanded=false;
      inactiveAdultFamiliesExpanded=false;
      for (const id of filterIds) el(id).value = "";
      el("directory-view").value = "family";
      setDirectoryView("family");
    }
  }
  function requestManageClose(){
    if(adminBusy||el("manage-dialog").querySelector('[data-role-change-saving="true"]'))return;
    if(el("manage-dialog").querySelector('[data-role-change-pending="true"]')&&!window.confirm("Discard the unsaved role change?"))return;
    closeManage();
  }
  el("manage-close").addEventListener("click",requestManageClose);
  el("manage-dialog").addEventListener("cancel",event=>{event.preventDefault();requestManageClose();});

  function requestState(row) {
    return row.requests.some(r=>r.request_status==="pending") ? "pending" : row.requests[0]?.request_status || "none";
  }
  function linkState(row) {
    return row.member ? (row.profileId ? "linked" : "unlinked") : "applicant";
  }
  function memberState(row) {
    return row.member ? (row.member.active ? "active" : "inactive") : "none";
  }
  function memberType(row) { return row.member?.member_type || "none"; }
  function displayState(code) {
    return ({active:"Active",inactive:"Inactive",linked:"Linked",unlinked:"Not linked",applicant:"Applicant only",pending:"Pending",approved:"Approved",denied:"Denied",none:"—"})[code] || code;
  }
  function familyLinks(memberId) {
    if(!memberId)return [];
    return directoryFamilies.filter(r=>r.adult_member_id===memberId||r.scout_member_id===memberId);
  }
  function familyOther(link,memberId) {
    return directoryMemberMap.get(link.adult_member_id===memberId?link.scout_member_id:link.adult_member_id);
  }
  function setDirectoryView(view) {
    const families=view==="family";
    el("family-directory").hidden=!families;
    el("inactive-adult-directory").hidden=!families;
    el("inactive-family-directory").hidden=true;
    el("family-view-note").hidden=!families;
    el("unlinked-view-note").hidden=view!=="unlinked";
    el("directory-table-region").hidden=families;
    el("inactive-directory-section").hidden=families;
    el("directory-request-note").hidden=families;
  }
  function needsLinkReview(row) {
    if(linkState(row)!=="linked")return true;
    if(row.roles.includes("parent")&&!eligibleParent(row.member))return true;
    return row.member?.member_type==="youth"&&!familyLinks(row.member.id).some(r=>
      r.scout_member_id===row.member.id&&directoryMemberMap.get(r.adult_member_id)?.active===true);
  }
  // A family card is keyed by the Scout's member ID, never an adult or login.
  // Filters select whole families; linked adults remain visible even when only
  // the Scout or one adult matched, so a relationship cannot appear to move.
  function buildScoutFamilies(rows,matching,relationships) {
    const byMember=new Map(rows.filter(r=>r.member).map(r=>[r.member.id,r]));
    const matchSet=new Set(matching);
    const byScout=new Map();
    for(const link of relationships){
      const adult=byMember.get(link.adult_member_id);
      if(!adult||adult.member.member_type!=="adult")continue;
      if(!byScout.has(link.scout_member_id))byScout.set(link.scout_member_id,[]);
      byScout.get(link.scout_member_id).push({row:adult,link});
    }
    const families=rows.filter(row=>row.member?.member_type==="youth").map(row=>{
      const adults=(byScout.get(row.member.id)||[]).slice().sort((a,b)=>
        a.row.name.localeCompare(b.row.name)||a.row.member.id.localeCompare(b.row.member.id));
      return {row,adults};
    });
    // Keep every adult with no recorded Scout relationship visible in Families.
    // Accounts without member records also need a path to Manage.
    const linkedAdults=new Set(families.flatMap(f=>f.adults.map(a=>a.row.member.id)));
    const standalone=rows.filter(r=>r.member?.member_type==="adult"&&!linkedAdults.has(r.member.id));
    const accounts=rows.filter(r=>!r.member);
    return {total:families.length,visible:families.filter(f=>
      matchSet.has(f.row)||f.adults.some(a=>matchSet.has(a.row))),
      standaloneTotal:standalone.length,standalone:standalone.filter(r=>matchSet.has(r)),
      accountTotal:accounts.length,accounts:accounts.filter(r=>matchSet.has(r))};
  }
  function renderScoutFamilies(rows,matching) {
    const root=el("family-directory"),inactiveRoot=el("inactive-family-directory"),inactiveAdultRoot=el("inactive-adult-directory");
    root.replaceChildren();inactiveRoot.replaceChildren();inactiveAdultRoot.replaceChildren();inactiveRoot.hidden=true;inactiveAdultRoot.hidden=true;
    const {total,visible,standaloneTotal,standalone,accountTotal,accounts}=buildScoutFamilies(rows,matching,directoryFamilies);
    const node=(tag,cls,text)=>{
      const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;
    };
    const manage=(row)=>{
      const b=node("button","secondary family-directory-manage","Manage");b.type="button";
      b.disabled=adminBusy||!adminLoaded;
      b.setAttribute("aria-label","Manage "+row.name);
      b.addEventListener("click",()=>openManage(row,generation));return b;
    };
    const accountStatus=row=>row.profileId?"Linked account":"No linked login";
    const membership=row=>{
      const n=node("span","family-directory-state",row.member.active?"Active":"Inactive");
      n.dataset.state=row.member.active?"active":"inactive";return n;
    };
    const roleText=row=>row.roles.length?row.roles.map(label).join(" · "):"No assigned roles";
    el("directory-count").textContent=adminLoaded?"Showing "+visible.length+" of "+total+" Scout families · "+standalone.length+" of "+standaloneTotal+" adults without linked Scouts · "+accounts.length+" of "+accountTotal+" other accounts":"No records loaded.";
    if(!visible.length&&!standalone.length&&!accounts.length){
      root.append(node("p","family-directory-empty",adminLoaded?"No families, standalone adults or other accounts match these filters.":"No records loaded."));
      return;
    }
    function renderStandalone(subset,title,destination){
      if(!subset.length)return;
      const section=node("section","family-directory-section family-directory-standalone");
      section.append(node("h3","family-directory-section-title",title+" ("+subset.length+")"));
      const grid=node("div","family-directory-grid");
      for(const row of subset){
        const card=node("article","family-directory-card"),top=node("header","family-directory-card-header family-directory-standalone-header"),identity=node("div","family-directory-identity");
        identity.append(node("strong","family-directory-scout-name",row.name));
        const detail=row.member?[accountStatus(row),roleText(row)]:["No member record",roleText(row),"Request: "+displayState(requestState(row))];
        identity.append(node("span","family-directory-meta",detail.join(" · ")));
        if(row.email)identity.append(node("span","family-directory-meta",row.email));
        const state=row.member?membership(row):node("span","family-directory-state",displayState(requestState(row)));
        top.append(identity,state,manage(row));card.append(top);grid.append(card);
      }
      section.append(grid);destination.append(section);
      if(destination===inactiveRoot)inactiveRoot.hidden=false;
    }
    for(const active of [true,false]){
      const subset=visible.filter(f=>f.row.member.active===active);
      if(!subset.length)continue;
      const section=node("section","family-directory-section");
      const grid=node("div","family-directory-grid");
      if(!active){
        section.classList.add("family-directory-inactive");
        grid.id="inactive-scout-families";
        const heading=node("h3","family-directory-section-title");
        const disclosure=node("button","family-directory-inactive-toggle");
        disclosure.type="button";
        disclosure.setAttribute("aria-controls",grid.id);
        const chevron=node("span","family-directory-chevron");chevron.setAttribute("aria-hidden","true");
        disclosure.append(chevron,node("span","","Inactive Scouts ("+subset.length+")"));
        const update=()=>{
          grid.hidden=!inactiveScoutFamiliesExpanded;
          disclosure.setAttribute("aria-expanded",String(inactiveScoutFamiliesExpanded));
        };
        disclosure.disabled=adminBusy;
        disclosure.addEventListener("click",()=>{
          if(adminBusy)return;
          inactiveScoutFamiliesExpanded=!inactiveScoutFamiliesExpanded;
          update();
        });
        update();
        heading.append(disclosure);section.append(heading);
      }
      for(const {row:scout,adults} of subset){
        const card=node("article","family-directory-card");
        const top=node("header","family-directory-card-header");
        const scoutId=scout.member.id;
        const body=node("div","family-directory-parents");
        body.id="family-parents-"+scoutId;
        const toggle=node("button","family-directory-toggle");
        toggle.type="button";toggle.setAttribute("aria-controls",body.id);
        const arrow=node("span","family-directory-chevron");arrow.setAttribute("aria-hidden","true");
        const title=node("span","family-directory-identity");
        title.append(node("strong","family-directory-scout-name",scout.name),
          node("span","family-directory-meta",adults.length+" linked "+(adults.length===1?"parent / guardian":"parents / guardians")+" · "+accountStatus(scout)));
        toggle.append(arrow,title);
        function updateExpanded(){
          const open=expandedScoutFamilies.has(scoutId);
          body.hidden=!open;toggle.setAttribute("aria-expanded",String(open));
        }
        toggle.addEventListener("click",()=>{
          if(adminBusy)return;
          if(expandedScoutFamilies.has(scoutId))expandedScoutFamilies.delete(scoutId);else expandedScoutFamilies.add(scoutId);
          updateExpanded();
        });
        updateExpanded();
        top.append(toggle,membership(scout),manage(scout));card.append(top);
        if(!adults.length)body.append(node("p","family-directory-empty","No parent or guardian linked."));
        for(const {row:adult,link} of adults){
          const line=node("div","family-directory-parent");
          const identity=node("div","family-directory-identity");
          const relation=link.relationship_type==="guardian"?"Guardian":"Parent";
          identity.append(node("strong","family-directory-parent-name",adult.name),
            node("p","family-directory-meta",[relation,accountStatus(adult),roleText(adult)].join(" · ")));
          line.append(identity,membership(adult),manage(adult));body.append(line);
        }
        card.append(body);grid.append(card);
      }
      section.append(grid);
      if(active)root.append(section);else{inactiveRoot.append(section);inactiveRoot.hidden=false;}
    }
    renderStandalone(standalone.filter(r=>r.member.active),"Adults without linked Scouts",root);
    renderStandalone(accounts,"Accounts without member records",root);
    renderInactiveAdults(matching.filter(r=>r.member?.member_type==="adult"&&!r.member.active),inactiveAdultRoot);
  }
  function renderInactiveAdults(rows,root) {
    if(!rows.length)return;
    const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
    const section=node("section","family-directory-section family-directory-inactive family-directory-standalone");
    const heading=node("h3","family-directory-section-title");
    const disclosure=node("button","family-directory-inactive-toggle");
    const grid=node("div","family-directory-grid");grid.id="inactive-adults";
    disclosure.type="button";disclosure.setAttribute("aria-controls",grid.id);
    const chevron=node("span","family-directory-chevron");chevron.setAttribute("aria-hidden","true");
    disclosure.append(chevron,node("span","","Inactive Adults ("+rows.length+")"));
    const update=()=>{grid.hidden=!inactiveAdultFamiliesExpanded;disclosure.setAttribute("aria-expanded",String(inactiveAdultFamiliesExpanded));};
    disclosure.disabled=adminBusy;
    disclosure.addEventListener("click",()=>{if(adminBusy)return;inactiveAdultFamiliesExpanded=!inactiveAdultFamiliesExpanded;update();});
    update();heading.append(disclosure);section.append(heading);
    const accountStatus=row=>row.profileId?"Linked account":"No linked login";
    const roleText=row=>row.roles.length?row.roles.map(label).join(" | "):"No assigned roles";
    for(const row of rows){
      const card=node("article","family-directory-card"),top=node("header","family-directory-card-header family-directory-standalone-header"),identity=node("div","family-directory-identity");
      identity.append(node("strong","family-directory-scout-name",row.name));
      identity.append(node("span","family-directory-meta",[accountStatus(row),roleText(row)].join(" | ")));
      if(row.email)identity.append(node("span","family-directory-meta",row.email));
      const links=familyLinks(row.member.id).filter(link=>link.adult_member_id===row.member.id).map(link=>{
        const scout=directoryMemberMap.get(link.scout_member_id);
        if(!scout)return null;
        return (link.relationship_type==="guardian"?"Guardian of ":"Parent of ")+scout.display_name+(scout.active?" (active)":" (inactive)");
      }).filter(Boolean);
      identity.append(node("span","family-directory-meta",links.length?links.join(" | "):"No linked Scouts"));
      const state=node("span","family-directory-state","Inactive");state.dataset.state="inactive";
      const manage=node("button","secondary family-directory-manage","Manage");manage.type="button";
      manage.disabled=adminBusy||!adminLoaded;manage.setAttribute("aria-label","Manage "+row.name);
      manage.addEventListener("click",()=>openManage(row,generation));
      top.append(identity,state,manage);card.append(top);grid.append(card);
    }
    section.append(grid);root.append(section);root.hidden=false;
  }
  function renderDirectory() {
    const query = el("directory-search").value.trim().toLowerCase();
    const role = el("directory-role").value;
    const type = el("directory-type").value;
    const state = el("directory-status").value;
    const link = el("directory-link").value;
    const request = el("directory-request").value;
    const family = el("directory-family").value;
    const rows = directoryRows.filter(row=>
      (!query || (row.name+" "+row.email+" "+row.requests.map(r=>r.applicant_name || "").join(" ")+" "+familyLinks(row.member?.id).map(r=>familyOther(r,row.member.id)?.display_name||"").join(" ")).toLowerCase().includes(query)) &&
      (!role || (role==="none" ? !row.roles.length : row.roles.includes(role))) &&
      (!type || memberType(row)===type) &&
      (!state || memberState(row)===state) &&
      (!link || linkState(row)===link) &&
      (!request || requestState(row)===request) &&
      (!family || (family==="linked" ? familyLinks(row.member?.id).length>0 : familyLinks(row.member?.id).length===0)));
    const view=el("directory-view").value;
    setDirectoryView(view);
    if(view==="family"){
      el("directory-body").replaceChildren();
      el("inactive-directory-body").replaceChildren();
      renderScoutFamilies(directoryRows,rows);
      return;
    }
    el("family-directory").replaceChildren();
    el("inactive-family-directory").replaceChildren();
    const eligibleRows=view==="unlinked"?directoryRows.filter(needsLinkReview):directoryRows;
    const selected=view==="unlinked"?rows.filter(needsLinkReview):rows;
    const current=selected.filter(row=>memberState(row)!=="inactive");
    const inactive=selected.filter(row=>memberState(row)==="inactive");
    const inactiveTotal=eligibleRows.filter(row=>memberState(row)==="inactive").length;
    el("directory-count").textContent="Showing "+current.length+" of "+(eligibleRows.length-inactiveTotal)+(view==="unlinked"?" records needing link review":" active members and applicant records");
    el("inactive-directory-count").textContent="Showing "+inactive.length+" of "+inactiveTotal+" inactive members";
    function cell(tr,value,stateCode) {
      const td=document.createElement("td");
      if(stateCode) {
        const span=document.createElement("span");span.className="pill";span.dataset.state=stateCode;span.textContent=value;td.append(span);
      } else td.textContent=value;
      tr.append(td);
      return td;
    }
    function renderRows(rows,body,empty){
    body.replaceChildren();
    for(const row of rows) {
      const tr=document.createElement("tr");
      const nameCell=cell(tr,row.name);
      // List all relationships for both sides, independent of row placement.
      // Grouping is visual only: no adult is designated the primary parent.
      if(row.member){
        const isAdult=row.member.member_type==="adult";
        const linked=familyLinks(row.member.id).map(link=>({link,member:familyOther(link,row.member.id)}))
          .filter(x=>x.member).sort((a,b)=>a.member.display_name.localeCompare(b.member.display_name)||a.member.id.localeCompare(b.member.id));
        if(linked.length){
          const caption=document.createElement("span");
          caption.className="family-caption";
          const describe=x=>x.member.display_name+" ("+(x.link.relationship_type==="guardian"?"Guardian":"Parent")+(x.member.active?"":", inactive")+")";
          caption.textContent=(isAdult?"Linked Scouts: ":"Parents / guardians: ")+linked.map(describe).join("; ");
          nameCell.append(caption);
        }
      }
      cell(tr,row.email || (row.profileId ? "Not available" : "—"));
      cell(tr,memberType(row)==="adult"?"Adult":memberType(row)==="youth"?"Scout":"—");
      cell(tr,row.roles.length?row.roles.map(label).join(", "):"None");
      cell(tr,displayState(memberState(row)),memberState(row));
      cell(tr,displayState(linkState(row)),linkState(row));
      cell(tr,displayState(requestState(row)),requestState(row));
      if(row.member?.member_type==="youth"){
        const state=directoryConsent.get(row.member.id);
        const captions={confirmed:"Confirmed",withdrawn:"Withdrawn",none:"Not recorded",unavailable:"Unavailable"};
        cell(tr,captions[state]||"Unavailable",state==="confirmed"?"active":state==="withdrawn"?"inactive":"none");
      } else cell(tr,"—");
      const familyCount=familyLinks(row.member?.id).length;
      cell(tr,row.member?String(familyCount):"—");
      const td=cell(tr,"");
      const manage=document.createElement("button");
      manage.type="button";manage.textContent="Manage";manage.className="secondary";
      manage.disabled=adminBusy || !adminLoaded;
      manage.setAttribute("aria-label","Manage "+row.name);
      manage.addEventListener("click",()=>openManage(row,generation));
      td.append(manage);body.append(tr);
    }
    if(!rows.length) {
      const tr=document.createElement("tr"),td=document.createElement("td");
      td.colSpan=10;td.textContent=adminLoaded?empty:"No records loaded.";tr.append(td);body.append(tr);
    }
    }
    renderRows(current,el("directory-body"),view==="unlinked"?"No records needing link review match these filters.":"No active members or applicant records match these filters.");
    renderRows(inactive,el("inactive-directory-body"),"No inactive members match these filters.");
  }
  for (const id of filterIds) el(id).addEventListener(id==="directory-search"?"input":"change",renderDirectory);
  el("directory-view").addEventListener("change",renderDirectory);
  el("directory-clear").addEventListener("click",()=>{for(const id of filterIds)el(id).value="";renderDirectory();});

  async function loadAdmin(ticket) {
    if(ticket===generation&&adminLoaded)dashboard.invalidate("counts");
    if (ticket !== generation || !adminUnit) return false;
    adminLoaded = false;
    clearDirectory();
    const unit = adminUnit;
    // Resolve the pinned account before listing roles: the designated verified
    // account may receive Admin on its first eligible binding.
    let protection;
    if(siteAdminMode)try{protection=await client.rpc("get_toolbox_admin_role_protection",{p_unit_id:unit});}catch{}
    if(ticket!==generation||adminUnit!==unit)return false;
    if(!protection?.error&&protection?.data&&typeof protection.data.ready==="boolean"){
      directoryAdminProtectionAvailable=true;
      directoryPermanentAdmin=typeof protection.data.permanent_profile_id==="string"?protection.data.permanent_profile_id:null;
      directoryAdminProtectionReady=protection.data.ready===true&&!!directoryPermanentAdmin;
    }
    const [requests,requestKeys,members,links,roles,families,approvalMail,systemMember] = await Promise.all([
      client.rpc("list_toolbox_access_requests",{p_unit_id:unit}),
      client.from("access_requests").select("id,profile_id",{count:"exact"}).eq("unit_id",unit).limit(500),
      client.from("members").select("id,display_name,member_type,active",{count:"exact"}).eq("unit_id",unit).order("display_name").limit(500),
      client.from("member_accounts").select("member_id,profile_id",{count:"exact"}).eq("unit_id",unit).limit(500),
      client.from("user_roles").select("profile_id,role_code",{count:"exact"}).eq("unit_id",unit).limit(500),
      client.from("family_relationships").select("adult_member_id,scout_member_id,relationship_type",{count:"exact"}).eq("unit_id",unit).limit(500),
      Promise.resolve(client.rpc("get_toolbox_approval_mail_status",{p_unit_id:unit})).catch(()=>null),
      Promise.resolve(client.rpc("get_toolbox_system_member",{p_unit_id:unit})).catch(()=>null)
    ]);
    if (ticket !== generation || adminUnit !== unit) return false;
    if ([requests,requestKeys,members,links,roles,families].some(r=>r.error)) {
      message("admin-message","Unable to load administrative records. Check access and refresh.",true);
      return false;
    }
    // Do not silently hide requests or account links because a server result is truncated.
    if ([requestKeys,members,links,roles,families].some(r=>r.count===null || r.count!==(r.data||[]).length)
      || (requestKeys.data||[]).length !== (requests.data||[]).length) {
      message("admin-message","Administrative record limit reached or records changed during loading. Refresh. Pagination is not implemented yet.",true);
      return false;
    }
    const roster = members.data || [];
    const linkMap = new Map((links.data||[]).map(row=>[row.member_id,row.profile_id]));
    const rolesByProfile = new Map();
    for(const r of roles.data||[]) {
      if(!rolesByProfile.has(r.profile_id)) rolesByProfile.set(r.profile_id,[]);
      rolesByProfile.get(r.profile_id).push(r.role_code);
    }
    const keyMap=new Map((requestKeys.data||[]).map(r=>[r.id,r.profile_id]));
    const byProfile=new Map();
    const rows=[];
    function newRow(profileId,member) {
      const row={profileId,member,name:member?.display_name || "Unnamed applicant",email:profileId===currentUser?el("account-email").textContent:"",roles:rolesByProfile.get(profileId)||[],requests:[]};
      rows.push(row);
      if(profileId)byProfile.set(profileId,row);
      return row;
    }
    for(const member of roster)newRow(linkMap.get(member.id)||null,member);
    for(const request of requests.data||[]) {
      const profileId=keyMap.get(request.request_id);
      if(!profileId) {
        message("admin-message","Request records changed during loading. Refresh before managing accounts.",true);
        return false;
      }
      const row=byProfile.get(profileId)||newRow(profileId,null);
      const mailState=approvalMail&&!approvalMail.error&&approvalMail.data&&typeof approvalMail.data==="object"?approvalMail.data[request.request_id]||"not-queued":"unavailable";
      row.requests.push({...request,approval_mail_state:mailState});
      if(!row.member)row.name=request.applicant_name||"Unnamed applicant";
      if(request.applicant_email)row.email=request.applicant_email;
    }
    // Include role-bearing accounts even if they have no request or member link.
    for(const profileId of rolesByProfile.keys())if(!byProfile.has(profileId))newRow(profileId,null);
    for(const row of rows)row.requests.sort((a,b)=>new Date(b.requested_at)-new Date(a.requested_at));
    rows.sort((a,b)=>a.name.localeCompare(b.name)||a.email.localeCompare(b.email));
    const memberMap=new Map(roster.map(m=>[m.id,m]));
    if((families.data||[]).some(r=>!memberMap.has(r.adult_member_id)||!memberMap.has(r.scout_member_id))) {
      message("admin-message","Family and membership records changed during loading. Refresh before managing accounts.",true);
      return false;
    }
    // Existing per-Scout history RPC: bounded parallel batches for this
    // limited approved roster. Do not infer consent from a failed read.
    const consent=new Map();
    const youth=roster.filter(m=>m.member_type==="youth");
    for(let i=0;i<youth.length;i+=8){
      await Promise.all(youth.slice(i,i+8).map(async m=>{
        try {
          const result=await client.rpc("list_toolbox_scout_consent",{p_unit_id:unit,p_scout_member_id:m.id,p_offset:0});
          consent.set(m.id,scoutConsentState(result));
        } catch {consent.set(m.id,"unavailable");}
      }));
      if(ticket!==generation||adminUnit!==unit)return false;
    }
    directoryConsent=consent;
    // Exclude the permanent system identity from all member/family directory views and pickers.
    // The account still signs in and retains Site Admin privileges; it is not a troop member.
    const systemId=typeof systemMember?.data==='string'&&!systemMember.error?systemMember.data:
      (directoryPermanentAdmin?roster.find(m=>linkMap.get(m.id)===directoryPermanentAdmin)?.id:null);
    directoryRows=rows.filter(row=>!(systemId&&row.member?.id===systemId)&&!(directoryPermanentAdmin&&row.profileId===directoryPermanentAdmin));
    directoryRoster=roster.filter(m=>m.id!==systemId);
    directoryFamilies=(families.data||[]).filter(f=>f.adult_member_id!==systemId&&f.scout_member_id!==systemId);
    directoryMemberMap=new Map(directoryRoster.map(m=>[m.id,m]));
    directoryLinked=new Set(linkMap.keys());
    adminLoaded=true;
    renderDirectory();
    void refreshPendingAccounts(true);
    return true;
  }

  function openManage(row,ticket,initialTab=null) {
    if(!adminLoaded||adminBusy||ticket!==generation)return;
    if(roleModel.protectedAccount(row.roles,row.profileId===currentUser,siteAdminMode)){message("admin-message","This administrative account is protected. Contact a Site Admin for changes.",true);return;}
    closeManage();
    for(const id of ["admin-message","lifecycle-message","member-message"])el(id).textContent="";
    el("manage-title").textContent=row.name;
    el("manage-email").textContent=row.email || (row.profileId?"Account email unavailable in this view.":"No linked account.");
    const content=el("manage-content"), nav=el("manage-tabs"), summary=el("manage-summary");
    const chip=(name,value,state)=>{
      const item=document.createElement("span");item.className="manage-chip";
      if(state)item.dataset.state=state;
      const caption=document.createElement("span");caption.textContent=name+": ";
      const strong=document.createElement("strong");strong.textContent=value;
      item.append(caption,strong);summary.append(item);
    };
    if(row.member){
      chip("Type",row.member.member_type==="youth"?"Scout":"Adult");
      chip("Membership",displayState(memberState(row)),memberState(row));
    }
    chip("Account",displayState(linkState(row)),linkState(row));
    chip("Roles",row.roles.length?row.roles.map(label).join(", "):"None");
    if(row.profileId&&row.profileId===directoryPermanentAdmin)chip("Protection","Permanent administrator","active");
    if(requestState(row)!=="none")chip("Request",displayState(requestState(row)),requestState(row));

    const tabs=[];
    let roleDraft=null;
    let adultDetails=null;
    let adultDetailsLoaded=false;
    function activate(tab,focus=false) {
      if(!tab||adminBusy||roleDraft?.isSaving())return;
      if(tab.key!=="roles"&&roleDraft?.hasPending()){
        if(!window.confirm("Discard the unsaved role change before leaving Roles?"))return;
        roleDraft.discard();
      }
      for(const item of tabs){
        const selected=item===tab;
        item.button.setAttribute("aria-selected",String(selected));
        item.button.tabIndex=selected?0:-1;
        item.panel.hidden=!selected;
      }
      if(tab.key==="adult-details"&&!adultDetailsLoaded){adultDetailsLoaded=true;void adultDetails.load();}
      content.scrollTop=0;
      if(focus)tab.button.focus();
      tab.button.scrollIntoView({block:"nearest",inline:"nearest"});
    }
    function addTab(key,title,body){
      const button=document.createElement("button");
      button.type="button";button.id="manage-tab-"+key;button.setAttribute("role","tab");
      button.textContent=title;button.setAttribute("aria-selected","false");button.tabIndex=-1;
      const panel=document.createElement("section");
      panel.id="manage-panel-"+key;panel.className="manage-tab-panel";
      panel.setAttribute("role","tabpanel");panel.setAttribute("aria-labelledby",button.id);
      panel.tabIndex=0;panel.hidden=true;
      button.setAttribute("aria-controls",panel.id);panel.append(body);
      const entry={key,button,panel};tabs.push(entry);
      button.addEventListener("click",()=>activate(entry,true));
      button.addEventListener("keydown",event=>{
        const i=tabs.indexOf(entry),n=tabs.length;
        const target={ArrowRight:(i+1)%n,ArrowLeft:(i+n-1)%n,Home:0,End:n-1}[event.key];
        if(target!==undefined){event.preventDefault();activate(tabs[target],true);}
      });
      nav.append(button);content.append(panel);
    }
    if(row.member){
      const {settings,roles,roleDraft:draft}=memberTools(row.member,row.roles,{self:row.profileId===currentUser,permanent:!!row.profileId&&row.profileId===directoryPermanentAdmin,profileId:row.profileId},ticket);
      roleDraft=draft;
      addTab("member","Member details",settings);
      addTab("roles","Roles",roles);
      if(row.member.member_type==="adult"&&row.member.active&&row.profileId!==directoryPermanentAdmin&&canDelegate("members")){
        const unit=adminUnit;
        adultDetails=window.createBasecampAdultTripDetails({client,unit,member:row.member,
          isCurrent:()=>ticket===generation&&adminUnit===unit&&el("manage-dialog").open});
        addTab("adult-details","Details",adultDetails.form);
      }
      addTab("family","Family ("+familyLinks(row.member.id).length+")",familyTools(row.member,ticket));
      if(row.member.member_type==="youth")settings.append(consentTools(row.member,ticket));
    }
    const requests=document.createElement("section");requests.className="manage-card";
    const heading=document.createElement("h3");heading.textContent="Access requests";requests.append(heading);
    const list=document.createElement("ul");list.className="request-list";requests.append(list);
    if(!row.requests.length){const li=document.createElement("li");li.textContent="No access requests.";list.append(li);}
    for(const request of row.requests)list.append(requestItem(request,ticket));
    const pending=row.requests.filter(r=>r.request_status==="pending").length;
    addTab("requests",pending?"Requests ("+pending+" pending)":"Requests ("+row.requests.length+")",requests);
    el("manage-dialog").showModal();
    activate(tabs.find(t=>t.key===initialTab)||tabs.find(t=>t.key==="member")||tabs.find(t=>t.key==="requests")||tabs[0],true);
  }

  function consentTools(member,ticket) {
    const section=document.createElement("section");section.className="guardian-permission";
    const heading=document.createElement("h3");heading.textContent="Guardian Permission";
    const status=document.createElement("p");status.className="status small";status.setAttribute("role","status");
    const summary=document.createElement("div");summary.className="guardian-permission-summary";
    const actions=document.createElement("div");actions.className="manage-compact-actions";
    const form=document.createElement("div");form.className="guardian-permission-form";form.hidden=true;
    const historyDetails=document.createElement("details");historyDetails.className="guardian-permission-history";
    const historyTitle=document.createElement("summary");historyTitle.textContent="Permission history";
    const history=document.createElement("div");
    const controls=document.createElement("div");controls.className="manage-compact-actions";
    const more=document.createElement("button");more.type="button";more.className="secondary";more.textContent="Load more history";more.hidden=true;
    const refresh=document.createElement("button");refresh.type="button";refresh.className="secondary";refresh.textContent="Refresh";
    controls.append(more,refresh);historyDetails.append(historyTitle,history,controls);
    section.append(heading,summary,actions,form,status,historyDetails);
    const unit=adminUnit;
    let records=[],loading=false,loaded=false,hasMore=false;
    const valid=()=>ticket===generation&&adminUnit===unit&&adminLoaded&&section.isConnected&&el("manage-dialog").open;
    const say=(text,error=false)=>{status.textContent=text;status.dataset.error=String(error);};
    const linked=familyLinks(member.id).map(r=>({link:r,adult:directoryMemberMap.get(r.adult_member_id)}))
      .filter(r=>r.link.scout_member_id===member.id&&r.adult?.active&&r.adult.member_type==="adult");
    function line(label,value,state){
      const row=document.createElement("div");row.className="guardian-permission-line";
      const name=document.createElement("span");name.textContent=label;
      const text=document.createElement("strong");text.textContent=value;
      if(state){text.className="manage-chip";text.dataset.state=state;}
      row.append(name,text);summary.append(row);
    }
    function draw(){
      summary.replaceChildren();actions.replaceChildren();form.replaceChildren();form.hidden=true;history.replaceChildren();
      more.hidden=!hasMore;more.disabled=loading;refresh.disabled=loading;
      if(!loaded){line("Status",loading?"Checking…":"Unavailable","inactive");return;}
      const latest=records[0];
      const confirmed=latest?.decision==="confirmed"&&latest.currently_linked&&latest.adult_active&&latest.scout_active;
      const caption=confirmed?"Confirmed":latest?.decision==="withdrawn"?"Withdrawn":latest?"Unavailable":"Not recorded";
      line("Status",caption,confirmed?"active":caption==="Withdrawn"?"inactive":"none");
      if(latest){line(confirmed?"Authorized by":latest.decision==="withdrawn"?"Withdrawn by":"Last recorded guardian",latest.adult_name);line("Date",new Date(latest.recorded_at).toLocaleDateString());}
      if(latest?.decision==="confirmed"){
        const withdraw=document.createElement("button");withdraw.type="button";withdraw.className="danger";withdraw.textContent="Withdraw Permission";
        withdraw.addEventListener("click",()=>changeConsent(member,latest.adult_member_id,latest.adult_name,false,ticket));actions.append(withdraw);
      }
      if(!confirmed&&member.active&&linked.length){
        const record=document.createElement("button");record.type="button";record.className="secondary";record.textContent="Record Permission";actions.append(record);
        record.addEventListener("click",()=>{form.hidden=!form.hidden;});
        const field=document.createElement("div");field.className="field";
        const select=document.createElement("select");select.id="consent-adult-"+member.id;
        const labelEl=document.createElement("label");labelEl.htmlFor=select.id;labelEl.textContent="Verified linked parent or guardian";
        select.append(new Option("Select adult",""));
        for(const {adult,link} of linked)select.append(new Option(adult.display_name+" · "+link.relationship_type,adult.id));
        field.append(labelEl,select);
        const checkLabel=document.createElement("label");checkLabel.className="family-verify";
        const check=document.createElement("input");check.type="checkbox";
        checkLabel.append(check,document.createTextNode("I independently verified actual guardian permission for this Scout to use Basecamp, including Basecamp's current data use, withdrawal and any required parental verification."));
        const save=document.createElement("button");save.type="button";save.textContent="Save Permission";
        save.addEventListener("click",()=>{
          const adult=linked.find(r=>r.adult.id===select.value)?.adult;
          if(!adult||!check.checked){say("Select a linked adult and confirm actual guardian permission.",true);return;}
          changeConsent(member,adult.id,adult.display_name,true,ticket);
        });
        form.append(field,checkLabel,save);
      }else if(!confirmed){
        const p=document.createElement("p");p.className="small";p.textContent="Recording permission requires an active Scout and an active linked parent or guardian.";actions.append(p);
      }
      if(!records.length){const p=document.createElement("p");p.className="small";p.textContent="No permission events recorded.";history.append(p);}
      for(const event of records){
        const row=document.createElement("div");row.className="consent-history-row";
        const h=document.createElement("strong");h.textContent=event.adult_name+" — "+(event.decision==="confirmed"?"Confirmed":"Withdrawn");
        const p=document.createElement("p");p.textContent=new Date(event.recorded_at).toLocaleString();
        const context=document.createElement("p");context.className="small";
        context.textContent="Current relationship: "+(event.currently_linked?"Linked":"Not linked")+" · Adult "+(event.adult_active?"active":"inactive")+" · Scout "+(event.scout_active?"active":"inactive");
        row.append(h,p,context);history.append(row);
      }
      historyTitle.textContent="Permission history ("+records.length+(hasMore?"+":"")+")";
    }
    async function load(reset){
      if(!valid()||loading||adminBusy)return;
      loading=true;
      if(reset){records=[];loaded=false;hasMore=false;}
      summary.replaceChildren();actions.replaceChildren();form.replaceChildren();form.hidden=true;history.replaceChildren();more.hidden=true;refresh.disabled=true;
      line("Status","Checking…");say("");
      try{
        const result=await client.rpc("list_toolbox_scout_consent",{p_unit_id:unit,p_scout_member_id:member.id,p_offset:records.length});
        if(!valid())return;
        if(result.error||!Array.isArray(result.data))throw Error("History unavailable");
        const ids=new Set(records.map(r=>r.event_id));
        if(result.data.some(r=>ids.has(r.event_id)))throw Error("History changed");
        records.push(...result.data);hasMore=result.data.length===100;loaded=true;say("");
      }catch{
        if(valid()){records=[];loaded=false;hasMore=false;say("Unable to verify guardian permission. Expand Permission history and Refresh.",true);}
      }finally{if(valid()){loading=false;draw();}}
    }
    refresh.addEventListener("click",()=>void load(true));more.addEventListener("click",()=>void load(false));
    queueMicrotask(()=>void load(true));
    return section;
  }
  async function changeConsent(member,adultId,adultName,confirmed,ticket){
    if(!adminUnit||!adminLoaded||adminBusy||ticket!==generation)return;
    if(!window.confirm("Record "+(confirmed?"verified parent or guardian permission":"permission withdrawal")+" from "+adultName+" for "+member.display_name+"? Withdrawal revokes the Scout role. Confirmation still requires separate role assignment."))return;
    const unit=adminUnit;
    setAdminBusy(true);
    message("lifecycle-message","Recording consent event...");
    try{
      const result=await client.rpc("record_toolbox_scout_consent",{p_unit_id:unit,p_scout_member_id:member.id,p_adult_member_id:adultId,p_confirmed:confirmed});
      if(ticket!==generation||unit!==adminUnit)return;
      if(result.error){message("lifecycle-message","Scout consent change failed. Refresh and verify eligibility.",true);return;}
      message("lifecycle-message",confirmed?"Scout consent recorded.":"Scout consent withdrawal recorded.");
      const refreshed=await loadAdmin(ticket);
      if(ticket===generation&&!refreshed)message("lifecycle-message","Consent event saved. Refresh before making another change.",true);
    }catch{
      if(ticket===generation){adminLoaded=false;message("lifecycle-message","Change or refresh status uncertain. Refresh before retrying.",true);}
    }finally{if(ticket===generation)setAdminBusy(false);}
  }

  function familyTools(member,ticket) {
    const section=document.createElement("section");
    section.className="family-section";
    const heading=document.createElement("h3");
    heading.textContent="Family relationships";
    const intro=document.createElement("p");
    intro.textContent="Link verified parents or guardians to Scouts. Scouts can have multiple linked parents or guardians; adding a relationship does not replace any existing relationship. Each adult needs their own approved account for access. A Scout does not need a login for a parent to manage their records.";
    section.append(heading,intro);
    const isAdult=member.member_type==="adult";
    const canChangeAdult=adult=>{const account=directoryRows.find(r=>r.member?.id===adult.id);return siteAdminMode||!(adult.id===ownAdultId||account?.profileId===currentUser||account?.roles?.some(r=>r==="admin"||r==="unit_admin"));};
    const links=familyLinks(member.id);
    const linkType=code=>code==="guardian"?"Guardian":"Parent";
    const counterpart=link=>familyOther(link,member.id);
    const name=m=>m.display_name;
    function labeledSelect(id,caption,options) {
      const field=document.createElement("div");
      field.className="field";
      const lab=document.createElement("label");
      lab.htmlFor=id;lab.textContent=caption;
      const select=document.createElement("select");
      select.id=id;
      for(const [value,title] of options)select.append(new Option(title,value));
      field.append(lab,select);
      return {field,select};
    }
    function confirmText(adult,scout,type) {
      return "Verify "+adult.display_name+" is the "+linkType(type).toLowerCase()+" of "+scout.display_name+" and save this verified relationship?";
    }
    function saveLink(adult,scout,type) {
      changeFamily("set_toolbox_family_relationship",adult.id,scout.id,type,
        confirmText(adult,scout,type),"Family relationship saved.",ticket);
    }
    if(!links.length) {
      const empty=document.createElement("p");
      empty.textContent="No family relationships recorded.";
      section.append(empty);
    }
    for(const link of links) {
      const other=counterpart(link);
      if(!other)continue;
      const adult=isAdult?member:other,scout=isAdult?other:member;
      const row=document.createElement("div");row.className="family-row";
      const person=document.createElement("strong");person.className="family-person";person.textContent=name(other);
      const state=document.createElement("span");state.className="family-state";
      state.textContent=linkType(link.relationship_type)+" · "+(other.active?"Active":"Inactive");
      row.append(person,state);
      if(!canChangeAdult(adult)){const note=document.createElement("p");note.className="small";note.textContent="Site Admin must manage administrator family relationships.";row.append(note);section.append(row);continue;}
      const actions=document.createElement("div");actions.className="actions";
      if(adult.active&&scout.active) {
        const {field,select}=labeledSelect("family-type-"+other.id,"Relationship type",[
          ["parent","Parent"],["guardian","Guardian"]]);
        select.value=link.relationship_type;
        row.append(field);
        const save=document.createElement("button");save.type="button";save.className="secondary";save.textContent="Save relationship";
        save.disabled=true;save.dataset.unavailable="true";
        select.addEventListener("change",()=>{const unchanged=select.value===link.relationship_type;save.disabled=adminBusy||unchanged;save.dataset.unavailable=String(unchanged);});
        save.addEventListener("click",()=>{
          if(select.value===link.relationship_type||adminBusy)return;
          saveLink(adult,scout,select.value);
        });
        actions.append(save);
      }
      const remove=document.createElement("button");remove.type="button";remove.className="danger";remove.textContent="Remove link";
      remove.addEventListener("click",()=>changeFamily("remove_toolbox_family_relationship",adult.id,scout.id,null,
        "Remove the family link between "+adult.display_name+" and "+scout.display_name+"? This removes access through that relationship and may revoke the Parent role if no active linked Scouts remain. Independent leader permissions are not affected.",
        "Family relationship removed.",ticket));
      actions.append(remove);row.append(actions);
      if(!isAdult){
        const adultAccount=directoryRows.find(r=>r.member?.id===adult.id);
        const adultRoles=adultAccount?.roles||[];
        const linked=!!adultAccount?.profileId&&directoryLinked.has(adult.id);
        const active=adult.active&&scout.active;
        const hasParent=adultRoles.includes("parent");
        const staff=adultRoles.includes("admin")||adultRoles.includes("leader");
        const protectedAdmin=adultRoles.includes("admin")&&(adultAccount.profileId===currentUser||!directoryAdminProtectionAvailable);
        const access=document.createElement("div");access.className="family-access-row";
        const status=document.createElement("span");status.className="family-access-status";
        status.dataset.ready=String(active&&linked&&(hasParent||staff));
        if(!active)status.textContent="Parent access unavailable — an active parent and Scout are required.";
        else if(!linked)status.textContent="Parent account not linked — the adult must sign in and have their access request approved.";
        else if(hasParent)status.textContent="Parent access enabled — the linked parent can manage this Scout.";
        else if(staff)status.textContent="Advancement access available through staff role. Parent role adds My Scouts access.";
        else status.textContent="Account linked — Parent / guardian role needed.";
        access.append(status);
        if(active&&linked&&!hasParent&&eligibleParent(adult)&&!protectedAdmin){
          const grant=document.createElement("button");grant.type="button";grant.className="secondary";grant.textContent="Enable Parent Access";
          grant.addEventListener("click",async()=>{
            if(!row.isConnected||!el("manage-dialog").open||ticket!==generation||adminBusy||!adminLoaded)return;
            const account=directoryRows.find(r=>r.member?.id===adult.id);
            const verifiedLink=familyLinks(scout.id).some(r=>r.adult_member_id===adult.id&&r.scout_member_id===scout.id&&["parent","guardian"].includes(r.relationship_type));
            if(!account?.profileId||account.profileId===currentUser||!verifiedLink||!eligibleParent(account.member)||!directoryMemberMap.get(scout.id)?.active||account.roles.includes("parent")){message("lifecycle-message","Refresh and verify the parent account and family relationship before assigning access.",true);return;}
            const isAdmin=account.roles.includes("admin");
            if(isAdmin&&!directoryAdminProtectionAvailable){message("lifecycle-message","Administrator protection must be verified before changing roles.",true);return;}
            const granted=await changeMember(isAdmin?"manage_toolbox_administrator_role":"grant_toolbox_member_role",isAdmin?{p_role_code:"parent",p_grant:true}:{p_role_code:"parent"},account.member,
              "Enable Parent / guardian access for "+adult.display_name+"? Confirm the linked adult account and all active verified Scout relationships. This grants access to their linked Scouts, not the entire troop.",
              "Parent access enabled for "+adult.display_name+".",ticket);
            if(granted&&ticket===generation&&adminLoaded&&!adminBusy){
              const fresh=directoryRows.find(r=>r.member?.id===scout.id);
              if(fresh){openManage(fresh,ticket,"family");message("lifecycle-message","Parent access enabled for "+adult.display_name+".");}
            }
          });
          access.append(grant);
        }
        if(adultAccount){
          const manage=document.createElement("button");manage.type="button";manage.className="secondary";manage.textContent="Manage Parent";
          manage.addEventListener("click",()=>{if(ticket===generation&&adminLoaded&&!adminBusy){const fresh=directoryRows.find(r=>r.member?.id===adult.id);if(fresh)openManage(fresh,ticket);}});
          access.append(manage);
        }
        row.append(access);
      }
      section.append(row);
    }
    if(!member.active) {
      const note=document.createElement("p");note.textContent="Reactivate this member before adding new relationships.";section.append(note);return section;
    }
    if(isAdult&&!canChangeAdult(member)){const note=document.createElement("p");note.className="small";note.textContent="Site Admin must manage this administrator's family relationships.";section.append(note);return section;}
    const already=new Set(links.map(r=>counterpart(r)?.id));
    const eligible=directoryRoster.filter(m=>m.active&&m.member_type===(isAdult?"youth":"adult")&&!already.has(m.id)&&(isAdult||canChangeAdult(m)));
    const add=document.createElement("div");add.className="family-add";
    const addTitle=document.createElement("h3");addTitle.textContent=isAdult?"Link a Scout":"Link a parent or guardian";
    add.append(addTitle);
    const {field:otherField,select:otherSelect}=labeledSelect("family-other-"+member.id,isAdult?"Scout":"Adult",[
      ["",isAdult?"Choose an active Scout":"Choose an active adult"],...eligible.map(m=>[m.id,name(m)])]);
    const {field:typeField,select:typeSelect}=labeledSelect("family-new-type-"+member.id,"Relationship type",[
      ["","Select relationship"],["parent","Parent"],["guardian","Guardian"]]);
    add.append(otherField,typeField);
    const verifyLabel=document.createElement("label");verifyLabel.className="family-verify";
    const verify=document.createElement("input");verify.type="checkbox";
    verifyLabel.append(verify,document.createTextNode("I verified this parent or guardian relationship."));
    add.append(verifyLabel);
    const submit=document.createElement("button");submit.type="button";submit.textContent="Add family link";
    submit.disabled=!eligible.length;submit.dataset.unavailable=String(!eligible.length);
    submit.addEventListener("click",()=>{
      const other=eligible.find(m=>m.id===otherSelect.value);
      if(!other||!["parent","guardian"].includes(typeSelect.value)||!verify.checked){
        message("lifecycle-message","Choose the member and relationship type, then confirm verification.",true);return;
      }
      saveLink(isAdult?member:other,isAdult?other:member,typeSelect.value);
    });
    add.append(submit);
    if(!eligible.length){const note=document.createElement("p");note.textContent="No eligible unlinked members of the required type. Use Add Member to create the verified membership record if needed.";add.append(note);}
    section.append(add);
    return section;
  }
  async function changeFamily(fn,adultId,scoutId,type,confirmation,success,ticket) {
    if(!adminUnit||!adminLoaded||adminBusy||ticket!==generation)return;
    if(!window.confirm(confirmation))return;
    setAdminBusy(true);
    message("lifecycle-message","Saving family relationship...");
    try {
      const args={p_unit_id:adminUnit,p_adult_member_id:adultId,p_scout_member_id:scoutId};
      if(type!==null)args.p_relationship_type=type;
      const {error}=await client.rpc(fn,args);
      if(ticket!==generation)return;
      if(error) {
        message("lifecycle-message",error.message==="Site Admin must manage administrator assignments and access"?error.message+".":"Family change failed. Refresh and verify the selected members and relationship.",true);
        return;
      }
      message("lifecycle-message",success);
      const refreshed=await loadAdmin(ticket);
      if(ticket===generation&&!refreshed)message("lifecycle-message",success+" Refresh before making another change.",true);
    } catch {
      if(ticket===generation){adminLoaded=false;message("lifecycle-message","Change or refresh status uncertain. Refresh before retrying.",true);}
    } finally {
      if(ticket===generation)setAdminBusy(false);
    }
  }

  // Names only help administrators find possible duplicates. UID is identity.
  function memberNameKey(value) {
    return String(value||"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
  }
  function sameNameMembers(name,type) {
    const key=memberNameKey(name);
    return key?directoryRoster.filter(m=>m.member_type===type&&memberNameKey(m.display_name)===key):[];
  }
  function memberChoiceLabel(m) {
    return m.display_name+" · "+(m.active?"Active":"Inactive")+" · "+(directoryLinked.has(m.id)?"Login linked":"No login linked")+" · UID "+m.id.slice(-8);
  }
  function confirmSeparateMember(name,type) {
    const matches=sameNameMembers(name,type);
    if(!matches.length)return true;
    return window.confirm("A membership record with this name already exists:\n\n"+matches.map(memberChoiceLabel).join("\n")+"\n\nOnly continue if you have verified that this is a DIFFERENT person. Otherwise cancel and use the existing record. Create a separate UID?");
  }
  function eligibleParent(member) {
    return !!member && member.active && member.member_type==="adult" &&
      familyLinks(member.id).some(link=>link.adult_member_id===member.id &&
        directoryMemberMap.get(link.scout_member_id)?.member_type==="youth" &&
        directoryMemberMap.get(link.scout_member_id)?.active===true);
  }
  function eligibleScout(member) { return !!member && member.active && member.member_type==="youth" && directoryConsent.get(member.id)==="confirmed"; }
  function scoutConsentState(result) {
    if(result?.error||!Array.isArray(result?.data))return "unavailable";
    const latest=result.data[0];
    if(!latest)return "none";
    if(latest.decision==="withdrawn")return "withdrawn";
    return latest.decision==="confirmed"&&latest.currently_linked===true&&latest.adult_active===true&&latest.scout_active===true?"confirmed":"unavailable";
  }

  function resetSystemAccounts(){
    systemAccountsLoad++;
    el("system-accounts-card").hidden=true;
    for(const id of ["system-accounts-email","system-accounts-role","system-accounts-active","system-accounts-protection","system-accounts-participation","system-accounts-status"])el(id).textContent="";
    el("system-accounts-refresh").disabled=false;
  }
  async function loadSystemAccounts(){
    resetSystemAccounts();
    const unit=adminUnit,ticket=generation,actor=currentUser,seq=systemAccountsLoad;
    const valid=()=>!!actor&&actor===currentUser&&ticket===generation&&unit===adminUnit&&seq===systemAccountsLoad&&siteAdminMode&&rolePermissionState?.can_edit===true&&!el("system-accounts-panel").hidden;
    if(!unit||!valid())return;
    const status=el("system-accounts-status"),refresh=el("system-accounts-refresh");
    refresh.disabled=true;status.textContent="Loading protected account…";
    try{
      const {data,error}=await client.rpc("get_toolbox_system_accounts",{p_unit_id:unit});
      if(!valid())return;
      if(error||!data)throw Error("Unavailable");
      if(data.state==="unbound"&&data.account===null){status.textContent="The permanent Site Admin identity has not been bound. No protected account could be verified.";return;}
      const a=data.account;
      if(data.state!=="bound"||!a||a.role!=="admin"||typeof a.active!=="boolean"||a.protected!==true||a.participation_excluded!==true)throw Error("Unverified");
      el("system-accounts-email").textContent=typeof a.email==="string"&&a.email.trim()?a.email:"Email unavailable";
      el("system-accounts-role").textContent="Permanent Site Admin";
      el("system-accounts-active").textContent=a.active?"Active":"Needs verification";
      el("system-accounts-protection").textContent="Protected — cannot be deleted or deactivated";
      el("system-accounts-participation").textContent="Excluded from troop membership and participation";
      el("system-accounts-card").hidden=false;
      status.textContent=a.active?"":"The protected identity is bound, but active administrative access could not be verified.";
    }catch{if(valid())status.textContent="Unable to verify the system account. Refresh and try again.";}
    finally{if(valid())refresh.disabled=false;}
  }
  el("system-accounts-refresh").addEventListener("click",()=>void loadSystemAccounts());

  function roleSelector(id, canGrantLeader, canGrantParent=false, canGrantAdmin=null, canGrantScout=false, canGrantUnitAdmin=null) {
    const field=document.createElement("div");
    field.className="field";
    const title=document.createElement("label");
    title.htmlFor=id;
    title.textContent="Role to assign";
    const select=document.createElement("select");
    select.id=id;
    select.append(new Option("Select role",""));
    for (const [code,caption,enabled] of [
      ...(canGrantAdmin===null?[]:[["admin","Site Admin",canGrantAdmin]]),
      ...(canGrantUnitAdmin===null?[]:[["unit_admin",unitAdminLabel,canGrantUnitAdmin]]),
      ["leader","Adult leader",canGrantLeader],
      ["parent","Parent / guardian",canGrantParent],
      ["scout","Scout",canGrantScout]
    ]) {
      const option=new Option(caption,code);
      option.disabled=!enabled;
      select.append(option);
    }
    field.append(title,select);
    return {field,select};
  }

  function requestItem(row,ticket) {
    const li=document.createElement("li");
    const title=document.createElement("strong");
    // The existing admin RPC returns the historical assigned role under requested_role.
    title.textContent="Access request — "+row.request_status+(row.request_status==="approved"&&row.requested_role?" (role at approval: "+label(row.requested_role)+")":"");
    const detail=document.createElement("span");
    detail.textContent="Requested "+new Date(row.requested_at).toLocaleString()+(row.email_verified?" · Verified email":" · Email not verified");
    li.append(title,detail);
    if(row.request_status==="approved"){
      const emailState=document.createElement("small");emailState.className="small";
      const states={pending:"Queued",sending:"Sending",accepted:"Accepted by email provider",failed:"Failed — review mailer configuration",uncertain:"Uncertain — check provider logs",skipped:"Skipped — access or verified address unavailable","not-queued":"Not queued (older approval)",unavailable:"Status unavailable"};
      emailState.textContent="Approval email: "+(states[row.approval_mail_state]||"Status unavailable");li.append(emailState);
    }
    if(row.request_status!=="pending")return li;
    const box=document.createElement("div");box.className="review-controls";
    const actions=document.createElement("div");actions.className="actions";
    if(row.email_verified) {
      const requestUnit=adminUnit;
      const requestValid=()=>ticket===generation&&requestUnit===adminUnit&&adminLoaded&&li.isConnected&&el("manage-dialog").open;
      const {field:roleField,select:role}=roleSelector("assign-"+row.request_id,true,true,null,true);
      const form=document.createElement("div");form.className="onboarding-fields";
      const info=document.createElement("p");info.className="small onboarding-info";info.setAttribute("role","status");
      const duplicates=document.createElement("div");duplicates.className="onboarding-info";
      const identity=document.createElement("input");identity.type="checkbox";
      const identityLabel=document.createElement("label");identityLabel.className="check onboarding-check";
      identityLabel.append(identity,document.createTextNode("I verified the applicant's identity, troop membership and eligibility for the selected role, including any family relationships entered here."));
      const approve=document.createElement("button");approve.type="button";approve.textContent="Approve and assign role";
      const field=(caption,control,id)=>{
        const wrap=document.createElement("div");wrap.className="field";
        const label=document.createElement("label");label.htmlFor=id;label.textContent=caption;control.id=id;wrap.append(label,control);return wrap;
      };
      const prefix="onboard-"+row.request_id+"-";
      const memberMode=document.createElement("select");
      const memberName=document.createElement("input");memberName.maxLength=100;memberName.value=row.applicant_name||"";
      const existing=document.createElement("select");
      const relatedMode=document.createElement("select");
      const related=document.createElement("select");
      const relatedName=document.createElement("input");relatedName.maxLength=100;
      const consent=document.createElement("input");consent.type="checkbox";
      const consentLabel=document.createElement("label");consentLabel.className="check onboarding-check";
      consentLabel.append(consent,document.createTextNode("I independently verified actual parent or guardian permission for this Scout to use Basecamp, including Basecamp's current data use, withdrawal and any required parental verification."));
      const modeField=field("Member record",memberMode,prefix+"mode"),nameField=field("Verified member name",memberName,prefix+"name"),existingField=field("Existing member",existing,prefix+"existing");
      const relatedModeField=field("Family record",relatedMode,prefix+"family-mode"),relatedField=field("Related member",related,prefix+"related"),relatedNameField=field("Verified family member name",relatedName,prefix+"related-name");
      const familyNote=document.createElement("p");familyNote.className="small onboarding-info";
      const family=document.createElement("div");family.className="onboarding-family";
      family.append(familyNote,relatedModeField,relatedField,relatedNameField,consentLabel);
      form.append(modeField,nameField,existingField,duplicates,family,info,identityLabel);
      box.append(roleField,form);actions.append(approve);
      const options=(select,rows,placeholder)=>{
        select.replaceChildren(new Option(placeholder,""));
        for(const m of rows){
          const option=new Option(memberChoiceLabel(m),m.id);option.title="Membership UID: "+m.id;select.append(option);
        }
      };
      const selectedMember=()=>memberMode.value==="existing"?directoryMemberMap.get(existing.value):null;
      function setModes(){
        const type=role.value==="scout"?"youth":"adult";
        const eligible=directoryRoster.filter(m=>m.active&&m.member_type===type&&(row.linked_member_id?m.id===row.linked_member_id:!directoryLinked.has(m.id))&&(type==="youth"||siteAdminMode||!directoryRows.some(r=>r.member?.id===m.id&&(r.profileId===currentUser||r.roles?.some(code=>code==="admin"||code==="unit_admin")))));
        options(existing,eligible,"Choose existing member");
        memberMode.replaceChildren();
        memberMode.append(new Option("Link to Existing Member","existing"));
        if(!row.linked_member_id)memberMode.append(new Option("Create New Member","new"));
        if(row.linked_member_id){memberMode.value="existing";existing.value=row.linked_member_id;}
        else memberMode.value=eligible.length||sameNameMembers(row.applicant_name,type).length?"existing":"new";
        renderMember();
      }
      function showDuplicates(){
        duplicates.replaceChildren();duplicates.hidden=true;
        if(!role.value||row.linked_member_id)return;
        const type=role.value==="scout"?"youth":"adult";
        const matches=sameNameMembers(memberMode.value==="new"?memberName.value:row.applicant_name,type);
        if(!matches.length)return;
        duplicates.hidden=false;
        const note=document.createElement("p");note.className="small";note.textContent="Possible existing membership record. Verify the person's identity before choosing. Use the existing UID for the same person; create a new record only for a different person.";duplicates.append(note);
        for(const match of matches){
          const b=document.createElement("button");b.type="button";b.className="secondary";
          const linked=directoryLinked.has(match.id);
          b.textContent=memberChoiceLabel(match)+(match.active&&!linked?" — Use existing":" — Manage");
          b.addEventListener("click",()=>{if(adminBusy)return;if(match.active&&!linked){memberMode.value="existing";existing.value=match.id;renderMember();}else{const record=directoryRows.find(r=>r.member?.id===match.id);if(record)openManage(record,ticket);}});
          duplicates.append(b);
        }
      }
      function renderMember(){
        const hasRole=!!role.value,member=selectedMember();
        form.hidden=!hasRole;identity.checked=false;consent.checked=false;relatedName.value="";
        nameField.hidden=memberMode.value!=="new";existingField.hidden=memberMode.value!=="existing";
        modeField.hidden=!!row.linked_member_id;
        info.textContent=memberMode.value==="new"?"A new membership UID will be created. Use this only if the person is not already in the roster.":member?"Link to the existing UID "+member.id+". Advancement, merit badges, attendance, positions and family relationships remain on that record.":"Select the verified existing member, including Scouts who do not have a login. If the person is not in the roster, choose Create New Member.";
        const requiresFamily=role.value==="scout"||role.value==="parent";
        family.hidden=!requiresFamily;
        if(requiresFamily){
          const scout=role.value==="scout",type=scout?"adult":"youth";
          const prior=member&&(scout?eligibleScout(member):eligibleParent(member));
          familyNote.textContent=prior?(scout?"Existing verified Scout consent is recorded. You may keep it.":"Existing active family relationships are recorded. You may keep them or add another Scout."):(scout?"Select or add the Scout's verified parent or guardian and record actual permission.":"Link a verified Scout now, or select Link Scout later if the Scout has not been registered. No access to Scout records is granted until a verified relationship is linked.");
          relatedMode.replaceChildren();
          if(prior)relatedMode.append(new Option("Use existing verified relationship","keep"));
          if(!scout)relatedMode.append(new Option("Link Scout later","later"));
          relatedMode.append(new Option(scout?"Select existing parent":"Select existing Scout (parent)","existing-parent"),new Option(scout?"Select existing guardian":"Select existing Scout (guardian)","existing-guardian"),new Option(scout?"Add parent record":"Add Scout record (parent)","new-parent"),new Option(scout?"Add guardian record":"Add Scout record (guardian)","new-guardian"));
          options(related,directoryRoster.filter(m=>m.active&&m.member_type===type&&(!scout||siteAdminMode||member&&familyLinks(member.id).some(r=>r.adult_member_id===m.id)||!directoryRows.some(r=>r.member?.id===m.id&&(r.profileId===currentUser||r.roles?.some(code=>code==="admin"||code==="unit_admin"))))),scout?"Choose parent / guardian":"Choose Scout");
          relatedMode.value=prior?"keep":scout?"existing-parent":"later";
          renderFamily();
        }
        showDuplicates();approve.disabled=!hasRole;
      }
      function renderFamily(){
        const use=relatedMode.value;
        relatedField.hidden=!use.startsWith("existing-");relatedNameField.hidden=!use.startsWith("new-");
        consentLabel.hidden=role.value!=="scout"||use==="keep";consent.checked=false;identity.checked=false;
        const member=selectedMember(),other=directoryMemberMap.get(related.value);
        if(member&&other&&use.startsWith("existing-")){
          const link=familyLinks(member.id).find(r=>role.value==="scout"?r.scout_member_id===member.id&&r.adult_member_id===other.id:r.adult_member_id===member.id&&r.scout_member_id===other.id);
          if(link&&["parent","guardian"].includes(link.relationship_type))relatedMode.value="existing-"+link.relationship_type;
        }
      }
      role.addEventListener("change",setModes);
      memberMode.addEventListener("change",renderMember);
      existing.addEventListener("change",renderMember);
      relatedMode.addEventListener("change",renderFamily);
      related.addEventListener("change",renderFamily);
      memberName.addEventListener("input",()=>{identity.checked=false;consent.checked=false;showDuplicates();});
      relatedName.addEventListener("input",()=>{identity.checked=false;consent.checked=false;});
      approve.addEventListener("click",async()=>{
        if(!requestValid()||adminBusy)return;
        const code=role.value,member=selectedMember(),newName=memberName.value.trim(),usesFamily=code==="scout"||code==="parent";
        const use=usesFamily?relatedMode.value:"keep";
        const relatedId=use.startsWith("existing-")?related.value:null,relatedNew=use.startsWith("new-")?relatedName.value.trim():null;
        const relationshipType=use==="keep"||use==="later"?null:use.split("-")[1];
        const fail=text=>message("admin-message",text,true);
        if(!["leader","parent","scout"].includes(code))return fail("Select a role first.");
        if(memberMode.value==="existing"&&!member?.active)return fail("Select the correct existing member.");
        if(memberMode.value==="new"&&(!newName||newName.length>100))return fail("Enter the verified member name.");
        if(use==="later"&&code!=="parent")return fail("Scout approval requires verified guardian permission.");
        if(usesFamily&&use!=="keep"&&use!=="later"){
          if((use.startsWith("existing-")&&!relatedId)||(use.startsWith("new-")&&!relatedNew)||!["parent","guardian"].includes(relationshipType))return fail("Select or enter the verified family member.");
          if(code==="scout"&&!consent.checked)return fail("Verify and confirm actual guardian permission before approving Scout access.");
        }
        if(usesFamily&&use==="keep"&&!(code==="scout"?eligibleScout(member):eligibleParent(member)))return fail("Select a verified family relationship or, for a Parent, Link Scout later.");
        if(!identity.checked)return fail("Confirm the applicant's identity, eligibility and any family relationships entered.");
        if(memberMode.value==="new"&&!confirmSeparateMember(newName,code==="scout"?"youth":"adult"))return;
        if(usesFamily&&use.startsWith("new-")&&!confirmSeparateMember(relatedNew,code==="scout"?"adult":"youth"))return;
        if(!window.confirm("Approve "+(member?.display_name||newName)+" as "+label(code)+"? "+(member?"The existing record will be linked.":"A new membership record will be created.")+(code==="parent"&&use==="later"?" The Scout can be linked later.":"")))return;
        setAdminBusy(true);message("admin-message","Approving account...");
        try{
          const {error}=await client.rpc("approve_toolbox_member_request",{p_request_id:row.request_id,p_role:code,p_member_id:member?.id||null,p_member_name:member?null:newName,p_related_member_id:relatedId||null,p_related_name:relatedNew||null,p_relationship_type:usesFamily?relationshipType:null,p_guardian_confirmed:code==="scout"&&use!=="keep"&&consent.checked,p_identity_verified:true});
          if(!requestValid())return;
          if(error){
            const safe=["Site Admin must manage administrator assignments and access","Verify identity and select a valid role","Request unavailable or access denied","Request cannot be reviewed","Applicant profile unavailable","Applicant must have a verified email","Account is already linked to a member","Select an active member matching the role","Member is already linked to a different account","Enter a verified member name","A member with this name already exists; link the existing record instead","Select the verified family relationship","Verified parent or guardian permission required","Select an active related member","Enter a verified related member name","A related member with this name already exists; select the existing record","Existing family relationship differs; verify it in Accounts and Members","Verified family relationship required"];
            fail(error.code==="PGRST202"?"The new account approval database migration is not deployed yet.":safe.includes(error.message)?error.message+".":"Approval failed. No partial member or role was created. Refresh and verify the details.");return;
          }
          message("admin-message","Account approved and role assigned. The approval email is queued for delivery when the mailer is enabled.");await loadAdmin(ticket);
        }catch{if(ticket===generation)fail("Approval status uncertain. Refresh the directory before retrying.");}
        finally{if(ticket===generation)setAdminBusy(false);}
      });
      form.hidden=true;approve.disabled=true;
      if(row.linked_member_id){
        const linked=directoryMemberMap.get(row.linked_member_id);
        if(linked?.member_type==="youth"){role.value="scout";setModes();}
      }
    } else {
      const note=document.createElement("p");note.className="small";note.textContent="The applicant must have a verified email before approval.";box.append(note);
    }
    const deny=document.createElement("button");deny.type="button";deny.className="danger";deny.textContent="Deny request";
    deny.addEventListener("click",()=>review(row,false,null,null,ticket));actions.append(deny);box.append(actions);li.append(box);
    return li;
  }

  function troopPositionCodes(row){
    const values=Array.isArray(row?.troop_positions)?row.troop_positions:(row?.troop_position?[row.troop_position]:[]);
    return [...new Set(values)].filter(code=>responsibilityPositions.has(code));
  }
  function responsibilityLabels(row){
    return [...troopPositionCodes(row).map(code=>responsibilityPositions.get(code)),patrolResponsibilityPositions.get(row?.patrol_position)].filter(Boolean);
  }
  function responsibilityText(row){
    return row?(responsibilityLabels(row).join(" · ")||"None assigned"):"Unavailable";
  }
  async function readResponsibility(unit,id){
    try{
      const {data,error}=await client.rpc("get_toolbox_scout_responsibility",{p_unit_id:unit,p_member_id:id});
      return !error&&data&&Number.isInteger(data.version)?data:null;
    }catch{return null}
  }
  async function loadOwnResponsibility(ticket){
    const unit=mealUnit,id=ownScoutId;
    const card=el("profile-responsibility-card"),out=el("profile-responsibility");
    card.hidden=!unit||!id;out.textContent="";
    if(!unit||!id)return;
    out.textContent="Loading…";
    const row=await readResponsibility(unit,id);
    if(ticket===generation&&unit===mealUnit&&id===ownScoutId&&!el("profile-panel").hidden)out.textContent=responsibilityText(row);
  }
  function responsibilityControl(member,ticket){
    const unit=adminUnit,section=document.createElement("section");section.className="responsibility-control";
    const heading=document.createElement("h3");heading.textContent="Positions of Responsibility";
    const note=document.createElement("p");note.textContent="Troop and patrol leadership assignments are separate from account permissions and advancement records.";
    const status=document.createElement("p");status.className="status";status.setAttribute("role","status");
    const grid=document.createElement("div");grid.className="responsibility-fields";
    const makeSelect=(id,title,choices)=>{
      const field=document.createElement("div");field.className="field";
      const labelEl=document.createElement("label");labelEl.htmlFor=id;labelEl.textContent=title;
      const select=document.createElement("select");select.id=id;select.disabled=true;
      select.append(new Option("None assigned",""));
      for(const [value,name] of choices)select.append(new Option(name,value));
      field.append(labelEl,select);grid.append(field);return select;
    };
    const troopGroup=document.createElement("fieldset");troopGroup.className="member-position-options";
    const troopLegend=document.createElement("legend");troopLegend.textContent="Troop Positions";
    const troopGrid=document.createElement("div");troopGrid.className="adult-committee-grid";const troopChecks=new Map();
    for(const [code,name] of responsibilityPositions){
      const label=document.createElement("label");label.className="adult-committee-choice";
      const input=document.createElement("input");input.type="checkbox";input.value=code;input.disabled=true;
      const caption=document.createElement("span");caption.textContent=name;
      label.append(input,caption);troopGrid.append(label);troopChecks.set(code,input);
    }
    troopGroup.append(troopLegend,troopGrid);grid.append(troopGroup);
    const selectedTroop=()=>[...troopChecks].filter(([,input])=>input.checked).map(([code])=>code).sort();
    const patrol=makeSelect("por-patrol-"+member.id,"Patrol position",patrolResponsibilityPositions);
    const patrolNote=document.createElement("p");patrolNote.className="small";
    const actions=document.createElement("div");actions.className="manage-compact-actions";
    const save=document.createElement("button");save.type="button";save.textContent="Save positions";save.disabled=true;
    const reload=document.createElement("button");reload.type="button";reload.className="secondary";reload.textContent="Refresh positions";
    actions.append(reload,save);section.append(heading,note,status,grid,patrolNote,actions);
    let record=null,loading=false,saving=false,seq=0;
    const valid=()=>ticket===generation&&adminUnit===unit&&adminLoaded&&section.isConnected&&el("manage-dialog").open;
    const say=(s,error=false)=>{status.textContent=s;status.dataset.error=String(error)};
    const changed=()=>!!record&&(JSON.stringify(selectedTroop())!==JSON.stringify(troopPositionCodes(record).sort())||patrol.value!==(record.patrol_position||""));
    function sync(){
      const canEdit=!!record?.can_manage&&Array.isArray(record.troop_positions)&&!loading&&!saving&&member.active;
      for(const input of troopChecks.values())input.disabled=!canEdit;
      patrol.disabled=!canEdit||!record?.patrol_active;
      save.disabled=!canEdit||!changed();
      reload.disabled=loading||saving;
    }
    function draw(row){
      record=row;
      const codes=troopPositionCodes(row);for(const [code,input] of troopChecks)input.checked=codes.includes(code);
      patrol.value=row?.patrol_position||"";
      patrolNote.textContent=row?.patrol_active?"Patrol: "+row.patrol_name+". To replace another Scout already holding a patrol position, use Patrol Roster.":"Assign the Scout to an active patrol before assigning Patrol Leader or Assistant Patrol Leader.";
      sync();
    }
    async function load(){
      if(saving)return;
      const call=++seq;loading=true;record=null;sync();say("Loading positions…");
      const row=await readResponsibility(unit,member.id);
      if(!valid()||call!==seq)return;
      loading=false;draw(row);
      say(row?(row.can_manage?(Array.isArray(row.troop_positions)?"":"Multiple-position database update is pending. Positions are read-only until it is installed."):"Inactive Scout — assignments are read-only."):"Position records are unavailable. Refresh after the database update.",!row);
    }
    for(const input of [...troopChecks.values(),patrol])input.addEventListener("change",sync);
    reload.addEventListener("click",()=>{if(!changed()||window.confirm("Discard unsaved position changes?"))void load()});
    save.addEventListener("click",async()=>{
      if(!valid()||adminBusy||saving||loading||!record?.can_manage||!Array.isArray(record.troop_positions)||!changed())return;
      const nextTroop=selectedTroop(),nextPatrol=patrol.value||null;
      if(nextTroop.some(code=>!responsibilityPositions.has(code))||nextPatrol&&!patrolResponsibilityPositions.has(nextPatrol))return;
      saving=true;sync();say("Saving positions…");
      try{
        const {data,error}=await client.rpc("save_toolbox_scout_positions",{p_unit_id:unit,p_member_id:member.id,p_expected_version:record.version,p_troop_positions:nextTroop,p_expected_patrol_id:record.patrol_id,p_expected_patrol_position:record.patrol_position,p_patrol_position:nextPatrol});
        if(!valid())return;
        if(error||!data)throw error||Error();
        draw(data);say("Positions saved.");
        if(member.id===ownScoutId)void loadHeaderPosition(ticket);
      }catch(e){
        if(valid()){
          const known=["Scout responsibility changed; refresh before saving","Patrol position already assigned; use Patrol Roster to change leadership","Assign an active patrol first","Active Scout required"];
          say(known.includes(e?.message)?e.message+".":"Unable to save positions. Refresh and verify administrator access.",true);
        }
      }finally{if(valid()){saving=false;sync()}}
    });
    // memberTools is constructed before showModal; defer until attached.
    queueMicrotask(()=>{if(valid())void load()});
    return section;
  }

  function memberRoleReference(){
    const guide=document.createElement("section");guide.className="member-role-reference";guide.setAttribute("aria-label","Role definitions");
    const heading=document.createElement("h3");heading.textContent="Role definitions";guide.append(heading);
    const unit=unitAdminLabel.replace(/ Admin$/,"").toLowerCase();
    const list=document.createElement("dl");
    for(const [name,description] of [
      ["Site Admin","Highest level of authority. Responsible for system configuration, security, integrations, database management and application-wide settings. Very few people should have this role."],
      [unitAdminLabel,"Responsible for day-to-day administration of the "+unit+". Manages members, account approvals, patrols, permissions, events, announcements and "+unit+"-specific settings."],
      ["Adult Leader","Manages troop activities, attendance, trip planning, advancement visibility, reports and other assigned responsibilities."],
      ["Parent / Guardian","Access to linked Scouts, advancement, events, RSVP, resources, posts and authorized chats."],
      ["Scout","Access to personal advancement, patrol activities, events, leadership responsibilities, resources and authorized communications."]
    ]){
      const term=document.createElement("dt"),detail=document.createElement("dd");term.textContent=name;detail.textContent=description;list.append(term,detail);
    }
    const note=document.createElement("p");note.className="small member-role-reference-note";
    note.textContent=unitAdminLabel+" permissions are delegated by Site Admin. Only Site Admin may assign administrative roles or change delegated permissions. Linked-family, youth-protection and other existing access restrictions still apply.";
    guide.append(list,note);return guide;
  }

  function memberTools(member,assigned,protection,ticket) {
    const isAdmin=assigned.includes("admin");
    const isPermanent=protection.permanent;
    const canManageAdminRoles=isAdmin&&directoryAdminProtectionAvailable&&!protection.self;
    const box=document.createElement("section");
    box.className="manage-card member-tools";
    const identity=document.createElement("div");identity.className="member-identity-grid";
    const left=document.createElement("div"),join=document.createElement("div");join.className="member-join-details small";
    const heading=document.createElement("h3");heading.textContent="Member details";left.append(heading);identity.append(left,join);box.append(identity);
    const ids=document.createElement("div");ids.className="small";
    for(const [caption,value] of [["Member UID",member.id],["Account UID",protection.profileId||"Not linked"]]){const p=document.createElement("p");p.textContent=caption+": "+value;ids.append(p);}left.append(ids);
    const joinUnit=adminUnit,joinValid=()=>ticket===generation&&joinUnit===adminUnit&&box.isConnected&&el("manage-dialog").open;
    const dateLabel=value=>value?window.BasecampPeriods.formatDay(value):"Not available";
    const joinLine=(label,value)=>{const p=document.createElement("div"),b=document.createElement("strong");b.textContent=label+": ";p.append(b,value);return p;};
    join.append(joinLine("BSA ID","Loading…"),joinLine("Join Date","Loading…"));
    if(canDelegate("members"))void (async()=>{
      try{
        const {data,error}=await client.rpc("get_toolbox_member_join_details",{p_unit_id:joinUnit,p_member_id:member.id});
        if(!joinValid())return;
        if(error||!data)throw Error("Unavailable");
        join.replaceChildren(joinLine("BSA ID",data.bsa_id||"Not available"));
        const date=joinLine("Join Date",dateLabel(data.effective_joined_on));join.append(date);
        if(data.manual_joined_on&&data.imported_joined_on&&data.manual_joined_on!==data.imported_joined_on){
          const info=document.createElement("span");info.textContent=" ⓘ";info.title="Manual troop join date used for attendance. Scoutbook: "+dateLabel(data.imported_joined_on);info.tabIndex=0;info.setAttribute("aria-label",info.title);date.append(info);
          const note=document.createElement("div");note.className="member-join-note";note.textContent="Scoutbook: "+dateLabel(data.imported_joined_on);join.append(note);
        }
        if(!adminLoaded)return;
        const edit=document.createElement("button");edit.type="button";edit.className="secondary member-join-edit";edit.textContent="Edit join date";
        const form=document.createElement("div");form.className="member-join-controls";form.hidden=true;
        const input=document.createElement("input");input.type="date";input.min="1900-01-01";input.max=window.BasecampPeriods.easternToday();input.value=data.manual_joined_on||data.effective_joined_on||"";input.setAttribute("aria-label","Manual troop join date");
        const save=document.createElement("button");save.type="button";save.className="secondary";save.textContent="Save";save.onclick=()=>{if(joinValid()&&input.value&&input.checkValidity())void changeMember("set_toolbox_member_join_date",{p_joined_on:input.value},member,"Use this troop join date for attendance?","Join date updated.",ticket);};
        form.append(input,save);
        if(data.manual_joined_on){const clear=document.createElement("button");clear.type="button";clear.className="secondary";clear.textContent="Use Scoutbook date";clear.onclick=()=>{if(joinValid())void changeMember("set_toolbox_member_join_date",{p_joined_on:null},member,"Clear the manual join date override?","Join date override cleared.",ticket);};form.append(clear);}
        edit.onclick=()=>{form.hidden=!form.hidden;edit.setAttribute("aria-expanded",String(!form.hidden));if(!form.hidden)input.focus();};edit.setAttribute("aria-expanded","false");join.append(edit,form);
      }catch{if(joinValid())join.replaceChildren(joinLine("BSA ID","Unavailable"),joinLine("Join Date","Unavailable"));}
    })();else join.replaceChildren(joinLine("BSA ID","Not available"),joinLine("Join Date","Not available"));
    const roleBox=document.createElement("section");
    roleBox.className="manage-card member-tools member-role-editor";
    const rolePanel=document.createElement("div");rolePanel.className="member-role-panel";rolePanel.append(roleBox,memberRoleReference());
    const roleHeading=document.createElement("h3");roleHeading.textContent="Assigned roles";roleBox.append(roleHeading);
    const current=document.createElement("p");current.className="manage-current-roles";
    current.textContent=assigned.length?assigned.map(label).join(", "):"No roles assigned";
    roleBox.append(current);
    // Stage one authorized operation at a time. No role RPC is made until Save.
    // Keep each permission change on the existing server-validated RPC path.
    let pendingRole=null,roleSaving=false,roleSelect=null,roleGrant=null;
    const roleRevokes=[];
    const roleRow=document.createElement("div");roleRow.className="member-role-actions";
    const roleSave=document.createElement("button");roleSave.type="button";roleSave.className="member-role-save";roleSave.textContent="Save";roleSave.disabled=true;
    const roleStatus=document.createElement("p");roleStatus.className="member-role-status small";roleStatus.setAttribute("role","status");roleStatus.setAttribute("aria-live","polite");
    const roleDiscard=document.createElement("button");roleDiscard.type="button";roleDiscard.className="secondary member-role-discard";roleDiscard.textContent="Cancel change";roleDiscard.hidden=true;
    const statusRow=document.createElement("div");statusRow.className="member-role-pending";statusRow.append(roleStatus,roleDiscard);
    const roleValid=()=>ticket===generation&&adminLoaded&&!!adminUnit&&!adminBusy&&roleBox.isConnected&&el("manage-dialog").open;
    function syncRoleDraft(){
      roleBox.dataset.roleChangePending=String(!!pendingRole);
      roleBox.dataset.roleChangeSaving=String(roleSaving);
      const locked=roleSaving||!!pendingRole||!adminLoaded;
      if(roleSelect)roleSelect.disabled=locked;
      if(roleGrant)roleGrant.disabled=locked||!roleSelect.value||roleSelect.selectedOptions[0]?.disabled===true;
      for(const button of roleRevokes)button.disabled=locked;
      roleSave.disabled=roleSaving||!pendingRole||!adminLoaded;
      roleDiscard.hidden=!pendingRole;roleDiscard.disabled=roleSaving;
      roleStatus.textContent=roleSaving?"Saving role change…":pendingRole?"Unsaved change: "+pendingRole.description+". Select Save to apply.":"Select a role change, then Save to apply.";
    }
    const roleDraft={hasPending:()=>!!pendingRole,isSaving:()=>roleSaving,discard(){
      if(roleSaving)return;
      pendingRole=null;if(roleSelect)roleSelect.value="";syncRoleDraft();
    }};
    function stageRole(fn,args,confirmation,success,description){
      if(!roleValid()||roleSaving||pendingRole)return;
      pendingRole={fn,args,confirmation,success,description};syncRoleDraft();
    }
    roleDiscard.addEventListener("click",()=>roleDraft.discard());
    roleSave.addEventListener("click",async()=>{
      if(!roleValid()||roleSaving||!pendingRole)return;
      const change=pendingRole;roleSaving=true;syncRoleDraft();
      try{
        const saved=await changeMember(change.fn,change.args,member,change.confirmation,change.success,ticket);
        if(saved===true)pendingRole=null;
      }finally{
        roleSaving=false;
        if(roleBox.isConnected)syncRoleDraft();
      }
    });
    const field = document.createElement("div");
    field.className = "field";
    const nameLabel = document.createElement("label");
    const input = document.createElement("input");
    input.id = "edit-" + member.id;
    input.type = "text";
    input.maxLength = 100;
    input.value = member.display_name;
    nameLabel.htmlFor = input.id;
    nameLabel.textContent = "Member display name";
    field.append(nameLabel,input);
    const save = document.createElement("button");
    save.type = "button";
    save.className = "secondary";
    save.textContent = "Save name";
    save.addEventListener("click",()=>{
      const name = input.value.trim();
      if (!name || name.length > 100) {
        message("lifecycle-message","Enter a valid member name.",true);
        return;
      }
      if (name === member.display_name) {
        message("lifecycle-message","No name change to save.");
        return;
      }
      changeMember("update_toolbox_member_name",{p_display_name:name},member,
        "Rename " + member.display_name + " to " + name + "?","Member name updated.",ticket);
    });
    const editRow=document.createElement("div");editRow.className="manage-inline-form";
    editRow.append(field,save);box.append(editRow);
    if(member.member_type==="youth"&&member.active&&canDelegate("patrols"))box.append(mealPlanning.memberControl(member,ticket));
    if(member.member_type==="youth"&&canDelegate("patrols"))box.append(responsibilityControl(member,ticket));
    if(member.member_type==="adult")box.append(adultPositions.control(member,ticket));
    if (protection.self || (!siteAdminMode&&(isAdmin||assigned.includes("unit_admin"))) || (isAdmin&&!canManageAdminRoles)) {
      const note=document.createElement("p");
      note.textContent=protection.self?"Your own administrator membership is protected.":!siteAdminMode?"Site Admin must manage this administrator’s access and membership.":"Administrator protection could not be verified. Refresh before changing administrator roles.";
      box.append(note);
      const roleNote=document.createElement("p");
      roleNote.textContent=isPermanent?"Permanent administrator — your Administrator role cannot be removed.":note.textContent;
      roleBox.append(roleNote);
      return {settings:box,roles:rolePanel,roleDraft};
    }
    if(isAdmin||isPermanent){
      const note=document.createElement("p");
      note.textContent=isPermanent?"Permanent administrator membership cannot be deactivated.":"Revoke the Administrator role before deactivating this member.";
      box.append(note);
      if(isPermanent){
        const permanentNote=document.createElement("p");permanentNote.className="small";permanentNote.textContent="Permanent administrator — the Administrator role cannot be revoked. Other eligible roles may still be managed.";roleBox.append(permanentNote);
      }else if(!directoryAdminProtectionReady){
        const pendingNote=document.createElement("p");pendingNote.className="small";pendingNote.textContent="Administrator removal is disabled until the permanent administrator is verified and active.";roleBox.append(pendingNote);
      }
    }else{
    const actions = document.createElement("div");
    actions.className = "actions";
    const active = document.createElement("button");
    active.type = "button";
    active.className = member.active ? "danger" : "secondary";
    active.textContent = member.active ? "Deactivate member" : "Reactivate member";
    active.addEventListener("click",()=>changeMember(
      "set_toolbox_member_active",{p_active:!member.active},member,
      member.active
        ? "Deactivate " + member.display_name + "? Unit access will be removed. The member record, account link, Scout relationships, assigned roles and adult positions will be retained for reactivation." + (member.member_type==="youth"?" Any linked adult without another active linked Scout will also lose their Parent role.":"")
        : "Reactivate " + member.display_name + "? This restores eligible saved roles, positions and unit access. Parent access requires an active linked Scout.",
      member.active ? "Member deactivated; unit access removed and records retained." : "Member reactivated; eligible roles, positions and unit access restored.",ticket));
    const membership=document.createElement("div");membership.className="manage-membership";
    const membershipText=document.createElement("div");
    const membershipTitle=document.createElement("h3");membershipTitle.textContent="Membership status";
    const membershipNote=document.createElement("p");membershipNote.textContent=member.member_type==="adult"?(member.active?"Active - deactivation removes unit access while retaining the member record, account link, Scout relationships and adult positions.":"Inactive - eligible adult roles, positions and unit access are restored. Parent access requires an active linked Scout."):(member.active?"Active - deactivation removes assigned roles but retains the member record.":"Inactive - Scout role reapproval remains required after reactivation.");
    membershipText.append(membershipTitle,membershipNote);
    actions.append(active);
    if(!member.active&&siteAdminMode){
      const remove=document.createElement("button");remove.type="button";remove.className="danger";remove.textContent="Delete member";
      remove.addEventListener("click",()=>{
        if(adminBusy||!adminLoaded)return;
        void deleteMemberWithCleanup(member,ticket);
      });
      actions.append(remove);
      membershipNote.textContent="Inactive — reactivate or review permanent deletion. Patrol and position assignments and personal workbook data can be removed without reactivation; shared history and guardian records are protected.";
    }
    membership.append(membershipText,actions);box.append(membership);
    }
    if (member.active && directoryLinked.has(member.id)) {
      const heading=document.createElement("h3");
      heading.textContent="Assign role";
      roleBox.append(heading);
      const canGrantLeader=member.member_type==="adult"&&!assigned.includes("leader");
      const canGrantParent=member.member_type==="adult"&&!assigned.includes("parent");
      const canGrantAdmin=siteAdminMode&&member.member_type==="adult"&&!assigned.includes("admin");
      const canGrantUnit=canAssignUnitAdmin()&&member.member_type==="adult"&&!assigned.includes("admin")&&!assigned.includes("unit_admin");
      const canGrantScout=eligibleScout(member)&&!assigned.includes("scout");
      const {field,select}=roleSelector("grant-"+member.id,canGrantLeader,canGrantParent,siteAdminMode?canGrantAdmin:null,canGrantScout,canAssignUnitAdmin()?canGrantUnit:null);
      const grant=document.createElement("button");
      grant.type="button";grant.className="member-role-assign";grant.textContent="Assign selected role";
      roleSelect=select;roleGrant=grant;select.addEventListener("change",syncRoleDraft);
      grant.addEventListener("click",()=>{
        const code=select.value;
        if(!((code==="leader"&&canGrantLeader)||(code==="parent"&&canGrantParent)||(code==="admin"&&canGrantAdmin)||(code==="unit_admin"&&canGrantUnit)||(code==="scout"&&canGrantScout))){message("lifecycle-message","Select an eligible role.",true);return;}
        if(code==="unit_admin"){
          stageRole("set_toolbox_unit_admin_role",{p_grant:true},"Assign "+unitAdminLabel+" to "+member.display_name+"? This includes Adult Leader access; any missing Adult Leader role will be added and retained if the administrative role is later removed. Site Admin permissions are not included.",unitAdminLabel+" role assigned.","Assign "+unitAdminLabel);return;
        }
        if(code==="admin"){
          stageRole("grant_toolbox_administrator",{},
            "Assign Site Admin to "+member.display_name+"? This grants full administration, including system integrations and the ability to assign other administrators. Verify the person and account. Existing roles will be retained. Other administrators can revoke this role; the permanent administrator is protected.",
            "Site Admin role assigned.","Assign Site Admin");
          return;
        }
        stageRole(code==="scout"?"grant_toolbox_scout_role":isAdmin?"manage_toolbox_administrator_role":"grant_toolbox_member_role",isAdmin?{p_role_code:code,p_grant:true}:{p_role_code:code},
          "Assign "+label(code)+" to "+member.display_name+"? Confirm identity and eligibility for this role."+(code==="parent"&&!eligibleParent(member)?" The Scout can be linked later; this role alone does not grant access to Scout records.":""),
          label(code)+" role assigned.","Assign "+label(code));
      });
      roleRow.append(field,grant,roleSave);roleBox.append(roleRow,statusRow);
      const note=document.createElement("p");
      note.textContent=member.member_type==="youth"?(assigned.includes("scout")?"Scout role is already assigned.":eligibleScout(member)?"Verified guardian permission recorded. Assign Scout access to the verified linked account.":(directoryConsent.get(member.id)==="unavailable"?"Scout consent status is unavailable. Refresh Accounts & Members and check Guardian Permission in Member Details; access remains blocked until verified.":"Record actual permission under Guardian Permission in Member Details before assigning the Scout role.")):eligibleParent(member)
        ?"Parent access to linked Scouts is available through verified family relationships. Assigned roles cannot be added twice."
        :"Parent / guardian can be assigned now. Link the Scout later in Family to enable access to their records.";
      roleBox.append(note);
      if(canGrantAdmin){const adminNote=document.createElement("p");adminNote.className="small";adminNote.textContent="Site Admin assignment requires a verified adult account and grants full administrative access. Only assign this role to trusted administrators.";roleBox.append(adminNote);}
    } else {
      const note=document.createElement("p");note.textContent=member.active?(member.member_type==="youth"?"This Scout is active and can participate without a login. A linked parent or guardian can manage their advancement. Use the Family tab to check parent access. Assign the Scout account role only after a verified account is linked and guardian permission is recorded.":"The adult must have a verified linked account before login roles can be assigned."):"Reactivate this member before assigning roles.";roleBox.append(note);
      if(member.active&&member.member_type==="youth"){
        const family=document.createElement("button");family.type="button";family.className="secondary";family.textContent="Check Parent Access";
        family.addEventListener("click",()=>el("manage-tab-family")?.click());roleBox.append(family);
      }
    }
    const revokeArea=document.createElement("div");revokeArea.className="manage-revoke";
    const removable=assigned.filter(r=>r==="unit_admin"?canAssignUnitAdmin():isAdmin?siteAdminMode&&(["leader","parent"].includes(r)||(r==="admin"&&!isPermanent&&directoryAdminProtectionReady)):["leader","parent","scout"].includes(r));
    for (const code of removable) {
      const revoke = document.createElement("button");
      revoke.type = "button";
      revoke.className = "danger";
      revoke.textContent = "Revoke " + label(code) + " role";
      roleRevokes.push(revoke);
      revoke.addEventListener("click",()=>stageRole(code==="unit_admin"?"set_toolbox_unit_admin_role":isAdmin?"manage_toolbox_administrator_role":"revoke_toolbox_member_role",code==="unit_admin"?{p_grant:false}:isAdmin?{p_role_code:code,p_grant:false}:{p_role_code:code},
        "Revoke the " + label(code) + " role from " + member.display_name + "? Other assigned roles, if any, will remain."+(code==="admin"?" If no other role remains, troop access will be removed.":""),
        label(code) + " role revoked.","Revoke "+label(code)));
      const row = document.createElement("div");
      row.className = "actions";
      row.append(revoke);
      revokeArea.append(row);
    }
    if(revokeArea.childElementCount){
      const h=document.createElement("h3");h.textContent="Revoke roles";roleBox.append(h,revokeArea);
    }
    if(!roleRow.isConnected&&!roleRow.parentNode&&roleRevokes.length){roleRow.append(roleSave);roleBox.append(roleRow,statusRow);}
    syncRoleDraft();
    return {settings:box,roles:rolePanel,roleDraft};
  }

  async function deleteMemberWithCleanup(member,ticket){
    if(!adminUnit||!adminLoaded||adminBusy||member.active||ticket!==generation)return;
    const unit=adminUnit;
    setAdminBusy(true);
    const valid=()=>ticket===generation&&unit===adminUnit&&adminLoaded&&el("manage-dialog").open;
    message("lifecycle-message","Checking linked records...");
    try{
      const {data:preview,error}=await client.rpc("preview_toolbox_member_deletion",{p_unit_id:unit,p_member_id:member.id});
      if(!valid())return;
      if(error||!preview||!preview.remove||!Array.isArray(preview.blockers)){
        message("lifecycle-message",error?.code==="PGRST202"?"The improved deletion database migration is not deployed yet.":"Unable to inspect member dependencies. Nothing was deleted.",true);return;
      }
      const counts=Object.entries(preview.remove).filter(([,count])=>Number(count)>0).map(([name,count])=>name+": "+count);
      if(preview.blockers.length){
        message("lifecycle-message","Deletion blocked by protected records: "+preview.blockers.join("; ")+". "+(counts.length?"Other removable records: "+counts.join("; ")+". ":"")+"Nothing was deleted.",true);return;
      }
      if(!window.confirm("Permanently delete "+member.display_name+"?\n\n"+(counts.length?"The following linked records will also be deleted:\n"+counts.join("\n")+"\n\n":"No routine linked records found.\n\n")+"Google sign-in identity, access-request history and audit logs are retained. This cannot be undone.")){
        message("lifecycle-message","Deletion cancelled. Nothing was removed.");return;
      }
      message("lifecycle-message","Deleting member and approved linked records...");
      const result=await client.rpc("delete_toolbox_member_with_cleanup",{p_unit_id:unit,p_member_id:member.id,p_expected_preview:preview});
      if(!valid())return;
      if(result.error){
        const known=["Member dependencies changed; review deletion again","Protected linked records prevent deletion","Inactive member required","Unexpected dependent schema; deletion blocked to protect history"];
        message("lifecycle-message",known.includes(result.error.message)?result.error.message+". Nothing was deleted.":"Deletion failed. No partial cleanup was committed. Refresh and review dependencies.",true);return;
      }
      message("lifecycle-message","Member and approved linked records deleted.");
      await loadAdmin(ticket);
    }catch{
      if(ticket===generation)message("lifecycle-message","Deletion status uncertain. Refresh Accounts & Members before retrying.",true);
    }finally{if(ticket===generation)setAdminBusy(false);}
  }

  async function changeMember(fn,args,member,confirmation,success,ticket) {
    if (!adminUnit || !adminLoaded || adminBusy || ticket !== generation) return;
    if (!window.confirm(confirmation)) return;
    setAdminBusy(true);
    message("lifecycle-message","Saving change...");
    try {
      const {error} = await client.rpc(fn,{p_unit_id:adminUnit,p_member_id:member.id,...args});
      if (ticket !== generation) return;
      if (error) {
        const known=["Permanent administrator role is protected","Permanent administrator is not ready; administrator removal is disabled","Cannot remove the last active administrator","Cannot change your own administrator roles","Account roles changed; refresh before editing","Applicant must have a verified email","Verified family relationship required","Select an active adult member in this unit","Role not assigned"];
        const deletionErrors=["Administrator access required","Member not found","Deactivate the member before deleting","Protected administrator cannot be deleted","Remove all assigned roles before deleting","Resolve pending account requests before deleting","Member has linked records or history; remove eligible links first or retain the inactive member","Member changed; refresh before deleting"];
        const deletion=fn==="delete_toolbox_inactive_member";
        message("lifecycle-message",deletion?(error.code==="PGRST202"?"The member deletion database migration is not deployed yet.":deletionErrors.includes(error.message)?error.message+".":error.code==="23503"?"A linked record prevents deletion. No data was removed.":"Member deletion failed. Refresh and check related records."):["manage_toolbox_administrator_role","grant_toolbox_administrator","grant_toolbox_member_role"].includes(fn)&&[...known,"Member has no linked account","Administrator account is protected","Select an active member in this unit","Member type does not match role"].includes(error.message)?error.message+".":"Change failed. Refresh the records and verify administrator access.",true);
        return;
      }
      message("lifecycle-message",success);
      if(fn==="update_toolbox_member_name"&&member.id===(ownScoutId||ownAdultId)){headerMemberName=args.p_display_name;renderHeaderIdentity();}
      const refreshed = await loadAdmin(ticket);
      if (ticket === generation && !refreshed) message("lifecycle-message",success+" Records could not be refreshed. Use Refresh before making another change.",true);
      return ticket===generation&&refreshed;
    } catch {
      if(ticket === generation) {
        adminLoaded = false;
        message("lifecycle-message","Change or refresh status uncertain. Refresh before retrying.",true);
      }
    } finally {
      if(ticket === generation) setAdminBusy(false);
    }
  }

  async function review(row,approve,memberId,assignedRole,ticket) {
    if (!adminUnit || adminBusy || !adminLoaded || ticket !== generation) return;
    if (approve && (!["leader","parent","scout"].includes(assignedRole) || (assignedRole==="parent" && !eligibleParent(directoryMemberMap.get(memberId))) || (assignedRole==="scout" && !eligibleScout(directoryMemberMap.get(memberId))))) return;
    if (!window.confirm((approve ? "Approve access and assign " + label(assignedRole) + " to " : "Deny access for ") + (row.applicant_email || "this applicant") + "?")) return;
    setAdminBusy(true);
    message("admin-message","Saving review...");
    try {
      const {error} = await client.rpc(approve&&assignedRole==="scout"?"review_toolbox_scout_access":"review_toolbox_access",{
        p_request_id:row.request_id,p_approve:approve,p_member_id:memberId,p_assigned_role:assignedRole
      });
      if (ticket !== generation) return;
      if (error) {
        message("admin-message",error.message==="Verified parent or guardian permission required"?"Record actual parent or guardian permission first.":"Review failed. Refresh and verify the selected member and account.",true);
        return;
      }
      message("admin-message",approve ? "Request approved and role assigned." : "Request denied.");
      await loadAdmin(ticket);
    } catch {
      if(ticket === generation) message("admin-message","Review status uncertain. Refresh before retrying.",true);
    } finally {
      if(ticket === generation) setAdminBusy(false);
    }
  }

  el("admin-refresh").addEventListener("click",async()=>{
    if (!adminUnit || adminBusy) return;
    const ticket = generation;
    setAdminBusy(true);
    message("admin-message","Refreshing...");
    try {
      if(await loadAdmin(ticket) && ticket === generation) message("admin-message","Administrative records refreshed.");
    } catch {
      if(ticket === generation) message("admin-message","Refresh failed. Try again.",true);
    } finally {
      if(ticket === generation) setAdminBusy(false);
    }
  });

  el("member-form").addEventListener("submit",async event=>{
    event.preventDefault();
    if (!adminUnit || adminBusy || !adminLoaded) return;
    const ticket = generation;
    const name = el("member-name").value.trim();
    const type = el("member-type").value;
    if(!name || name.length > 100 || !["adult","youth"].includes(type)) {
      message("member-message","Enter the member’s name and choose a member type.",true);
      return;
    }
    if(!confirmSeparateMember(name,type))return;
    if(!window.confirm("Create a membership record for " + name + "? This creates a permanent UID, not a login.")) return;
    setAdminBusy(true);
    message("member-message","Creating member...");
    try {
      const {error} = await client.rpc("create_toolbox_member",{
        p_unit_id:adminUnit,p_display_name:name,p_member_type:type
      });
      if(ticket !== generation) return;
      if(error) {message("member-message","Member creation failed. Verify your administrator access.",true);return;}
      el("member-form").reset();
      message("member-message","Membership record created. No login is required. Link a verified family relationship and review Scoutbook matches as needed.");
      await loadAdmin(ticket);
    } catch {
      if(ticket === generation) message("member-message","Creation status uncertain. Refresh before retrying.",true);
    } finally {
      if(ticket === generation) setAdminBusy(false);
    }
  });

  async function render(session,registrationName="") {
    if (!session) { signedOut("Ready to sign in."); return; }
    const ticket = ++generation;
    sessionActor=session.user?.id||null;accessRetry=true;rendering=true;
    clearWorkspace();
    el("main").classList.add("workspace");
    emailAuth.clearLogin();
    el("login-card").hidden = true;
    el("workspace").hidden = false;
    el("account-control").hidden=false;
    el("preview-tag").hidden=true;
    el("sign-out").disabled = false;
    el("account-email").textContent = "Verifying account...";
    message("workspace-status","");
    accessLoadingStage(8);
    setAccessLoading(true);
    const accessScreenStartedAt=performance.now();
    try {
    const {data:userData,error:userError} = await client.auth.getUser();
    if (ticket !== generation) return;
    if (userError || !userData?.user || userData.user.id!==sessionActor) {
      message("workspace-status","Unable to verify the account. Sign out and try again.",true);
      return;
    }
    accessLoadingStage(22);
    const user = userData.user;
    currentUser = user.id;
    el("account-email").textContent = user.email || "Verified account";
    showIdentity(user);
    emailAuth.showProfile(user);
    // Keep request and profile navigation unavailable until the initial access check finishes.
    const showAccountTools=(needsAccess=false)=>{
      addNav("profile-panel","My Profile","account-navigation","profile");
      // Approved active members do not need an access-request page in their menu.
      if(needsAccess){
        addNav("access-panel","My access","account-navigation","list");
        void loadOwnRequests(user.id,ticket).catch(()=>{
          if(ticket===generation)showRequests("own-requests",[],"Unable to load requests.");
        });
      }
    };
    const requestAccess=(notice="")=>{
      browserHistory.forgetResume();
      accessRetry=false;
      showAccountTools(true);
      message("workspace-status",notice,!!notice);
      openPanel("access-panel");
      if(typeof registrationName==="string"&&registrationName.trim())el("display-name").value=registrationName.trim().slice(0,100);
    };

    const [{data:roles,error:roleError},{data:unit,error:unitError}] = await Promise.all([
      client.from("user_roles").select("unit_id,role_code").eq("profile_id",user.id),
      client.from("units").select("id,name,slug").eq("slug","troop-120").maybeSingle()
    ]);
    if (ticket !== generation) return;
    if (roleError) {
      message("workspace-status","Sign-in verified, but role check failed.",true);
      return;
    }
    accessLoadingStage(36);
    // Do not open the access request screen until access has been determined.
    if (unitError) {
      message("workspace-status","Unable to check unit access.",true);
      return;
    }
    const ownRoles = (roles || []).filter(r => unit && r.unit_id === unit.id).map(r=>r.role_code);
    const displayName=unit?Promise.resolve(client.rpc("get_toolbox_unit_display_name")).then(result=>result.data?.display_name||unit.name,()=>unit.name):Promise.resolve(null);
    const linkRequest=unit&&ownRoles.length?client.from("member_accounts").select("member_id").eq("profile_id",user.id).eq("unit_id",unit.id).maybeSingle():null;
    // Supabase query builders are lazy; start both independent requests now.
    const [displayLabel,linkResult]=await Promise.all([displayName,linkRequest]);
    if(ticket!==generation)return;
    if(unit)unitAdminLabel=roleModel.unitLabel(displayLabel);
    const roleFilter=el("directory-role").querySelector('option[value="unit_admin"]');if(roleFilter)roleFilter.textContent=unitAdminLabel;
    el("role-status").textContent = ownRoles.length
      ? "Assigned roles: " + ownRoles.map(label).join(", ")
      : "No assigned roles. Troop access has not been granted.";
    el("profile-roles").textContent=el("role-status").textContent;
    if (!unit || !ownRoles.length) {
      requestAccess();
      return;
    }

    accessLoadingStage(48);
    // RLS still controls every data request. Require an active visible account link
    // before showing the dashboard (a role alone is not sufficient).
    const {data:link,error:linkError} = linkResult;
    if (ticket !== generation) return;
    if (linkError) {
      message("workspace-status","Unable to verify your member link. Sign out and try again, or contact an administrator.",true);
      return;
    }
    if (!link) {
      requestAccess("No active member link available. Contact an administrator.");
      return;
    }
    accessLoadingStage(60);
    const {data:member,error:memberError} = await client.from("members")
      .select("id,display_name,member_type,active").eq("unit_id",unit.id).eq("id",link.member_id).eq("active",true).maybeSingle();
    if (ticket !== generation) return;
    if (memberError) {
      message("workspace-status","Unable to verify your membership. Sign out and try again, or contact an administrator.",true);
      return;
    }
    if (!member) {
      requestAccess("Active membership could not be verified. Contact an administrator.");
      return;
    }

    siteAdminMode=member.member_type==="adult"&&ownRoles.includes("admin");
    const capability=async name=>{try{const result=await client.rpc(name,{p_unit_id:unit.id});return result.error?null:result.data;}catch{return null;}};
    const rollout=window.BasecampAnnualCalendarRelease;
    // All capability requests share the verified membership, not each other.
    leadershipUnit=unit.id;
    accessLoadingStage(74);
    const [permissionData,communicationData,systemMemberId,tripData,annualReady]=await Promise.all([
      member.member_type==="adult"&&(siteAdminMode||ownRoles.includes("unit_admin"))?capability("get_toolbox_unit_admin_permissions"):null,
      capability("get_toolbox_communication_access"),
      siteAdminMode?capability("get_toolbox_system_member"):null,
      capability("get_toolbox_trip_access"),
      rollout?rollout.ready(client,{unit:unit.id,actor:user.id,member,roles:ownRoles}):false,
      refreshLeadershipSectionAccess(unit.id,ticket)
    ]);
    if(ticket!==generation||currentUser!==user.id)return;
    rolePermissionState=permissionData?roleModel.normalize(permissionData):null;
    if(!siteAdminMode&&rolePermissionState?.site_admin!==false)rolePermissionState=null;
    postsChatsAvailable=communicationData?.posts===true;
    const tripAllowed=tripData?.allowed===true;
    accessLoadingStage(86);
    showAccountTools();
    patrolNavRoles=ownRoles.slice();patrolNavMemberType=member.member_type;
    rolePreview.configure(unit.id,member,ownRoles);
    message("workspace-status","");
    el("troop-sidebar").hidden=false;
    mealUnit=unit.id;resourceLegacyUnit=unit.slug==="troop-120";
    cacheScope=applicationCache.bind(user.id,unit.id);
    pageState.bind(user.id,unit.id,generation);
    void administrationLayout.load().then(()=>dashboard.refreshConfiguredCards());
    for(const content of document.querySelectorAll("[data-generic-onboarding]"))content.hidden=resourceLegacyUnit;
    el("welcome-panel").setAttribute("aria-labelledby","welcome-title");
    el("first-campout-panel").setAttribute("aria-labelledby",resourceLegacyUnit?"first-campout-title":"generic-campout-title");
    for(const content of document.querySelectorAll(
      '#resource-center-panel [data-resource-target]:not([data-resource-target="resources-annual-calendar-nav"]):not([data-resource-target="resources-eagles-nav"]),'
      +'#leadership-center [data-leadership-card]:not([data-leadership-card="reports"]):not([data-leadership-card="attendance"]):not([data-leadership-card="quartermaster"]):not([data-leadership-card="historian"]),'
      +'#packing-navigation [data-packing-category],#patrol-chuck-box-nav,[data-patrol-target="patrol-chuck-box-nav"]'
    ))content.toggleAttribute("data-administration-generic-suppressed",!resourceLegacyUnit||content.matches('#packing-navigation [data-packing-category],#patrol-chuck-box-nav,[data-patrol-target="patrol-chuck-box-nav"]'));
    el("parent-handbook-nav").toggleAttribute("data-administration-hidden",!resourceLegacyUnit);
    if(!resourceLegacyUnit){
      const loadHandbookLink=async()=>{
        try{
          const {data,error}=await client.from("toolbox_parent_handbook").select("unit_id").eq("unit_id",unit.id).maybeSingle();
          if(ticket===generation&&mealUnit===unit.id&&!error&&data)el("parent-handbook-nav").removeAttribute("data-administration-hidden");
        }catch{}
      };
      void loadHandbookLink();
    }
    el("profile-member-uid").textContent=member.id;
    ownScoutId=member.member_type==="youth"?member.id:null;
    // Keep the linked authorization anchor, but do not expose personal adult positions for the system account.
    ownAdultId=member.member_type==="adult"&&member.id!==systemMemberId?member.id:null;
    headerMemberName=member.display_name?.trim()||el("profile-name").textContent;
    renderHeaderIdentity();void loadHeaderPosition(ticket);
    appearanceUnit=unit.id;void branding.refreshLocation(unit.name);
    addNav("my-settings-panel","My Settings","account-navigation","settings");
    if(member.member_type==="adult"&&(siteAdminMode||ownRoles.includes("unit_admin"))){
      systemHealthUnit=unit.id;
      addNav("system-health-panel","System Health","account-navigation","settings",null,(siteAdminMode||rolePermissionState?.permissions.members===true)&&unitAdminRoute("system-health-panel")?"admin":"troop");
      systemHealth.start();
    }
    whatsNew.addMenu();
    learningIdentity={actor:user.id,unit:unit.id,generation:ticket,memberId:member.id,memberType:member.member_type,roles:ownRoles.slice()};
    learningCenter.addMenu();
    scoutmasterMessages.start();
    issueMessages.start();
    presence.start();
    loginRace.start();

    eagleUnit=unit.id;eagleCanManage=canDelegate("resources")&&member.member_type==="adult"&&unit.slug==="troop-120";
    announcementUnit=unit.id;announcementCanView=announcementCanManage=announcementCanRemove=(siteAdminMode||rolePermissionState?.permissions.announcements===true)&&member.member_type==="adult"&&unit.slug==="troop-120";
    addNav("dashboard-panel","Dashboard","navigation","home");
    addNav("overview-panel","Upcoming Events","navigation","calendar");
    allowedPanels.add("event-details-panel");
    el("brand-home").disabled=false;

    accessLoadingStage(94);
    setAnnualReleaseAvailable(annualReady);
    for(const tool of troopTools)addPlanned(tool,"navigation");
    if(tripAllowed)allowedPanels.add("trip-planner-panel");
    el("resources-trip-nav").hidden=!tripAllowed;
    el("leadership-trip-planner").hidden=!tripAllowed;
    const patrolNavigationReady=loadPatrolNavigation(ticket);
    bandUnit=unit.id;bandCanRefresh=ownRoles.includes("admin")&&member.member_type==="adult"&&unit.slug==="troop-120";
    nextOuting.open();
    calendarUnit=unit.id;
    photosUnit=unit.id;photosCanAdd=canDelegate("photos")&&member.member_type==="adult";
    syncPhotoHeaderActions();
    if(ownRoles.includes("parent") && member.member_type==="adult") {
      familyUnit=unit.id;
      addNav("my-scouts-panel","My Scouts","navigation","people");
    }else if(ownRoles.includes("scout")&&member.member_type==="youth"){
      addNav("my-scouts-panel","My Scouting Trail","navigation","award");
    }
    addMobileAccountTools();
    setManagedChatNavigation(false);
    if(postsChatsAvailable)postsChats.startUnread();
    if (member.member_type==="adult"&&(siteAdminMode||(ownRoles.includes("unit_admin")&&rolePermissionState?.permissions.members===true))) {
      adminUnit = unit.id;
      addNav("admin-panel","Administration","account-navigation","shield","administration-home","admin");
      addNav("admin-panel","Accounts & Members","admin-navigation","people",null,"admin");
      if(allowedPanels.has("system-health-panel"))addNav("system-health-panel","System Health","admin-navigation","settings",null,"admin");
      if(canDelegate("patrols"))addNav("patrol-admin-panel","Patrol Management","admin-navigation","people",null,"admin");
      if(canDelegate("announcements")&&announcementCanView)addNav("announcements-admin-panel","Announcements","admin-navigation","chat",null,"admin");
      if(canDelegate("communications"))addNav("chat-admin-panel","Posts & Chats","admin-navigation","chat",null,"admin");
      if(rolePermissionState)addNav("roles-permissions-panel","Roles & Permissions","admin-navigation","shield",null,"admin");
      if(unitAdminRoute("merit-badge-library-panel"))addNav("merit-badge-library-panel","Merit Badge Catalog","admin-navigation","award",null,"admin");
      if(siteAdminMode&&rolePermissionState?.can_edit===true)addNav("system-accounts-panel","System Accounts","admin-navigation","shield",null,"admin");
      if(canDelegate("photos"))addNav("photos-panel","Pictures & Albums","admin-navigation","image",null,"admin");
      if(canDelegate("attendance"))addNav("attendance-admin-panel","Attendance","admin-navigation","calendar",null,"admin");
      if(canDelegate("equipment"))addNav("quartermaster-admin-panel","Quartermaster","admin-navigation","list",null,"admin");
      if(canDelegate("resources"))addNav("eagle-admin-panel","Eagle Honor Roll","admin-navigation","award",null,"admin");
      if(canDelegate("resources"))addNav("resource-admin-panel","Manage Resources","admin-navigation","book",null,"admin");
      if(canDelegate("resources"))addNav("resource-admin-panel","Position of Responsibility","admin-navigation","people","leadership-resources","admin");
      if(canDelegate("settings"))addNav("appearance-panel","Troop Settings","admin-navigation","settings",null,"admin");
      if(canDelegate("settings")){addNav("my-settings-panel","Color Scheme","admin-navigation","settings","color-scheme","admin");addNav("my-settings-panel","Section Background Color","admin-navigation","settings","section-background","admin");addNav("my-settings-panel","Document Viewer","admin-navigation","settings","document-viewer","admin");}
      if(siteAdminMode)addNav("leadership-reports-panel","PLC Settings","admin-navigation","settings","plc","admin");
      if(canDelegate("advancement"))addNav("scoutbook-admin-panel","Scoutbook Advancement","admin-navigation","award",null,"admin");
      if(siteAdminMode){
      if(annualReleaseAvailable)addNav("calendar-sources-admin-panel","Calendar Sources","admin-navigation","calendar","sources","admin");
      if(annualReleaseAvailable)addNav("calendar-sources-admin-panel","Annual Calendar","admin-navigation","calendar",null,"admin");
      // Existing Google settings remain an authorized direct fallback.
      if(annualReleaseAvailable){
        for(const panel of ["band-admin-panel","scoutbook-calendar-admin-panel"])allowedPanels.add(panel);
      }else{
        addNav("scoutbook-calendar-admin-panel","Scoutbook Calendar","admin-navigation","calendar",null,"admin");
        addNav("band-admin-panel","BAND Calendar","admin-navigation","calendar",null,"admin");
      }
      addNav("google-calendar-admin-panel","Google Calendar","admin-navigation","calendar",null,"admin");
      addNav("google-drive-admin-panel","Google Service Account","admin-navigation","folder",null,"admin");
      addNav("historian-settings-panel","Historian","admin-navigation","folder",null,"admin");
      addNav("trip-drive-admin-panel","Trip Planner","admin-navigation","tent",null,"admin");
      addNav("eagle-resources-admin-panel","Trail to Eagle","admin-navigation","book",null,"admin");
      addNav("electronic-policy-panel","Electronic Use Policy","admin-navigation","book",null,"admin");
      addNav("parent-handbook-panel","Parent & Scout Handbook","admin-navigation","book",null,"admin");
      addNav("leadership-reports-panel","Meeting Plans","admin-navigation","meeting","meetings","admin");
      addNav("resource-admin-panel","Camping Gear","admin-navigation","tent","camping-gear","admin");
      // Interactive Packing Lists are administered in Navigation & Resources, not the retired Drive importer.
      addNav("venmo-panel","Venmo","admin-navigation","list",null,"admin");
      if(unit.slug==="troop-120")addNav("backups-panel","Backups","admin-navigation","folder",null,"admin");
      addNav("issue-admin-panel","Issue Reports","admin-navigation","chat",null,"admin");
      }
      syncLeadershipSectionAccess();
      let adminNavStorage=null;try{adminNavStorage=window.localStorage;}catch{}
      window.BasecampAdminNavigation.mount(el("admin-navigation"),{actor:currentUser,unit:adminUnit,icon,store:adminNavStorage});
      startPendingAccounts();
    }
    accessLoadingStage(100);
    if(ticket!==generation||currentUser!==user.id)return;
    const resumeRoute=await browserHistory.bindResume(user.id,unit.id);
    if(ticket!==generation||currentUser!==user.id)return;
    // All Patrols is authorized by the independent, live patrol access read.
    if(resumeRoute?.[0]==="all-patrols-panel")await patrolNavigationReady;
    if(ticket!==generation||currentUser!==user.id)return;
    if(!resumeRoute||openPanel(...resumeRoute)!==true)openPanel("dashboard-panel");
    accessRetry=false;
    setAccessLoading(false);
    void loginAnnouncements.open();
    try{performance.clearMeasures("basecamp-auth-to-dashboard");performance.measure("basecamp-auth-to-dashboard",{start:accessScreenStartedAt,end:performance.now()});}catch{}
    managedChat.start();
    if(postsChatsAvailable)void communicationRealtime.start();
    void loadAppearance(ticket);
    void mySettings.load();
    void quickAccess.load();
    if (ticket !== generation) return;

    if(adminUnit){
      setAdminBusy(true);
      try { await loadAdmin(ticket); }
      catch { if(ticket === generation) message("admin-message","Unable to load administrative records.",true); }
      finally { if(ticket === generation) setAdminBusy(false); }
    }
    if(ticket===generation){
      void administrationVisibility.load();
      if(adminUnit)void administrationLayout.load().then(()=>dashboard.refreshConfiguredCards());
    }
    } catch {
      if(ticket===generation)message("workspace-status","Unable to initialize Basecamp. Refresh or sign out and try again.",true);
    } finally {
      if(ticket===generation){rendering=false;setAccessLoading(false);}
    }
  }

  el("request-form").addEventListener("submit",async event => {
    event.preventDefault();
    if (!currentUser || busy) return;
    const ticket = generation;
    const name = el("display-name").value.trim();
    if (!name || name.length > 100) {
      message("request-message","Enter your full name.",true);
      return;
    }
    busy = true;
    el("request-submit").disabled = true;
    message("request-message","Submitting...");
    try {
      const {error} = await client.rpc("request_toolbox_access",{p_display_name:name});
      if (ticket !== generation) return;
      if (error) {
        message("request-message","Request could not be submitted. Try again.",true);
        return;
      }
      el("request-form").reset();
      message("request-message","Access request recorded. An administrator will determine your role.");
      await loadOwnRequests(currentUser,ticket);
    } catch {
      if(ticket === generation) message("request-message","Request could not be submitted. Try again.",true);
    } finally {
      if(ticket === generation){busy=false;el("request-submit").disabled=false;}
    }
  });

  el("google-sign-in").addEventListener("click",async () => {
    el("google-sign-in").disabled = true;
    emailAuth.lockForGoogle();authStorage.lockChoice();
    message("status","Opening Google sign-in...");
    try {
      const {error} = await client.auth.signInWithOAuth({provider:"google",options:{redirectTo:REDIRECT_URL}});
      if(error) throw error;
    } catch { signedOut("Google sign-in could not start. Try again.",true); }
  });
  el("sign-out").addEventListener("click",async () => {
    if(!historian.canLeave()||!systemHealth.canLeave("sign-out")||!tripPlanner.canLeave("sign-out")||!branding.canLeave("sign-out")||!quickAccess.canLeave("sign-out")||!mySettings.canLeave("sign-out")||!issues.canLeave("sign-out")||!leadershipReports.canLeave()||!plcMinutes.canLeave()||!attendance.canLeave()||!attendanceAdmin.canLeave()||!quartermaster.canLeave()||!quartermasterAdmin.canLeave()||!advancement.canLeave()||!canLeaveRosterView("sign-out")||!mealPlanning.canLeave("sign-out")||!eventDetails.canLeave()||!eventChat.canLeave()||!chatAdmin.canLeave())return;
    signingOut=true;sessionRevision++;
    clearApplicationCache();
    browserHistory.forgetResume();
    const leavingPresence=presence.leave();
    ++generation;
    clearMyScouts(true);
    currentUser = null;
    clearHeaderIdentity();
    adminUnit = null;siteAdminMode=false;rolePermissionState=null;unitAdminLabel="Troop Admin";
    adminLoaded = false;
    clearDirectory(true);
    for (const id of ["admin-message","member-message","lifecycle-message"]) el(id).textContent = "";
    el("member-form").reset();
    for (const id of panelIds) el(id).hidden = true;
    clearNavigation();
    el("sign-out").disabled = true;
    message("workspace-status","Signing out...");
    try {
      await leavingPresence;
      const {error} = await client.auth.signOut({scope:"local"});
      if(error) throw error;
      signedOut("Signed out.");
    } catch {
      el("sign-out").disabled = false;
      message("workspace-status","Sign-out failed. Try again before leaving this computer.",true);
    } finally {signingOut=false;}
  });

  // Never call the Auth API inside its auth-state callback (the SDK may hold
  // its refresh lock). Read the authoritative storage after the callback.
  // Renewals for the same identity must not reset navigation or unsaved work.
  function reconcileSession(){
    if(startingSession||signingOut||rendering||emailAuth.isLoginInProgress())return;
    if(sessionCheck){sessionRecheck=true;return sessionCheck;}
    const revision=sessionRevision;
    sessionCheck=(async()=>{
      try{
        const {data,error}=await client.auth.getSession();
        if(revision!==sessionRevision||signingOut||rendering||emailAuth.isLoginInProgress())return;
        if(error){
          if(error.name==="AuthSessionMissingError"||[400,401,403].includes(error.status)){
            signedOut("Your session has ended. Sign in again.");return;
          }
          if(!sessionActor)message("status","Connection unavailable. Reconnecting when the connection returns.",true);
          return;
        }
        const session=data?.session;
        if(signingOut)return;
        if(!session){
          if(sessionActor||!el("workspace").hidden)signedOut("Signed out.");
          else message("status","Ready to sign in.");
          return;
        }
        if(sessionActor!==session.user?.id||accessRetry)await render(session);
      }catch{
        if(!sessionActor)message("status","Connection unavailable. Reconnecting when the connection returns.",true);
      }
    })().finally(()=>{
      sessionCheck=null;
      if(sessionRecheck){sessionRecheck=false;void reconcileSession();}
    });
    return sessionCheck;
  }
  function storedSessionChanged(raw){
    if(startingSession||signingOut)return;
    if(raw===null){
      if(sessionActor||!el("workspace").hidden||emailAuth.isLoginInProgress())signedOut("Signed out.");
      return;
    }
    let actor;try{actor=JSON.parse(raw)?.user?.id;}catch{return;}
    if(actor&&actor!==sessionActor){
      // Clear the old account immediately, before verifying the new one.
      if(sessionActor)signedOut("Verifying account...");
      else sessionRevision++;
      void reconcileSession();
    }
  }
  authStorage.subscribe(storedSessionChanged);
  client.auth.onAuthStateChange(event => {
    if(event==="SIGNED_OUT")setTimeout(async()=>{
      try{storedSessionChanged(await authStorage.storage.getItem(authStorage.storageKey));}catch{}
    },0);
  });
  window.addEventListener("online",async()=>{
    await reconcileSession();
    if(rendering||accessRetry||signingOut||!currentUser||!mealUnit||document.hidden)return;
    // Retry visible read-only summary data using the same cache policy.
    // Never reopen a page, restart an editor, or force a new request on resume.
    const home=!el("dashboard-panel").hidden,events=!el("overview-panel").hidden;
    if(home)void dashboard.open();
    if(home||events){void loadBand(generation,true);if(!announcementBusy)void loadAnnouncements(generation);}
  });
  // A restored browser document (including an installed app) runs the same
  // session verification, not a full workspace reload.
  window.addEventListener("pageshow",event=>{if(event.persisted)void reconcileSession();});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)void reconcileSession();});

  const query = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1));
  const callbackError = query.has("error") || fragment.has("error");
  const callbackCode = query.has("code");
  let data,error;
  try{({data,error}=await client.auth.getSession());}catch(e){error=e;}
  if(callbackError || (callbackCode && (error || !data?.session))) {
    if(callbackError || callbackCode) history.replaceState(null,"",location.pathname);
    startingSession=false;
    signedOut("Sign-in did not complete. Use your authorized account and try again.",true);
    return;
  }
  if(error){
    startingSession=false;setAccessLoading(false);
    if(error.name==="AuthSessionMissingError"||[400,401,403].includes(error.status)){
      signedOut("Your session has ended. Sign in again.");return;
    }
    message("status","Connection unavailable. Reconnecting when the connection returns.",true);
    return;
  }
  await render(data?.session);
  startingSession=false;
  // Reconcile any cross-tab change received while initial access was checked.
  try{storedSessionChanged(await authStorage.storage.getItem(authStorage.storageKey));}catch{}
  // A fragment may prefill a private admin form, but never saves or shares anything automatically.
  if(fragment.get("resource-draft")==="new-scouts-parents"){
    history.replaceState(null,"",location.pathname+location.search);
    if(adminUnit)openPanel("parent-handbook-panel",null,"admin",null,{title:fragment.get("title"),url:fragment.get("url")});
  }
}
start().catch(() => {
  setAccessLoading(false);
  const id = el("workspace").hidden ? "status" : "workspace-status";
  message(id,"Unable to initialize Basecamp. Refresh and try again.",true);
});
