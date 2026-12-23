"use strict";
// Compatibility API: button styling is no longer a personal preference.
window.createBasecampPersonalButtonColors=function(){
 const apply=()=>document.documentElement.setAttribute("data-basecamp-button-colors","denim-linen");
 apply();
 return {reset:apply,load:async()=>apply(),open:apply,canLeave:()=>true,discardPreview:apply};
};
