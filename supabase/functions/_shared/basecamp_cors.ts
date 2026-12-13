// Request-local CORS only. Authentication, roles and handler behavior stay unchanged.
const approvedOrigins = new Set([
  "https://bsatroop120.github.io",
  "https://basecamp-76q.pages.dev",
  "https://troop120b.org",
]);
type Handler = (request: Request) => Response | Promise<Response>;

export function withBasecampCors(handler: Handler): (request: Request) => Promise<Response> {
  return async (request: Request) => {
    const response = await handler(request);
    const headers = new Headers(response.headers);
    const origin = request.headers.get("Origin");
    headers.delete("Access-Control-Allow-Origin");
    if (origin && approvedOrigins.has(origin)) {
      headers.set("Access-Control-Allow-Origin", origin);
    }
    const vary = (headers.get("Vary") || "").split(",").map(v => v.trim()).filter(Boolean);
    if (!vary.some(v => v === "*" || v.toLowerCase() === "origin")) {
      headers.set("Vary", [...vary, "Origin"].join(", "));
    }
    return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
  };
}
