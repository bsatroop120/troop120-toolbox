// Transport-independent, text-only pilot engine. The store is unit-scoped and
// must implement atomic claims, durable ID mappings and idempotent imports.
// This module is not a deployed Edge Function. No schedule calls it.
const text = value => typeof value === "string" && value.trim().length > 0 &&
  [...value].length <= 2000 && new TextEncoder().encode(value).length <= 4000;
const key = value => typeof value === "string" && value.length > 0 && value.length <= 512;
function normalize(row, kind, since) {
  const remoteId = kind === "post" ? row.post_key : row.comment_key;
  if (!key(remoteId) || !key(row.author?.user_key) || !text(row.author?.name) ||
      !text(row.content) || typeof row.created_at !== "number" ||
      !Number.isFinite(row.created_at) || row.created_at < since ||
      row.photo || row.photos?.length || row.sticker || row.is_audio_included || row.is_audio_comment) return null;
  if (!Number.isFinite(new Date(row.created_at).getTime())) return null;
  return { kind, remoteId, remotePostId: row.post_key, authorKey: row.author.user_key,
    name: row.author.name, body: row.content, createdAt: new Date(row.created_at).toISOString(),
    source: "band" };
}
// The relay account must be dedicated to CAMPfire; its echoes are never
// imported as a new post/comment. Outbound authorship is attributed in text.
function relayBody(row) {
  const name = String(row.name ?? "").replace(/[\r\n]+/g, " ").trim();
  if (!name || !text(row.body)) return null;
  const body = name + " via CAMPfire\n\n" + row.body;
  return text(body) ? body : null;
}
export async function syncBandPosts({ api, store, relayUserKey, since, enabled = false, push = true }) {
  const report = { imported: 0, delivered: 0, unconfirmed: 0, skipped: 0, incomplete: false };
  if (!enabled) return report;
  if (!key(relayUserKey) || !Number.isFinite(since)) throw Error("Invalid bridge scope");
  // The store owns lease acquisition and must not allow another active runner.
  if (!await store.acquire()) throw Error("Sync already running");
  try {
    const posts = await api.readPosts();
    report.incomplete = !posts.complete;
    for (const row of posts.items) {
      if (!key(row.post_key)) { report.skipped++; continue; }
      let localId = await store.localPostId(row.post_key);
      const incoming = normalize(row, "post", since);
      if (!localId && incoming && incoming.authorKey !== relayUserKey) {
        const saved = await store.importEntry(incoming, null);
        localId = saved.id; report.imported += saved.inserted ? 1 : 0;
      }
      if (!localId) { report.skipped++; continue; }
      const comments = await api.readComments(row.post_key);
      report.incomplete ||= !comments.complete;
      for (const comment of comments.items) {
        const entry = normalize(comment, "comment", since);
        if (!entry || entry.remotePostId !== row.post_key || entry.authorKey === relayUserKey) {
          report.skipped++; continue;
        }
        const saved = await store.importEntry(entry, localId);
        report.imported += saved.inserted ? 1 : 0;
      }
    }
    // Incomplete pulls are visible, not silently treated as a full snapshot.
    await api.checkWritePermissions();
    for (const row of await store.pendingOutbound()) {
      if (row.source !== "campfire" || !["post", "comment"].includes(row.kind)) continue;
      const body = relayBody(row);
      const parent = row.kind === "comment" ? await store.remotePostId(row.parentId) : null;
      if (!body) { await store.block(row.id, "text_limit"); report.skipped++; continue; }
      if (row.kind === "comment" && !parent) continue;
      if (!await store.claimOutbound(row.id)) continue;
      // Never retry after an ambiguous remote write. A crash after the
      // claim must leave the durable record for administrator review.
      let result;
      try {
        result = row.kind === "post" ? await api.writePost(body, push) : await api.writeComment(parent, body);
        await store.completeOutbound(row.id, result);
        report.delivered++;
      } catch {
        await store.markUnconfirmed(row.id);
        report.unconfirmed++;
      }
    }
    return report;
  } finally {
    await store.release();
  }
}
