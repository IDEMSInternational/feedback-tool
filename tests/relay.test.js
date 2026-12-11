// The anonymous relay (relay/Code.gs), with Google's services faked: node --test tests/relay.test.js
// The Forgejo tests are svc's (tests/test_feedback_relay.py there), from when the relay for Forgejo was its own copy.
const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
const code = fs.readFileSync(path.join(__dirname, "../relay/Code.gs"), "utf8");
const OLD_KEYS_REPO = code.match(/const OLD_KEYS_REPO = "([^"]+)"/)[1];
const sha = s => crypto.createHash("sha256").update(s).digest("hex");

// A relay with these script properties, whose forge answers with status. post() sends it a request; calls lists what
// it asked the forge to do, as "method path" with the API's address left out; sent has each call in full; logged has
// what it wrote to the script's log.
function relay(props, { status = 201 } = {}) {
  const store = { ...props }, calls = [], sent = [], cache = {}, logged = []; let next = 101;
  const ctx = {
    console: { error: e => logged.push(String(e)) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => store[k] ?? null, setProperty: (k, v) => { store[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    Utilities: { getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 1 },
      computeDigest: (_, s) => [...crypto.createHash("sha256").update(s).digest()].map(b => b > 127 ? b - 256 : b) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) },
    UrlFetchApp: { fetch: (url, o) => {
      sent.push({ url, method: o.method, headers: o.headers, payload: JSON.parse(o.payload) });
      calls.push(`${o.method} ${url.replace(/^https:\/\/api\.github\.com|^.*\/api\/v1/, "")}`);
      if (status >= 300) return { getResponseCode: () => status, getContentText: () => JSON.stringify({ message: "No, sorry" }) };
      return { getResponseCode: () => status, getContentText: () => JSON.stringify(url.endsWith("/issues") ? { number: next++ } : { id: 1 }) };
    } },
  };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  const post = req => ctx.doPost({ postData: { contents: JSON.stringify({ title: "[feedback] P: x", body: "b", website: "", ...req }) } });
  return { post, calls, sent, store, logged };
}

test.describe("on GitHub", () => {
  test("one repository (GITHUB_REPOSITORY)", () => {
    const r = relay({ GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "Org/Book" });
    assert.ok(r.post({}).issue); assert.equal(r.calls.pop(), "post /repos/Org/Book/issues");
    assert.ok(r.post({ repository: "org/book" }).issue); assert.equal(r.calls.pop(), "post /repos/Org/Book/issues");
    assert.match(r.post({ repository: "Org/Other" }).error, /can't send/); assert.equal(r.calls.length, 0);
  });

  test("several repositories (GITHUB_REPOSITORIES): each by name, and keys only in their own", () => {
    const r = relay({ GITHUB_TOKEN: "t", GITHUB_REPOSITORIES: "Org/Book, Org/Book-fr" });
    const a = r.post({ repository: "Org/Book" }); assert.ok(a.issue); assert.equal(r.calls.pop(), "post /repos/Org/Book/issues");
    const b = r.post({ repository: "Org/Book-fr" }); assert.ok(b.issue); assert.equal(r.calls.pop(), "post /repos/Org/Book-fr/issues");
    assert.match(r.post({}).error, /can't send/); assert.equal(r.calls.length, 0);
    assert.equal(r.post({ repository: "Org/Book-fr", follows: b.issue, key: b.key }).issue, b.issue);
    assert.equal(r.calls.pop(), `post /repos/Org/Book-fr/issues/${b.issue}/comments`);
    assert.match(r.post({ repository: "Org/Book", follows: b.issue, key: b.key }).error, /not valid/); assert.equal(r.calls.length, 0);
    assert.match(r.post({ repository: ["Org/Book"] }).error, /can't send/);
  });

  test("through GitHub's API with the token, and unlabelled: the site's workflow labels it", () => {
    const r = relay({ GITHUB_TOKEN: "secret", GITHUB_REPOSITORY: "Org/Book" });
    r.post({});
    const [s] = r.sent;
    assert.equal(s.url, "https://api.github.com/repos/Org/Book/issues");
    assert.equal(s.headers.Authorization, "Bearer secret");
    assert.deepEqual(s.payload, { title: "[feedback] P: x", body: "b" });
  });

  test("when GitHub refuses, the reader is told something went wrong, and GitHub's answer is logged", () => {
    const r = relay({ GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "Org/Book" }, { status: 403 });
    assert.deepEqual(r.post({}), { error: "something went wrong" });
    assert.equal(r.logged.length, 1);
    assert.match(r.logged[0], /GitHub 403: .*No, sorry/);
    assert.deepEqual(r.store, { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "Org/Book" });
  });

  test("a key from before keys were per repository still works on the case studies' repository, and only there", () => {
    const old = { "key:12": sha("oldkey") };
    const r = relay({ GITHUB_TOKEN: "t", GITHUB_REPOSITORY: OLD_KEYS_REPO, ...old });
    assert.equal(r.post({ follows: 12, key: "oldkey" }).issue, 12);
    assert.equal(r.calls.pop(), `post /repos/${OLD_KEYS_REPO}/issues/12/comments`);
    assert.match(r.post({ follows: 12, key: "other" }).error, /not valid/);
    const other = relay({ GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "Org/Book", ...old });
    assert.match(other.post({ follows: 12, key: "oldkey" }).error, /not valid/);
    const forgejo = relay({ FORGEJO_URL: "https://git.example", FORGEJO_TOKEN: "t", FORGEJO_REPOSITORY: OLD_KEYS_REPO, ...old });
    assert.match(forgejo.post({ follows: 12, key: "oldkey" }).error, /not valid/);
    assert.equal(other.calls.length + forgejo.calls.length, 0);
  });
});

test.describe("on Forgejo", () => {
  const BASE = { FORGEJO_URL: "https://git.example/", FORGEJO_TOKEN: "secret" };
  const BOOK = "books/rbook", TRANSLATION = "books/rbook-translate";
  const forgejo = props => relay({ ...BASE, ...props });

  test("through Forgejo's API with the token, and unlabelled: the site's workflow labels it", () => {
    const r = forgejo({ FORGEJO_REPOSITORY: BOOK });
    r.post({});
    const [s] = r.sent;
    assert.equal(s.url, `https://git.example/api/v1/repos/${BOOK}/issues`);
    assert.equal(s.headers.Authorization, "token secret");
    assert.deepEqual(s.payload, { title: "[feedback] P: x", body: "b" });
  });

  test("the older setting, with or without the repository in the request, and no other", () => {
    const r = forgejo({ FORGEJO_REPOSITORY: BOOK });
    assert.equal(r.post({}).issue, 101);
    assert.equal(r.post({ repository: BOOK }).issue, 102);
    assert.deepEqual(r.calls, [`post /repos/${BOOK}/issues`, `post /repos/${BOOK}/issues`]);
    assert.match(r.post({ repository: TRANSLATION }).error, /can't send/); assert.equal(r.calls.length, 2);
  });

  test("the list sends each request to its repository, and wins over the older setting", () => {
    const r = forgejo({ FORGEJO_REPOSITORIES: `${BOOK}, ${TRANSLATION}` });
    assert.ok(r.post({ repository: BOOK }).key); assert.ok(r.post({ repository: TRANSLATION }).key);
    assert.deepEqual(r.calls, [`post /repos/${BOOK}/issues`, `post /repos/${TRANSLATION}/issues`]);
    assert.match(forgejo({ FORGEJO_REPOSITORIES: TRANSLATION, FORGEJO_REPOSITORY: BOOK }).post({ repository: BOOK }).error, /can't send/);
  });

  test("with several repositories, a request has to name a listed one", () => {
    const r = forgejo({ FORGEJO_REPOSITORIES: `${BOOK},${TRANSLATION}` });
    for (const repository of ["someone/else", undefined, ["x"]]) assert.match(r.post({ repository }).error, /can't send/);
    assert.equal(r.calls.length, 0);
  });

  test("the repository is matched without regard to case", () => {
    const r = forgejo({ FORGEJO_REPOSITORIES: BOOK });
    r.post({ repository: BOOK.toUpperCase() });
    assert.deepEqual(r.calls, [`post /repos/${BOOK}/issues`]);
  });

  test("keys are per repository", () => {
    // Both repositories number their issues from 101; a key for one repository's issue never works on the other's.
    const r = forgejo({ FORGEJO_REPOSITORIES: `${BOOK},${TRANSLATION}` });
    const { issue: n, key } = r.post({ repository: BOOK });
    assert.deepEqual(Object.keys(r.store).filter(k => k.startsWith("key:")), [`key:${BOOK}:${n}`]);
    assert.match(r.post({ repository: TRANSLATION, follows: n, key }).error, /not valid/);
    assert.deepEqual(r.post({ repository: BOOK, follows: n, key }), { issue: n });
    assert.equal(r.calls.pop(), `post /repos/${BOOK}/issues/${n}/comments`);
  });
});

test("without repositories, on either forge, it isn't configured", () => {
  for (const props of [{}, { GITHUB_TOKEN: "t" }, { FORGEJO_URL: "https://git.example", FORGEJO_TOKEN: "t" }]) {
    const r = relay(props);
    assert.deepEqual(r.post({ repository: "Org/Book" }), { error: "not configured" });
    assert.equal(r.calls.length, 0);
  }
});

test("it refuses what isn't anonymous feedback, and too much of it", () => {
  const r = relay({ GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "Org/Book" });
  assert.deepEqual(r.post({ website: "spam" }), { issue: 0 });
  assert.match(r.post({ title: "[edit] P: x" }).error, /invalid/);
  assert.match(r.post({ body: "x".repeat(60001) }).error, /too long/);
  assert.equal(r.calls.length, 0);
  for (let i = 0; i < 30; i++) assert.ok(r.post({}).issue);
  assert.match(r.post({}).error, /too many/);
  assert.equal(r.calls.length, 30);
});
