"use strict";
window.createBasecampEmailAuth=function({client,el,message,getGeneration,getCurrentUser,onSignedIn}){
 const enabled=window.BASECAMP_EMAIL_AUTH_ENABLED===true;
 const ids=["email-auth-address","email-auth-password","email-auth-code","email-auth-submit","email-auth-send-code","email-auth-password-choice","email-auth-cancel-code","email-auth-forgot","email-auth-resend"];
 let busy=false,mode="choice",sentEmail="",loginVersion=0,profileVersion=0,profileUser=null,profileBusy=false;
 const status=(text,error=false)=>message("email-auth-status",text,error);
 const profileStatus=(text,error=false)=>message("email-auth-profile-status",text,error);
 function setMode(value){
   mode=value;
   const isChoice=value==="choice",isPassword=value==="password",isCode=value==="code";
   el("google-sign-in").hidden=!isChoice;
   el("email-auth-choices").hidden=!isChoice;
   el("email-auth-form").hidden=isChoice;
   el("email-auth-password-field").hidden=!isPassword;
   el("email-auth-code-field").hidden=!isCode;
   el("email-auth-forgot").hidden=!isPassword;
   el("email-auth-resend").hidden=!isCode;
   el("email-auth-address").readOnly=isCode;
   el("email-auth-heading").textContent=isCode?"Check your email":isPassword?"Sign in with a password":"Sign in with an email code";
   el("email-auth-submit").textContent=isCode?"Verify code and sign in":isPassword?"Sign in":"Send verification code";
   el("email-auth-hint").textContent=isCode?"Enter the 6-digit code sent to your email address.":isPassword?"Enter your email and existing Basecamp password.":"Enter your email address and we will send you a 6-digit sign-in code. No password needed.";
   el("email-auth-password").value="";el("email-auth-code").value="";
 }
 function chooseMode(value){
   if(!enabled||busy)return;
   sentEmail="";status("");setMode(value);
   if(value==="choice")el("google-sign-in").focus();else el("email-auth-address").focus();
 }
 function setBusy(value){
   busy=value;for(const id of ids)el(id).disabled=value;
   el("google-sign-in").disabled=value;
 }
 function clearLogin(){
   loginVersion++;busy=false;sentEmail="";
   el("email-auth-form").reset();setMode("choice");
   el("email-auth-options").hidden=true;
   status("");
 }
 function resetLogin(){
   clearLogin();
   if(!enabled)return;
   el("email-auth-options").hidden=false;
   setBusy(false);
 }
 function lockForGoogle(){if(enabled)setBusy(true);}
 function validEmail(){
   const field=el("email-auth-address"),email=field.value.trim();
   if(!email||email.length>254||!field.checkValidity()){status("Enter a valid email address.",true);field.focus();return null;}
   return email;
 }
 function currentLogin(version,generation){return loginVersion===version&&getGeneration()===generation;}
 async function sendCode(){
   if(!enabled||busy||(mode!=="request"&&mode!=="code"))return;
   const email=mode==="code"?sentEmail:validEmail();if(!email)return;
   const version=loginVersion,generation=getGeneration();
   setBusy(true);status("Requesting verification code...");
   try{
     const {error}=await client.auth.signInWithOtp({email,options:{shouldCreateUser:true}});
     if(!currentLogin(version,generation))return;
     if(error){status("Unable to send a code. Check your email address and try again in a minute.",true);return;}
     sentEmail=email;el("email-auth-address").value=email;setMode("code");
     status("Check your email for a verification code.");
   }catch{if(currentLogin(version,generation))status("Unable to request a code. Try again in a minute.",true);}
   finally{if(currentLogin(version,generation)){setBusy(false);if(mode==="code")el("email-auth-code").focus();}}
 }
 async function submit(event){
   event.preventDefault();
   if(!enabled||busy||mode==="choice")return;
   if(mode==="request"){await sendCode();return;}
   const version=loginVersion,generation=getGeneration(),isCode=mode==="code";
   const email=isCode?sentEmail:validEmail();if(!email)return;
   const credential=isCode?el("email-auth-code").value.trim():el("email-auth-password").value;
   if(isCode?!/^\d{6}$/.test(credential):!credential||credential.length>128){status(isCode?"Enter the 6-digit code from your email.":"Enter your password.",true);return;}
   setBusy(true);status("Verifying sign-in...");
   try{
     const result=isCode?await client.auth.verifyOtp({email,token:credential,type:"email"}):await client.auth.signInWithPassword({email,password:credential});
     if(!currentLogin(version,generation))return;
     if(result.error||!result.data?.session){status(isCode?"The code could not be verified. Check the code or request a new one.":"Email or password could not be verified. You can also sign in with an email code.",true);return;}
     clearLogin();await onSignedIn(result.data.session);
   }catch{if(currentLogin(version,generation))status("Sign-in could not complete. Try again.",true);}
   finally{if(currentLogin(version,generation))setBusy(false);}
 }
 function clearProfile(){
   profileVersion++;profileUser=null;profileBusy=false;
   el("email-auth-profile").hidden=true;el("email-auth-profile-form").reset();el("email-auth-save-password").disabled=false;profileStatus("");
 }
 function showProfile(user){
   clearProfile();
   if(enabled&&user?.id&&user.email&&user.email_confirmed_at){profileUser=user.id;el("email-auth-profile").hidden=false;}
 }
 async function savePassword(event){
   event.preventDefault();
   if(!enabled||profileBusy||!profileUser||profileUser!==getCurrentUser())return;
   const password=el("email-auth-new-password").value,confirm=el("email-auth-confirm-password").value;
   if(password.length<12||password.length>128){profileStatus("Choose a password of 12 to 128 characters.",true);return;}
   if(password!==confirm){profileStatus("The passwords do not match.",true);return;}
   const version=profileVersion,generation=getGeneration(),uid=profileUser;
   const current=()=>profileVersion===version&&getGeneration()===generation&&getCurrentUser()===uid;
   profileBusy=true;el("email-auth-save-password").disabled=true;profileStatus("Saving password...");
   try{
     const {data,error}=await client.auth.getUser();
     if(!current())return;
     if(error||data?.user?.id!==uid||!data.user.email_confirmed_at){profileStatus("Unable to verify your account. Sign out and sign in again.",true);return;}
     const result=await client.auth.updateUser({password});
     if(!current())return;
     if(result.error){profileStatus("Password could not be saved. Sign out, use an email code to sign in again, and retry with a strong password.",true);return;}
     el("email-auth-profile-form").reset();profileStatus("Password saved. Your account and troop roles have not changed.");
   }catch{if(current())profileStatus("Password could not be saved. Sign in again before retrying.",true);}
   finally{if(current()){profileBusy=false;el("email-auth-save-password").disabled=false;}}
 }
 el("email-auth-form").addEventListener("submit",submit);
 el("email-auth-send-code").addEventListener("click",()=>chooseMode("request"));
 el("email-auth-password-choice").addEventListener("click",()=>chooseMode("password"));
 el("email-auth-forgot").addEventListener("click",()=>chooseMode("request"));
 el("email-auth-resend").addEventListener("click",sendCode);
 el("email-auth-cancel-code").addEventListener("click",()=>chooseMode("choice"));
 el("email-auth-profile-form").addEventListener("submit",savePassword);
 return {resetLogin,clearLogin,lockForGoogle,clearProfile,showProfile};
};
