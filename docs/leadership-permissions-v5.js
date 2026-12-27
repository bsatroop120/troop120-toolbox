"use strict";
// Saved unit settings are the source of truth; one atomic save applies them.
(function(root){
  const features=Object.freeze([
    ["reports","Leadership Reports"],["plc-agendas","PLC Agendas"],["plc-minutes","PLC Minutes"],
    ["committee-minutes","Committee Minutes"],["attendance","Attendance"],["quartermaster","Quartermaster"],
    ["meeting-plans","Meeting Plans"],["announcements","Announcements"],["advancement-planning","Advancement Planning"],["historian","Historian"]
  ].map(Object.freeze));
  const standard=["Own Reports","View","View","None","None","None","View","None"];
  const rows=Object.freeze([
    ["adult-admin","Troop Admin",["View All","View","Manage","View","Manage","Manage","View","Manage"]],
    ["adult-leader","Adult Leader",["View All","View","Edit","View","Manage","View","View","None"]],
    ["parent","Parent / Guardian",["Linked Scout","View","View","View","Inherit – View Only","Inherit – View Only","View","Inherit – View Only"]],
    ["senior-patrol-leader","Senior Patrol Leader",["View All + Own","View","Edit","None","Edit","View","View","Manage"]],
    ["assistant-senior-patrol-leader","Assistant Senior Patrol Leader",["View All + Own","View","Edit","None","Edit","View","View","Manage"]],
    ["junior-assistant-scoutmaster","Junior Assistant Scoutmaster",["Own Reports","View","View","None","None","View","View","None"]],
    ["patrol-leader","Patrol Leader",["Own Reports","View","View","None","Own Patrol","View","View","None"]],
    ["assistant-patrol-leader","Assistant Patrol Leader",["Own Reports","View","View","None","Own Patrol","View","View","None"]],
    ["troop-guide","Troop Guide",standard],
    ["quartermaster","Quartermaster",["Own Reports","View","View","None","None","Manage","View","None"]],
    ["scribe","Scribe",["Own Reports","View","Edit","None","Edit","None","View","None"]],
    ["historian","Historian",standard],["librarian","Librarian",standard],["instructor","Instructor",standard],
    ["chaplain-aide","Chaplain's Aide",standard],["den-chief","Den Chief",standard],["outdoor-ethics","Outdoor Ethics Guide",standard],
    ["webmaster","Webmaster",standard],["bugler","Bugler",standard],["oa-representative","Order of the Arrow Representative",standard],
    ["troop-member","Troop Member",["None","View","View","None","None","None","View","None"]]
  ].map(([id,label,values])=>Object.freeze({id,label,values:Object.freeze([...values,["adult-admin","adult-leader","senior-patrol-leader","assistant-senior-patrol-leader","junior-assistant-scoutmaster","patrol-leader","assistant-patrol-leader","troop-guide","instructor"].includes(id)?"View":"None",id==="historian"?"Edit":id==="adult-admin"?"Manage":id==="adult-leader"?"View":"None"])})));
  const roleIds=new Set(rows.map(r=>r.id)),featureIds=new Set(features.map(f=>f[0]));
  function options(role,feature){
    if(!roleIds.has(role)||!featureIds.has(feature))return [];
    if(feature==="advancement-planning")return ["None","View"];
    if(feature==="historian")return role==="parent"?["None","View"]:["None","View","Edit","Manage"];
    if(feature==="reports"){
      if(role==="parent")return ["None","Linked Scout","View All"];
      if(role==="adult-admin"||role==="adult-leader")return ["None","View All"];
      return ["None","Own Reports","View All","View All + Own"];
    }
    const documents=["plc-agendas","committee-minutes","meeting-plans"].includes(feature);
    const values=documents?["None","View"]:feature==="attendance"?["None","View","Own Patrol","Edit","Manage"]:["None","View","Edit","Manage"];
    if(role==="parent")values.push(...(documents?["Inherit – View Only"]:["Inherit","Inherit – View Only"]));
    return values;
  }
  function defaults(){return Object.fromEntries(rows.map(r=>[r.id,Object.fromEntries(features.map(([id],i)=>[id,r.values[i]]))]));}
  function validate(value){
    if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==rows.length)return null;
    const out=defaults();
    for(const r of rows){
      if(!Object.hasOwn(value,r.id))return null;
      const row=value[r.id];if(!row||typeof row!=="object"||Array.isArray(row)||Object.keys(row).some(k=>!featureIds.has(k)))return null;
      for(const [id] of features){if(["advancement-planning","historian"].includes(id)&&!Object.hasOwn(row,id))continue;if(!Object.hasOwn(row,id)||!options(r.id,id).includes(row[id]))return null;out[r.id][id]=row[id];}
    }
    return out;
  }
  function key(scope){
    if(typeof scope?.unit!=="string"||!scope.unit||typeof scope?.actor!=="string"||!scope.actor)return null;
    return "basecamp:leadership-permissions:draft:v1:"+encodeURIComponent(scope.unit)+":"+encodeURIComponent(scope.actor);
  }
  function countChanges(a,b){return rows.reduce((n,r)=>n+features.filter(([id])=>a[r.id][id]!==b[r.id][id]).length,0);}
  function roleLabel(row,unitAdminLabel){
    if(row.id!=="adult-admin")return row.label;
    // Reuse the same label as the account-role editor; keep the stable row ID.
    return ["Troop Admin","Pack Admin","Crew Admin","Ship Admin","Unit Admin"].includes(unitAdminLabel)?unitAdminLabel:"Unit Admin";
  }
  function normalizeSettings(data){
    if(!data||typeof data.enforced!=="boolean"||!Number.isSafeInteger(data.revision)||data.revision<0||
       !Number.isSafeInteger(data.release_revision)||data.release_revision<0||data.release_revision>data.revision)return null;
    if(data.revision===0)return data.matrix===null&&data.baseline===null&&data.release_revision===0&&!data.enforced?
      {revision:0,release_revision:0,matrix:null,baseline:null,enforced:false}:null;
    const matrix=validate(data.matrix),baseline=validate(data.baseline);
    if(!matrix||!baseline||(data.enforced&&data.release_revision!==data.revision))return null;
    return {revision:data.revision,release_revision:data.release_revision,matrix,baseline,enforced:data.enforced};
  }
  function create({el,getScope,getUnitAdminLabel=()=>"Troop Admin",client=null}){
    const head=el("lp-head"),body=el("lp-body"),status=el("lp-status"),summary=el("lp-summary");
    const resetButton=el("lp-reset"),cancel=el("lp-cancel"),saveButton=el("lp-save"),panel=el("leadership-permissions-panel");
    const label=el("lp-release-label");
    let activeKey=null,saved=null,draft=null,baseline=null,server=null,fields=[],busy=false,writing=false,requestId=0;
    const authorized=()=>!!activeKey&&key(getScope())===activeKey&&!panel.hidden;
    const valid=(ticket,k)=>ticket===requestId&&k===activeKey&&authorized();
    const dirty=()=>!!draft&&!!saved&&countChanges(draft,saved)>0;
    function message(text,error=false){status.textContent=text;status.dataset.error=String(error);}
    function sync(){
      const allowed=authorized()&&!!server&&!busy,changed=!!draft&&dirty();
      resetButton.disabled=!allowed||!baseline||!draft||countChanges(draft,baseline)===0;
      cancel.disabled=!allowed||!changed;
      saveButton.disabled=!allowed||(!changed&&server?.enforced===true);
      for(const f of fields){
        f.input.disabled=!allowed;
        f.input.value=draft?draft[f.role][f.feature]:"";
      }
      summary.textContent=!authorized()?"":busy?(writing?"Saving changes…":"Loading saved permissions…"):
        !server?"":changed?countChanges(draft,saved)+" unsaved change"+(countChanges(draft,saved)===1?"":"s"):
        server.enforced?"No unsaved changes":"Ready to save";
      label.textContent=busy?"Loading…":!server?"Unavailable":server.enforced?"Enforced":"Ready to save";
      if(writing)label.textContent="Saving…";
    }
    function reset(){
      requestId++;activeKey=null;saved=null;draft=null;baseline=null;server=null;fields=[];busy=false;writing=false;
      head.replaceChildren();body.replaceChildren();message("");sync();
    }
    async function fetchSettings(){
      if(!authorized()||!client)return;
      const k=activeKey,ticket=++requestId,scope=getScope();busy=true;message("");sync();
      try{
        const response=await client.rpc("get_toolbox_leadership_permission_settings",{p_unit_id:scope.unit});
        if(!valid(ticket,k))return;
        server=response.error?null:normalizeSettings(response.data);
        if(!server)throw Error("Invalid permission settings");
        saved=server.matrix?validate(server.matrix):defaults();
        baseline=server.baseline?validate(server.baseline):validate(saved);
        draft=validate(saved);
        if(!server.enforced)message("Select Save Changes to apply these permissions.");
      }catch{if(valid(ticket,k)){server=null;message("Unable to load saved permissions. Reopen this page to retry.",true);}}
      finally{if(valid(ticket,k)){busy=false;sync();}}
    }
    function open(){
      const k=key(getScope());if(!k||panel.hidden){reset();return false;}
      if(activeKey===k){sync();return true;}
      reset();activeKey=k;
      const doc=panel.ownerDocument,row=doc.createElement("tr");
      for(const text of ["Position / Role",...features.map(f=>f[1])]){
        const cell=doc.createElement("th");cell.scope="col";cell.textContent=text;row.append(cell);
      }
      head.append(row);
      const fragment=doc.createDocumentFragment(),unitAdminLabel=getUnitAdminLabel();
      for(const r of rows){
        const displayLabel=roleLabel(r,unitAdminLabel),tr=doc.createElement("tr"),role=doc.createElement("th");
        role.scope="row";role.textContent=displayLabel;tr.append(role);
        for(const [id,text] of features){
          const td=doc.createElement("td"),input=doc.createElement("select");
          input.setAttribute("aria-label",displayLabel+" – "+text);input.dataset.role=r.id;input.dataset.feature=id;
          for(const value of options(r.id,id)){
            const opt=doc.createElement("option");opt.value=value;opt.textContent=value;input.append(opt);
          }
          fields.push({role:r.id,feature:id,input});
          input.addEventListener("change",()=>{
            if(!authorized()){reset();return;}
            if(busy||!server||!draft||!options(r.id,id).includes(input.value)){sync();return;}
            draft[r.id][id]=input.value;message("");sync();
          });
          td.append(input);tr.append(td);
        }
        fragment.append(tr);
      }
      body.append(fragment);el("lp-scroll").scrollTop=0;el("lp-scroll").scrollLeft=0;
      sync();void fetchSettings();return true;
    }
    resetButton.addEventListener("click",()=>{
      if(!authorized()||busy||!server||!baseline)return;
      draft=validate(baseline);message("Default settings restored to the grid. Save Changes to apply them.");sync();
    });
    cancel.addEventListener("click",()=>{
      if(!authorized()||busy||!server||!saved)return;
      draft=validate(saved);message("Unsaved changes discarded.");sync();
    });
    saveButton.addEventListener("click",async()=>{
      if(!authorized()||busy||!server||(!dirty()&&server.enforced))return;
      const snapshot=validate(draft),prior=server,k=activeKey,scope=getScope();
      if(!snapshot)return;
      const ticket=++requestId;busy=true;writing=true;message("Saving permissions…");sync();
      try{
        const response=await client.rpc("save_toolbox_leadership_permission_settings",{
          p_unit_id:scope.unit,p_expected_revision:prior.revision,p_expected_release_revision:prior.release_revision,p_matrix:snapshot
        });
        if(!valid(ticket,k))return;
        const result=response.error?null:normalizeSettings(response.data);
        const expected=prior.revision+(prior.matrix&&countChanges(prior.matrix,snapshot)===0?0:1);
        if(!result?.enforced||result.revision!==expected||countChanges(result.matrix,snapshot)>0||
          countChanges(result.baseline,prior.baseline||snapshot)>0)throw Error("Unverified permission save");
        server=result;saved=validate(result.matrix);draft=validate(saved);baseline=validate(result.baseline);
        message("Changes saved. Permissions are in effect.");
      }catch{if(valid(ticket,k)){
        server=null;message("Save not verified. Reopen Leadership Permissions to check the saved settings before retrying.",true);
      }}
      finally{if(valid(ticket,k)){busy=false;writing=false;sync();}}
    });
    function canLeave(next){
      if(next==="leadership-permissions-panel"||!authorized())return true;
      if(writing){message("Permission changes are being saved.",true);return false;}
      if(!dirty())return true;
      return root.confirm("Discard unsaved Leadership Permissions changes?");
    }
    reset();return {open,reset,canLeave};
  }
  const api={features,rows,roleLabel,options,defaults,validate,key,countChanges,normalizeSettings};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  else {root.BasecampLeadershipPermissionModel=api;root.createBasecampLeadershipPermissionsDraft=create;}
})(typeof window!=="undefined"?window:globalThis);
