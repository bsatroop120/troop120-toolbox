"use strict";
// Approximate online presence, not a login history. Only the aggregate count
// is returned; each page uses an ephemeral random identifier.
window.createBasecampPresence=function({client,el,getUnit,getActor,getGeneration}){
  let session=null,timer=null,pending=null;
  const current=s=>!!s&&session===s&&s.unit===getUnit()&&s.actor===getActor()&&s.generation===getGeneration();
  function draw(count,note){
    if(el("dashboard-online-count"))el("dashboard-online-count").textContent=Number.isSafeInteger(count)&&count>=0?String(count):"—";
    if(el("dashboard-online-note"))el("dashboard-online-note").textContent=note;
  }
  function timedRpc(name,args,timeout=6000){
    const controller=new AbortController();
    const stop=setTimeout(()=>controller.abort(),timeout);
    return Promise.resolve(client.rpc(name,args).abortSignal(controller.signal)).finally(()=>clearTimeout(stop));
  }
  function heartbeat(){
    const s=session;if(!current(s)||pending)return pending;
    const request=(async()=>{
      try{
        const {data,error}=await timedRpc("heartbeat_toolbox_presence",{p_unit_id:s.unit,p_tab_id:s.tab});
        if(!current(s))return;
        if(error||!Number.isSafeInteger(data)||data<0)throw Error("Presence unavailable");
        draw(data,"Currently connected");
      }catch{if(current(s))draw(null,"Unavailable — retrying");}
    })();
    pending=request;
    void request.finally(()=>{if(pending===request)pending=null;});
    return request;
  }
  function reset(){
    session=null;pending=null;clearInterval(timer);timer=null;draw(null,"Currently connected");
  }
  function start(){
    reset();const unit=getUnit(),actor=getActor();
    if(!unit||!actor)return;
    session={unit,actor,generation:getGeneration(),tab:crypto.randomUUID()};
    void heartbeat();timer=setInterval(()=>void heartbeat(),30000);
  }
  async function leave(){
    const s=session,request=pending;
    reset();if(!s)return;
    // Wait for the last heartbeat before removing this page's row. If cleanup
    // cannot complete, the server's two-minute expiry remains authoritative.
    try{
      if(request)await request;
      await timedRpc("leave_toolbox_presence",{p_unit_id:s.unit,p_tab_id:s.tab},2500);
    }catch{}
  }
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)void heartbeat();});
  window.addEventListener("pageshow",()=>void heartbeat());
  window.addEventListener("online",()=>void heartbeat());
  return {start,reset,heartbeat,leave};
};
