"use strict";
(function(){
 const query=new URLSearchParams(location.search);
 const state=query.get("state"),code=query.get("code");
 // Authorization codes are short-lived, single-use and PKCE-bound. Remove
 // them from the address bar immediately; do not put them in web storage.
 history.replaceState(null,"",location.pathname);
 const result=document.getElementById("result");
 if(!window.opener||!state){result.textContent="Return to BASE C.A.M.P. and start the Google Drive connection again.";return;}
 window.opener.postMessage({type:"basecamp-google-drive-callback",state,code:query.has("error")?null:code},location.origin);
 result.textContent="Return to BASE C.A.M.P. to finish connecting.";
})();
