"use strict";
// View As is a UI simulation, never an authenticated role switch.
// The parent owns the real session. The opaque-origin frame uses fictional data.
(function(root){
 const ROLES=Object.freeze({leader:"Adult Leader",parent:"Parent / Guardian",scout:"Scout",spl:"Senior Patrol Leader",aspl:"Assistant Senior Patrol Leader"});
 const POSITIONS=new Set(["senior-patrol-leader","assistant-senior-patrol-leader","troop-guide","quartermaster","scribe","historian","librarian","chaplain-aide","instructor","den-chief","outdoor-ethics","webmaster","bugler","oa-representative","junior-assistant-scoutmaster"]);
 const PATROL_POSITIONS=new Set(["patrol-leader","assistant-patrol-leader"]);
 function access(roles,type){return type==="adult"?{admin:roles.includes("admin"),parent:roles.includes("parent")}:{admin:false,parent:false};}
 function positions(row){return [...new Set(Array.isArray(row?.troop_positions)?row.troop_positions:row?.troop_position?[row.troop_position]:[])].filter(x=>POSITIONS.has(x));}
 function buildDocument(html,base,role,selectedPositions=[],patrolPosition="",mobile=false){
  if(!Object.hasOwn(ROLES,role))throw Error("Unknown preview role");
  const url=new URL(base),origin=url.origin;
  if(!["https:","http:"].includes(url.protocol))throw Error("Invalid preview origin");
  const dir=new URL("./",url).href;
  const sdk=/<script\b[^>]*src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"[^>]*><\/script>/g;
  const csp=/<meta http-equiv="Content-Security-Policy" content="[^"]*">/g;
  const auth=/<script defer src="\.\/mobile-auth-storage-v[^"]+\.js"><\/script>/g;
  const preview=/<script defer src="\.\/role-preview-v1\.js"><\/script>/g;
  for(const pattern of [sdk,csp,auth,preview])if([...html.matchAll(pattern)].length!==1)throw Error("Preview source changed");
  const codes=selectedPositions.filter(x=>POSITIONS.has(x));
  const patrol=PATROL_POSITIONS.has(patrolPosition)?patrolPosition:"";
  const policy="default-src 'none'; script-src "+origin+"; style-src "+origin+"; img-src "+origin+" blob: data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; manifest-src 'none'; worker-src 'none'";
  return html.replace(csp,'<meta http-equiv="Content-Security-Policy" content="'+policy+'">')
   .replace(sdk,'<script defer src="./role-preview-fixture-v1.js"></script>')
   .replace(auth,"").replace(preview,"")
   .replace(/<script src="\.\/mobile-(?:preview-start|install)-v[^"?]+\.js(?:\?[^"]*)?"><\/script>/g,"")
   .replace(/<html lang="en"([^>]*)>/,(_tag,attributes)=>'<html lang="en" data-role-preview-mode="'+role+'" data-role-preview-positions="'+codes.join(",")+'" data-role-preview-patrol="'+patrol+'"'+(mobile?' data-mobile-preview="true"':'')+attributes+'>')
   .replace(/\b(src|href)="\.\/([^"]*)"/g,(_m,key,value)=>key+'="'+dir+value+'"');
 }
 async function linkedScouts(client,unit,adult){
  const links=await client.from("family_relationships").select("scout_member_id,relationship_type",{count:"exact"})
   .eq("unit_id",unit).eq("adult_member_id",adult).in("relationship_type",["parent","guardian"]).limit(500);
  if(links.error||!Array.isArray(links.data)||links.count!==links.data.length)throw Error("Family records could not be verified");
  const ids=[...new Set(links.data.filter(x=>["parent","guardian"].includes(x.relationship_type)&&typeof x.scout_member_id==="string").map(x=>x.scout_member_id))];
  if(!ids.length)return [];
  const scouts=await client.from("members").select("id,display_name",{count:"exact"}).eq("unit_id",unit).eq("active",true).eq("member_type","youth").in("id",ids).order("display_name").limit(500);
  if(scouts.error||!Array.isArray(scouts.data)||scouts.count!==scouts.data.length||scouts.data.some(x=>!ids.includes(x.id)||typeof x.display_name!=="string"))throw Error("Scout records could not be verified");
  return scouts.data.map(x=>({id:x.id,name:x.display_name}));
 }
 function create({client,el,getGeneration,getActor,closeAccount}){
  const button=el("view-as-menu"),dialog=el("view-as-dialog"),select=el("view-as-role"),status=el("view-as-status"),frame=el("view-as-frame"),launch=el("view-as-launch"),title=el("view-as-title"),chooser=el("view-as-chooser");
  let context=null,epoch=0,blob=null,choices=new Map(),timer=null;
  function unload(){clearTimeout(timer);timer=null;frame.hidden=true;frame.removeAttribute("src");if(blob)URL.revokeObjectURL(blob);blob=null;}
  function clear(){epoch++;unload();choices.clear();select.replaceChildren();launch.disabled=true;status.textContent="";chooser.hidden=false;title.textContent="View As — Role Preview";}
  function reset(){clear();context=null;button.hidden=true;if(dialog.open)dialog.close();}
  function configure(unit,member,roles){
   reset();const grant=access(roles,member.member_type);
   if(!grant.admin&&!grant.parent)return;
   context={unit,member:member.id,user:getActor(),generation:getGeneration()};button.hidden=false;
  }
  function current(ctx,ticket){return context===ctx&&ctx.user===getActor()&&ctx.generation===getGeneration()&&ticket===epoch&&dialog.open;}
  async function verify(ctx){
   const user=await client.auth.getUser();
   if(user.error||user.data?.user?.id!==ctx.user)throw Error("Sign-in no longer verified");
   const [roles,link]=await Promise.all([
    client.from("user_roles").select("role_code").eq("unit_id",ctx.unit).eq("profile_id",ctx.user),
    client.from("member_accounts").select("member_id").eq("unit_id",ctx.unit).eq("profile_id",ctx.user).maybeSingle()
   ]);
   if(roles.error||link.error||link.data?.member_id!==ctx.member)throw Error("Account link could not be verified");
   const own=await client.from("members").select("id,member_type").eq("unit_id",ctx.unit).eq("id",ctx.member).eq("active",true).eq("member_type","adult").maybeSingle();
   if(own.error||!own.data)throw Error("Active adult membership could not be verified");
   const grant=access((roles.data||[]).map(r=>r.role_code),own.data.member_type);
   if(!grant.admin&&!grant.parent)throw Error("Preview access is no longer assigned");
   return grant;
  }
  function add(value,choice){choices.set(value,choice);select.append(new Option(choice.name,value));}
  async function open(){
   const ctx=context;if(!ctx||dialog.open)return;clear();const ticket=epoch;closeAccount();dialog.showModal();
   status.textContent="Verifying your role and family links…";
   try{
    const grant=await verify(ctx);if(!current(ctx,ticket))return;
    select.append(new Option("Choose a view",""));
    if(grant.admin)for(const [role,name] of Object.entries(ROLES))add("role:"+role,{role,name});
    if(grant.parent){
     try{const scouts=await linkedScouts(client,ctx.unit,ctx.member);if(!current(ctx,ticket))return;
      for(const scout of scouts)add("linked:"+scout.id,{role:"scout",id:scout.id,name:scout.name+" — linked Scout"});
      status.textContent=scouts.length?"Select a role or linked Scout.":"No active linked Scouts found.";
     }catch{if(!current(ctx,ticket))return;status.textContent="Unable to verify linked Scouts. Linked preview is unavailable.";}
    }else status.textContent="Select a role to preview.";
    if(!choices.size)status.textContent="No verified preview choices available.";
   }catch{if(current(ctx,ticket))status.textContent="Unable to verify preview access. Close and try again.";}
  }
  button.addEventListener("click",()=>void open());
  select.addEventListener("change",()=>{launch.disabled=!choices.has(select.value);});
  launch.addEventListener("click",async()=>{
   const ctx=context,choice=choices.get(select.value),ticket=++epoch;if(!ctx||!choice)return;
   launch.disabled=true;status.textContent="Preparing an isolated preview…";let codes=[],patrol="";
   try{
    const grant=await verify(ctx);if(!current(ctx,ticket))return;
    if(choice.id){
     if(!grant.parent)throw Error("Parent role unavailable");
     const scouts=await linkedScouts(client,ctx.unit,ctx.member);
     if(!current(ctx,ticket))return;
     if(!scouts.some(s=>s.id===choice.id))throw Error("Scout is no longer linked");
     const result=await client.rpc("get_toolbox_scout_responsibility",{p_unit_id:ctx.unit,p_member_id:choice.id});
     if(!current(ctx,ticket))return;
     if(result.error||!Number.isInteger(result.data?.version))throw Error("Unable to verify the linked Scout's current positions");
     codes=positions(result.data);patrol=PATROL_POSITIONS.has(result.data.patrol_position)?result.data.patrol_position:"";
    }else if(!grant.admin)throw Error("Administrator role unavailable");
    const response=await fetch(new URL("./index.html",location.href),{credentials:"omit",cache:"no-cache",redirect:"error"});
    if(!response.ok)throw Error("Preview unavailable");
    const html=buildDocument(await response.text(),location.href,choice.role,codes,patrol,document.documentElement.dataset.mobilePreview==="true");
    if(!current(ctx,ticket))return;
    blob=URL.createObjectURL(new Blob([html],{type:"text/html;charset=utf-8"}));
    title.textContent="Preview Mode — "+choice.name;chooser.hidden=true;frame.hidden=false;frame.src=blob;
    status.textContent="Loading fictional records…";
    timer=setTimeout(()=>{if(current(ctx,ticket)&&blob){status.textContent="Preview did not finish loading. Exit and try again.";unload();chooser.hidden=false;launch.disabled=!choices.has(select.value);}},20000);
   }catch{if(current(ctx,ticket)){unload();chooser.hidden=false;status.textContent="Unable to start this preview. Your live account is unchanged. Close and try again.";launch.disabled=!choices.has(select.value);}}
  });
  window.addEventListener("message",event=>{
   if(dialog.open&&blob&&event.source===frame.contentWindow&&event.origin==="null"&&event.data==="basecamp-role-preview-ready"){
    clearTimeout(timer);timer=null;status.textContent="Read-only simulation • Fictional data • Signed-in account unchanged";
   }
  });
  el("view-as-exit").addEventListener("click",()=>{clear();dialog.close();});
  dialog.addEventListener("cancel",()=>clear());
  dialog.addEventListener("close",()=>{clear();if(context&&!button.hidden&&!el("account-control").hidden)el("account-toggle").focus();});
  return {configure,reset};
 }
 if(typeof module!=="undefined"&&module.exports)module.exports={access,positions,linkedScouts,buildDocument};
 else root.createBasecampRolePreview=create;
})(typeof window!=="undefined"?window:globalThis);
