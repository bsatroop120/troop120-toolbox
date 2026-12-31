"use strict";
// This script is served ONLY by the loopback-only browser test runner.
// No SDK, keys, production accounts, HTTP requests or real unit data are used.
(()=>{
 const params=new URLSearchParams(location.search);
 const kind=params.get("fixture")||"signed-out";
 const loadingFixture=params.get("loading-fixture")==="1";
 const bootFixture=params.get("loading-boot")==="1";
 let releaseSession;
 const sessionGate=bootFixture?new Promise(resolve=>{releaseSession=resolve;}):Promise.resolve();
 if(bootFixture)window.__releaseAccessSession=releaseSession;
 let releaseUser,releaseCommunication;
 const userGate=loadingFixture?new Promise(resolve=>{releaseUser=resolve;}):Promise.resolve();
 const communicationGate=loadingFixture?new Promise(resolve=>{releaseCommunication=resolve;}):Promise.resolve();
 if(loadingFixture){window.__releaseAccessUser=releaseUser;window.__releaseAccessCommunication=releaseCommunication;}
 const seniorRanks=new URLSearchParams(location.search).get("senior-ranks")==="1",multiScout=kind==="parent"&&new URLSearchParams(location.search).get("multi-scout")==="1";
 const unit={id:"00000000-0000-4000-8000-000000000001",name:"Fictional Test Unit",slug:"troop-120"};
 const actor="00000000-0000-4000-8000-000000000002",memberId="00000000-0000-4000-8000-000000000003";
 const user={id:actor,email:"fictional-"+kind+"@example.invalid",user_metadata:{full_name:"Fictional "+kind},app_metadata:{provider:"email"}};
 const member={id:memberId,unit_id:unit.id,display_name:"Fictional "+kind,member_type:kind==="scout"?"youth":"adult",active:true};
 const approved=["admin","parent","scout","leader","unlinked"].includes(kind),role=kind==="admin"?"admin":kind==="leader"?"leader":kind==="scout"?"scout":"parent";
 const linked="00000000-0000-4000-8000-000000000005",other="00000000-0000-4000-8000-000000000006",inactive="00000000-0000-4000-8000-000000000007",different="00000000-0000-4000-8000-000000000008",second="00000000-0000-4000-8000-000000000010";
 const stamp=new Date().toISOString(),day=new Date(Date.now()+7*86400000);
 const chatFixture=kind==="parent"&&new URLSearchParams(location.search).get("chat-fixture")==="1";
 const chatRooms=[{id:"fictional-room-a",name:"Fictional Group A",available:true},{id:"fictional-room-b",name:"Fictional Group B",available:true},{id:"fictional-locked",name:"Fictional Locked",available:false}];
 const roomMessages=new Map(chatRooms.slice(0,2).map(r=>[r.id,Array.from({length:28},(_,i)=>({id:100-i,name:"Fictional Leader",created_at:stamp,body:r.name+" example message "+(28-i),mine:false}))]));
 const event={title:"Fictional Campout",starts_at:day.toISOString(),ends_at:new Date(+day+86400000).toISOString(),location:"Fictional Camp"};
 const attendanceEvent={title:"Fictional Upcoming Activity",starts_at:new Date(Date.now()+15*60000).toISOString(),ends_at:new Date(Date.now()+90*60000).toISOString(),location:"Fictional Hall"};
 const record={id:"00000000-0000-4000-8000-000000000004",body:"Fictional announcement for browser testing.",created_at:stamp,expires_at:null,unit_id:unit.id};
 const data=new Map([
  ["units",[unit]],["user_roles",approved?[{unit_id:unit.id,profile_id:actor,role_code:role}]:[]],
  ["member_accounts",approved?[{unit_id:unit.id,profile_id:actor,member_id:memberId}]:[]],["members",approved?[member,{id:linked,unit_id:unit.id,display_name:"Fictional Linked Scout",member_type:"youth",active:true},{id:other,unit_id:unit.id,display_name:"Fictional Other Scout",member_type:"youth",active:true},{id:inactive,unit_id:unit.id,display_name:"Fictional Inactive Scout",member_type:"youth",active:false},...(multiScout?[{id:second,unit_id:unit.id,display_name:"Fictional Second Scout",member_type:"youth",active:true}]:[])]:[]],
 ["family_relationships",kind==="parent"?[{unit_id:unit.id,adult_member_id:memberId,scout_member_id:linked,relationship_type:"parent"},{unit_id:unit.id,adult_member_id:memberId,scout_member_id:inactive,relationship_type:"guardian"},{unit_id:unit.id,adult_member_id:different,scout_member_id:other,relationship_type:"parent"},...(multiScout?[{unit_id:unit.id,adult_member_id:memberId,scout_member_id:second,relationship_type:"guardian"}]:[])]:[]],
  ["toolbox_announcements",[record]],["toolbox_band_events",[{unit_id:unit.id,events:kind==="leader"?[attendanceEvent,event]:[event],refreshed_at:stamp}]],
  ["toolbox_google_calendar_events",[{unit_id:unit.id,enabled:false,events:[],refreshed_at:stamp}]],
  ["toolbox_scoutbook_calendar_events",[{unit_id:unit.id,enabled:false,events:[],refreshed_at:stamp}]]
 ]);
 let authListener=null,authStorage=null,authKey=null,sessionInitialized=false;const calls=[];Object.defineProperty(window,"__fixtureCalls",{value:calls});
 const ok=data=>({data,error:null});
 function request(name,value){
  calls.push(name);
  const result=Promise.resolve(ok(value));
  result.abortSignal=()=>result;
  return result;
 }
 function query(table){
  let rows=(data.get(table)||[]).map(x=>({...x})),count=false,head=false;
  const q={
   select(_columns,opts){count=opts?.count==="exact";head=!!opts?.head;return q;},
   eq(key,value){rows=rows.filter(x=>x[key]===value);return q;},
   in(key,values){rows=rows.filter(x=>values.includes(x[key]));return q;},
   is(key,value){rows=rows.filter(x=>x[key]===value);return q;},
   order(){return q;},limit(n){rows=rows.slice(0,n);return q;},range(a,b){rows=rows.slice(a,b+1);return q;},
   not(){return q;},gte(){return q;},lte(){return q;},gt(){return q;},lt(){return q;},filter(){return q;},abortSignal(){return q;},
   maybeSingle(){return request("read:"+table,rows[0]||null);},single(){return q.maybeSingle();},
   then(resolve,reject){calls.push("read:"+table);return Promise.resolve({data:head?null:rows,error:null,count:count?rows.length:null}).then(resolve,reject);}
  };
  return q;
 }
 const reportFixture=params.get("reports-fixture")==="1";
 const reportTarget={owner_member_id:linked,owner_name:"Fictional Linked Scout",position_code:"senior-patrol-leader",patrol_id:null,patrol_name:null,can_submit:kind==="parent"};
 if(reportFixture)data.set("toolbox_leadership_reports",[{...reportTarget,id:"00000000-0000-4000-8000-000000000011",unit_id:unit.id,week_of:"2026-11-02",report_month:"2026-11-01",updated_at:stamp,is_submitted:true,completed:"Fictional completed task",planned:"",assistance:"",version:1,created_at:stamp,last_editor_name:"Fictional Editor",last_edit_by_supervisor:false,last_edit_by_parent:false}]);
 const values={
  get_toolbox_leadership_report_access:reportFixture?{member_id:memberId,supervisor:true,assignments:[reportTarget]}:null,
  get_toolbox_scout_responsibility:{version:1,troop_positions:["senior-patrol-leader"],patrol_position:null},
  get_toolbox_advancement_access:{scouts:kind==="parent"?[{scout_id:linked,can_edit:true},{scout_id:other,can_edit:true},...(multiScout?[{scout_id:second,can_edit:true}]:[])]:kind==="scout"?[{scout_id:memberId,can_edit:true}]:[]},
  get_toolbox_scoutbook_advancement:{rank_rows:seniorRanks?[["Scout","","","1/1/2026"],["Tenderfoot","","","1/1/2026"],["Second Class","","","1/1/2026"],["First Class","","","1/1/2026"],["Star","1","Example requirement","2/1/2026"],["Star","2","Example requirement","2/1/2026"],["Life","6","Example requirement","2/1/2026"],["Eagle","3","Example requirement","2/1/2026"]]:[["Scout","","","1/1/2026"],["Tenderfoot","1a","Example requirement","2/1/2026"],["Tenderfoot","1b","Example requirement",""]],badge_rows:seniorRanks?[["First Aid","1/1/2026"],["Swimming","1/2/2026"],["Hiking","1/3/2026"],["Cooking","1/4/2026"],["Art","1/5/2026"],["Chess","1/6/2026"],["Photography","100%"]]:[["Cooking","50%"],["Camping","20%"],["First Aid","1/1/2026"]]},
  get_toolbox_communication_access:{posts:true,pilot_chat:false},
  get_toolbox_trip_access:{allowed:false},
  get_toolbox_meal_access:{patrols:[{id:"00000000-0000-4000-8000-000000000009",name:"Fictional Patrol",active:true}]},
  get_toolbox_patrol_roster_positions:{patrol_id:"00000000-0000-4000-8000-000000000009",members:[{display_name:"Fictional Scout"},{display_name:"Fictional Other"}]},
  get_toolbox_dashboard_counts:{active_scouts:1,adult_leaders:1,active_patrols:0},
  get_toolbox_dashboard_sb_report_dates:{advancement_uploaded_at:null,merit_badge_uploaded_at:null},
  get_toolbox_calendar_visibility:{band:true,google:false,scoutbook:false},
  get_toolbox_unit_display_name:{display_name:(loadingFixture||bootFixture)?"Troop 450":"Fictional Test Unit",version:1},
  can_manage_toolbox_announcements:false,can_read_toolbox_plc_minutes:false,
  can_edit_toolbox_plc_minutes:kind==="leader"||kind==="admin",
  get_toolbox_attendance_types:[{code:"troop-meeting",name:"Troop Meeting",active:true},{code:"campout",name:"Campout",active:true}],
  get_toolbox_attendance_roster:[{member_id:linked,display_name:"Fictional Linked Scout",patrol_name:"Fictional Patrol",patrol_id:"00000000-0000-4000-8000-000000000009",status:"unmarked"}],
  list_toolbox_chat_rooms:chatFixture?chatRooms:[],
  save_toolbox_personal_theme:null,save_toolbox_personal_button_colors:null,save_toolbox_personal_navigation:null,save_toolbox_personal_announcement_ticker:null
 };
 const fixturePosts=[{id:2,name:"Fictional Leader",created_at:stamp,body:"Fictional meeting update\nBring your notebook.",comments:1,mine:false},{id:1,name:"Fictional Parent",created_at:stamp,body:"Fictional campout reminder.",comments:0,mine:false}];
 const fixtureComments=[{id:3,name:"Fictional Parent",created_at:stamp,body:"Fictional comment.",mine:false}];
 const client={
  from:query,
  rpc(name,args){
   if(name==="get_toolbox_admin_navigation_layout"&&kind==="leader"&&params.get("committee-fixture")==="1")return request("rpc:"+name,{revision:1,items:[{id:"00000000-0000-4000-8000-000000000021",anchor:"leadership",label:"PLC & Leadership",icon:"list",sections:[{id:"00000000-0000-4000-8000-000000000022",builtin:"operations",label:"Troop Operations",display:"both",buttons:[{id:"00000000-0000-4000-8000-000000000023",label:"Troop Committee Minutes",kind:"tool",target:"committee-minutes",icon:"file",display:"page"}]}]}]});
   if(chatFixture&&name==="read_toolbox_chat_room")return request("rpc:"+name,{messages:roomMessages.get(args.p_room_id)||[],members:[{name:"Fictional Supervisor",supervisor:true},{name:"Fictional Parent",supervisor:false}]});
   if(chatFixture&&name==="send_toolbox_chat_room"&&roomMessages.has(args.p_room_id)){roomMessages.get(args.p_room_id).unshift({id:101,name:member.display_name,created_at:stamp,body:args.p_body,mine:true});return request("rpc:"+name,null);}
   if(name==="list_toolbox_troop_posts")return request("rpc:"+name,args.p_kind==="comment"?(args.p_parent_id===2?fixtureComments:[]):fixturePosts);
   if(name==="sync_toolbox_troop_posts")return request("rpc:"+name,[...fixturePosts,...fixtureComments].filter(row=>args.p_ids.includes(row.id)).map(row=>({...row,version:1})));
   if(chatFixture&&name==="sync_toolbox_chat_messages")return request("rpc:"+name,(roomMessages.get(args.p_room_id)||[]).filter(row=>args.p_ids.includes(row.id)).map(row=>({...row,version:1})));
   if(name==="get_toolbox_troop_removed_posts")return request("rpc:"+name,[]);
   if(name==="send_toolbox_troop_posts"&&args.p_kind==="post"){fixturePosts.unshift({id:4,name:member.display_name,created_at:stamp,body:args.p_body,comments:0,mine:true});return request("rpc:"+name,null);}
   if(name==="get_toolbox_communication_unread_details"||name==="get_toolbox_troop_post_unread")return request("rpc:"+name,{post:0,chat:0,rooms:{}});
   if(name==="get_toolbox_scoutbook_advancement"&&multiScout&&args.p_scout_id===second)return request("rpc:"+name,{rank_rows:[["Scout","","","1/1/2026"],["Tenderfoot","","","2/1/2026"],["Second Class","1a","Example requirement",""]],badge_rows:[["First Aid","2/1/2026"],["Cooking","2/2/2026"],["Camping","60%"]]});
   if(name==="save_toolbox_personal_theme")data.set("toolbox_personal_theme",[{unit_id:unit.id,profile_id:actor,theme:args.p_theme}]);
   if(name==="save_toolbox_personal_button_colors")data.set("toolbox_personal_button_colors",[{unit_id:unit.id,profile_id:actor,palette:args.p_palette}]);
   if(name==="save_toolbox_personal_navigation")data.set("toolbox_personal_navigation",args.p_item_order?[{unit_id:unit.id,profile_id:actor,item_order:args.p_item_order}]:[]);
   if(name==="save_toolbox_personal_announcement_ticker")data.set("toolbox_personal_announcement_ticker",[{unit_id:unit.id,profile_id:actor,show_ticker:args.p_show_ticker}]);
   if(loadingFixture&&name==="get_toolbox_communication_access")return communicationGate.then(()=>request("rpc:"+name,values[name]));
   return request("rpc:"+name,Object.hasOwn(values,name)?values[name]:null);
  },
  functions:{invoke(name){return request("function:"+name,{configured:false,documents:[],years:[]});}},
  auth:{
   async getSession(){
    await sessionGate;
    // Match the SDK's custom-storage contract; the app now reconciles the
    // stored session with the verified session after startup and sign-out.
    if(!sessionInitialized){
     sessionInitialized=true;
     if(kind!=="signed-out")await authStorage.setItem(authKey,JSON.stringify({user,access_token:"FICTIONAL-NOT-A-TOKEN"}));
     else await authStorage.removeItem(authKey);
    }
    const raw=await authStorage.getItem(authKey);
    return ok({session:raw?JSON.parse(raw):null});
   },
   async getUser(){await userGate;return kind==="access-error"?{data:null,error:{message:"Fictional verification failure"}}:ok({user});},
   onAuthStateChange(fn){authListener=fn;return {data:{subscription:{unsubscribe(){authListener=null;}}}};},
   async signOut(){await authStorage.removeItem(authKey);if(authListener)authListener("SIGNED_OUT");return ok(null);}
  }
 };
 window.supabase={createClient(_url,_key,{auth}){authStorage=auth.storage;authKey=auth.storageKey;return client;}};
})();
