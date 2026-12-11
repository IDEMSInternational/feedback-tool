// What every browser test shares: a fake GitHub and anonymous relay, and helpers for using the tool as a reader does.
// Nothing leaves the machine: any other request outside the local server is refused.
const { test: base, expect } = require("@playwright/test");
const zlib = require("zlib");

const RELAY = "https://script.google.com/macros/s/demo/exec";

// The feedback-v1 block in an issue or comment, decoded.
const decode = text => {
  const m = String(text || "").match(/```feedback-v1\s*\n([\s\S]*?)\n```/);
  return m ? JSON.parse(zlib.inflateRawSync(Buffer.from(m[1].trim(), "base64url")).toString("utf8")) : null;
};
const block = data => "```feedback-v1\n" + zlib.deflateRawSync(Buffer.from(JSON.stringify(data))).toString("base64url") + "\n```";

// Repositories of issues, as GitHub's API and the relay see them. Each repository numbers its issues from 100, so
// reading the wrong one shows up as the wrong comments.
class FakeForge {
  constructor() {
    this.repos = {}; this.keys = {}; this.log = [];
    this.users = new Set(["tester", "someone", "reader2"]);
    this.relayFails = false; this.githubDown = false;
  }
  repo(name) {
    const found = Object.keys(this.repos).find(r => r.toLowerCase() === String(name).toLowerCase());
    return this.repos[found || name] || (this.repos[name] = { name, next: 100, issues: {} });
  }
  addIssue(repo, { title, body, user = "someone", state = "open", comments = [] }) {
    const R = this.repo(repo), n = R.next++, now = new Date(Date.now() + n).toISOString();
    R.issues[n] = { number: n, title, body, state, user: { login: user }, comments, html_url: `https://github.com/${R.name}/issues/${n}`,
      repository_url: `https://api.github.com/repos/${R.name}`, created_at: now, updated_at: now };
    return n;
  }
  issue(repo, n) { return this.repo(repo).issues[n]; }
  allIssues() { return Object.values(this.repos).flatMap(R => Object.values(R.issues)); }
  // What a Forgejo site's build writes to open.json: the open feedback in these repositories, on the forge at `web`.
  openJSON(web, repos) {
    const repoOf = i => i.repository_url.split("/repos/")[1], names = repos.map(r => r.toLowerCase());
    const issues = this.allIssues().filter(i => i.state === "open" && i.title.startsWith("[feedback]") && names.includes(repoOf(i).toLowerCase()))
      .map(i => ({ ...(repos.length > 1 ? { repo: repoOf(i) } : {}), number: i.number, title: i.title, body: i.body, user: i.user.login,
        url: `${web}/${repoOf(i)}/issues/${i.number}`, created: i.created_at, updated: i.updated_at,
        comments: i.comments.map(c => ({ user: c.user.login, body: c.body })) }));
    return { generated: new Date().toISOString(), repository: repos[0], issues, pulls: [] };
  }
  relayPosts() { return this.log.filter(l => l.host === "script.google.com"); }

  async install(context) {
    const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
    await context.route(url => url.hostname !== "127.0.0.1", async route => {
      const req = route.request(), u = new URL(req.url());
      this.log.push({ method: req.method(), host: u.host, path: u.pathname, query: decodeURIComponent(u.search), body: req.postData() });
      if (u.href.startsWith(RELAY)) {
        if (this.relayFails) return json(route, 200, { error: "simulated failure" });
        const r = JSON.parse(req.postData() || "{}"), R = this.repo(r.repository);
        if (r.follows) {
          if (this.keys[`${R.name}#${r.follows}`] !== r.key) return json(route, 200, { error: "this private link is not valid" });
          R.issues[r.follows].comments.push({ user: { login: "demo-bot" }, body: r.body });
          return json(route, 200, { issue: r.follows });
        }
        const n = this.addIssue(R.name, { title: r.title, body: r.body, user: "demo-bot" }), key = `beef${n}`;  // hexadecimal, as the relay's are
        this.keys[`${R.name}#${n}`] = key;
        return json(route, 200, { issue: n, key });
      }
      if (u.host === "api.github.com") {
        if (this.githubDown) return json(route, 403, { message: "API rate limit exceeded" });
        let m;
        if ((m = u.pathname.match(/^\/users\/(.+)$/))) return this.users.has(decodeURIComponent(m[1]).toLowerCase()) ? json(route, 200, { login: m[1] }) : json(route, 404, {});
        if (u.pathname === "/search/issues") {
          const q = u.searchParams.get("q"), names = [...q.matchAll(/repo:(\S+)/g)].map(x => x[1].toLowerCase());
          const inTitle = (q.match(/in:title "([^"]*)"/) || [])[1] || "";
          const items = this.allIssues().filter(i => names.includes(i.repository_url.split("/repos/")[1].toLowerCase()))
            .filter(i => i.state === "open" && i.title.includes(inTitle)).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
          return json(route, 200, { items });
        }
        if ((m = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)(\/comments)?$/))) {
          const i = this.issue(m[1], m[2]);
          return i ? json(route, 200, m[3] ? i.comments : i) : json(route, 404, {});
        }
        if ((m = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/issues$/))) {
          const by = (u.searchParams.get("creator") || "").toLowerCase();
          return json(route, 200, Object.values(this.repo(m[1]).issues).filter(i => i.state === "open" && i.user.login.toLowerCase() === by)
            .sort((a, b) => b.created_at.localeCompare(a.created_at)));
        }
        if (/^\/repos\/[^/]+\/[^/]+\/pulls$/.test(u.pathname)) return json(route, 200, []);
      }
      return route.abort();
    });
  }
}

const test = base.extend({
  forge: async ({}, use) => { await use(new FakeForge()); },
  // Pages the tool opens on the forge: new-issue pages, sign-in. When `who` is set, a new-issue page is "submitted"
  // as them, so the tool can find the issue they made.
  github: async ({}, use) => { await use({ opened: [], who: null }); },
  clipboard: async ({}, use) => { await use([]); },
  // The tool's options for this test, on top of the demo's (window.FeedbackToolOptions, which web/start.js reads), and
  // who the reader already is.
  options: [{}, { option: true }],
  identity: [null, { option: true }],
  context: async ({ context, forge, github, clipboard, options, identity }, use) => {
    await forge.install(context);
    await context.exposeFunction("__fbOpen", u => {
      github.opened.push(u);
      const x = new URL(u), m = x.pathname.match(/^\/([^/]+\/[^/]+)\/issues\/new$/);
      if (m && github.who) forge.addIssue(m[1], { title: x.searchParams.get("title"), body: x.searchParams.get("body"), user: github.who });
    });
    await context.exposeFunction("__fbClip", t => clipboard.push(t));
    await context.addInitScript(([options, identity]) => {
      window.FeedbackToolOptions = options;
      window.open = u => { window.__fbOpen(String(u)); return null; };
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: t => { window.__fbClip(String(t)); return Promise.resolve(); } } });
      try { if (identity && !localStorage.getItem("fb-identity")) localStorage.setItem("fb-identity", JSON.stringify(identity)); } catch (_) {}
    }, [options, identity]);
    await use(context);
  },
  // Every test fails on an error in the page, and on a missing local file.
  page: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", r => { if (r.status() >= 400 && new URL(r.url()).hostname === "127.0.0.1") errors.push(`${r.status()} ${r.url()}`); });
    page.on("dialog", d => d.accept());
    await use(page);
    expect(errors, "errors in the page").toEqual([]);
  },
});

// ---------- Using the tool ----------
const fab = page => page.locator(".fb-fab");
const dialog = page => page.locator("dialog[open]").last();
// Opens a page in feedback mode, for a reader the tool already knows (the identity option).
async function inFeedbackMode(page, url) {
  await page.goto(url + (url.includes("?") ? "&" : "?") + "feedback");
  await page.waitForSelector("[data-fbbar=send]");
}
// Points at a part until its 💬 button shows, then comments on it.
async function comment(page, target, text, { about } = {}) {
  const el = typeof target === "string" ? page.locator(target).first() : target;
  await el.evaluate(e => e.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(150);
  // The button may still be showing for the last part pointed at, so this always points at the new one first.
  const btn = page.locator(".fb-float:not(.fb-float-sel)");
  for (let i = 0; i < 8; i++) {
    await page.mouse.move(2, 2);
    const b = await el.boundingBox();
    await page.mouse.move(b.x + Math.min(40, b.width / 2), b.y + Math.min(b.height / 2, 12));
    await page.waitForTimeout(100);
    if (await btn.isVisible()) break;
  }
  await btn.click();
  await page.fill(".fb-composer textarea", text);
  if (about) await page.click(`.fb-composer [data-fb=about][data-about=${about}]`);
  await page.click(".fb-composer [data-fb=save]");
  await expect(page.locator(".fb-composer")).toHaveCount(0);
}
// Selects some words in a part and comments on them.
async function commentOnWords(page, target, words, text) {
  const el = typeof target === "string" ? page.locator(target).first() : target;
  // Scrolling hides the button, so the words are selected once the page is still, as a reader would.
  await el.evaluate(e => e.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(150);
  await el.evaluate((e, words) => {
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      const i = n.data.indexOf(words);
      if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + words.length); getSelection().removeAllRanges(); getSelection().addRange(r); break; }
    }
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  }, words);
  await page.locator(".fb-float-sel").click();
  await page.fill(".fb-composer textarea", text);
  await page.click(".fb-composer [data-fb=save]");
  await expect(page.locator(".fb-composer")).toHaveCount(0);
}
// Markers that aren't level with the first of the parts they're for, as { keys, by }: how far below it they are.
// The parts are the site plug-in's targets: PreTeXt's, or the plain demo's [data-part].
const markersOutOfPlace = page => page.evaluate(() => {
  const S = window.PreTeXtFeedbackSite || { targets: "[data-part]", keyOf: el => el.dataset.part }, tops = {};
  for (const el of document.querySelectorAll(S.targets)) {
    const r = el.getBoundingClientRect(), k = S.keyOf(el);
    if (r.width && r.height) tops[k] = Math.min(tops[k] ?? Infinity, r.top);
  }
  // A marker is a 40px button around a 28px circle, so its circle's top is 6px below the button's.
  return [...document.querySelectorAll(".fb-marker")].map(m => {
    const keys = JSON.parse(m.dataset.keys);
    return { keys, by: Math.round(m.getBoundingClientRect().top + 6 - Math.min(...keys.map(k => tops[k]))) };
  }).filter(x => Math.abs(x.by) > 1);
});
// The text of the reader's own cards, in page order.
const cards = page => page.locator(".fb-card:not(.fb-other):not(.fb-composer) .fb-text").allTextContents();
// Sends the feedback from the bar's Send button.
async function send(page) {
  await page.click("[data-fbbar=send]");
  await dialog(page).locator("[data-r=send]").click();
}
const thanked = page => expect(dialog(page).locator("h2")).toHaveText(/Thank you/);

module.exports = { test, expect, decode, block, RELAY, fab, dialog, inFeedbackMode, comment, commentOnWords, cards, send, thanked, markersOutOfPlace };
