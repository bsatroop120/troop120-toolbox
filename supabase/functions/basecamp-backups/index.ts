const origin = "https://bsatroop120.github.io";
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version, x-region, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
  "Vary": "Origin",
};
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), {headers, status});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const workflow = "https://api.github.com/repos/bsatroop120/basecamp-backups/actions/workflows/manual-backup.yml";
const safeFetch = (url: string, init: RequestInit) =>
  fetch(url, {...init, redirect: "error", signal: AbortSignal.timeout(10000)});

type Run = {id: number; status: string; conclusion: string | null; created_at: string};

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin");
  if (requestOrigin && requestOrigin !== origin) return reply({error:"Forbidden"},403);
  if (req.method === "OPTIONS") return new Response(null,{headers,status:204});
  if (req.method !== "POST") return reply({error:"Method not allowed"},405);
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer \S+$/.test(auth)) return reply({error:"Sign-in required"},401);
  let body;
  try { body = await req.json(); } catch { return reply({error:"Invalid request"},400); }
  if (!body || typeof body.unit_id !== "string" || !uuid.test(body.unit_id) ||
      (body.action !== "list" && body.action !== "start")) return reply({error:"Invalid request"},400);

  try {
    const api = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!api || !anonKey || !serviceKey) return reply({error:"Backup controls unavailable"},503);

    const user = await safeFetch(api + "/auth/v1/user",{headers:{apikey:anonKey,Authorization:auth}});
    if (!user.ok) return reply({error:"Sign-in required"},401);
    const actor = await user.json();
    if (typeof actor.id !== "string" || !uuid.test(actor.id) || !actor.email_confirmed_at) {
      return reply({error:"Verified sign-in required"},401);
    }

    const unit = "eq." + body.unit_id;
    const profile = "eq." + actor.id;
    async function first(table: string, filters: Record<string,string>) {
      const query = new URLSearchParams({...filters,limit:"1"});
      const res = await safeFetch(api + "/rest/v1/" + table + "?" + query,{
        headers:{apikey:serviceKey!,Authorization:"Bearer " + serviceKey},
      });
      if (!res.ok) throw new Error("Authorization lookup failed");
      return (await res.json())[0];
    }
    const [troop, account, role] = await Promise.all([
      first("units",{id:unit,slug:"eq.troop-120",select:"id"}),
      first("member_accounts",{unit_id:unit,profile_id:profile,select:"member_id"}),
      first("user_roles",{unit_id:unit,profile_id:profile,role_code:"eq.admin",select:"role_code"}),
    ]);
    if (!troop || !role || !account || typeof account.member_id !== "string" || !uuid.test(account.member_id)) {
      return reply({error:"Active Troop 120 administrator required"},403);
    }
    const member = await first("members",{
      id:"eq." + account.member_id,unit_id:unit,active:"eq.true",member_type:"eq.adult",select:"id",
    });
    if (!member) return reply({error:"Active Troop 120 administrator required"},403);

    const token = Deno.env.get("BASECAMP_BACKUPS_GITHUB_TOKEN");
    if (!token) return reply({error:"Backup controls unavailable"},503);
    const githubHeaders = {
      Accept:"application/vnd.github+json",
      Authorization:"Bearer " + token,
      "Content-Type":"application/json",
      "X-GitHub-Api-Version":"2026-03-10",
    };
    const result = await safeFetch(workflow + "/runs?branch=main&event=workflow_dispatch&per_page=10",{
      headers:githubHeaders,
    });
    if (!result.ok) return reply({error:"Backup history unavailable"},502);
    const history = await result.json();
    if (!Array.isArray(history.workflow_runs)) return reply({error:"Backup history unavailable"},502);
    const runs: Run[] = history.workflow_runs.slice(0,10).flatMap((run: Run) =>
      Number.isSafeInteger(run.id) && typeof run.status === "string" && typeof run.created_at === "string"
        ? [{id:run.id,status:run.status,conclusion:typeof run.conclusion === "string" ? run.conclusion : null,created_at:run.created_at}]
        : []);
    if (body.action === "list") return reply({runs});
    if (runs.some(run => run.status !== "completed")) return reply({started:false,runs});

    const dispatch = await safeFetch(workflow + "/dispatches",{
      method:"POST",headers:githubHeaders,body:JSON.stringify({ref:"main"}),
    });
    if (!dispatch.ok) return reply({error:"Backup request could not be confirmed"},502);
    if (dispatch.status === 200) {
      const started = await dispatch.json();
      if (Number.isSafeInteger(started.workflow_run_id)) {
        runs.unshift({id:started.workflow_run_id,status:"queued",conclusion:null,created_at:new Date().toISOString()});
      }
    }
    return reply({started:true,runs:runs.slice(0,10)},202);
  } catch {
    return reply({error:"Backup controls temporarily unavailable"},503);
  }
});
