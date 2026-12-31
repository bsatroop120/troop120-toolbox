import {decryptServiceAccount} from "../resource-document-sources/credentials.ts";
import {googleToken,selectVerifiedUnitAccount} from "../resource-document-sources/drive.ts";

// Called after the archive's caller-scoped membership check. Never use a global
// account for document bytes or fall back when a stored account is pending.
export async function unitPreviewToken(api:string,service:string,unit:string,fetcher:(url:string,init?:RequestInit)=>Promise<Response>){
 const response=await fetcher(api+"/rest/v1/toolbox_drive_credentials?"+new URLSearchParams({
  unit_id:"eq."+unit,select:"unit_id,status,credential_ciphertext,credential_iv"
 }),{headers:{Authorization:"Bearer "+service,apikey:service}});
 if(!response.ok)throw Error("Credential lookup unavailable");
 const rows=await response.json();
 if(!Array.isArray(rows)||rows.length>1)throw Error("Invalid account");
 const row=rows[0];
 if(row&&(row.unit_id!==unit||row.status!=="verified"))throw Error("Unverified account");
 const account=row?await decryptServiceAccount(row.credential_ciphertext,row.credential_iv,Deno.env.get("RESOURCE_DRIVE_ENCRYPTION_KEY")||""):
  selectVerifiedUnitAccount(Deno.env.get("RESOURCE_DRIVE_ACCOUNTS"),Deno.env.get("RESOURCE_DRIVE_VERIFIED_UNITS"),unit);
 if(!account)throw Error("Unit Drive unavailable");
 return googleToken(account,fetcher,true);
}
