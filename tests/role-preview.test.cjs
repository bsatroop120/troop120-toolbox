"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {access,positions,linkedScouts,buildDocument}=require("../docs/role-preview-v1.js");
test("only adult admin and parent roles qualify",()=>{
 assert.deepEqual(access(["scout"],"youth"),{admin:false,parent:false});
 assert.deepEqual(access(["admin","parent"],"youth"),{admin:false,parent:false});
 assert.deepEqual(access(["leader"],"adult"),{admin:false,parent:false});
 assert.deepEqual(access(["parent"],"adult"),{admin:false,parent:true});
 assert.deepEqual(access(["admin","parent"],"adult"),{admin:true,parent:true});
});
test("positions allowlisted",()=>assert.deepEqual(positions({troop_positions:["scribe","scribe","admin","senior-patrol-leader"]}),["scribe","senior-patrol-leader"]));
test("preview replaces real SDK, storage, controller and restricts all network connections",()=>{
 const html=fs.readFileSync("docs/index.html","utf8"),out=buildDocument(html,"https://example.invalid/basecamp/","scout",["scribe","bad"],"patrol-leader",true);
 assert.match(out,/data-role-preview-mode="scout"/);
 assert.match(out,/data-role-preview-positions="scribe"/);
 assert.match(out,/data-mobile-preview="true"/);
 assert.match(out,/connect-src 'none'; frame-src 'none'/);
 assert.match(out,/https:\/\/example.invalid\/basecamp\/role-preview-fixture-v1.js/);
 assert.doesNotMatch(out,/cdn\.jsdelivr\.net\/npm\/@supabase|mobile-auth-storage-v\d+\.js|role-preview-v1\.js|mobile-preview-start-v\d+\.js/);
 assert.throws(()=>buildDocument(html,"https://example.invalid/","admin"));
 assert.throws(()=>buildDocument(html.replace(/<script defer src="https:\/\/cdn.jsdelivr.net[^"]+"><\/script>/,""),"https://example.invalid/","scout"));
 assert.match(html,/sandbox="allow-scripts"/);
 assert.doesNotMatch(html,/sandbox="[^"]*allow-same-origin/);
});
function mock(records){const queries=[];return {queries,from(table){let rows=records[table]||[],count=rows.length;const q={select(){return q},eq(k,v){queries.push([table,k,v]);rows=rows.filter(r=>r[k]===v);return q},in(k,v){queries.push([table,k,v]);rows=rows.filter(r=>v.includes(r[k]));return q},order(){return q},limit(n){count=rows.length;rows=rows.slice(0,n);return q},then(resolve){return Promise.resolve({data:rows,count,error:null}).then(resolve)}};return q;}};}
test("family lookup excludes other adults, inactive and unlinked youth",async()=>{
 const client=mock({family_relationships:[{unit_id:"u",adult_member_id:"a",scout_member_id:"s",relationship_type:"parent"},{unit_id:"u",adult_member_id:"other",scout_member_id:"x",relationship_type:"guardian"},{unit_id:"u",adult_member_id:"a",scout_member_id:"inactive",relationship_type:"guardian"}],members:[{unit_id:"u",id:"s",display_name:"Example Scout",active:true,member_type:"youth"},{unit_id:"u",id:"x",display_name:"Other Scout",active:true,member_type:"youth"},{unit_id:"u",id:"inactive",display_name:"Inactive",active:false,member_type:"youth"}]});
 assert.deepEqual(await linkedScouts(client,"u","a"),[{id:"s",name:"Example Scout"}]);
 assert.ok(client.queries.some(q=>q[0]==="family_relationships"&&q[1]==="adult_member_id"&&q[2]==="a"));
});
