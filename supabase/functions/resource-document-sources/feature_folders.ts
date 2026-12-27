import {parseFolder, googleToken, DriveFolderAccessError} from "./drive.ts";
type Fetcher=(url:string,options?:RequestInit)=>Promise<Response>;
type Account=Parameters<typeof googleToken>[0];
type FeatureRow={version:number;folder_id:string|null;resource_key:string|null;folder_name:string|null;shared_drive:boolean|null;verified_at:string|null};
type Details={folder_id:string;resource_key:string|null;folder_name:string;shared_drive:boolean;can_edit:boolean};
export class FeatureFolderError extends Error{constructor(public status:number,message:string){super(message);}}
export function folderLink(value:unknown){
 if(typeof value!=="string"||value.length>700)return null;
 try{
  const u=new URL(value.trim());
  if(u.protocol!=="https:"||u.host!=="drive.google.com"||u.username||u.password||u.hash)return null;
  if([...u.searchParams.keys()].some(k=>k!=="usp"&&k!=="resourcekey")||u.searchParams.getAll("resourcekey").length>1||u.searchParams.getAll("usp").length>1)return null;
  const key=u.searchParams.get("resourcekey");
  if(key!==null&&!/^[A-Za-z0-9_-]{1,200}$/.test(key))return null;
  return parseFolder(u.origin+u.pathname+(key?"?resourcekey="+key:""));
 }catch{return null;}
}
function normalizeUrl(id:string,key:string|null){return "https://drive.google.com/drive/folders/"+id+(key?"?resourcekey="+key:"");}
const empty={version:0,url:"",folder_name:null,shared_drive:null,verified_at:null};
function present(row:FeatureRow|null){return row?{version:row.version,url:row.folder_id?normalizeUrl(row.folder_id,row.resource_key):"",folder_name:row.folder_name,shared_drive:row.shared_drive,verified_at:row.verified_at}:empty;}
export async function verifyFeatureFolder(url:string,account:Account,fetcher:Fetcher):Promise<Details>{
 const folder=folderLink(url);if(!folder)throw new FeatureFolderError(400,"Invalid shared Google Drive folder URL");
 const token=await googleToken(account,fetcher);
 const headers:Record<string,string>={Authorization:"Bearer "+token};
 if(folder.resourceKey)headers["X-Goog-Drive-Resource-Keys"]=folder.id+"/"+folder.resourceKey;
 const response=await fetcher("https://www.googleapis.com/drive/v3/files/"+folder.id+"?supportsAllDrives=true&fields=id,name,mimeType,trashed,driveId,capabilities(canEdit,canAddChildren)",{headers});
 if(response.status===403||response.status===404)throw new DriveFolderAccessError("Folder inaccessible");
 if(!response.ok)throw new FeatureFolderError(503,"Folder verification unavailable");
 const meta=await response.json();
 if(meta?.id!==folder.id||meta.mimeType!=="application/vnd.google-apps.folder"||meta.trashed===true||typeof meta.name!=="string"||!meta.name.trim()||meta.name.length>1024||/[\u0000-\u001f\u007f]/.test(meta.name))
  throw new FeatureFolderError(400,"Invalid Google Drive folder");
 return {folder_id:folder.id,resource_key:folder.resourceKey,folder_name:meta.name,shared_drive:typeof meta.driveId==="string"&&!!meta.driveId,can_edit:meta.capabilities?.canEdit===true&&meta.capabilities?.canAddChildren===true};
}
export async function featureFolderOperation({action,unit,actor,feature,url,expected,api,headers,fetcher,authorize,getAccount}:{action:string;unit:string;actor:string;feature:string;url:string;expected:unknown;api:string;headers:Record<string,string>;fetcher:Fetcher;authorize:()=>Promise<boolean>;getAccount:()=>Promise<Account|null>}){
 if(feature!=="historian")throw new FeatureFolderError(400,"Invalid feature");
 if(!await authorize())throw new FeatureFolderError(403,"Site administrator access required");
 const table=api+"/rest/v1/toolbox_google_feature_folders";
 const rowQuery=new URLSearchParams({unit_id:"eq."+unit,feature_code:"eq."+feature,select:"version,folder_id,resource_key,folder_name,shared_drive,verified_at"});
 const load=async()=>{const r=await fetcher(table+"?"+rowQuery,{headers});if(!r.ok)throw new FeatureFolderError(503,"Folder settings unavailable");const rows=await r.json();if(!Array.isArray(rows)||rows.length>1)throw new FeatureFolderError(503,"Folder settings unavailable");return (rows[0]||null) as FeatureRow|null;};
 if(action==="feature-folder-status")return present(await load());
 if(action==="feature-folder-verify"||action==="feature-folder-save"){
  if(action==="feature-folder-save"&&(!Number.isSafeInteger(expected)||Number(expected)<0))throw new FeatureFolderError(400,"Invalid setting version");
  let details:Details|null=null;
  if(url||action==="feature-folder-verify"){
   const account=await getAccount();if(!account)throw new FeatureFolderError(409,"Verify the unit Google service account first");
   details=await verifyFeatureFolder(url,account,fetcher);
   if(action==="feature-folder-verify")return {folder_name:details.folder_name,shared_drive:details.shared_drive,can_edit:details.can_edit};
   if(!details.can_edit)throw new FeatureFolderError(403,"Editor access required");
  }
  if(!await authorize())throw new FeatureFolderError(403,"Site administrator access required");
  const previous=await load();
  if((previous?.version||0)!==expected)throw new FeatureFolderError(409,"Settings changed; refresh first");
  if(!previous&&!details)return empty;
  const payload={unit_id:unit,feature_code:feature,version:Number(expected)+1,folder_id:details?.folder_id||null,resource_key:details?.resource_key||null,folder_name:details?.folder_name||null,shared_drive:details?.shared_drive??null,verified_at:details?new Date().toISOString():null,updated_by:actor};
  const query=new URLSearchParams(rowQuery);query.set("version","eq."+expected);
  const r=await fetcher(previous?table+"?"+query:table+"?select=version,folder_id,resource_key,folder_name,shared_drive,verified_at",{method:previous?"PATCH":"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify(payload)});
  if(r.status===409)throw new FeatureFolderError(409,"Folder is already configured or settings changed");
  if(!r.ok)throw new FeatureFolderError(503,"Unable to save folder settings");
  const rows=await r.json();if(!Array.isArray(rows)||rows.length!==1)throw new FeatureFolderError(409,"Settings changed; refresh first");
  return present(rows[0]);
 }
 throw new FeatureFolderError(400,"Invalid feature-folder operation");
}
