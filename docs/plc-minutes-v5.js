window.createBasecampPlcMinutes=function({client,el,message,getUnit,getGeneration,todayKey}){
  const table="toolbox_plc_minutes",body=el("minutes-body"),name=el("minutes-name"),date=el("minutes-date"),list=el("minutes-list"),pageSize=50;
  let seq=0,active=false,ready=false,editable=false,manageable=false,busy=false,record=null,baseline=null,offset=0,selection=null,loading=false;
  const allowed=new Set(["B","STRONG","I","EM","U","P","DIV","BR","H2","H3","UL","OL","LI","BLOCKQUOTE"]);
  const discard=new Set(["SCRIPT","STYLE","IFRAME","OBJECT","EMBED","SVG","MATH","TEMPLATE","NOSCRIPT","IMG","VIDEO","AUDIO","LINK","META"]);
  // Parse only inside an inert template; reconstruct nodes without any attributes.
  function clean(html){
    const source=document.createElement("template");source.innerHTML=String(html||"");
    const out=document.createElement("div");
    function copy(node,parent,depth){
      if(depth>80)return;
      if(node.nodeType===3){parent.append(document.createTextNode(node.nodeValue));return;}
      if(node.nodeType!==1||discard.has(node.tagName))return;
      const target=allowed.has(node.tagName)?document.createElement(node.tagName.toLowerCase()):parent;
      if(target!==parent)parent.append(target);
      for(const child of node.childNodes)copy(child,target,depth+1);
    }
    for(const node of source.content.childNodes)copy(node,out,0);
    return out;
  }
  const snapshot=()=>JSON.stringify([name.value,date.value,clean(body.innerHTML).innerHTML]);
  const dirty=()=>baseline!==null&&editable&&snapshot()!==baseline;
  const valid=(call,unit,ticket)=>active&&call===seq&&unit===getUnit()&&ticket===getGeneration();
  function status(text,error=false){message("minutes-status",text,error);}
  function controls(){
    el("minutes-new").hidden=!ready||!editable||!el("minutes-document").hidden;
    el("minutes-new").disabled=busy||loading;
    el("minutes-refresh").disabled=busy||loading;
    el("minutes-save").hidden=!editable;
    el("minutes-save").disabled=busy;
    el("minutes-delete").hidden=!manageable||!record?.id||el("minutes-document").hidden;
    el("minutes-delete").disabled=busy||loading;
    el("minutes-back").disabled=busy;
    name.disabled=date.disabled=!editable||busy;
    body.contentEditable=String(editable&&!busy);
    body.setAttribute("aria-readonly",String(!editable||busy));
    el("minutes-toolbar").hidden=!editable;
    for(const button of el("minutes-toolbar").querySelectorAll("button"))button.disabled=busy;
  }
  function clearDoc(){
    record=null;baseline=null;selection=null;name.value="";date.value="";body.replaceChildren();
    el("minutes-document").hidden=true;
  }
  function reset(){
    seq++;active=false;ready=false;editable=false;manageable=false;busy=false;loading=false;offset=0;clearDoc();
    list.replaceChildren();el("minutes-archive").hidden=true;el("minutes-more").hidden=true;status("");controls();
  }
  function canLeave(){return !busy&&(!dirty()||window.confirm("Discard unsaved PLC minutes?"));}
  function renderRow(row){
    const item=document.createElement("div");item.className="minutes-list-row";
    const details=document.createElement("div"),title=document.createElement("strong"),when=document.createElement("small");
    title.textContent=row.title;when.textContent=row.meeting_date;
    details.append(title,when);
    const open=document.createElement("button");open.type="button";open.className="secondary";open.textContent="Open";
    open.addEventListener("click",()=>openRecord(row.id));
    item.append(details,open);return item;
  }
  async function loadPage(append=false){
    if(!active||!ready||loading||busy)return;
    const unit=getUnit(),ticket=getGeneration(),call=++seq;loading=true;controls();status("Loading minutes...");
    try{
      const start=append?offset:0;
      const {data,error}=await client.from(table).select("id,title,meeting_date").eq("unit_id",unit).order("meeting_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:false}).range(start,start+pageSize);
      if(error)throw error;if(!valid(call,unit,ticket))return;
      const rows=data||[],shown=rows.slice(0,pageSize);
      if(!append)list.replaceChildren();
      for(const row of shown)list.append(renderRow(row));
      if(!append&&!shown.length){const p=document.createElement("p");p.className="small";p.textContent="No minutes have been saved yet.";list.append(p);}
      offset=start+shown.length;el("minutes-more").hidden=rows.length<=pageSize;status("");
    }catch(e){if(valid(call,unit,ticket))status("Unable to load PLC minutes. Refresh to try again.",true);}
    finally{if(valid(call,unit,ticket)){loading=false;controls();}}
  }
  async function open(){
    reset();active=true;const unit=getUnit(),ticket=getGeneration(),call=++seq;if(!unit)return;
    loading=true;controls();status("Checking minutes access...");
    try{
      const [read,edit,manage]=await Promise.all([client.rpc("can_read_toolbox_plc_minutes",{p_unit_id:unit}),client.rpc("can_edit_toolbox_plc_minutes",{p_unit_id:unit}),Promise.resolve(client.rpc("can_manage_toolbox_plc_minutes",{p_unit_id:unit})).catch(()=>({error:true}))]);
      if(read.error||edit.error)throw read.error||edit.error;if(!valid(call,unit,ticket))return;
      if(read.data!==true){status("PLC minutes are not available to this account.");return;}
      ready=true;editable=edit.data===true;manageable=!manage.error&&manage.data===true;el("minutes-archive").hidden=false;loading=false;controls();await loadPage();
    }catch(e){if(valid(call,unit,ticket))status("PLC minutes are not available yet. Refresh after the database update.",true);}
    finally{if(valid(call,unit,ticket)){loading=false;controls();}}
  }
  function show(row){
    record=row;selection=null;name.value=row?.title||"";date.value=row?.meeting_date||todayKey();
    const sanitized=clean(row ? row.body : "<p><strong><u>Attendance</u></strong></p><p><br></p><p><br></p><p><strong><u>Reports</u></strong></p><p><br></p><p><br></p><p><strong><u>Upcoming Events</u></strong></p><p><br></p><p><br></p><p><strong><u>Old Business</u></strong></p><p><br></p><p><br></p><p><strong><u>New Business</u></strong></p><p><br></p><p><br></p>");body.replaceChildren(...sanitized.childNodes);
    el("minutes-document-title").textContent=row?"Meeting Minutes":"New PLC Minutes";
    el("minutes-archive").hidden=true;el("minutes-document").hidden=false;
    baseline=snapshot();controls();status("");
  }
  async function openRecord(id){
    if(!ready||loading||busy||!canLeave())return;
    const unit=getUnit(),ticket=getGeneration(),call=++seq;loading=true;controls();status("Opening minutes...");
    try{
      const {data,error}=await client.from(table).select("id,title,meeting_date,body,version").eq("unit_id",unit).eq("id",id).single();
      if(error||!data)throw error||Error("Missing record");if(valid(call,unit,ticket))show(data);
    }catch(e){if(valid(call,unit,ticket))status("Unable to open these minutes.",true);}
    finally{if(valid(call,unit,ticket)){loading=false;controls();}}
  }
  async function save(){
    if(!active||!editable||busy||loading||el("minutes-document").hidden)return;
    const title=name.value.trim(),sanitized=clean(body.innerHTML),html=sanitized.innerHTML;
    if(!title||title.length>160||!date.value||!date.checkValidity()||!sanitized.textContent.trim()||html.length>60000){status("Enter a name, valid meeting date and minutes (up to 60,000 characters including formatting).",true);return;}
    const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();status("Saving minutes...");
    try{
      const {data,error}=await client.rpc("save_toolbox_plc_minutes",{p_unit_id:unit,p_id:record?.id||null,p_title:title,p_meeting_date:date.value,p_body:html,p_expected_version:record?.version||0});
      if(error||!data)throw error||Error("No saved record");if(!valid(call,unit,ticket))return;
      show(data);status("Minutes saved.");
    }catch(e){if(valid(call,unit,ticket))status(e?.message==="Minutes changed; reopen before saving"?"These minutes were changed by someone else. Copy your edits before reopening.":"Minutes could not be saved. Your edits are still here.",true);}
    finally{if(valid(call,unit,ticket)){busy=false;controls();}}
  }
  el("minutes-new").addEventListener("click",()=>{if(active&&ready&&editable&&!loading&&!busy&&canLeave()){show(null);name.focus();}});
  function getBackTarget(){return active&&!el("minutes-document").hidden?"Past Minutes":null;}
  function handleBack(){if(!getBackTarget())return false;if(canLeave()){clearDoc();el("minutes-archive").hidden=false;controls();void loadPage();}return true;}
  el("minutes-back").addEventListener("click",handleBack);
  el("minutes-refresh").addEventListener("click",()=>{if(canLeave())void open();});
  el("minutes-more").addEventListener("click",()=>void loadPage(true));
  el("minutes-save").addEventListener("click",()=>void save());
  el("minutes-delete").addEventListener("click",async()=>{
    if(!active||!ready||!manageable||busy||loading||!record?.id||!canLeave())return;
    if(!window.confirm("Permanently delete these PLC minutes?"))return;
    const unit=getUnit(),ticket=getGeneration(),call=++seq,id=record.id,version=record.version;
    busy=true;controls();status("Deleting minutes...");
    try{
      const result=await client.rpc("remove_toolbox_plc_minutes",{p_unit_id:unit,p_id:id,p_expected_version:version});
      if(result.error)throw result.error;if(!valid(call,unit,ticket))return;
      clearDoc();busy=false;el("minutes-archive").hidden=false;controls();await loadPage();
    }catch{if(valid(call,unit,ticket))status("Minutes could not be deleted. Reopen before retrying.",true);}
    finally{if(valid(call,unit,ticket)){busy=false;controls();}}
  });
  document.addEventListener("selectionchange",()=>{const s=window.getSelection();if(active&&editable&&s?.rangeCount&&body.contains(s.anchorNode)&&body.contains(s.focusNode))selection=s.getRangeAt(0).cloneRange();});
  for(const button of el("minutes-toolbar").querySelectorAll("button")){
    button.addEventListener("mousedown",event=>event.preventDefault());
    button.addEventListener("click",()=>{
      if(!editable||busy)return;body.focus();
      if(selection&&body.contains(selection.commonAncestorContainer)){const s=window.getSelection();s.removeAllRanges();s.addRange(selection);}
      document.execCommand(button.dataset.command,false,button.dataset.value||null);
    });
  }
  body.addEventListener("paste",e=>{e.preventDefault();if(editable&&!busy)document.execCommand("insertText",false,e.clipboardData?.getData("text/plain")||"");});
  body.addEventListener("drop",e=>e.preventDefault());
  window.addEventListener("beforeunload",e=>{if(busy||dirty()){e.preventDefault();e.returnValue="";}});
  reset();
  return {open,close:reset,reset,canLeave,getBackTarget,handleBack};
};
