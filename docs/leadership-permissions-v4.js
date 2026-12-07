"use strict";
// Saved defaults and explicitly activated server-side revision are separate.
(function(root){
  const features=Object.freeze([
    ["reports","Leadership Reports"],["plc-agendas","PLC Agendas"],["plc-minutes","PLC Minutes"],
    ["committee-minutes","Committee Minutes"],["attendance","Attendance"],["quartermaster","Quartermaster"],
    ["meeting-plans","Meeting Plans"],["announcements","Announcements"]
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
  ].map(([id,label,values])=>Object.freeze({id,label,values:Object.freeze([...values])})));
  const roleIds=new Set(rows.map(r=>r.id)),featureIds=new Set(features.map(f=>f[0]));
  function options(role,feature){
    if(!roleIds.has(role)||!featureIds.has(feature))return [];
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
      const row=value[r.id];if(!row||typeof row!=="object"||Array.isArray(row)||Object.keys(row).length!==features.length)return null;
      for(const [id] of features){if(!Object.hasOwn(row,id)||!options(r.id,id).includes(row[id]))return null;out[r.id][id]=row[id];}
    }
    return out;
  }
  function key(scope){
    if(typeof scope?.unit!=="string"||!scope.unit||typeof scope?.actor!=="string"||!scope.actor)return null;
    return "basecamp:leadership-permissions:draft:v1:"+encodeURIComponent(scope.unit)+":"+encodeURIComponent(scope.actor);
  }
  function countChanges(a,b){return rows.reduce((n,r)=>n+features.filter(([id])=>a[r.id][id]!==b[r.id][id]).length,0);}
  function load(store,k){
    if(!store||!k)return {value:defaults(),warning:"Browser draft storage is unavailable."};
    try{
      const raw=store.getItem(k);if(raw===null)return {value:defaults(),warning:""};
      const value=validate(JSON.parse(raw));if(value)return {value,warning:"",found:true};
      return {value:defaults(),warning:"Saved draft was not valid; showing standard defaults. Save Draft to replace it."};
    }catch{return {value:defaults(),warning:"Could not read the browser draft. Standard defaults are shown."};}
  }
  function save(store,k,value){
    const clean=validate(value);if(!store||!k||!clean)return false;
    try{store.setItem(k,JSON.stringify(clean));return true;}catch{return false;}
  }
  function roleLabel(row,unitAdminLabel){
    if(row.id!=="adult-admin")return row.label;
    // Reuse the same label as the account-role editor; keep the stable row ID.
    return ["Troop Admin","Pack Admin","Crew Admin","Ship Admin","Unit Admin"].includes(unitAdminLabel)?unitAdminLabel:"Unit Admin";
  }
  function normalizeShared(data){
    if(!data||typeof data.enforced!=="boolean"||!Number.isSafeInteger(data.revision)||data.revision<0)return null;
    if(data.revision===0)return data.matrix===null&&data.enforced===false?{revision:0,matrix:null}:null;
    const matrix=validate(data.matrix);return matrix?{revision:data.revision,matrix}:null;
  }
  function normalizeRelease(data){
    if(!data||typeof data.active!=="boolean"||!Number.isSafeInteger(data.defaults_revision)||data.defaults_revision<0||!Number.isSafeInteger(data.release_revision)||data.release_revision<0||!Array.isArray(data.enabled_features))return null;
    const all=features.map(f=>f[0]),enabled=data.enabled_features;
    if(data.active?(data.release_revision<1||data.release_revision>data.defaults_revision||enabled.length!==all.length||new Set(enabled).size!==all.length||!enabled.every(f=>all.includes(f))):(data.release_revision!==0||enabled.length!==0))return null;
    return {active:data.active,defaults_revision:data.defaults_revision,release_revision:data.release_revision};
  }
  function create({el,getScope,getUnitAdminLabel=()=>"Troop Admin",client=null}){
    const head=el("lp-head"),body=el("lp-body"),status=el("lp-status"),summary=el("lp-summary");
    const resetButton=el("lp-reset"),cancel=el("lp-cancel"),saveButton=el("lp-save"),panel=el("leadership-permissions-panel");
    const stageButton=el("lp-stage"),loadSharedButton=el("lp-load-shared"),sharedStatus=el("lp-shared-status");
    const activateButton=el("lp-activate"),rollbackButton=el("lp-rollback"),releaseStatus=el("lp-release-status"),releaseLabel=el("lp-release-label");
    let activeKey=null,saved=null,draft=null,fields=[],shared=null,release=null,sharedBusy=false,writing=false,requestId=0,hasBrowserDraft=false;
    const sharedMessage=text=>{sharedStatus.textContent=text;};
    const sharedValid=(ticket,k)=>ticket===requestId&&k===activeKey&&authorized();
    function storage(){try{return root.localStorage;}catch{return null;}}
    const authorized=()=>!!activeKey&&key(getScope())===activeKey&&!panel.hidden;
    const dirty=()=>!!draft&&!!saved&&countChanges(draft,saved)>0;
    function message(text,error=false){status.textContent=text;status.dataset.error=String(error);}
    function renderRelease(allowed){
      const ready=allowed&&!!shared&&!!release&&release.defaults_revision===shared.revision&&!sharedBusy;
      if(activateButton)activateButton.disabled=!ready||!shared?.matrix||countChanges(draft,shared.matrix)>0||(release.active&&release.release_revision===shared.revision);
      if(rollbackButton)rollbackButton.disabled=!ready||!release?.active;
      if(releaseLabel)releaseLabel.textContent=release?.active?"Active · Revision "+release.release_revision:release?"Not activated":"Status unavailable";
      if(releaseStatus)releaseStatus.textContent=release?.active?
        "Production permissions active at revision "+release.release_revision+(release.release_revision===shared?.revision?".":"; saved defaults revision "+shared?.revision+" is not yet applied."):
        release?"Production still uses legacy access. Save the desired unit defaults, then activate that revision.":"Release status unavailable. Activation is disabled until the server confirms readiness.";
    }
    async function fetchRelease(ticket,k,unit){
      try{
        const response=await client.rpc("get_toolbox_leadership_permission_release",{p_unit_id:unit});
        if(sharedValid(ticket,k))release=response.error?null:normalizeRelease(response.data);
      }catch{if(sharedValid(ticket,k))release=null;}
    }
    function sync(){
      const allowed=authorized(),changed=allowed&&dirty();
      resetButton.disabled=!allowed||writing;cancel.disabled=!changed||writing;saveButton.disabled=!changed||writing;
      stageButton.disabled=!allowed||!shared||sharedBusy||!client||(shared.matrix&&countChanges(draft,shared.matrix)===0);
      loadSharedButton.disabled=!allowed||!shared?.matrix||sharedBusy;
      for(const f of fields){f.input.disabled=!allowed||writing;if(allowed){const value=draft[f.role][f.feature];f.input.value=value;f.input.dataset.custom=String(value!==f.defaultValue);}}
      if(allowed){const custom=countChanges(draft,defaults());summary.textContent=(custom?custom+" customized permission"+(custom===1?"":"s"):"Using standard defaults")+(changed?" · Unsaved changes":" · No unsaved changes");}
      else summary.textContent="";
      renderRelease(allowed);
    }
    function reset(){requestId++;activeKey=null;saved=null;draft=null;fields=[];shared=null;release=null;sharedBusy=false;writing=false;hasBrowserDraft=false;head.replaceChildren();body.replaceChildren();summary.textContent="";message("");sharedMessage("");sync();}
    async function fetchShared(){
      if(!client||!authorized())return;
      const k=activeKey,ticket=++requestId,scope=getScope();sharedBusy=true;sharedMessage("Checking unit defaults…");sync();
      try{
        const response=await client.rpc("get_toolbox_leadership_permission_defaults",{p_unit_id:scope.unit});
        if(!sharedValid(ticket,k))return;
        shared=response.error?null:normalizeShared(response.data);
        if(!shared)throw Error("Invalid server response");
        if(shared.matrix&&!hasBrowserDraft&&!dirty()){saved=validate(shared.matrix);draft=validate(shared.matrix);}
        await fetchRelease(ticket,k,scope.unit);
        if(!sharedValid(ticket,k))return;
        sharedMessage(shared.revision?"Unit defaults saved · Revision "+shared.revision+(release?.active&&release.release_revision===shared.revision?" · Active":" · Not enforced"):"No unit defaults saved yet. Your browser draft is unchanged.");
      }catch{if(sharedValid(ticket,k)){shared=null;sharedMessage("Unit defaults unavailable. Browser draft preserved. Reopen this page to retry.");}}
      finally{if(sharedValid(ticket,k)){sharedBusy=false;writing=false;sync();}}
    }
    function open(){
      const k=key(getScope());if(!k||panel.hidden){reset();return false;}
      if(activeKey===k){sync();return true;}
      reset();activeKey=k;
      const loaded=load(storage(),k);saved=loaded.value;draft=validate(saved);hasBrowserDraft=loaded.found===true;
      const doc=panel.ownerDocument;
      const row=doc.createElement("tr");
      for(const label of ["Position / Role",...features.map(f=>f[1])]){
        const cell=doc.createElement("th");cell.scope="col";cell.textContent=label;row.append(cell);
      }
      head.append(row);
      const fragment=doc.createDocumentFragment();
      const unitAdminLabel=getUnitAdminLabel();
      for(const r of rows){
        const displayLabel=roleLabel(r,unitAdminLabel);
        const tr=doc.createElement("tr");const role=doc.createElement("th");role.scope="row";role.textContent=displayLabel;tr.append(role);
        for(const [i,[id,label]] of features.entries()){
          const td=doc.createElement("td"),input=doc.createElement("select");
          input.setAttribute("aria-label",displayLabel+" – "+label);input.dataset.role=r.id;input.dataset.feature=id;
          for(const value of options(r.id,id)){const opt=doc.createElement("option");opt.value=value;opt.textContent=value;input.append(opt);}
          fields.push({role:r.id,feature:id,input,defaultValue:r.values[i]});
          input.addEventListener("change",()=>{
            if(!authorized()){reset();return;}
            if(writing){sync();return;}
            if(!options(r.id,id).includes(input.value)){sync();return;}
            draft[r.id][id]=input.value;message("");sync();
          });
          td.append(input);tr.append(td);
        }
        fragment.append(tr);
      }
      body.append(fragment);el("lp-scroll").scrollTop=0;el("lp-scroll").scrollLeft=0;
      message(loaded.warning,!!loaded.warning);sync();void fetchShared();return true;
    }
    resetButton.addEventListener("click",()=>{if(!authorized()||writing)return;draft=shared?.matrix?validate(shared.matrix):defaults();message(shared?.matrix?"Saved unit defaults selected. Save Draft to keep them locally.":"Standard defaults selected. Save Draft to keep them.");sync();});
    loadSharedButton.addEventListener("click",()=>{
      if(!authorized()||!shared?.matrix||sharedBusy)return;
      if(countChanges(draft,shared.matrix)>0&&!root.confirm("Replace the displayed matrix with the saved unit defaults? Your saved browser draft stays unchanged until you save it again."))return;
      draft=validate(shared.matrix);message("Unit defaults loaded into the displayed draft.");sync();
    });
    stageButton.addEventListener("click",async()=>{
      if(!authorized()||!shared||sharedBusy||!client)return;
      const snapshot=validate(draft),k=activeKey,scope=getScope(),expected=shared.revision;
      if(!snapshot||!root.confirm("Save all 168 displayed permissions as this unit’s defaults? Existing access will NOT change."))return;
      const ticket=++requestId;sharedBusy=true;writing=true;sharedMessage("Saving unit defaults…");sync();
      try{
        const response=await client.rpc("save_toolbox_leadership_permission_defaults",{p_unit_id:scope.unit,p_expected_revision:expected,p_matrix:snapshot});
        if(!sharedValid(ticket,k))return;
        const result=response.error?null:normalizeShared(response.data);
        if(!result?.matrix||result.revision<expected||countChanges(result.matrix,snapshot)!==0)throw Error("Unverified save");
        shared=result;
        if(save(storage(),k,snapshot)){hasBrowserDraft=true;saved=validate(snapshot);message("Saved as unit defaults and preserved in this browser. No live permissions have changed.");}
        else message("Unit defaults saved. Browser draft storage unavailable; the server copy is preserved.",true);
        await fetchRelease(ticket,k,scope.unit);
        if(!sharedValid(ticket,k))return;
        sharedMessage("Unit defaults saved · Revision "+shared.revision+(release?.active&&release.release_revision===shared.revision?" · Active":" · Not enforced"));
      }catch{if(sharedValid(ticket,k)){shared=null;sharedMessage("Save not verified. Reopen this page to check the saved revision before retrying. Your browser draft is unchanged.");}}
      finally{if(sharedValid(ticket,k)){sharedBusy=false;writing=false;sync();}}
    });
    async function changeRelease(activate){
      if(!authorized()||!shared||!release||sharedBusy||release.defaults_revision!==shared.revision)return;
      if(activate&&(!shared.matrix||countChanges(draft,shared.matrix)>0||(release.active&&release.release_revision===shared.revision)))return;
      if(!activate&&!release.active)return;
      const expected=shared.revision,previous=release.release_revision,k=activeKey,scope=getScope();
      if(!root.confirm(activate?"Activate all eight Leadership Permissions features using saved revision "+expected+"? Member access will change immediately.":"Deactivate Leadership Permissions and restore the previous legacy access rules? Saved unit defaults will be preserved."))return;
      const ticket=++requestId;sharedBusy=true;writing=true;message(activate?"Activating saved permissions…":"Restoring legacy permissions…");sync();
      try{
        const response=await client.rpc("set_toolbox_leadership_permission_release",{p_unit_id:scope.unit,p_expected_defaults_revision:expected,p_expected_release_revision:previous,p_activate:activate});
        if(!sharedValid(ticket,k))return;
        const result=response.error?null:normalizeRelease(response.data);
        if(!result||result.active!==activate||result.defaults_revision!==expected||result.release_revision!==(activate?expected:0))throw Error("Unverified release");
        release=result;
        sharedMessage("Unit defaults saved · Revision "+expected+(activate?" · Active":" · Not enforced"));
        message(activate?"All eight Leadership Permissions features are active at revision "+expected+".":"Legacy permissions restored. Saved unit defaults are unchanged.");
      }catch{if(sharedValid(ticket,k)){release=null;message("Release outcome not verified. Reopen this page to check production status before retrying.",true);}}
      finally{if(sharedValid(ticket,k)){sharedBusy=false;writing=false;sync();}}
    }
    activateButton?.addEventListener("click",()=>void changeRelease(true));
    rollbackButton?.addEventListener("click",()=>void changeRelease(false));
    cancel.addEventListener("click",()=>{if(!authorized()||writing)return;draft=validate(saved);message("Unsaved changes discarded.");sync();});
    saveButton.addEventListener("click",()=>{
      if(!authorized()||writing||!dirty())return;
      if(!save(storage(),activeKey,draft)){message("Unable to save the draft in this browser. Your changes are still unsaved.",true);return;}
      hasBrowserDraft=true;saved=validate(draft);message("Draft saved on this browser only. No live permissions have changed.");sync();
    });
    function canLeave(next){
      if(next==="leadership-permissions-panel"||!authorized())return true;
      if(writing){message("A permission update is in progress. Please remain on this page until its outcome is verified.",true);return false;}
      if(!dirty())return true;
      return root.confirm("Discard unsaved Leadership Permissions draft changes?");
    }
    reset();return {open,reset,canLeave};
  }
  const api={features,rows,roleLabel,options,defaults,validate,key,countChanges,load,save,normalizeShared,normalizeRelease};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  else root.createBasecampLeadershipPermissionsDraft=create;
})(typeof window!=="undefined"?window:globalThis);
