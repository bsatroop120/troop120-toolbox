"""Read Scoutmaster Bucky version metadata and requirement fingerprints only.
Never save source wording or resources. A source change is a review candidate,
not approval or proof of an official cutoff date.
"""
import argparse
import concurrent.futures
import hashlib
import json
import re
import unicodedata
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

BASE = "https://scoutmasterbucky.com/merit-badges/"
VOID = set("area base br col embed hr img input link meta param source track wbr".split())

def norm(s):
    return "".join(c for c in unicodedata.normalize("NFKC", s).casefold() if c.isalnum())

def digest(s):
    return hashlib.sha256(norm(s).encode()).hexdigest()

def fetch(url):
    with urlopen(Request(url, headers={"User-Agent": "Basecamp catalog metadata review"}), timeout=20) as r:
        return r.read().decode("utf-8")

class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.links = set()
        self.labels = {}
        self.rows = {}
        self.h1 = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a":
            href = urljoin(BASE, a.get("href", ""))
            u = urlparse(href)
            if u.netloc == "scoutmasterbucky.com" and re.fullmatch(r"/merit-badges/[^/]+/", u.path):
                self.links.add(href.split("#")[0].split("?")[0])
        if tag not in VOID:
            self.stack.append((tag,a,[]))
    def handle_data(self, data):
        if not self.stack: return
        for tag,a,buf in self.stack:
            if tag in ("script","style"): return
        for tag,a,buf in self.stack:
            buf.append(data)
    def handle_endtag(self, tag):
        match = next((i for i in range(len(self.stack)-1,-1,-1) if self.stack[i][0]==tag),None)
        if match is None: return
        node=self.stack[match]
        del self.stack[match:]
        name,a,buf=node
        value=" ".join("".join(buf).split())
        if name=="h1" and value: self.h1.append(value)
        year=a.get("data-requirements-year")
        if year and re.fullmatch(r"In effect from .+",value):
            self.labels[year]=value
        if name!="div": return
        classes=set(a.get("class","").split())
        scope=next((x[1]["data-requirements-year"] for x in reversed(self.stack) if "data-requirements-year" in x[1]),None)
        if not scope or any(set(x[1].get("class","").split()) & {"resource-toggle","resources"} for x in self.stack): return
        if "number" in classes:
            self.rows.setdefault(scope,[]).append({"label":value})
        if "text" in classes:
            rows=self.rows.setdefault(scope,[])
            if rows and "hash" not in rows[-1]:
                rows[-1]["hash"]=digest(value)
def read_page(url):
    parser=Page();parser.feed(fetch(url))
    versions=[]
    for year,rows in sorted(parser.rows.items()):
        if year=="current": continue
        if not re.fullmatch(r"\d{4}",year): continue
        if not rows or any("hash" not in x for x in rows): continue
        versions.append({"year":int(year),"display_range":parser.labels.get(year),
                         "requirement_fingerprint":hashlib.sha256(json.dumps(rows,sort_keys=True).encode()).hexdigest(),
                         "text_fingerprint":hashlib.sha256(json.dumps([r["hash"] for r in rows]).encode()).hexdigest(), "numbered_entries":len(rows)})
    if not parser.h1 or not versions: raise ValueError("No usable versions: "+url)
    return {"title":parser.h1[0],"url":url,"versions":versions}
def scan():
    index=Page();index.feed(fetch(BASE))
    links=sorted(x for x in index.links if "/history/" not in x and not x.endswith("/history/"))
    if len(links)<100: raise ValueError("Unexpectedly incomplete source index")
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
        badges=list(executor.map(read_page,links))
    return {"schema":1,"source":BASE,"badges":sorted(badges,key=lambda b:b["title"].casefold())}
if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("output",type=Path)
    args=p.parse_args()
    result=scan()
    args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print("Checked",len(result["badges"]),"badges and",sum(len(b["versions"]) for b in result["badges"]),"version entries")
