import { withBasecampCors } from "./basecamp_cors.ts";

const approved = ["https://bsatroop120.github.io","https://basecamp-76q.pages.dev","https://troop120b.org"];
const unapproved = ["null","http://troop120b.org","https://troop120b.org.evil.invalid","https://other.pages.dev","https://www.troop120b.org",null];
function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}
function request(origin: string | null, method = "OPTIONS") {
  return new Request("https://fictional.invalid/functions", {method, headers: origin === null ? {} : {"Origin": origin}});
}

Deno.test("preflight allows exactly the three approved hosting origins", async () => {
  const handler = withBasecampCors(() => new Response(null, {status:204, headers:{
    "Access-Control-Allow-Origin":"https://bsatroop120.github.io",
    "Access-Control-Allow-Methods":"POST, OPTIONS",
    "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
    "Vary":"Accept-Encoding",
  }}));
  for (const origin of [...approved,...unapproved]) {
    const res=await handler(request(origin));
    assert(res.status===204 && res.body===null,"Preflight status/body changed");
    assert(res.headers.get("Access-Control-Allow-Origin")===(approved.includes(origin ?? "")?origin:null),"Wrong origin");
    assert(res.headers.get("Vary")==="Accept-Encoding, Origin","Vary not preserved");
    assert(res.headers.get("Access-Control-Allow-Methods")==="POST, OPTIONS","Methods changed");
    assert(res.headers.get("Access-Control-Allow-Headers")==="authorization, x-client-info, apikey, content-type","Allowed headers changed");
  }
});

Deno.test("CORS never changes handler authorization, errors or body", async () => {
  let calls=0;
  const handler=withBasecampCors((req)=>{
    calls++;
    const authorized=req.headers.get("Authorization")==="Bearer fictional";
    return new Response(authorized?"fictional authorized":"Sign-in required",
      {status:authorized?200:401,headers:{"X-Fictional":"retained","Vary":"Origin"}});
  });
  for (const origin of [...approved,...unapproved]) {
    const res=await handler(request(origin,"POST"));
    assert(res.status===401 && await res.text()==="Sign-in required","Auth response changed");
    assert(res.headers.get("X-Fictional")==="retained","Response header lost");
    assert(res.headers.get("Vary")==="Origin","Duplicate Vary");
  }
  const authorized=await handler(new Request("https://fictional.invalid",{method:"POST",headers:{Authorization:"Bearer fictional",Origin:approved[1]}}));
  assert(authorized.status===200 && await authorized.text()==="fictional authorized","Authorized body changed");
  assert(calls===approved.length+unapproved.length+1,"Handler was bypassed");
});

Deno.test("concurrent requests cannot share CORS state", async () => {
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  const handler=withBasecampCors(async req=>{
    if(req.headers.get("Origin")===approved[0])await gate;
    return new Response("ok");
  });
  const first=handler(request(approved[0],"POST"));
  const second=await handler(request(approved[1],"POST"));
  release();
  assert(second.headers.get("Access-Control-Allow-Origin")===approved[1],"Second request leaked origin");
  assert((await first).headers.get("Access-Control-Allow-Origin")===approved[0],"First request leaked origin");
});
