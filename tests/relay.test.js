// The anonymous relay (relay/Code.gs), with Google's services faked: node --test tests/relay.test.js
const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
const code = fs.readFileSync(path.join(__dirname, "../relay/Code.gs"), "utf8");
const DEFAULT = (code.match(/const DEFAULT_REPO = "([^"]+)"/) || [])[1];

// A relay with these script properties. post() sends it a request; calls lists what it asked GitHub to do.
function relay(props) {
  const store = { ...props }, calls = []; let next = 5;
  const ctx = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => store[k] ?? null, setProperty: (k, v) => { store[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: () => "0", put: () => {} }) },
    Utilities: { getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 1 },
      computeDigest: (_, s) => [...crypto.createHash("sha256").update(s).digest()].map(b => b > 127 ? b - 256 : b) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) },
    UrlFetchApp: { fetch: (url, o) => { calls.push(`${o.method} ${url.replace("https://api.github.com", "")}`);
      return { getResponseCode: () => 201, getContentText: () => JSON.stringify({ number: next++ }) }; } },
  };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  const post = req => ctx.doPost({ postData: { contents: JSON.stringify({ title: "[feedback] P: x", body: "b", website: "", ...req }) } });
  return { post, calls, store };
}

test("without settings: its default repository only", () => {
  const r = relay({});
  assert.equal(r.post({}).issue, 5); assert.equal(r.calls.pop(), `post /repos/${DEFAULT}/issues`);
  assert.equal(r.post({ repository: DEFAULT.toLowerCase() }).issue, 6); assert.equal(r.calls.pop(), `post /repos/${DEFAULT}/issues`);
  assert.match(r.post({ repository: "x/y" }).error, /can't send/); assert.equal(r.calls.length, 0);
});

test("a key from before keys were per repository still works on the default repository", () => {
  const r = relay({});
  r.store["key:12"] = crypto.createHash("sha256").update("oldkey").digest("hex");
  assert.equal(r.post({ follows: 12, key: "oldkey" }).issue, 12);
  assert.equal(r.calls.pop(), `post /repos/${DEFAULT}/issues/12/comments`);
});

test("one repository (GITHUB_REPOSITORY)", () => {
  const r = relay({ GITHUB_REPOSITORY: "Org/Book" });
  assert.ok(r.post({}).issue); assert.equal(r.calls.pop(), "post /repos/Org/Book/issues");
  assert.ok(r.post({ repository: "org/book" }).issue); assert.equal(r.calls.pop(), "post /repos/Org/Book/issues");
  assert.match(r.post({ repository: DEFAULT }).error, /can't send/); assert.equal(r.calls.length, 0);
});

test("several repositories (GITHUB_REPOSITORIES): each by name, and keys only in their own", () => {
  const r = relay({ GITHUB_REPOSITORIES: "Org/Book, Org/Book-fr" });
  const a = r.post({ repository: "Org/Book" }); assert.ok(a.issue); assert.equal(r.calls.pop(), "post /repos/Org/Book/issues");
  const b = r.post({ repository: "Org/Book-fr" }); assert.ok(b.issue); assert.equal(r.calls.pop(), "post /repos/Org/Book-fr/issues");
  assert.match(r.post({}).error, /can't send/); assert.equal(r.calls.length, 0);
  assert.equal(r.post({ repository: "Org/Book-fr", follows: b.issue, key: b.key }).issue, b.issue);
  assert.equal(r.calls.pop(), `post /repos/Org/Book-fr/issues/${b.issue}/comments`);
  assert.match(r.post({ repository: "Org/Book", follows: b.issue, key: b.key }).error, /not valid/); assert.equal(r.calls.length, 0);
  assert.match(r.post({ repository: ["Org/Book"] }).error, /can't send/);
});
