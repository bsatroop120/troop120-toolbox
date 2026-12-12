"use strict";

const fs = require("node:fs");
const path = require("node:path");

const docs = path.resolve(__dirname, "../docs");
const index = fs.readFileSync(path.join(docs, "index.html"), "utf8");
const allowlist = new Set(
  fs.readFileSync(path.join(__dirname, "asset-hygiene-allowlist.txt"), "utf8")
    .split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("#"))
);
const files = fs.readdirSync(docs, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => path.relative(docs, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"));
const existing = new Set(files);
const references = new Set();
const invalid = new Set();

function addReference(value) {
  value = value.trim();
  if (!value || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(value)) return;
  try {
    const { pathname } = new URL(value.replace(/&amp;/gi, "&"), "https://assets.invalid/index.html");
    const name = decodeURIComponent(pathname.slice(1));
    references.add(name.endsWith("/") || !name ? name + "index.html" : name);
  } catch {
    invalid.add(value);
  }
}

function addSrcset(value) {
  while ((value = value.replace(/^[\s,]+/, ""))) {
    const url = value.match(/^\S+/)[0];
    addReference(url.replace(/,+$/, ""));
    value = value.slice(url.length);
    if (!url.endsWith(",")) value = value.replace(/^[^,]*/, "");
  }
}

function addStyleUrls(style) {
  for (const match of style.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi)) {
    addReference(match[1] ?? match[2] ?? match[3]);
  }
  for (const match of style.matchAll(/@import\s+(?:"([^"]*)"|'([^']*)')/gi)) addReference(match[1] ?? match[2]);
}

// Skip comments and treat script/style bodies as text, so tags inside them are ignored.
const tags = /<!--[\s\S]*?-->|<(script|style)\b((?:"[^"]*"|'[^']*'|[^"'<>])*)>([\s\S]*?)<\/\1\s*>|<([a-z][\w:-]*)\b((?:"[^"]*"|'[^']*'|[^"'<>])*)>/gi;
const attributes = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g;
for (const [, rawTag, rawAttributes, body, normalTag, normalAttributes] of index.matchAll(tags)) {
  const tag = (rawTag ?? normalTag)?.toLowerCase();
  if (!tag) continue;
  for (const [, attribute, quoted, singleQuoted, unquoted] of (rawAttributes ?? normalAttributes).matchAll(attributes)) {
    const name = attribute.toLowerCase();
    const value = quoted ?? singleQuoted ?? unquoted;
    if (value === undefined) continue;
    if (["src", "href", "poster", "xlink:href"].includes(name) || (tag === "object" && name === "data")) addReference(value);
    if (name === "srcset" || name === "imagesrcset") addSrcset(value);
    if (name === "style") addStyleUrls(value);
  }
  if (tag === "style" && body) addStyleUrls(body);
}

const versioned = /^(.+)-v(\d+)(\.[^./]+)$/;
const activeVersions = new Map();
for (const file of references) {
  const match = file.match(versioned);
  if (!match) continue;
  const [, family, version, extension] = match;
  const key = family + extension;
  const active = activeVersions.get(key);
  if (!active || Number(version) > active.version) activeVersions.set(key, { file, version: Number(version) });
}

let errors = 0;
let exceptions = 0;
function fail(message) {
  console.error(message);
  errors++;
}

for (const value of [...invalid].sort()) fail("Invalid local reference in docs/index.html: " + value);
for (const file of [...references].sort()) {
  if (!existing.has(file)) fail("Missing local reference in docs/index.html: docs/" + file);
}
// The old custom troop-emblem feature is retired. Check current linked assets,
// not historical migration files, unused versions, or archived release notes.
const retiredLogo = /get_toolbox_troop_logo|save_toolbox_troop_logo|troop-logo-v1\.png|welcome-troop-logo|branding-upload/i;
if (existing.has("troop-logo-v1.png")) fail("Retired troop emblem image restored.");
for (const file of new Set(["index.html", ...references])) {
  if (!existing.has(file) || !/\.(?:html|js|css)$/i.test(file)) continue;
  if (retiredLogo.test(fs.readFileSync(path.join(docs, file), "utf8"))) {
    fail("Retired troop emblem reference in active asset: docs/" + file);
  }
}

for (const file of files.sort()) {
  if (references.has(file)) continue;
  const match = file.match(versioned);
  if (!match) continue;
  const [, family, version, extension] = match;
  const active = activeVersions.get(family + extension);
  if (!active || Number(version) >= active.version) continue;
  if (allowlist.has(file)) exceptions++;
  else fail("Superseded asset: docs/" + file + " (active: docs/" + active.file + ")");
}

if (errors) {
  console.error("Asset hygiene failed: " + errors + (errors === 1 ? " error." : " errors."));
  process.exitCode = 1;
} else {
  console.log("Asset hygiene passed: " + references.size + " local references, " + activeVersions.size +
    " active versioned families, " + exceptions + " allowlisted superseded assets.");
}
