import test from "node:test";
import assert from "node:assert/strict";
import { createBandApi } from "../supabase/functions/band-posts-bridge/api.mjs";
import { syncBandPosts } from "../supabase/functions/band-posts-bridge/sync.mjs";

test("BAND API uses documented routes, fixed credentials and no redirects", async () => {
  const calls = [];
  const api = createBandApi({ accessToken:"fixture", bandKey:"group", approved:true, fetcher:async (url, opts) => {
    calls.push({url:new URL(url), opts});
    const path = url.pathname;
    let data = {items:[]};
    if (path.endsWith("/posts") && !url.searchParams.has("after")) data = {items:[{post_key:"one"}],paging:{next_params:{after:"next",access_token:"attacker",band_key:"other"}}};
    if (path.includes("/permissions")) data = {permissions:["posting","commenting"]};
    if (path.includes("/post/create")) data = {band_key:"group",post_key:"p"};
    if (path.includes("/comment/create")) data = {message:"success"};
    return Response.json({result_code:1,result_data:data});
  }});
  assert.deepEqual(await api.readPosts(),{items:[{post_key:"one"}],complete:true});
  await api.readComments("p");
  await api.checkWritePermissions();
  assert.deepEqual(await api.writePost("hello"),{postKey:"p"});
  assert.deepEqual(await api.writeComment("p","reply"),{postKey:"p",commentKey:null});
  for (const {url,opts} of calls) {
    assert.equal(url.origin,"https://openapi.band.us");
    assert.equal(opts.redirect,"error");
    const values = opts.method==="POST" ? opts.body : url.searchParams;
    assert.equal(values.get("band_key"),"group");
    assert.equal(values.get("access_token"),"fixture");
  }
  assert.equal(calls.find(c=>c.url.pathname.includes("/post/create")).opts.body.get("do_push"),"true");
  assert.throws(()=>createBandApi({accessToken:"x",bandKey:"y"}),/not configured/);
});
test("failed write is classified as uncertain and not exposed verbatim", async () => {
  const api=createBandApi({accessToken:"fixture",bandKey:"group",approved:true,fetcher:async()=>{throw Error("secret URL");}});
  await assert.rejects(api.writePost("hi"),e=>e.uncertain===true&&!e.message.includes("secret"));
});
function fixture() {
  let next=100, locked=false;
  const links=new Map(), comments=new Set(), outbound=new Map(), imported=[], sent=[];
  const store={
    acquire:async()=>{if(locked)return false;locked=true;return true;},
    release:async()=>{locked=false;},
    localPostId:async id=>links.get(id)??null,
    remotePostId:async id=>[...links].find(([,local])=>local===id)?.[0]??null,
    async importEntry(entry,parent){const remote=entry.remoteId;
      if(entry.kind==="post"&&links.has(remote))return {id:links.get(remote),inserted:false};
      if(entry.kind==="comment"&&comments.has(entry.remotePostId+":"+remote))return {id:null,inserted:false};
      const id=next++;if(entry.kind==="post")links.set(remote,id);else comments.add(entry.remotePostId+":"+remote);
      imported.push({...entry,parent});return {id,inserted:true};},
    pendingOutbound:async()=>[...outbound.values()].filter(r=>!r.state),
    async block(id){outbound.get(id).state="blocked";},
    async claimOutbound(id){const r=outbound.get(id);if(r.state)return false;r.state="sending";return true;},
    async completeOutbound(id,result){outbound.get(id).state="delivered";if(outbound.get(id).kind==="post")links.set(result.postKey,id);},
    async markUnconfirmed(id){outbound.get(id).state="unconfirmed";},
  };
  const post=(id,author="member",extra={})=>({post_key:id,author:{user_key:author,name:"Test member"},content:"hello",created_at:2000,...extra});
  const comment=(postId,id,author="member")=>({...post(postId,author),comment_key:id,content:"reply"});
  const api={
    readPosts:async()=>({items:[post("a"),post("echo","relay"),post("photo","member",{photos:[{}]}),post("old","member",{created_at:500}),...(sent.some(s=>s[0]==="post")?[post("remote-native","relay")]:[])],complete:true}),
    readComments:async id=>({items:id==="a"?[comment(id,"c"),comment(id,"relay-c","relay")]:[comment(id,"native-c")],complete:true}),
    checkWritePermissions:async()=>{},
    writePost:async body=>{sent.push(["post",body]);return {postKey:"remote-native"};},
    writeComment:async (parent,body)=>{sent.push(["comment",parent,body]);return {postKey:parent,commentKey:null};},
  };
  return {store,api,outbound,imported,sent,links};
}
test("two-way posts and comments use existing mapped conversation; second pass is idempotent",async()=>{
  const f=fixture(),opts={...f,enabled:true,since:1000,relayUserKey:"relay"};
  f.outbound.set(1,{id:1,kind:"post",source:"campfire",name:"Leader",body:"native post"});
  f.outbound.set(2,{id:2,kind:"comment",source:"campfire",name:"Parent",body:"native reply",parentId:1});
  f.outbound.set(3,{id:3,kind:"comment",source:"campfire",name:"Parent",body:"reply",parentId:999});
  const report=await syncBandPosts(opts);
  assert.equal(report.imported,2);assert.equal(report.delivered,2);
  assert.equal(f.imported[1].parent,f.links.get("a"));
  assert.deepEqual(f.sent,[["post","Leader via CAMPfire\n\nnative post"],["comment","remote-native","Parent via CAMPfire\n\nnative reply"]]);
  assert.equal(f.outbound.get(3).state,undefined);
  const second=await syncBandPosts(opts);
  assert.equal(second.imported,1);assert.equal(second.delivered,0);
  assert.equal(f.imported[2].parent,1);
  assert.equal((await syncBandPosts(opts)).imported,0);
  assert.equal(f.sent.length,2);
});
test("disabled bridge does nothing, and ambiguous sends require manual review",async()=>{
  const f=fixture(),opts={...f,since:1000,relayUserKey:"relay"};
  f.outbound.set(1,{id:1,kind:"post",source:"campfire",name:"Leader",body:"native"});
  assert.equal((await syncBandPosts(opts)).imported,0);
  let attempts=0;f.api.writePost=async()=>{attempts++;throw Error("timeout");};
  assert.equal((await syncBandPosts({...opts,enabled:true})).unconfirmed,1);
  await syncBandPosts({...opts,enabled:true});
  assert.equal(attempts,1);
  assert.equal(f.outbound.get(1).state,"unconfirmed");
});

test("read-only connection probe checks relay identity and exact group permissions", async () => {
  const paths=[];
  const api=createBandApi({accessToken:"fixture",bandKey:"group",approved:true,fetcher:async(url,opts)=>{
    paths.push(url.pathname);
    assert.equal(opts.method,"GET");
    assert.equal(url.searchParams.get("band_key"),"group");
    return Response.json({result_code:1,result_data:url.pathname==="/v2/profile"
      ?{user_key:"relay"}:{permission:["posting","commenting","contents_deletion"]}});
  }});
  assert.deepEqual(await api.checkConnection("relay"),{posting:true,commenting:true,deletion:true});
  assert.deepEqual(paths,["/v2/profile","/v2/band/permissions"]);
  await assert.rejects(api.checkConnection("wrong"),e=>e.code==="relay_identity");
});
test("delete API checks permissions before making a write and never silently retries", async () => {
  let allowed=false, writes=0;
  const api=createBandApi({accessToken:"fixture",bandKey:"group",approved:true,fetcher:async(url,opts)=>{
    if(opts.method==="GET")return Response.json({result_code:1,result_data:{permission:allowed?["contents_deletion"]:[]}});
    writes++;
    assert.equal(opts.body.get("post_key"),"p");
    if(url.pathname.endsWith("/comment/remove"))assert.equal(opts.body.get("comment_key"),"c");
    return Response.json({result_code:1,result_data:{message:"success"}});
  }});
  await assert.rejects(api.removePost("p"),e=>e.code==="delete_permission");
  assert.equal(writes,0);allowed=true;
  assert.equal(await api.removePost("p"),true);
  assert.equal(await api.removeComment("p","c"),true);
  assert.equal(writes,2);
});
