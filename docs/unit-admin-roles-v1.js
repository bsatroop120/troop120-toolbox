"use strict";
// Display and navigation helpers. Authorization remains in the Supabase RPCs.
(function(root){
 const labels={members:"Accounts & Members",patrols:"Patrols & Positions",announcements:"Announcements",communications:"Posts & Chats",photos:"Pictures & Albums",attendance:"Attendance Administration",resources:"Resources & Eagle Honor Roll",equipment:"Quartermaster Administration",events:"Calendar Classification & RSVP Administration",settings:"Troop Settings",advancement:"Scoutbook Advancement Administration"};
 const routes={"admin-panel":"members","patrol-admin-panel":"patrols","announcements-admin-panel":"announcements","chat-admin-panel":"communications","photos-panel":"photos","attendance-admin-panel":"attendance","resource-admin-panel":"resources","eagle-admin-panel":"resources","quartermaster-admin-panel":"equipment","appearance-panel":"settings","google-drive-admin-panel":"settings","my-settings-panel":"settings","scoutbook-admin-panel":"advancement","roles-permissions-panel":null,"system-health-panel":null};
 function unitLabel(name){const type=String(name||"").trim().match(/^(Troop|Pack|Crew|Ship)\b/i)?.[1];return (type?type.charAt(0).toUpperCase()+type.slice(1).toLowerCase():"Unit")+" Admin";}
 function normalize(data){if(!data||typeof data.site_admin!=="boolean"||typeof data.can_edit!=="boolean"||!data.permissions||Object.keys(labels).some(k=>typeof data.permissions[k]!=="boolean"))return null;return {site_admin:data.site_admin,can_edit:data.site_admin&&data.can_edit,permissions:Object.fromEntries(Object.keys(labels).map(k=>[k,data.permissions[k]])),history:data.site_admin&&Array.isArray(data.history)?data.history:[]};}
 function allows(state,role,panel){if(role==="admin")return true;if(panel==="google-drive-admin-panel")return role==="unit_admin"&&state?.permissions?.settings===true&&state?.permissions?.resources===true;if(role!=="unit_admin"||!state||!Object.hasOwn(routes,panel))return false;return routes[panel]===null||state.permissions[routes[panel]]===true;}
 function protectedAccount(roles,self,site){return !site&&(self||roles.includes("admin")||roles.includes("unit_admin"));}
 const api={labels,routes,unitLabel,normalize,allows,protectedAccount};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampUnitRoles=api;
})(typeof window!=="undefined"?window:globalThis);
