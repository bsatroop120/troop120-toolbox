// Private, per-unit OAuth. No browser receives Google credentials or refresh tokens.
export type Fetcher=(url:string,options?:RequestInit)=>Promise<Response>;
export const DRIVE_SCOPE="https://www.googleapis.com/auth/drive.readonly";
export const REDIRECT="https://troop120b.org/google-drive-connect.html";
export const UNIT_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder=new TextEncoder();
const b64=(v:Uint8Array)=>btoa(String.fromCharCode(...v)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const unb64=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
const random=(n:number)=>crypto.getRandomValues(new Uint8Array(n));
type Config={clientId:string;clientSecret:string;stateKey:CryptoKey};
type State={unit:string;actor:string;revision:string|null;expires:number;verifier:string};
export type Connection={revision:string;subject:string|null;email:string|null;refresh_token:string|null};
export async function config(unit:string,env:(key:string)=>string|undefined):Promise<Config|null>{
 if(!UNIT_UUID.test(unit))return null;
 const mode=env("BASECAMP_DRIVE_OAUTH_MODE");
 if(mode!=="verified"&&mode!=="pilot")return null;
 if(mode==="pilot"){
  try{const units=JSON.parse(env("BASECAMP_DRIVE_OAUTH_PILOT_UNITS")||"[]");if(!Array.isArray(units)||!units.every((u:unknown)=>typeof u==="string"&&UNIT_UUID.test(u))||!units.includes(unit))return null;}catch{return null;}
 }
 const clientId=env("BASECAMP_DRIVE_OAUTH_CLIENT_ID"),clientSecret=env("BASECAMP_DRIVE_OAUTH_CLIENT_SECRET"),secret=env("BASECAMP_DRIVE_OAUTH_STATE_KEY");
 if(!clientId||!clientId.endsWith(".apps.googleusercontent.com")||!clientSecret||!secret)return null;
 try{const key=unb64(secret);if(key.length!==32)return null;
  return {clientId,clientSecret,stateKey:await crypto.subtle.importKey("raw",key,"AES-GCM",false,["encrypt","decrypt"])};
 }catch{return null;}
}
export async function start(c:Config,unit:string,actor:string,revision:string|null,now=Date.now()){
 const state:State={unit,actor,revision,expires:now+600000,verifier:b64(random(32))};
 const iv=random(12);
 const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode("basecamp-drive-oauth-v1")},c.stateKey,encoder.encode(JSON.stringify(state)));
 const sealed=b64(iv)+"."+b64(new Uint8Array(encrypted));
 const challenge=b64(new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(state.verifier))));
 const url=new URL("https://accounts.google.com/o/oauth2/v2/auth");
 url.search=new URLSearchParams({client_id:c.clientId,redirect_uri:REDIRECT,response_type:"code",scope:"openid email "+DRIVE_SCOPE,access_type:"offline",prompt:"consent select_account",include_granted_scopes:"false",state:sealed,code_challenge:challenge,code_challenge_method:"S256"}).toString();
 return url.href;
}
export async function verifyState(c:Config,sealed:string,unit:string,actor:string,revision:string|null,now=Date.now()):Promise<State>{
 try{
  if(typeof sealed!=="string"||sealed.length>2000||!(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/).test(sealed))throw Error();
  const [iv,data]=sealed.split(".");
  const s=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(iv),additionalData:encoder.encode("basecamp-drive-oauth-v1")},c.stateKey,unb64(data)))) as State;
  if(s.unit!==unit||s.actor!==actor||s.revision!==revision||!Number.isFinite(s.expires)||s.expires<=now||s.expires>now+600000||!(/^[A-Za-z0-9_-]{43}$/).test(s.verifier))throw Error();
  return s;
 }catch{throw Error("Authorization session expired or invalid");}
}
function validScope(value:unknown){
 if(typeof value!=="string")return false;
 const scopes=value.split(/\s+/).filter(Boolean);
 return scopes.includes(DRIVE_SCOPE)&&scopes.every(s=>[DRIVE_SCOPE,"openid","email","https://www.googleapis.com/auth/userinfo.email"].includes(s));
}
async function tokens(c:Config,fields:Record<string,string>,fetcher:Fetcher){
 const r=await fetcher("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({client_id:c.clientId,client_secret:c.clientSecret,...fields})});
 if(!r.ok)throw Error("Google authorization unavailable");
 const t=await r.json();
 if(typeof t.access_token!=="string"||!t.access_token||String(t.token_type).toLowerCase()!=="bearer"||t.scope!==undefined&&!validScope(t.scope))throw Error("Unexpected Google authorization");
 return t;
}
export async function identity(token:string,fetcher:Fetcher){
 const r=await fetcher("https://openidconnect.googleapis.com/v1/userinfo",{headers:{Authorization:"Bearer "+token}});
 if(!r.ok)throw Error("Google identity unavailable");
 const u=await r.json();
 if(typeof u.sub!=="string"||!/^[0-9]{1,128}$/.test(u.sub)||typeof u.email!=="string"||u.email.length>254||u.email_verified!==true||!/^[^@\s]+@[^@\s]+$/.test(u.email))throw Error("Verified Google account required");
 return {subject:u.sub,email:u.email};
}
export async function exchange(c:Config,state:State,code:string,fetcher:Fetcher){
 if(typeof code!=="string"||!code||code.length>2048||/[\x00-\x20\x7f]/.test(code))throw Error("Invalid authorization code");
 const t=await tokens(c,{grant_type:"authorization_code",code,redirect_uri:REDIRECT,code_verifier:state.verifier},fetcher);
 if(!validScope(t.scope)||typeof t.refresh_token!=="string"||!t.refresh_token||t.refresh_token.length>4096)throw Error("Read-only offline access was not granted");
 return {...await identity(t.access_token,fetcher),refresh_token:t.refresh_token as string};
}
export async function refresh(c:Config,connection:Connection,fetcher:Fetcher){
 if(!connection.subject||!connection.refresh_token)throw Error("No connected account");
 const t=await tokens(c,{grant_type:"refresh_token",refresh_token:connection.refresh_token},fetcher);
 return t.access_token as string;
}
export async function revoke(connection:Connection,fetcher:Fetcher){
 if(!connection.refresh_token)return true;
 try{return (await fetcher("https://oauth2.googleapis.com/revoke",{method:"POST",body:new URLSearchParams({token:connection.refresh_token})})).ok;}catch{return false;}
}
export function connected(c:Connection|null):c is Connection&{subject:string;email:string;refresh_token:string}{
 return !!c?.subject&&!!c.email&&!!c.refresh_token;
}
