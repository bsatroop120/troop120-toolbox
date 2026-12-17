"use strict";
(function(root){
 const slots=[['meeting-plans','Meeting Plans'],['plc-agenda','PLC Agenda'],['plc-minutes','PLC Minutes']];
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
 const compatible=row=>!!(row&&uuid.test(row.id)&&typeof row.title==='string'&&row.title.trim()&&(
   ['written','native-upload','connected-folder','google-doc'].includes(row.card_type)||
   row.card_type==='link'&&/^https:\/\/(docs|drive)\.google\.com\//.test(row.url||'')||
   row.card_type==null&&(Boolean(String(row.body||'').trim())||/^https:\/\/(docs|drive)\.google\.com\//.test(row.url||''))
 ));
 root.createBasecampDashboardResourceAssignments=function({client,getAdminUnit,getGeneration}){
  let serial=0;
  const node=(doc,tag,text,cls)=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
  function mount(items=[]){
   const doc=root.document,box=node(doc,'section','', 'dashboard-resource-assignments');
   box.setAttribute('aria-labelledby','dashboard-resource-assignment-title');
   const heading=node(doc,'h4','Dashboard document cards');heading.id='dashboard-resource-assignment-title';
   const note=node(doc,'p','Leave a card on “Use current archive” to preserve its existing Meeting Plans, PLC Agenda, or PLC Minutes connection. Assigned resources keep their own access rules.','administration-page-hint');
   const status=node(doc,'p','', 'status');status.setAttribute('role','status');
   const form=node(doc,'form','');const save=node(doc,'button','Save dashboard assignments');save.type='submit';save.disabled=true;
   box.append(heading,note,form,status);const unit=getAdminUnit(),generation=getGeneration(),ticket=++serial;
   const live=()=>ticket===serial&&unit===getAdminUnit()&&generation===getGeneration()&&box.isConnected;
   if(!unit){status.textContent='Dashboard assignments are available to resource administrators.';return box;}
   (async()=>{
    status.textContent='Loading compatible resources…';
    try{
     const [saved,records]=await Promise.all([
      client.rpc('get_toolbox_dashboard_resource_assignments',{p_unit_id:unit}),
      client.from('toolbox_resources').select('id,title,card_type,url,body,description,hidden').eq('unit_id',unit).order('title').limit(200)
     ]);
     if(!live())return;
     if(saved.error||!Array.isArray(saved.data)||records.error||!Array.isArray(records.data))throw Error();
     const rows=records.data.filter(compatible).sort((a,b)=>a.title.localeCompare(b.title)),current=new Map(saved.data.filter(x=>x&&slots.some(([id])=>id===x.slot)&&Number.isInteger(x.version)&&x.version>0).map(x=>[x.slot,x]));
     for(const item of items)for(const group of item.sections)for(const button of group.buttons){
      const folder=button.kind==='google-folder';
      if(!folder&&button.kind!=='google-document'&&!button.structured&&!(button.kind==='website'&&root.BasecampGoogleDestinationLinks?.fileUrlLinks(button.target)))continue;
      rows.push({id:'button:'+button.id,title:button.label+' — '+(button.structured?'Structured Document':folder?'Google Drive Folder':'Google Drive File'),hidden:item.hidden||group.hidden||button.hidden});
     }
     for(const saved of current.values())if(saved.button_id)saved.resource_id='button:'+saved.button_id;
     const selects=[];
     for(const [slot,label] of slots){
      const row=node(doc,'label','', 'dashboard-resource-assignment-row'),caption=node(doc,'span',label),select=node(doc,'select');
      select.setAttribute('aria-label',label+' dashboard resource');select.dataset.dashboardAssignment=slot;
      select.append(new Option('Use current archive',''));
      for(const resource of rows){const suffix=resource.hidden?' (hidden)':'';select.append(new Option(resource.title+suffix,resource.id));}
      const selected=current.get(slot)?.resource_id||'';
      if(selected&&!rows.some(r=>r.id===selected))select.append(new Option('Unavailable — choose replacement',selected));
      select.value=selected;row.append(caption,select);form.append(row);selects.push({slot,select,current:current.get(slot)||{resource_id:null,version:0}});
     }
     const actions=node(doc,'div','', 'dashboard-resource-assignment-actions');actions.append(save);form.append(actions);status.textContent=rows.length?'Select an existing written document, uploaded-document collection, connected folder, or Google document.':'No compatible saved resources are available yet. Create one in Resource Management first.';
     const changed=()=>selects.some(entry=>(entry.select.value||null)!==entry.current.resource_id);
     const sync=()=>{save.disabled=!changed();};for(const entry of selects)entry.select.addEventListener('change',sync);
     form.addEventListener('submit',async event=>{
      event.preventDefault();if(!live()||save.disabled)return;save.disabled=true;for(const entry of selects)entry.select.disabled=true;status.textContent='Saving dashboard assignments…';
      try{
       for(const entry of selects){
        const next=entry.select.value||null;if(next===entry.current.resource_id)continue;
        const result=next?.startsWith('button:')?
          await client.rpc('save_toolbox_dashboard_button_assignment',{p_unit_id:unit,p_slot:entry.slot,p_button_id:next.slice(7),p_expected_version:entry.current.version}):
          await client.rpc('save_toolbox_dashboard_resource_assignment',{p_unit_id:unit,p_slot:entry.slot,p_resource_id:next,p_expected_version:entry.current.version});
        if(!live())return;if(result.error||!result.data||result.data.slot!==entry.slot||!Number.isInteger(result.data.version))throw Error();
        entry.current={resource_id:result.data.button_id?'button:'+result.data.button_id:result.data.resource_id||null,version:result.data.version};
       }
       if(live())status.textContent='Dashboard assignments saved.';
      }catch{if(live())status.textContent='Unable to save dashboard assignments. Refresh and try again.';}
      finally{if(live()){for(const entry of selects)entry.select.disabled=false;sync();}}
     });
    }catch{if(live())status.textContent='Dashboard assignments are unavailable. Check the current database deployment.';}
   })();
   return box;
  }
  return {mount};
 };
 if(typeof module==='object'&&module.exports)module.exports={compatible};
})(typeof window==='object'?window:globalThis);
