"use strict";
// Draft UI only. No RPC calls, server-side configuration, or authorization consumers.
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
      const value=validate(JSON.parse(raw));if(value)return {value,warning:""};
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
  function create({el,getScope,getUnitAdminLabel=()=>"Troop Admin"}){
    const head=el("lp-head"),body=el("lp-body"),status=el("lp-status"),summary=el("lp-summary");
    const resetButton=el("lp-reset"),cancel=el("lp-cancel"),saveButton=el("lp-save"),panel=el("leadership-permissions-panel");
    let activeKey=null,saved=null,draft=null,fields=[];
    function storage(){try{return root.localStorage;}catch{return null;}}
    const authorized=()=>!!activeKey&&key(getScope())===activeKey&&!panel.hidden;
    const dirty=()=>!!draft&&!!saved&&countChanges(draft,saved)>0;
    function message(text,error=false){status.textContent=text;status.dataset.error=String(error);}
    function sync(){
      const allowed=authorized(),changed=allowed&&dirty();
      resetButton.disabled=!allowed;cancel.disabled=!changed;saveButton.disabled=!changed;
      for(const f of fields){f.input.disabled=!allowed;if(allowed){const value=draft[f.role][f.feature];f.input.value=value;f.input.dataset.custom=String(value!==f.defaultValue);}}
      if(allowed){const custom=countChanges(draft,defaults());summary.textContent=(custom?custom+" customized permission"+(custom===1?"":"s"):"Using standard defaults")+(changed?" · Unsaved changes":" · No unsaved changes");}
      else summary.textContent="";
    }
    function reset(){activeKey=null;saved=null;draft=null;fields=[];head.replaceChildren();body.replaceChildren();summary.textContent="";message("");sync();}
    function open(){
      const k=key(getScope());if(!k||panel.hidden){reset();return false;}
      if(activeKey===k){sync();return true;}
      reset();activeKey=k;
      const loaded=load(storage(),k);saved=loaded.value;draft=validate(saved);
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
            if(!options(r.id,id).includes(input.value)){sync();return;}
            draft[r.id][id]=input.value;message("");sync();
          });
          td.append(input);tr.append(td);
        }
        fragment.append(tr);
      }
      body.append(fragment);el("lp-scroll").scrollTop=0;el("lp-scroll").scrollLeft=0;
      message(loaded.warning,!!loaded.warning);sync();return true;
    }
    resetButton.addEventListener("click",()=>{if(!authorized())return;draft=defaults();message("Standard defaults selected. Save Draft to keep them.");sync();});
    cancel.addEventListener("click",()=>{if(!authorized())return;draft=validate(saved);message("Unsaved changes discarded.");sync();});
    saveButton.addEventListener("click",()=>{
      if(!authorized()||!dirty())return;
      if(!save(storage(),activeKey,draft)){message("Unable to save the draft in this browser. Your changes are still unsaved.",true);return;}
      saved=validate(draft);message("Draft saved on this browser only. No live permissions have changed.");sync();
    });
    function canLeave(next){
      if(next==="leadership-permissions-panel"||!authorized()||!dirty())return true;
      return root.confirm("Discard unsaved Leadership Permissions draft changes?");
    }
    reset();return {open,reset,canLeave};
  }
  const api={features,rows,roleLabel,options,defaults,validate,key,countChanges,load,save};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  else root.createBasecampLeadershipPermissionsDraft=create;
})(typeof window!=="undefined"?window:globalThis);
