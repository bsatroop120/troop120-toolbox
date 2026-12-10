(function(root){
 "use strict";
 // A single writer: edits made during a save are sent with the returned version.
 // Failed writes stay dirty and require explicit retry, so offline is never saved.
 function create({save,onStatus,delay=800}){
  let latest=null,saved=null,version=0,timer=null,inflight=null,failed=false,closed=false;
  const snapshot=value=>JSON.stringify(value);
  const status=(text,state)=>onStatus(text,state);
  function initialize(value,initialVersion){latest=snapshot(value);saved=latest;version=initialVersion;failed=false;status("All changes saved","saved");}
  function schedule(){
   clearTimeout(timer);timer=null;
   if(closed||failed||inflight||latest===saved)return;
   status("Unsaved changes","pending");
   timer=setTimeout(()=>{timer=null;void flush();},delay);
  }
  function edit(value){if(closed)throw Error("Autosave is closed");latest=snapshot(value);if(!failed)schedule();}
  async function flush(){
   clearTimeout(timer);timer=null;
   if(closed||failed)return false;
   if(inflight)return inflight;
   if(latest===saved){status("All changes saved","saved");return true;}
   inflight=(async()=>{
    while(!closed&&!failed&&latest!==saved){
     const sent=latest,expectedVersion=version;
     status("Saving…","saving");
     try{
      const result=await save(JSON.parse(sent),expectedVersion);
      if(!result||!Number.isSafeInteger(result.version)||result.version<=expectedVersion)throw Error("Save was not confirmed");
      version=result.version;saved=sent;
     }catch(error){failed=true;status("Changes not saved — retry when connected","error");}
    }
    if(failed||closed)return false;
    status("All changes saved","saved");return true;
   })();
   const result=await inflight;inflight=null;return result;
  }
  async function retry(){failed=false;return flush();}
  function close(){clearTimeout(timer);timer=null;closed=true;}
  return {initialize,edit,flush,retry,close,isDirty:()=>latest!==saved,getVersion:()=>version};
 }
 const api={create};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampPlcAutosave=api;
})(typeof window!=="undefined"?window:globalThis);
