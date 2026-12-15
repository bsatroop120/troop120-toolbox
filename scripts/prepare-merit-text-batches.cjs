"use strict";
// Offline conversion of a local requirement-set JSON array the operator is authorized to use.
// No network, credentials, database calls, or permission assertions.
// Usage: node scripts/prepare-merit-text-batches.cjs /private/authorized-source.json /private/new-output-directory
// Output contains licensed/private text: never commit or place under a public site.
const fs = require("node:fs");
const path = require("node:path");
function prepareMeritText(catalogs, sourceSets) {
  if (!Array.isArray(catalogs) || !catalogs.length || !Array.isArray(sourceSets)) throw Error("Expected catalogs and an array of local requirement sets");
  const expected = new Map();
  for (const catalog of catalogs) {
    if (catalog.schema !== 1 || !Array.isArray(catalog.badges)) throw Error("Unsupported Base C.A.M.P. catalog");
    for (const b of catalog.badges) {
      if (typeof b.edition !== "string" || expected.has(b.edition) || !Array.isArray(b.requirements)) throw Error("Invalid or duplicate catalog edition");
      expected.set(b.edition, b);
    }
  }
  const seen = new Set(), ready = [], rejected = [];
  for (const set of sourceSets) {
    const edition = set?.id;
    if (typeof edition !== "string" || !/^[a-z0-9][a-z0-9-]{0,139}$/.test(edition)) throw Error("Invalid source edition ID");
    if (seen.has(edition)) throw Error("Duplicate source edition: " + edition);
    seen.add(edition);
    try {
      const badge = expected.get(edition);
      if (!badge || set.subject !== "merit-badge:" + badge.id || set.effective_from !== badge.effective_from) throw Error("Edition, badge, or effective date mismatch");
      const rows = [];
      function walk(nodes, parent = []) {
        if (!Array.isArray(nodes) || parent.length > 15) throw Error("Invalid requirement tree");
        for (const [index, node] of nodes.entries()) {
          const path = [...parent, index + 1];
          const id = path.join(".");
          const number = String(node.number || "").trim() || id;
          if (typeof node.text !== "string" || !node.text.trim() || node.text.trim().length > 12000 || number.length > 100 || rows.length >= 400) throw Error("Missing or unsupported text at requirement " + id);
          rows.push({ id, number, description: node.text });
          walk(node.children ?? [], path);
        }
      }
      walk(set.requirements);
      const byId = new Map(rows.map(r => [r.id, r]));
      const ids = new Set(badge.requirements.map(r => r.id));
      if (ids.size !== badge.requirements.length || rows.length !== badge.requirements.length || !rows.length) throw Error("Requirement count or ID mismatch");
      const ordered = badge.requirements.map(r => {
        const row = byId.get(r.id);
        if (!row || row.number !== r.number) throw Error("Requirement number mismatch at " + r.id);
        return row;
      });
      let bytes=0;
      for(const c of JSON.stringify(ordered)){
        const code=c.codePointAt(0);
        bytes+=code<128?1:code<2048?2:code<65536?3:4;
      }
      if (bytes > 2000000) throw Error("Edition exceeds publication size limit");
      ready.push({ edition, rows: ordered });
    } catch (err) {
      rejected.push({ edition, reason: err.message });
    }
  }
  return { ready, rejected, missing: [...expected.keys()].filter(e => !seen.has(e)) };
}

if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || process.argv.length !== 4) throw Error("Usage: node scripts/prepare-merit-text-batches.cjs SOURCE_JSON NEW_PRIVATE_DIRECTORY");
  const root = fs.realpathSync(path.resolve(__dirname, ".."));
  const destination = path.join(fs.realpathSync(path.dirname(path.resolve(output))), path.basename(path.resolve(output)));
  const relative = path.relative(root, destination);
  if (!relative || (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative))) throw Error("Output must be outside the repository");
  const read = p => JSON.parse(fs.readFileSync(p, "utf8"));
  const catalogs = ["merit-badge-catalog-v1.json", "merit-badge-history-v1.json"].map(p => read(path.join(root, "docs", p)));
  if (catalogs[0].source_commit !== catalogs[1].source_commit) throw Error("Catalogs use different source revisions");
  const {ready, rejected, missing} = prepareMeritText(catalogs, read(input));
  fs.mkdirSync(destination, {mode: 0o700});
  for (const {edition, rows} of ready) fs.writeFileSync(path.join(destination, edition + ".json"), JSON.stringify(rows, null, 2) + "\n", {flag:"wx", mode:0o600});
  fs.writeFileSync(path.join(destination, "report.json"), JSON.stringify({ready:ready.map(e=>e.edition),rejected,missing},null,2)+"\n", {flag:"wx",mode:0o600});
  console.log(ready.length+" ready; "+rejected.length+" rejected; "+missing.length+" not supplied. No data published.");
  if (rejected.length) process.exitCode = 2;
}
module.exports = {prepareMeritText};
