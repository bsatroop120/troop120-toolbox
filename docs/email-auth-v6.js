"use strict";
window.createBasecampEmailAuth=function({client,el,message,getGeneration,getCurrentUser,onSignedIn,onLoginBusy=()=>{}}){
 const enabled=window.BASECAMP_EMAIL_AUTH_ENABLED===true;
 const ids=["login-email-address","email-auth-address","email-auth-password","email-auth-code","email-auth-submit","email-auth-send-code","email-auth-password-choice","email-auth-code-choice","email-auth-password-toggle","email-auth-create-choice","email-auth-name","email-auth-create-confirm","email-auth-skip-password","email-auth-cancel-code","email-auth-forgot","email-auth-resend"];
 let busy=false,mode="choice",sentEmail="",registrationName="",registrationSession=null,loginVersion=0,profileVersion=0,profileUser=null,profileBusy=false;
 const status=(text,error=false)=>message("email-auth-status",text,error);
 const profileStatus=(text,error=false)=>message("email-auth-profile-status",text,error);
 function setMode(value){
   mode=value;
   const isChoice=value==="choice",isPassword=value==="password",isCode=value==="code"||value==="create-code",isCreate=value==="create-request",isSetup=value==="create-password";
   const isInitial=isChoice||isPassword||value==="request";
   el("email-auth-options").dataset.mode=value;
   el("email-auth-methods").hidden=!isInitial;
   el("email-auth-password-choice").setAttribute("aria-pressed",String(isPassword));
   el("email-auth-code-choice").setAttribute("aria-pressed",String(!isPassword));
   el("google-sign-in").hidden=!isInitial;
   el("login-email-separator").hidden=!(isInitial&&enabled);
   el("email-auth-new-account").hidden=!(isInitial&&enabled);
   el("email-auth-heading").hidden=isInitial;
   el("email-auth-hint").hidden=isInitial;
   el("email-auth-password").type="password";
   el("email-auth-password-toggle").setAttribute("aria-pressed","false");
   el("email-auth-password-toggle").setAttribute("aria-label","Show password");
   el("email-auth-choices").hidden=!isChoice;
   el("email-auth-form").hidden=isChoice;
   el("email-auth-name-field").hidden=!isCreate;
   el("email-auth-password-field").hidden=!(isPassword||isSetup);
   el("email-auth-password-label").textContent=isSetup?"Create password":"Password";
   el("email-auth-password").autocomplete=isSetup?"new-password":"current-password";
   el("email-auth-create-confirm-field").hidden=!isSetup;
   el("email-auth-code-field").hidden=!isCode;
   el("email-auth-forgot").hidden=!isPassword;
   el("email-auth-resend").hidden=!isCode;
   el("email-auth-skip-password").hidden=!isSetup;
   el("email-auth-cancel-code").hidden=isSetup||isInitial;
   el("email-auth-address").readOnly=isCode||isSetup;
   el("email-auth-heading").textContent=isSetup?"Create your password":isCode?"Check your email":isCreate?"Create an account":isPassword?"Sign in with a password":"Sign in with an email code";
   el("email-auth-submit").textContent=isSetup?"Save password and continue":isCode?(value==="create-code"?"Verify email and continue":"Verify code and sign in"):isPassword?"Sign in":"Send verification code";
   el("email-auth-hint").textContent=isSetup?"Your email is verified. Choose a password of at least 12 characters, or continue using email codes.":isCode?"Enter the 6-digit code sent to your email address.":isCreate?"Enter your name and email address. You will verify your email before requesting troop access.":isPassword?"Enter your email and existing Basecamp password.":"Enter the email address of your existing Basecamp account. No password needed.";
   el("email-auth-password").value="";el("email-auth-code").value="";el("email-auth-create-confirm").value="";
 }
 function chooseMode(value){
   if(!enabled||busy||registrationSession)return;
   const address=el(mode==="choice"?"login-email-address":"email-auth-address").value.trim();
   sentEmail="";registrationName="";el("email-auth-name").value="";status("");setMode(value);
   el("login-email-address").value=address;el("email-auth-address").value=address;
   if(value==="choice")el("login-email-address").focus();
   else el(value==="create-request"?"email-auth-name":"email-auth-address").focus();
 }
 function setBusy(value){
   busy=value;for(const id of ids)el(id).disabled=value;
   el("google-sign-in").disabled=value;onLoginBusy(value);
 }
 function clearLogin(){
   loginVersion++;busy=false;sentEmail="";registrationName="";registrationSession=null;
   el("login-email-start").reset();el("email-auth-form").reset();setMode("password");
   el("email-auth-options").hidden=true;
   el("login-email-separator").hidden=true;el("email-auth-new-account").hidden=true;
   status("");
 }
 function resetLogin(){
   clearLogin();
   if(!enabled)return;
   el("email-auth-options").hidden=false;
   setMode("password");setBusy(false);
 }
 function lockForGoogle(){if(enabled)setBusy(true);}
 function validEmail(){
   const field=el("email-auth-address"),email=field.value.trim();
   if(!email||email.length>254||!field.checkValidity()){status("Enter a valid email address.",true);field.focus();return null;}
   return email;
 }
 function currentLogin(version,generation){return loginVersion===version&&getGeneration()===generation;}
 async function sendCode(){
   if(!enabled||busy||!["request","code","create-request","create-code"].includes(mode))return;
   const creating=mode==="create-request"||mode==="create-code";
   const isResend=mode==="code"||mode==="create-code";
   if(creating&&!isResend){
     registrationName=el("email-auth-name").value.trim();
     if(!registrationName||registrationName.length>100){status("Enter your full name.",true);el("email-auth-name").focus();return;}
   }
   const email=isResend?sentEmail:validEmail();if(!email)return;
   const version=loginVersion,generation=getGeneration();
   setBusy(true);status("Requesting verification code...");
   try{
     const {error}=await client.auth.signInWithOtp({email,options:{shouldCreateUser:creating}});
     if(!currentLogin(version,generation))return;
     if(error){status(creating?"Unable to send a code. Check your email address and try again in a minute.":"Unable to send a code. Check your email address, or use Create an account if you are new to Basecamp.",true);return;}
     sentEmail=email;el("email-auth-address").value=email;setMode(creating?"create-code":"code");
     status("Check your email for a verification code.");
   }catch{if(currentLogin(version,generation))status("Unable to request a code. Try again in a minute.",true);}
   finally{if(currentLogin(version,generation)){setBusy(false);if(mode==="code"||mode==="create-code")el("email-auth-code").focus();}}
 }
 async function finishRegistration(){
   if(!registrationSession||mode!=="create-password")return;
   const session=registrationSession,name=registrationName;
   clearLogin();
   try{await onSignedIn(session,name);}
   catch{message("status","Your email was verified. Refresh to continue.",true);}
 }
 async function saveRegistrationPassword(){
   if(!registrationSession||mode!=="create-password"||busy)return;
   const password=el("email-auth-password").value,confirm=el("email-auth-create-confirm").value;
   if(password.length<12||password.length>128){status("Choose a password of 12 to 128 characters.",true);return;}
   if(password!==confirm){status("The passwords do not match.",true);return;}
   const version=loginVersion,generation=getGeneration(),uid=registrationSession.user?.id;
   setBusy(true);status("Saving your password...");
   try{
     const {data,error}=await client.auth.getUser();
     if(!currentLogin(version,generation))return;
     if(error||!uid||data?.user?.id!==uid||!data.user.email_confirmed_at){status("Unable to verify your account. Continue without a password and sign in again to set it in My Profile.",true);return;}
     const result=await client.auth.updateUser({password});
     if(!currentLogin(version,generation))return;
     if(result.error){status("Password could not be saved. Try another strong password or continue without a password.",true);return;}
     await finishRegistration();
   }catch{if(currentLogin(version,generation))status("Password could not be saved. Try again.",true);}
   finally{if(currentLogin(version,generation))setBusy(false);}
 }
 async function submit(event){
   event.preventDefault();
   if(!enabled||busy||mode==="choice")return;
   if(mode==="request"||mode==="create-request"){await sendCode();return;}
   if(mode==="create-password"){await saveRegistrationPassword();return;}
   const version=loginVersion,generation=getGeneration(),creating=mode==="create-code",isCode=mode==="code"||creating;
   const email=isCode?sentEmail:validEmail();if(!email)return;
   const credential=isCode?el("email-auth-code").value.trim():el("email-auth-password").value;
   if(isCode?!/^\d{6}$/.test(credential):!credential||credential.length>128){status(isCode?"Enter the 6-digit code from your email.":"Enter your password.",true);return;}
   setBusy(true);status("Verifying sign-in...");
   try{
     const result=isCode?await client.auth.verifyOtp({email,token:credential,type:"email"}):await client.auth.signInWithPassword({email,password:credential});
     if(!currentLogin(version,generation))return;
     if(result.error||!result.data?.session){status(isCode?"The code could not be verified. Check the code or request a new one.":"Email or password could not be verified. You can also sign in with an email code.",true);return;}
     if(creating){
       registrationSession=result.data.session;
       setMode("create-password");status("");return;
     }
     clearLogin();await onSignedIn(result.data.session);
   }catch{if(currentLogin(version,generation))status("Sign-in could not complete. Try again.",true);}
   finally{if(currentLogin(version,generation)){setBusy(false);if(mode==="create-password")el("email-auth-password").focus();}}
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
 el("login-email-start").addEventListener("submit",async event=>{
   event.preventDefault();if(!enabled||busy||registrationSession||mode!=="choice")return;
   const address=el("login-email-address");if(!address.checkValidity())return;
   chooseMode("request");await sendCode();
 });
 el("email-auth-password-choice").addEventListener("click",()=>{if(mode!=="password")chooseMode("password");});
 el("email-auth-code-choice").addEventListener("click",()=>{if(mode!=="choice"&&mode!=="request")chooseMode("choice");});
 el("email-auth-password-toggle").addEventListener("click",()=>{
   if(!enabled||busy||!["password","create-password"].includes(mode))return;
   const field=el("email-auth-password"),show=field.type==="password";
   field.type=show?"text":"password";
   el("email-auth-password-toggle").setAttribute("aria-pressed",String(show));
   el("email-auth-password-toggle").setAttribute("aria-label",show?"Hide password":"Show password");
 });
 el("email-auth-create-choice").addEventListener("click",()=>chooseMode("create-request"));
 el("email-auth-skip-password").addEventListener("click",()=>{if(!busy)void finishRegistration();});
 el("email-auth-forgot").addEventListener("click",()=>chooseMode("choice"));
 el("email-auth-resend").addEventListener("click",sendCode);
 el("email-auth-cancel-code").addEventListener("click",()=>chooseMode("choice"));
 el("email-auth-profile-form").addEventListener("submit",savePassword);
 return {resetLogin,clearLogin,lockForGoogle,clearProfile,showProfile,isLoginInProgress:()=>busy||!!registrationSession};
};
