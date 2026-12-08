#!/usr/bin/env python3
"""Read-only inventory of versioned frontend assets. Never deletes files."""
import argparse
import collections
import json
import pathlib
import re
import subprocess

VERSION = re.compile(r"^([a-zA-Z0-9_-]+)-v([0-9]+)\.(js|css)$")
REFERENCE = re.compile(r"(?<![a-zA-Z0-9_.-])([a-zA-Z0-9_-]+-v[0-9]+\.(?:js|css))(?![a-zA-Z0-9_.-])")
DYNAMIC = re.compile(r"([a-zA-Z0-9_-]+)-v(?:\$\{|['\"`]\s*\+|%[sd]|\{)")
def git(*args):
    return subprocess.check_output(["git", *args])

def inventory(ref):
    result = {}
    for row in git("ls-tree", "-r", "-z", "-l", ref).split(b"\0"):
        if not row:
            continue
        meta, path = row.split(b"\t", 1)
        mode, kind, sha, size = meta.split()
        if kind == b"blob" and mode in (b"100644", b"100755"):
            result[path.decode()] = (sha.decode(), int(size))
    return result

def versioned(tree):
    return {p[5:]: entry for p, entry in tree.items()
            if p.startswith("docs/") and "/" not in p[5:] and VERSION.fullmatch(p[5:])}

class Blobs:
    def __enter__(self):
        self.proc = subprocess.Popen(["git", "cat-file", "--batch"],
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.cache = {}
        return self
    def __exit__(self, *exc):
        self.proc.stdin.close()
        self.proc.stdout.close()
        self.proc.wait()
    def read(self, sha):
        if sha not in self.cache:
            self.proc.stdin.write((sha + "\n").encode())
            self.proc.stdin.flush()
            head = self.proc.stdout.readline().split()
            if len(head) != 3 or head[1] != b"blob":
                raise RuntimeError("Cannot read tracked blob " + sha)
            data = self.proc.stdout.read(int(head[2]))
            if self.proc.stdout.read(1) != b"\n":
                raise RuntimeError("Malformed Git object stream")
            self.cache[sha] = None if b"\0" in data else data.decode("utf-8", errors="replace")
        return self.cache[sha]

def audit(base, pr_refs, output):
    trees = {}
    def get(ref):
        if ref not in trees:
            trees[ref] = inventory(ref)
        return trees[ref]

    main = get(base)
    candidates = versioned(main)
    reasons = collections.defaultdict(set)
    signals = set()
    scanned_refs = []
    def protect(name, reason):
        if name in candidates:
            reasons[name].add(reason)

    with Blobs() as blobs:
        def scan(ref, roots, seeds=(), label=None):
            tree = get(ref)
            versions = versioned(tree)
            queue = collections.deque(roots)
            seen = set()
            reason = label or ref
            for name in seeds:
                protect(name, reason)
                if name in versions:
                    queue.append("docs/" + name)
            while queue:
                p = queue.popleft()
                if p in seen or p not in tree:
                    continue
                seen.add(p)
                if p.startswith("docs/"):
                    protect(p[5:], reason)
                content = blobs.read(tree[p][0])
                if content is None:
                    continue
                for name in set(REFERENCE.findall(content)):
                    protect(name, reason)
                    if name in versions:
                        queue.append("docs/" + name)
                # Computed version names in potentially executable frontend code
                # retain the entire identifiable family for manual review.
                if p.startswith("docs/") and p.endswith((".html", ".js", ".css")):
                    for match in DYNAMIC.finditer(content):
                        family = match.group(1)
                        signals.add((reason, p, family))
                        for name in candidates:
                            if VERSION.fullmatch(name).group(1) == family:
                                protect(name, "computed-name family: " + family)
                        for name in versions:
                            if VERSION.fullmatch(name).group(1) == family:
                                queue.append("docs/" + name)
            scanned_refs.append({"ref": ref, "reason": reason, "files_scanned": len(seen)})

        # Keep all names literally referenced by tracked non-versioned files,
        # including tests, workflow configs, documentation, and non-versioned assets.
        for ref, label in [(base, "current main"), *[(r, "open PR " + r) for r in pr_refs]]:
            tree = get(ref)
            versions = versioned(tree)
            scan(ref, [p for p in tree if not (p.startswith("docs/") and p[5:] in versions)],
                 label=label)

        # Keep the three highest existing version numbers per family and extension.
        families = collections.defaultdict(list)
        for name in candidates:
            family, num, ext = VERSION.fullmatch(name).groups()
            families[(family, ext)].append((int(num), name))
        recent = [name for rows in families.values() for _, name in sorted(rows, reverse=True)[:3]]
        scan(base, [], recent, "three recent versions per family")

        # Keep the live dependencies of the last five first-parent index revisions.
        history = git("log", "--first-parent", "-n", "5", "--format=%H", base,
                      "--", "docs/index.html").decode().splitlines()
        for ref in history:
            scan(ref, ["docs/index.html"], label="recent index snapshot " + ref[:12])

    remaining = [{"path": "docs/" + name, "bytes": entry[1]}
                 for name, entry in sorted(candidates.items()) if not reasons[name]]
    report = {
        "base": git("rev-parse", base).decode().strip(),
        "scanned_refs": scanned_refs,
        "total_versioned": len(candidates),
        "protected": len(candidates) - len(remaining),
        "candidate_count": len(remaining),
        "candidate_bytes": sum(row["bytes"] for row in remaining),
        "computed_name_signals": [{"ref": r, "path": p, "family": f}
                                  for r, p, f in sorted(signals)],
        "candidates": remaining,
        "protected_reasons": {"docs/" + n: sorted(v) for n, v in sorted(reasons.items()) if v},
        "limitations": [
            "Candidate list is not a deletion approval. Literal scanning cannot prove absence of all computed or externally referenced URLs.",
            "Historical documentation and test fixtures are deliberately treated as references.",
            "Open PRs are checked at the fetched snapshot; recheck the list and refs immediately before deletion.",
            "Retain recent versions, review dynamic loading and cached clients, and validate representative desktop/mobile sessions before merging deletion batches."
        ],
    }
    pathlib.Path(output).write_text(json.dumps(report, indent=2) + "\n")
    print("VERSIONED_ASSET_AUDIT " + json.dumps({k: report[k] for k in (
        "total_versioned", "protected", "candidate_count", "candidate_bytes", "scanned_refs"
    )}))
    print("Computed name signals:", len(signals))
    print("Candidate sample:", json.dumps(remaining[:20]))

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True)
    parser.add_argument("--pr-ref", action="append", default=[])
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    audit(args.base, args.pr_ref, args.output)
