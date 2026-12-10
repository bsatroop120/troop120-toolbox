"use strict";
// BASE C.A.M.P. is the single shared brand. Ignore retired per-account logo selections;
// retain the controller contract so settings and sign-out lifecycle remain unchanged.
window.createBasecampPersonalLogo=function(){
  function apply(){for(const image of document.querySelectorAll(".basecamp-banner-logo")){image.src="./basecamp-header-logo-v1.webp";image.alt="BASE C.A.M.P.";}}
  apply();
  return {apply,reset:apply,load:apply,open:apply,canLeave:()=>true};
};
