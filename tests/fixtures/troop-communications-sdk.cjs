"use strict";
// This script is served ONLY by the loopback-only browser test runner.
// No SDK, keys, production accounts, HTTP requests or real unit data are used.
(()=>{
 const kind=new URLSearchParams(location.search).get("fixture")||"signed-out";
 const unit={id:"00000000-0000-4000-8000-000000000001",name:"Fictional Test Unit",slug:"troop-120"};
 const actor="00000000-0000-4000-8000-000000000002",memberId="00000000-0000-4000-8000-000000000003";
 const user={id:actor,email:"fictional-"+kind+"@example.invalid",user_metadata:{full_name:"Fictional "+kind},app_metadata:{provider:"email"}};
 const member={id:memberId,unit_id:unit.id,display_name:"Fictional "+kind,member_type:kind==="scout"?"youth":"adult",active:true};
 const approved=["parent","scout","leader"].includes(kind),role=kind;
 const stamp=new Date().toISOString(),day=new Date(Date.now()+7*86400000);
 const event={title:"Fictional Campout",starts_at:day.toISOString(),ends_at:new Date(+day+86400000).toISOString(),location:"Fictional Camp",event_key:"scoutbook:"+"b".repeat(64),all_day:false};
 const record={id:"00000000-0000-4000-8000-000000000004",body:"Fictional announcement for browser testing.",created_at:stamp,expires_at:null,unit_id:unit.id};
 const listA={id:"00000000-0000-4000-8000-000000000010",unit_id:unit.id,title:"A first checklist",category:"backpacking",source_id:"fictional_first_document",body_text:"Clothing\n- Hat",source_modified_at:stamp,refreshed_at:stamp,version:1};
 const listB={...listA,id:"00000000-0000-4000-8000-000000000011",title:"Second checklist",display_title:"Fictional event gear",source_id:"fictional_second_document",body_text:"Clothing\n- Sleeping bag"};
 let info={body_html:"<p>Fictional event information</p>",version:1,can_edit:kind==="leader",packing_list:kind==="parent"||kind==="scout"?{id:listB.id,title:listB.display_title,category:listB.category}:null};
 const data=new Map([
  ["units",[unit]],["user_roles",approved?[{unit_id:unit.id,profile_id:actor,role_code:role}]:[]],
  ["member_accounts",approved?[{unit_id:unit.id,profile_id:actor,member_id:memberId}]:[]],["members",approved?[member]:[]],
  ["toolbox_announcements",[record]],["toolbox_band_events",[{unit_id:unit.id,events:[],refreshed_at:stamp}]],
  ["toolbox_google_calendar_events",[{unit_id:unit.id,enabled:false,events:[],refreshed_at:stamp}]],
  ["toolbox_scoutbook_calendar_events",[{unit_id:unit.id,enabled:true,events:[event],refreshed_at:stamp}]],["toolbox_packing_lists",[listA,listB]]
 ]);
 const room={id:"00000000-0000-4000-8000-000000000050",name:"Fictional supervised group",available:true};
 let posts=[{id:1,name:"Fictional leader",body:"Welcome to the fictional shared feed",created_at:stamp,mine:false,comments:0}],replies=[],chat=[{id:1,name:"Fictional supervisor",body:"Fictional supervised chat",created_at:stamp,mine:false}],nextId=2;
 const assigned=approved&&kind!=="parent";
 let authListener=null;const calls=[];Object.defineProperty(window,"__fixtureCalls",{value:calls});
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
 const values={
  get_toolbox_trip_access:{allowed:false},
  get_toolbox_meal_access:{patrols:[]},
  get_toolbox_dashboard_counts:{active_scouts:1,adult_leaders:1,active_patrols:0},
  get_toolbox_dashboard_sb_report_dates:{advancement_uploaded_at:null,merit_badge_uploaded_at:null},
  get_toolbox_calendar_visibility:{band:true,google:false,scoutbook:true},
  get_toolbox_unit_display_name:{display_name:"Fictional Test Unit",version:1},
  can_manage_toolbox_announcements:false,can_read_toolbox_plc_minutes:false,
  get_toolbox_communication_access:{posts:approved,pilot_chat:false},
  list_toolbox_chat_rooms:assigned?[room]:[],
  save_toolbox_personal_theme:null,save_toolbox_personal_button_colors:null,save_toolbox_personal_navigation:null,save_toolbox_personal_announcement_ticker:null
 };
 const client={
  from:query,
  rpc(name,args){
   if(name==="get_toolbox_troop_post_unread")return request("rpc:"+name,{post:0,chat:0});
   if(name==="get_toolbox_troop_removed_posts")return request("rpc:"+name,[]);
   if(name==="list_toolbox_troop_posts")return request("rpc:"+name,args.p_kind==="comment"?replies.filter(x=>x.parent_id===args.p_parent_id):posts);
   if(name==="send_toolbox_troop_posts"){
    const item={id:nextId++,name:user.user_metadata.full_name,body:args.p_body,created_at:stamp,mine:true,comments:0,parent_id:args.p_parent_id};
    if(args.p_kind==="post")posts=[item,...posts];else{replies=[item,...replies];const post=posts.find(x=>x.id===args.p_parent_id);if(post)post.comments++;}
    return request("rpc:"+name,item.id);
   }
   if(name==="read_toolbox_chat_room")return request("rpc:"+name,{messages:chat,members:[{name:"Fictional Supervisor A",supervisor:true},{name:"Fictional Supervisor B",supervisor:true}]});
   if(name==="send_toolbox_chat_room"){chat=[{id:nextId++,name:user.user_metadata.full_name,body:args.p_body,created_at:stamp,mine:true},...chat];return request("rpc:"+name,chat[0].id);}
   if(["list_toolbox_posts_chat","send_toolbox_posts_chat","get_toolbox_posts_chat_unread"].includes(name)){calls.push("FORBIDDEN_LEGACY:"+name);return Promise.resolve({data:null,error:{message:"Pilot denied"}});}

   if(name==="get_toolbox_event_information")return request("rpc:"+name,info);
   if(name==="save_toolbox_event_information_with_packing"){
    if(!info.can_edit||args.p_expected_version!==info.version)return Promise.resolve({data:null,error:{message:"Not permitted"}});
    const row=[listA,listB].find(x=>x.id===args.p_packing_list_id);
    info={...info,body_html:args.p_body_html,version:info.version+1,packing_list:row?{id:row.id,title:row.display_title||row.title,category:row.category}:null};
    return request("rpc:"+name,info);
   }
   if(name==="save_toolbox_personal_theme")data.set("toolbox_personal_theme",[{unit_id:unit.id,profile_id:actor,theme:args.p_theme}]);
   if(name==="save_toolbox_personal_button_colors")data.set("toolbox_personal_button_colors",[{unit_id:unit.id,profile_id:actor,palette:args.p_palette}]);
   if(name==="save_toolbox_personal_navigation")data.set("toolbox_personal_navigation",args.p_item_order?[{unit_id:unit.id,profile_id:actor,item_order:args.p_item_order}]:[]);
   if(name==="save_toolbox_personal_announcement_ticker")data.set("toolbox_personal_announcement_ticker",[{unit_id:unit.id,profile_id:actor,show_ticker:args.p_show_ticker}]);
   return request("rpc:"+name,Object.hasOwn(values,name)?values[name]:null);
  },
  functions:{invoke(name){return request("function:"+name,{configured:false,documents:[],years:[]});}},
  auth:{
   async getSession(){return ok({session:kind==="signed-out"?null:{user,access_token:"FICTIONAL-NOT-A-TOKEN"}});},
   async getUser(){return ok({user});},
   onAuthStateChange(fn){authListener=fn;return {data:{subscription:{unsubscribe(){authListener=null;}}}};},
   async signOut(){if(authListener)authListener("SIGNED_OUT");return ok(null);}
  }
 };
 window.supabase={createClient(){return client;}};
})();
