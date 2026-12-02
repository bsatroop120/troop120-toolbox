#!/usr/bin/env python3
"""Build public numbering/choice metadata only; do not redistribute official requirement text.
Structure source: Open Scout API, CC BY-NC-SA 4.0.
Source commit is pinned by the calling workflow. Only read JSON; never execute upstream code.
"""
import argparse
import json
import pathlib
import re

UPSTREAM = "8f8585295848c49fad691f8ac42115ac6068623a"
ALL = "https://www.scouting.org/skills/merit-badges/all/"
SAFE_URL = re.compile(r"https://www[.]scouting[.]org/(?:merit-badges/[a-z0-9-]+/?|skills/merit-badges/all/)$")
SLUG = re.compile(r"[a-z0-9][a-z0-9-]{0,99}$")
EDITION = re.compile(r"[a-z0-9][a-z0-9-]{0,139}$")

def hint(node):
    children = node.get("children") or []
    choose = node.get("choose")
    if isinstance(choose, int) and not isinstance(choose, bool) and 0 < choose <= len(children):
        return f"Choose {choose} of the listed options; confirm the official instructions."
    text = str(node.get("text") or "").lower()
    # Original high-level cues, not excerpts or replacements for official wording.
    cues = []
    for pattern, cue in [
        (r"\b(safety|hazard|injur|emergency|precaution|first aid)", "Safety and preparation"),
        (r"\b(career|occupation|profession|job|education)", "Career exploration"),
        (r"\b(budget|cost|price|expense|purchase)", "Cost and budgeting"),
        (r"\b(conservation|environment|ecosystem|habitat|wildlife)", "Environmental considerations"),
        (r"\b(history|historic|historical|origin)", "Historical background"),
        (r"\b(equipment|tools|materials|supplies)", "Equipment and materials"),
        (r"\b(demonstrate|perform|show how|practice)", "Practical demonstration"),
        (r"\b(explain|describe|discuss|tell|define|identify|compare)", "Study and discussion"),
        (r"\b(plan|design|prepare|organize)", "Planning and preparation"),
        (r"\b(record|log|document|report|journal)", "Documentation"),
        (r"\b(visit|interview|attend|observe)", "Field activity"),
        (r"\b(build|make|create|construct|produce)", "Hands-on project"),
        (r"\b(research|investigate|find out|learn)", "Research"),
    ]:
        if re.search(pattern, text) and cue not in cues:
            cues.append(cue)
    if children and not cues:
        return "Review the group instructions and its subrequirements."
    return "; ".join(cues[:2]) + ". See official wording." if cues else "Review the official wording and record your notes."

def flatten(nodes, parent=(), out=None):
    if out is None:
        out = []
    if len(parent) > 15:
        raise ValueError("Requirement nesting exceeds storage bounds")
    for i, node in enumerate(nodes, 1):
        path = (*parent, i)
        number = str(node.get("number") or "").strip()
        if not number:
            number = ".".join(map(str, path))
        if len(number) > 100:
            raise ValueError("Requirement label exceeds storage bounds")
        out.append({"id": ".".join(map(str, path)), "number": number, "depth": len(parent), "hint": hint(node)})
        flatten(node.get("children") or [], path, out)
    return out

def build(root):
    sets = {}
    for path in sorted((root / "data/requirement-sets").glob("*.json")):
        d = json.loads(path.read_text(encoding="utf-8"))
        sub = d.get("subject", "")
        if sub.startswith("merit-badge:") and d.get("effective_to") is None:
            if sub in sets:
                raise ValueError("Duplicate current requirement set: " + sub)
            sets[sub] = d
    badges = []
    for path in sorted((root / "data/merit-badges").glob("*.json")):
        d = json.loads(path.read_text(encoding="utf-8"))
        current = [v for v in d.get("versions", []) if v.get("valid_to") is None]
        if not current:
            continue
        if len(current) != 1:
            raise ValueError("Ambiguous current badge: " + path.name)
        v, bid = current[0], d["id"]
        if bid == "citizenship-in-society":
            continue  # Discontinued for new starts effective 2026-02-27.
        rs = sets.get("merit-badge:" + bid)
        if rs is None:
            raise ValueError("Missing current requirement tree: " + bid)
        reqs = flatten(rs["requirements"])
        if not 1 <= len(reqs) <= 400:
            raise ValueError("Invalid requirement count: " + bid)
        if not SLUG.fullmatch(bid) or not EDITION.fullmatch(rs["id"]):
            raise ValueError("Invalid source ID: " + bid)
        title = v["name"]
        effective = str(rs["effective_from"])
        if not 1 <= len(title) <= 160 or len(effective) > 20:
            raise ValueError("Invalid title or edition: " + bid)
        url = v.get("url") or rs.get("source_document", {}).get("url") or ALL
        if not SAFE_URL.fullmatch(url):
            url = ALL
        badges.append({"id": bid, "title": title, "edition": rs["id"], "effective_from": effective, "source_url": url, "requirements": reqs})
    badges.sort(key=lambda b: b["title"].casefold())
    if len(badges) != 140 or len({b["id"] for b in badges}) != len(badges):
        raise ValueError(f"Pinned source expected 140 current badges, got {len(badges)}")
    return {"schema": 1, "source": "https://github.com/sethmay/open-scout-api", "source_commit": UPSTREAM, "license": "CC BY-NC-SA 4.0 (numbering and structure; official wording not included)", "badges": badges}

def build_history(root, current):
    """Retain each available historical edition for existing partials only."""
    latest = {b["edition"] for b in current["badges"]}
    subjects = {}
    for path in sorted((root / "data/merit-badges").glob("*.json")):
        d = json.loads(path.read_text(encoding="utf-8"))
        if not SLUG.fullmatch(str(d.get("id", ""))):
            continue
        versions = [v for v in d.get("versions", []) if v.get("name")]
        if versions:
            subjects[d["id"]] = versions[-1]
    history = []
    seen = set()
    for path in sorted((root / "data/requirement-sets").glob("*.json")):
        rs = json.loads(path.read_text(encoding="utf-8"))
        subject = str(rs.get("subject", ""))
        if not subject.startswith("merit-badge:"):
            continue
        bid, edition = subject.split(":", 1)[1], str(rs.get("id", ""))
        if edition in latest or bid not in subjects:
            continue
        if not SLUG.fullmatch(bid) or not EDITION.fullmatch(edition) or edition in seen:
            raise ValueError("Invalid or duplicate historical edition: " + path.name)
        v = subjects[bid]
        effective = str(rs.get("effective_from", ""))
        title = str(v["name"])
        if not re.match(r"^[0-9]{4}", effective) or len(effective) > 20 or not 1 <= len(title) <= 160:
            print("Skipping incomplete historical edition:", edition)
            continue
        try:
            reqs = flatten(rs.get("requirements") or [])
        except (ValueError, TypeError):
            print("Skipping malformed historical edition:", edition)
            continue
        if not 1 <= len(reqs) <= 400 or any(len(q["id"]) > 80 or len(q["hint"]) > 200 or q["depth"] > 15 for q in reqs):
            print("Skipping unsupported historical edition:", edition)
            continue
        url = v.get("url") or ALL
        if not SAFE_URL.fullmatch(url):
            url = ALL
        seen.add(edition)
        history.append({"id": bid, "title": title, "edition": edition, "effective_from": effective, "source_url": url, "requirements": reqs})
    history.sort(key=lambda b: (b["id"], b["effective_from"], b["edition"]))
    if not history or not any(b["edition"] == "first-aid-2022" for b in history):
        raise ValueError("Pinned historical requirement editions are missing")
    return {**current, "badges": history}

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("upstream", type=pathlib.Path)
    p.add_argument("output", type=pathlib.Path)
    p.add_argument("--history-output", type=pathlib.Path)
    args = p.parse_args()
    catalog = build(args.upstream)
    args.output.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Generated {len(catalog['badges'])} badges, {sum(len(b['requirements']) for b in catalog['badges'])} numbered workbook entries.")
    if args.history_output:
        history = build_history(args.upstream, catalog)
        args.history_output.write_text(json.dumps(history, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"Generated {len(history['badges'])} historical editions.")
