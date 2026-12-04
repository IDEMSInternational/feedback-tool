"""Builds the demo books the tests run on, into tests/demo/built/:

- pretext/: the book in pretext-book/, built with PreTeXt (pip install -r pretext-book/requirements.txt). Its parts
  are keyed by their ids, as in the cbc books.
- pretext-svc/: the same pages with svc-ids added, as svc's id layer adds them to the stats books. Only attributes are
  added; everything else is byte for byte the same.

Run it after changing the book or moving to a new PreTeXt: python tests/demo/build.py
"""
import hashlib, re, shutil, subprocess, sys
from html.parser import HTMLParser
from pathlib import Path

HERE = Path(__file__).resolve().parent
BOOK, BUILT = HERE / "pretext-book", HERE / "built"
OUT, SVC = BUILT / "pretext", BUILT / "pretext-svc"

# PreTeXt's own files the pages load. The pages also load Runestone's bundles (about 7 MB), which this book doesn't
# use: those are left out, with the tags that load them.
KEEP = {"_static/pretext/css/theme.css", "_static/pretext/fonts/material-symbols-outlined.css",
        "_static/pretext/fonts/material-symbols-outlined.woff2", "_static/pretext/js/jquery.min.js",
        "_static/pretext/js/dist/pretext-core.js", "_static/pretext/js/dist/pretext-read-aloud.js",
        "_static/pretext/js/dist/lti_iframe_resizer.js", "_static/pretext/js/dist/mathjax_startup.js"}
RUNESTONE = re.compile(r'<script src="_static/prefix-[^"]*"></script>|<link [^>]*href="_static/prefix-[^"]*"[^>]*>')


def build():
    shutil.rmtree(OUT, ignore_errors=True)
    subprocess.run(["pretext", "build", "web"], cwd=BOOK, check=True)
    for f in sorted(OUT.joinpath("_static").rglob("*"), reverse=True):
        rel = f.relative_to(OUT).as_posix()
        if f.is_file() and rel not in KEEP: f.unlink()
        elif f.is_dir() and not any(f.iterdir()): f.rmdir()
    for page in OUT.rglob("*.html"):
        page.write_text(RUNESTONE.sub("", page.read_text()))
    shutil.rmtree(OUT / "generated", ignore_errors=True)


# ---------- svc-ids ----------
# As on the live stats books: a part PreTeXt gives a permalink to gets data-svc-id beside its id, apart from a few
# kinds svc doesn't track (solutions, the front matter and so on); so do introductions and conclusions, and a
# heading's <span class="title">. Authors get data-svc-in, the book's svc-id, as in a book that doesn't track them.
UNTRACKED = {"frontmatter", "backmatter", "preface", "part", "exercises", "hint", "answer", "solution", "listing",
             "assemblage"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
svc_id = lambda s: hashlib.sha1(f"demo:{s}".encode()).hexdigest()[:12]


class Tags(HTMLParser):
    """Each start tag, with its classes, id, parent, and where it ends in the text."""
    def __init__(self, text):
        super().__init__(convert_charrefs=True)
        self.lines = [0] + [m.end() for m in re.finditer("\n", text)]
        self.tags, self.stack, self.permalinked = [], [], set()
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        line, col = self.getpos()
        start = self.lines[line - 1] + col
        t = {"tag": tag, "classes": (a.get("class") or "").split(), "id": a.get("id"),
             "parent": self.stack[-1] if self.stack else None, "end": start + len(self.get_starttag_text()) - 1}
        self.tags.append(t)
        parent = self.tags[t["parent"]] if t["parent"] is not None else None
        if tag == "a" and parent and "autopermalink" in parent["classes"] and (a.get("href") or "").startswith("#"):
            self.permalinked.add(a["href"][1:])
        if tag not in VOID: self.stack.append(len(self.tags) - 1)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.tags[self.stack[i]]["tag"] == tag:
                del self.stack[i:]
                break

    def ancestors(self, t):
        while t["parent"] is not None:
            t = self.tags[t["parent"]]
            yield t


def mark(text):
    tags, inserts = Tags(text), []
    tracked = lambda t: t["id"] and (t["id"] in tags.permalinked or {"introduction", "conclusion"} & set(t["classes"])) \
        and not UNTRACKED & set(t["classes"])
    for t in tags.tags:
        if tracked(t):
            inserts.append((t["end"], f' data-svc-id="{svc_id(t["id"])}"'))
        elif t["tag"] == "span" and "title" in t["classes"]:
            # The title of a part that has an svc-id; and the book's, on the front matter.
            up = list(tags.ancestors(t))
            heading = next((x for x in up if x["tag"] in ("h1", "h2", "h3", "h4", "h5", "h6")), None)
            owner = heading and next((x for x in up if x["id"]), None)
            if owner and owner["id"] == "frontmatter":
                inserts.append((t["end"], f' data-svc-id="{svc_id("demo-book:title")}"'))
            elif owner and tracked(owner):
                inserts.append((t["end"], f' data-svc-id="{svc_id(owner["id"] + ":title")}"'))
        elif t["tag"] == "div" and "author" in t["classes"]:
            inserts.append((t["end"], f' data-svc-in="{svc_id("demo-book")}" data-svc-in-tag="book"'))
    for at, attr in sorted(inserts, reverse=True):
        text = text[:at] + attr + text[at:]
    return text


def add_svc_ids():
    shutil.rmtree(SVC, ignore_errors=True)
    shutil.copytree(OUT, SVC)
    for page in SVC.rglob("*.html"):
        page.write_text(mark(page.read_text()))


if __name__ == "__main__":
    if "--svc-only" not in sys.argv: build()
    add_svc_ids()
    print(f"Built {OUT.relative_to(HERE)} and {SVC.relative_to(HERE)}")
