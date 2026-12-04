"use strict";
// This script is loaded only inside the opaque-origin preview frame.
// No real SDK, tokens, member IDs, data, storage or network requests.
(()=>{
 const doc=document.documentElement;
 const kind=doc.dataset.rolePreviewMode;
 if(!["leader","parent","scout","spl","aspl"].includes(kind)||window.parent===window)return;
 const youth=["scout","spl","aspl"].includes(kind),role=youth?"scout":kind;
 const unit={id:"00000000-0000-4000-8000-000000000001",name:"Fictional Preview Unit",slug:"troop-120"};
 const actor="00000000-0000-4000-8000-000000000002",memberId="00000000-0000-4000-8000-000000000003",childId="00000000-0000-4000-8000-000000000005",patrolId="00000000-0000-4000-8000-000000000006";
 const user={id:actor,email:"preview@example.invalid",user_metadata:{full_name:"Example "+(youth?"Scout":kind==="parent"?"Parent":"Adult Leader")},app_metadata:{provider:"email"}};
 const member={id:memberId,unit_id:unit.id,display_name:user.user_metadata.full_name,member_type:youth?"youth":"adult",active:true};
 const child={id:childId,unit_id:unit.id,display_name:"Example linked Scout",member_type:"youth",active:true};
 const codes=new Set(["senior-patrol-leader","assistant-senior-patrol-leader","troop-guide","quartermaster","scribe","historian","librarian","chaplain-aide","instructor","den-chief","outdoor-ethics","webmaster","bugler","oa-representative","junior-assistant-scoutmaster"]);
 const positions=[...new Set([...(doc.dataset.rolePreviewPositions||"").split(",").filter(x=>codes.has(x)),...(kind==="spl"?["senior-patrol-leader"]:kind==="aspl"?["assistant-senior-patrol-leader"]:[])])];
 const patrolPosition=["patrol-leader","assistant-patrol-leader"].includes(doc.dataset.rolePreviewPatrol)?doc.dataset.rolePreviewPatrol:null;
 const stamp=new Date().toISOString(),day=new Date(Date.now()+7*86400000);
 const event={title:"Example Campout",starts_at:day.toISOString(),ends_at:new Date(+day+86400000).toISOString(),location:"Example Camp"};
 const data=new Map([
  ["units",[unit]],["user_roles",[{unit_id:unit.id,profile_id:actor,role_code:role}]],
  ["member_accounts",[{unit_id:unit.id,profile_id:actor,member_id:memberId}]],
  ["members",kind==="parent"?[member,child]:[member]],
  ["family_relationships",kind==="parent"?[{unit_id:unit.id,adult_member_id:memberId,scout_member_id:childId,relationship_type:"parent"}]:[]],
  ["toolbox_announcements",[{id:"00000000-0000-4000-8000-000000000004",body:"Example announcement — not live troop information.",created_at:stamp,expires_at:null,unit_id:unit.id}]],
  ["toolbox_band_events",[{unit_id:unit.id,events:[event],refreshed_at:stamp}]],
  ["toolbox_google_calendar_events",[{unit_id:unit.id,enabled:false,events:[],refreshed_at:stamp}]],
  ["toolbox_scoutbook_calendar_events",[{unit_id:unit.id,enabled:false,events:[],refreshed_at:stamp}]]
 ]);
 const ok=data=>({data,error:null}),denied=()=>({data:null,error:{code:"PREVIEW_READ_ONLY",message:"Read-only preview: action or data unavailable"}});
 function request(value){const p=Promise.resolve(value);p.abortSignal=()=>p;return p;}
 function query(table){
  let rows=(data.get(table)||[]).map(x=>({...x})),count=false,head=false,write=false;
  const q={
   select(_columns,opts){count=opts?.count==="exact";head=!!opts?.head;return q;},
   eq(key,value){rows=rows.filter(x=>x[key]===value);return q;},
   in(key,values){rows=rows.filter(x=>values.includes(x[key]));return q;},
   is(key,value){rows=rows.filter(x=>x[key]===value);return q;},
   order(){return q;},limit(n){rows=rows.slice(0,n);return q;},range(a,b){rows=rows.slice(a,b+1);return q;},
   not(){return q;},gte(){return q;},lte(){return q;},gt(){return q;},lt(){return q;},filter(){return q;},abortSignal(){return q;},
   insert(){write=true;return q;},update(){write=true;return q;},upsert(){write=true;return q;},delete(){write=true;return q;},
   maybeSingle(){return request(write?denied():ok(rows[0]||null));},single(){return q.maybeSingle();},
   then(resolve,reject){return Promise.resolve(write?denied():{data:head?null:rows,error:null,count:count?rows.length:null}).then(resolve,reject);}
  };return q;
 }
 const owner=youth?memberId:kind==="parent"?childId:null;
 const reportCodes=youth?positions:kind==="parent"?["scribe"]:[];
 const assignments=owner?[...reportCodes.map(code=>({owner_member_id:owner,owner_name:youth?member.display_name:child.display_name,position_code:code,patrol_id:null,patrol_name:null,can_submit:true})),...(youth&&patrolPosition?[{owner_member_id:owner,owner_name:member.display_name,position_code:patrolPosition,patrol_id:patrolId,patrol_name:"Example Patrol",can_submit:true}]:[])]:[];
 const values={
  get_toolbox_communication_access:{posts:true,pilot_chat:false},
  get_toolbox_trip_access:{allowed:kind==="leader"||positions.includes("senior-patrol-leader")||positions.includes("assistant-senior-patrol-leader")},
  get_toolbox_meal_access:{patrols:[{id:patrolId,name:"Example Patrol",active:true}]},
  get_toolbox_patrol_roster_positions:{patrol_id:patrolId,members:[{display_name:"Example Scout"},{display_name:"Example Patrol Member"}]},
  get_toolbox_advancement_access:{scouts:owner?[{scout_id:owner,can_edit:true}]:[]},
  get_toolbox_scoutbook_advancement:{rank_rows:[["Scout","","","1/1/2026"],["Tenderfoot","1a","Example requirement","2/1/2026"],["Tenderfoot","1b","Example requirement",""]],badge_rows:[]},
  get_toolbox_dashboard_counts:{active_scouts:8,adult_leaders:3,active_patrols:1},
  get_toolbox_dashboard_sb_report_dates:{advancement_uploaded_at:null,merit_badge_uploaded_at:null},
  get_toolbox_calendar_visibility:{band:true,google:false,scoutbook:false},
  get_toolbox_unit_display_name:{display_name:"Fictional Preview Unit",version:1},
  get_toolbox_scout_responsibility:{version:1,troop_positions:positions,patrol_position:patrolPosition},
  get_toolbox_leadership_report_access:{member_id:memberId,supervisor:kind==="leader"||positions.includes("senior-patrol-leader"),assignments},
  can_manage_toolbox_announcements:false,can_read_toolbox_plc_minutes:kind==="leader"||positions.includes("senior-patrol-leader"),
  list_toolbox_chat_rooms:[],
 };
 const client={
  from:query,
  rpc(name){return request(Object.hasOwn(values,name)?ok(values[name]):denied());},
  functions:{invoke(){return request(denied());}},
  auth:{
   async getSession(){return ok({session:{user,access_token:"FICTIONAL-NOT-A-TOKEN"}});},
   async getUser(){return ok({user});},
   onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};},
   async signOut(){return denied();}
  }
 };
 window.supabase={createClient(){return client;}};
 window.createBasecampMobileAuthStorage=()=>({storage:{getItem:()=>null,setItem(){},removeItem(){}},storageKey:"fictional",lockChoice(){},unlockChoice(){}});
 window.createBasecampRolePreview=()=>({configure(){},reset(){}});
 // No external links, forms, or account actions in this frame. Even a missed
 // UI control can only reach the deny-by-default in-memory adapter above.
 document.addEventListener("submit",e=>{e.preventDefault();e.stopImmediatePropagation();},true);
 document.addEventListener("click",e=>{
  const target=e.target.closest?.("a,button,input,select,textarea,[contenteditable]");
  if(!target)return;
  if(target.matches("a[href],button[type=submit],#sign-out,#view-as-menu,#header-mobile-app a,#login-mobile-app-link")||target.closest("form")){e.preventDefault();e.stopImmediatePropagation();}
 },true);
 function lock(){
  document.querySelectorAll("a[href]").forEach(a=>a.removeAttribute("href"));
  document.querySelectorAll("button[type=submit],input[type=submit],#sign-out,#view-as-menu").forEach(b=>{if(!b.disabled)b.disabled=true;});
  document.querySelectorAll("[contenteditable=true]").forEach(x=>x.setAttribute("contenteditable","false"));
  const panel=document.getElementById("dashboard-panel");
  if(panel&&!panel.hidden&&!lock.ready){lock.ready=true;window.parent.postMessage("basecamp-role-preview-ready","*");}
 }
 document.addEventListener("DOMContentLoaded",()=>{lock();new MutationObserver(lock).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","href","disabled","contenteditable"]});});
})();
