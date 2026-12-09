// Server-side only. Do not log request URLs, bodies, tokens or raw API responses.
// BAND access tokens must come from a secret store, never from the browser.
const ORIGIN = "https://openapi.band.us";
const routes = Object.freeze({
  posts: ["GET", "/v2/band/posts"],
  comments: ["GET", "/v2/band/post/comments"],
  post: ["POST", "/v2.2/band/post/create"],
  comment: ["POST", "/v2/band/post/comment/create"],
  permissions: ["GET", "/v2/band/permissions"],
  profile: ["GET", "/v2/profile"],
  removePost: ["POST", "/v2/band/post/remove"],
  removeComment: ["POST", "/v2/band/post/comment/remove"],
});
export class BandApiError extends Error {
  constructor(code, uncertain = false) {
    super("BAND request failed");
    this.code = code;
    this.uncertain = uncertain;
  }
}
export function createBandApi({ accessToken, bandKey, approved = false, fetcher = fetch, maxPages = 5 }) {
  if (!approved || !accessToken || !bandKey) throw new Error("BAND bridge not configured for approved use");
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 20) throw new Error("Invalid page limit");
  async function request(operation, parameters = {}) {
    const [method, path] = routes[operation];
    const url = new URL(path, ORIGIN);
    const data = new URLSearchParams({ ...parameters, band_key: bandKey, access_token: accessToken });
    if (method === "GET") url.search = data.toString();
    let response, result;
    try {
      response = await fetcher(url, {
        method, redirect: "error", signal: AbortSignal.timeout(12000),
        ...(method === "POST" ? { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: data } : {}),
      });
      result = await response.json();
    } catch {
      throw new BandApiError("transport", method === "POST");
    }
    if (!response.ok || result?.result_code !== 1 || !result?.result_data) {
      // A non-success response cannot safely prove whether a write occurred.
      throw new BandApiError(Number.isInteger(result?.result_code) ? result.result_code : "http", method === "POST");
    }
    return result.result_data;
  }
  async function list(operation, parameters) {
    const items = [], seen = new Set();
    let after;
    for (let page = 0; page < maxPages; page++) {
      const result = await request(operation, { ...parameters, ...(after ? { after } : {}) });
      if (!Array.isArray(result.items)) throw new BandApiError("invalid_page");
      items.push(...result.items);
      const next = result.paging?.next_params;
      if (!next) return { items, complete: true };
      // Never follow a supplied URL or accept replacement credentials/group IDs.
      if (typeof next.after !== "string" || !next.after || seen.has(next.after)) {
        throw new BandApiError("invalid_cursor");
      }
      after = next.after; seen.add(after);
    }
    return { items, complete: false };
  }
  async function getPermissions() {
    const result = await request("permissions", { permissions: "posting,commenting,contents_deletion" });
    const allowed = result.permissions ?? result.permission;
    if (!Array.isArray(allowed)) throw new BandApiError("invalid_permissions");
    return { posting: allowed.includes("posting"), commenting: allowed.includes("commenting"), deletion: allowed.includes("contents_deletion") };
  }
  async function checkWritePermissions() {
    const allowed = await getPermissions();
    if (!allowed.posting || !allowed.commenting) throw new BandApiError("write_permission");
  }
  async function checkConnection(expectedRelayKey) {
    if (typeof expectedRelayKey !== "string" || !expectedRelayKey) throw new BandApiError("relay_not_configured");
    const profile = await request("profile");
    if (profile.user_key !== expectedRelayKey) throw new BandApiError("relay_identity");
    return getPermissions();
  }
  async function remove(operation, parameters) {
    const allowed = await getPermissions();
    if (!allowed.deletion) throw new BandApiError("delete_permission");
    const result = await request(operation, parameters);
    if (result.message !== "success") throw new BandApiError("unconfirmed_delete", true);
    return true;
  }
  return {
    checkWritePermissions, checkConnection,
    // Only the service-side moderation queue may call these methods. BAND
    // permits comment deletion only for comments created with this client ID.
    removePost: postKey => remove("removePost", {post_key: postKey}),
    removeComment: (postKey, commentKey) => remove("removeComment", {post_key: postKey, comment_key: commentKey}),
    readPosts: () => list("posts", { locale: "en_US" }),
    readComments: postKey => list("comments", { post_key: postKey, sort: "-created_at" }),
    async writePost(content, doPush = true) {
      const data = await request("post", { content, do_push: String(doPush) });
      if (typeof data.post_key !== "string" || !data.post_key || data.band_key !== bandKey) {
        throw new BandApiError("missing_post_key", true);
      }
      return { postKey: data.post_key };
    },
    async writeComment(postKey, body) {
      const data = await request("comment", { post_key: postKey, body });
      if (data.message !== "success") throw new BandApiError("unconfirmed_comment", true);
      // The public create-comment response has no comment_key.
      return { postKey, commentKey: null };
    },
  };
}
