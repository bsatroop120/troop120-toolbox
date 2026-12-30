"use strict";
// One temporary, origin-scoped desktop session while browser documents are
// connected. No disk storage, network access, or application authorization.
let initialized=false,session=null;
const ports=new Set();
self.onconnect=event=>{
 const port=event.ports[0];
 ports.add(port);
 port.onmessage=({data:m})=>{
  if(!m||!Number.isInteger(m.id))return;
  if(m.op==="init"){
   if(!initialized){session=typeof m.seed==="string"?m.seed:null;initialized=true;}
  }else if(m.op==="set"||m.op==="remove"){
   initialized=true;
   const next=m.op==="set"&&typeof m.value==="string"?m.value:null;
   if(next!==session){
    session=next;
    for(const other of ports)if(other!==port)try{other.postMessage({changed:true,value:session});}catch{ports.delete(other);}
   }
  }else if(m.op!=="get")return;
  port.postMessage({id:m.id,value:session});
 };
 port.start();
};
