// The feedback Action (action/feedback.js) and the open.json writer (action/open-json.js), on GitHub and on Forgejo:
// node --test tests/action.test.js
// Brought across from svc's tests of its Python version (scripts/site_feedback.py: feedback and site-json), with a
// fake forge in place of the real one: first a fake client, then a fake API on 127.0.0.1 that the scripts are run
// against, as a workflow would run them.
const test = require("node:test"), assert = require("node:assert");
const http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), zlib = require("zlib");
const { execFile } = require("child_process");
const { handleFeedback } = require("../action/feedback.js");
const forges = require("../action/forge.js");

const REPO = "Org/book";
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "feedback-action-"));

// An issue body with a feedback-v1 block, as the tool writes it.
const block = value => "<details><summary>Technical details for the robot (please do not edit)</summary>\n\n```feedback-v1\n"
  + zlib.deflateRawSync(Buffer.from(JSON.stringify(value))).toString("base64url") + "\n```\n\n</details>";
const feedbackEvent = (number, { user = "ana", follows, body } = {}) => {
  const payload = { version: 1, kind: "feedback", page: "ch1.html", comments: [{ target: "p2", text: "hi" }] };
  if (follows !== undefined) payload.follows = follows;
  return { issue: { number, title: "[feedback] One: hi", user: { login: user }, body: body ?? `hi\n\n${block(payload)}` } };
};

// ---------- The feedback Action, with a fake client ----------

function fakeClient() {
  const c = {
    issues: {}, comments: [], closed: [], labels: [],
    getIssue: async (repo, n) => { if (!c.issues[n]) throw new forges.ForgeError("not found", 404); return c.issues[n]; },
    comment: async (repo, n, body) => { c.comments.push([n, body]); },
    closeIssue: async (repo, n) => { c.closed.push(n); },
    addLabel: async (repo, n, name) => { c.labels.push([n, name]); },
  };
  return c;
}
const issue = (number, title, author, more = {}) =>
  ({ number, title, body: "", url: `u${number}`, state: "open", author, created: "", updated: "", pull: false, ...more });

test("feedback is labelled and thanked", async () => {
  const c = fakeClient();
  assert.equal(await handleFeedback(feedbackEvent(3), REPO, c), "labelled #3");
  assert.deepEqual(c.labels, [[3, "feedback"]]);
  assert.deepEqual(c.comments.map(([n]) => n), [3]);
  assert.match(c.comments[0][1], /^Thank you for your feedback!.*\n\nTo add more, use the 💬 Feedback and comments button/s);
});

test("a follow-up by the same person is folded in, whatever the case of their name", async () => {
  for (const user of ["ana", "Ana"]) {
    const c = fakeClient();
    c.issues[3] = issue(3, "[feedback] One: hi", "ana");
    const event = feedbackEvent(4, { user, follows: 3 });
    assert.equal(await handleFeedback(event, REPO, c), "added #4 to #3");
    assert.deepEqual(c.closed, [4]);
    assert.deepEqual(c.labels, []);
    assert.deepEqual(c.comments, [[3, `${event.issue.body}\n\n<sub>Sent as #4.</sub>`],
      [4, "✅ Added to #3, so all of this feedback stays in one place. Closing this one."]]);
  }
});

test("a follow-up by someone else is not folded in", async () => {
  const c = fakeClient();
  c.issues[3] = issue(3, "[feedback] One: hi", "ana");
  assert.equal(await handleFeedback(feedbackEvent(4, { user: "bob", follows: 3 }), REPO, c), "labelled #4");
  assert.deepEqual(c.closed, []);
});

test("a follow-up to feedback that has been closed starts new feedback, and says so", async () => {
  const c = fakeClient();
  c.issues[3] = issue(3, "[feedback] One: hi", "ana", { state: "closed" });
  assert.equal(await handleFeedback(feedbackEvent(4, { follows: 3 }), REPO, c), "labelled #4");
  assert.match(c.comments[0][1], /This couldn't be added to #3 \(it may have been closed\), so it starts new feedback/);
});

test("only an open feedback issue, named by its number, can be followed", async () => {
  // Each of these is a feedback issue by the same person, so only its number stops it being followed.
  const any = Object.fromEntries(["true", "0", "-3", "3.5", "1e+21", "null"].map(k => [k, issue(k, "[feedback] Earlier", "ana")]));
  const issues = { ...any, 3: issue(3, "Not feedback", "ana"), 5: issue(5, "[feedback] A pull request", "ana", { pull: true }) };
  for (const follows of [3, 5, 9, 4, "3", true, 0, -3, 3.5, 1e21, null]) {
    const c = fakeClient();
    Object.assign(c.issues, issues, { 4: issue(4, "[feedback] One: hi", "ana") });
    assert.equal(await handleFeedback(feedbackEvent(4, { follows }), REPO, c), "labelled #4", `follows: ${follows}`);
    assert.deepEqual(c.closed, []);
  }
});

test("an unreadable block, or one that inflates too far, is new feedback", async () => {
  const c = fakeClient();
  c.issues[3] = issue(3, "[feedback] One: hi", "ana");
  const huge = block({ version: 1, kind: "feedback", follows: 3, comments: [], pad: "x".repeat(3000000) });
  for (const body of ["```feedback-v1\n!!not a block!!\n```", "```feedback-v1\nAAAA\n```", huge])
    assert.equal(await handleFeedback(feedbackEvent(4, { body }), REPO, c), "labelled #4");
  assert.deepEqual(c.closed, []);
});

test("an issue that isn't feedback is left alone, and a dry run changes nothing", async () => {
  const c = fakeClient();
  c.issues[3] = issue(3, "[feedback] One: hi", "ana");
  const other = feedbackEvent(4); other.issue.title = "Something else";
  assert.equal(await handleFeedback(other, REPO, c), "#4 isn't feedback");
  assert.equal(await handleFeedback(feedbackEvent(4, { follows: 3 }), REPO, c, { dry: true }), "would add #4 to #3");
  assert.equal(await handleFeedback(feedbackEvent(5), REPO, c, { dry: true }), "would label #5");
  assert.deepEqual([c.comments, c.closed, c.labels], [[], [], []]);
});

// ---------- On GitHub and on Forgejo, against a fake API ----------

const TOKEN = "t0ken";

// A fake GitHub or Forgejo API with just what the scripts use. repos: { "owner/name": [issues] }, each issue
// { number, title, user, state?, pull?, comments?: [{ user, body }] }. refused: repositories that refuse the token;
// closed: ones that refuse everyone. fail: [{ method, status }], answered once each before anything else.
async function fakeForge(forge, repos) {
  const github = forge === "github", prefix = github ? "" : "/api/v1";
  const f = { requests: [], refused: new Set(), closed: new Set(), fail: [], labels: {}, repos: {} };
  for (const [name, issues] of Object.entries(repos)) { f.repos[name.toLowerCase()] = issues; f.labels[name.toLowerCase()] = []; }
  const asJSON = (repo, i) => ({ number: i.number, title: i.title, body: i.body || "", state: i.state || "open",
    html_url: `https://forge.example/${repo}/issues/${i.number}`, user: { login: i.user },
    created_at: "2026-12-01T09:00:00Z", updated_at: "2026-12-02T09:00:00Z", ...(i.pull ? { pull_request: {} } : {}) });

  const server = http.createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const body = text ? JSON.parse(text) : null, url = new URL(req.url, "http://x"), auth = req.headers.authorization || "";
    f.requests.push({ method: req.method, path: url.pathname.slice(prefix.length), auth, body });
    const send = (status, data) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(data === undefined ? "" : JSON.stringify(data)); };
    const fail = f.fail.findIndex(x => x.method === req.method);
    if (fail >= 0) return send(f.fail.splice(fail, 1)[0].status, { message: "busy" });
    const m = url.pathname.startsWith(prefix) && url.pathname.slice(prefix.length).match(/^\/repos\/([^/]+\/[^/]+)(\/.*)$/);
    if (!m) return send(404, { message: "not found" });
    const [, repo, rest] = m, key = repo.toLowerCase(), issues = f.repos[key];
    if (auth && auth !== (github ? `Bearer ${TOKEN}` : `token ${TOKEN}`)) return send(401, { message: "bad credentials" });
    if (f.closed.has(key) || (auth && f.refused.has(key))) return send(403, { message: "refused" });
    if (!issues) return send(404, { message: "not found" });
    const size = Number(url.searchParams.get(github ? "per_page" : "limit")), page = Number(url.searchParams.get("page"));
    const paged = list => send(200, size && page ? list.slice((page - 1) * size, page * size) : list);
    let n;
    if (rest === "/issues" && req.method === "GET") {
      const open = issues.filter(i => (i.state || "open") === url.searchParams.get("state"));
      return paged(open.filter(i => !(i.pull && url.searchParams.get("type") === "issues")).map(i => asJSON(repo, i)));
    }
    if (rest === "/labels") {
      const labels = f.labels[key];
      if (req.method === "GET") return paged(labels);
      if (github && labels.some(l => l.name === body.name)) return send(422, { message: "Validation Failed" });
      labels.push({ id: 10 + labels.length, ...body });
      return send(201, labels[labels.length - 1]);
    }
    if (!(n = rest.match(/^\/issues\/(\d+)(\/comments|\/labels)?$/))) return send(404, { message: "not found" });
    const i = issues.find(x => x.number === Number(n[1]));
    if (!i) return send(404, { message: "not found" });
    if (n[2] === "/comments" && req.method === "POST") { (i.comments ||= []).push({ user: "bot", body: body.body }); return send(201, {}); }
    if (n[2] === "/comments") return paged((i.comments || []).map(c => ({ user: { login: c.user }, body: c.body, created_at: "" })));
    if (n[2] === "/labels") {
      i.labels = body.labels.map(l => github ? l : f.labels[key].find(x => x.id === l).name);
      return send(200, []);
    }
    if (req.method === "PATCH") Object.assign(i, body);
    return send(200, asJSON(repo, i));
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const api = `http://127.0.0.1:${server.address().port}`;
  f.env = github ? { GITHUB_SERVER_URL: "https://github.com", GITHUB_API_URL: api } : { GITHUB_SERVER_URL: api };
  f.api = github ? api : `${api}/api/v1`;
  f.writes = () => f.requests.filter(r => r.method !== "GET").map(r => `${r.method} ${r.path}`);
  f.close = () => server.close();
  return f;
}

// Runs one of the scripts as a workflow step would. Not execFileSync: the fake API answers from this process.
const run = (script, env, args = []) => new Promise(resolve => execFile(process.execPath,
  [path.join(__dirname, "../action", script), ...args], { env: { PATH: process.env.PATH, ...env } },
  (err, stdout, stderr) => resolve({ code: err ? err.code : 0, out: stdout.trim(), err: stderr.trim() })));
const runFeedback = (f, event, more = {}) => {
  const file = path.join(tmp(), "event.json");
  fs.writeFileSync(file, JSON.stringify(event));
  return run("feedback.js", { ...f.env, GITHUB_EVENT_PATH: file, GITHUB_REPOSITORY: REPO, FEEDBACK_TOKEN: TOKEN, ...more });
};

for (const [forge, name] of [["github", "GitHub"], ["forgejo", "Forgejo"]]) {
  test(`on ${name}: new feedback is labelled and thanked, and the label is made once`, async t => {
    const f = await fakeForge(forge, { [REPO]: [{ number: 3, title: "[feedback] One: hi", user: "ana" },
      { number: 5, title: "[feedback] Two: hi", user: "bob" }] });
    t.after(f.close);
    assert.deepEqual(await runFeedback(f, feedbackEvent(3)), { code: 0, out: "labelled #3", err: "" });
    assert.deepEqual(f.writes(), [`POST /repos/${REPO}/labels`, `POST /repos/${REPO}/issues/3/labels`, `POST /repos/${REPO}/issues/3/comments`]);
    assert.deepEqual(f.labels[REPO.toLowerCase()].map(({ id, ...l }) => l),
      [{ name: "feedback", color: forge === "github" ? "fbca04" : "#fbca04", description: "Feedback from the website" }]);
    f.requests.length = 0;
    assert.equal((await runFeedback(f, feedbackEvent(5, { user: "bob" }))).out, "labelled #5");
    assert.equal(f.labels[REPO.toLowerCase()].length, 1);
    const issues = f.repos[REPO.toLowerCase()];
    assert.deepEqual(issues.map(i => i.labels), [["feedback"], ["feedback"]]);
    assert.match(issues[1].comments[0].body, /^Thank you for your feedback!/);
    assert.ok(f.requests.every(r => r.auth === (forge === "github" ? `Bearer ${TOKEN}` : `token ${TOKEN}`)));
  });

  test(`on ${name}: more feedback from the same person is added to their earlier issue`, async t => {
    const f = await fakeForge(forge, { [REPO]: [{ number: 3, title: "[feedback] One: hi", user: "ana" },
      { number: 4, title: "[feedback] One: more", user: "ana" }] });
    t.after(f.close);
    assert.equal((await runFeedback(f, feedbackEvent(4, { follows: 3 }), { DRY_RUN: "1", FEEDBACK_TOKEN: "" })).out, "would add #4 to #3");
    assert.deepEqual(f.writes(), []);
    assert.equal((await runFeedback(f, feedbackEvent(4, { follows: 3 }))).out, "added #4 to #3");
    assert.deepEqual(f.writes(), [`POST /repos/${REPO}/issues/3/comments`, `POST /repos/${REPO}/issues/4/comments`, `PATCH /repos/${REPO}/issues/4`]);
    const [first, second] = f.repos[REPO.toLowerCase()];
    assert.match(first.comments[0].body, /<sub>Sent as #4\.<\/sub>$/);
    assert.equal(second.state, "closed");
  });

  test(`on ${name}: open.json lists the open feedback and its comments, page after page`, async t => {
    const issues = Array.from({ length: 120 }, (_, k) => ({ number: k + 1, title: `[feedback] P${k + 1}: hi`, user: "relay-bot" }));
    issues[0].comments = Array.from({ length: 60 }, (_, k) => ({ user: k % 2 ? "ana" : "relay-bot", body: `reply ${k}` }));
    issues.push({ number: 200, title: "Unrelated", user: "ana" }, { number: 201, title: "[feedback] Closed", user: "ana", state: "closed" },
      { number: 202, title: "[feedback] A pull request", user: "ana", pull: true });
    const f = await fakeForge(forge, { [REPO]: issues });
    t.after(f.close);
    const out = path.join(tmp(), "site", "feedback", "open.json");
    assert.deepEqual(await run("open-json.js", { ...f.env, GITHUB_REPOSITORY: REPO, FEEDBACK_TOKEN: TOKEN }, ["--out", out]),
      { code: 0, out: '{"issues":120}', err: "" });
    const data = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.match(data.generated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$/);
    assert.equal(data.repository, REPO);
    assert.deepEqual(data.issues.map(i => i.number), issues.slice(0, 120).map(i => i.number));
    assert.deepEqual(data.issues[0], { repo: REPO, number: 1, title: "[feedback] P1: hi", body: "", user: "relay-bot",
      url: `https://forge.example/${REPO}/issues/1`, created: "2026-12-01T09:00:00Z", updated: "2026-12-02T09:00:00Z",
      comments: issues[0].comments });
    assert.deepEqual(f.writes(), []);
  });
}

test("open.json for topics: the topics' repositories first, each entry tagged, and read anonymously if the token is refused", async t => {
  const f = await fakeForge("forgejo", { "T/translate": [{ number: 3, title: "[feedback] Un: grammaire", user: "relay-bot" }],
    "C/book": [{ number: 8, title: "[feedback] One: concept", user: "relay-bot" }] });
  t.after(f.close);
  f.refused.add("c/book");
  const out = path.join(tmp(), "open.json");
  const r = await run("open-json.js", { ...f.env, GITHUB_REPOSITORY: "T/translate", FEEDBACK_TOKEN: TOKEN }, ["--out", out, "--topics", "C/book,t/TRANSLATE"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /^reading C\/book anonymously: .*403.*\n\{"issues":2\}$/s);
  const data = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.equal(data.repository, "T/translate");
  assert.deepEqual(data.issues.map(i => [i.repo, i.number]), [["C/book", 8], ["T/translate", 3]]);
  assert.ok(f.requests.some(q => q.path.startsWith("/repos/C/book/") && !q.auth));
});

test("open.json still lists the site's feedback when a topic's repository can't be read at all", async t => {
  const f = await fakeForge("forgejo", { "T/translate": [{ number: 3, title: "[feedback] Un", user: "tina" }], "C/book": [] });
  t.after(f.close);
  f.closed.add("c/book");
  const out = path.join(tmp(), "open.json");
  const r = await run("open-json.js", { ...f.env, FEEDBACK_TOKEN: TOKEN, FEEDBACK_TOPICS_TOKEN: "other" },
    ["--out", out, "--repository", "T/translate", "--topics", "C/book"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /open\.json lists nothing from C\/book: .*\n\{"issues":1,"missing":\["C\/book"\]\}$/s);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, "utf8")).issues.map(i => [i.repo, i.number]), [["T/translate", 3]]);
});

test("open.json fails, and writes nothing, when the site's own repository can't be read", async t => {
  const f = await fakeForge("github", { [REPO]: [] });
  t.after(f.close);
  f.closed.add(REPO.toLowerCase());
  const out = path.join(tmp(), "open.json");
  const r = await run("open-json.js", { ...f.env, GITHUB_REPOSITORY: REPO, FEEDBACK_TOKEN: TOKEN }, ["--out", out]);
  assert.equal(r.code, 1);
  assert.match(r.err, /GitHub refused to list issues \(403\)/);
  assert.ok(!fs.existsSync(out));
});

test("a read is tried again while the server is busy, and a write is not", async t => {
  const f = await fakeForge("forgejo", { [REPO]: [{ number: 3, title: "[feedback] One", user: "ana" }] });
  t.after(f.close);
  const client = forges.client({ forge: "forgejo", api: f.api, token: TOKEN, retryDelay: 0 });
  f.fail.push({ method: "GET", status: 502 }, { method: "GET", status: 503 });
  assert.equal((await client.getIssue(REPO, 3)).author, "ana");
  assert.equal(f.requests.length, 3);
  f.fail.push({ method: "GET", status: 504 }, { method: "GET", status: 504 }, { method: "GET", status: 504 });
  await assert.rejects(client.getIssue(REPO, 3), /\(504\)/);
  f.requests.length = 0;
  f.fail.push({ method: "POST", status: 502 });
  await assert.rejects(client.comment(REPO, 3, "hi"), /\(502\)/);
  assert.equal(f.requests.length, 1);
});

test("an anonymous client sends no token, and an empty token is refused", async t => {
  const f = await fakeForge("github", { [REPO]: [{ number: 3, title: "[feedback] One", user: "ana" }] });
  t.after(f.close);
  await forges.client({ forge: "github", api: f.api, token: null }).getIssue(REPO, 3);
  assert.equal(f.requests[0].auth, "");
  assert.throws(() => forges.client({ forge: "github", api: f.api, token: "" }), /empty/);
  const r = await runFeedback(f, feedbackEvent(3), { FEEDBACK_TOKEN: "" });
  assert.deepEqual([r.code, r.err], [1, "FEEDBACK_TOKEN is not set"]);
});

test("the forge is the one the workflow runs on, unless FEEDBACK_FORGE names one", () => {
  assert.equal(forges.forgeOf({}), "github");
  assert.equal(forges.forgeOf({ GITHUB_SERVER_URL: "https://github.com/" }), "github");
  assert.equal(forges.forgeOf({ GITHUB_SERVER_URL: "https://git.idems.international" }), "forgejo");
  assert.equal(forges.forgeOf({ GITHUB_SERVER_URL: "https://github.com", FEEDBACK_FORGE: "Forgejo" }), "forgejo");
  assert.throws(() => forges.forgeOf({ FEEDBACK_FORGE: "gitlab" }), /github or forgejo/);
  assert.equal(forges.apiOf("forgejo", { GITHUB_SERVER_URL: "https://git.idems.international/" }), "https://git.idems.international/api/v1");
  assert.equal(forges.apiOf("github", {}), "https://api.github.com");
});
