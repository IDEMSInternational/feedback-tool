// The feedback tool's forge plug-in for a repository on a Forgejo host such as git.idems.international (see tool.js).
// Forgejo sends no CORS headers, so a page can't read its API. People send through Forgejo's own pre-filled
// new-issue page, and what is open is read from open.json, which the site's build writes from the repository. So the
// page shows what was open at the last build, and a person's new issue isn't looked up.
//
// Settings, beside the tool's own (start.js sets the first two from data-forge and data-open): forgeURL (e.g.
// "https://git.idems.international"), openFeedback (URL of open.json), forgeBots (optional: accounts whose comments
// count as the issue author's).
//
// open.json: { generated, repository, issues: [{ repo?, number, title, body, user, url, created, updated,
//   comments: [{ user, body }] }], pulls?: [{ repo?, number, title, body, user, url, updated, head, edits }] }: open
// [feedback] issues, and a site's open pull requests of proposed edits, which its site plug-in reads (svc's books do).
// With the topics option, open.json lists every topic's repository's, each entry with its repo ("owner/name"). An
// entry without one is the top-level repository's.
(function () {
  const T = window.FeedbackTool, c = T.config;
  let data = null;
  const open = () => data || (data = fetch(c.openFeedback, { cache: "no-store" }).then(r => {
    if (!r.ok) throw new Error(`open.json: ${r.status}`);
    return r.json();
  }).catch(err => { data = null; throw err; }));
  const asOpen = x => ({ ...x, state: "open" });
  const byUpdated = (a, b) => String(b.updated).localeCompare(String(a.updated));
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  // The open issue `n` in repository `repo` (default: the one feedback goes to now).
  const find = async (n, repo = c.repository) => {
    const d = await open();
    return d.issues.find(x => x.number === n && same(x.repo || d.repository || c.repository, repo));
  };

  T.register("forge", {
    id: "forgejo", name: new URL(c.forgeURL).host,
    get web() { return `${c.forgeURL}/${c.repository}`; },
    webOf: repo => `${c.forgeURL}/${repo}`,
    login: `${c.forgeURL}/user/login`,
    // Not in open.json: closed, or opened since the site was built.
    issue: async (n, repo) => { const i = await find(n, repo); return i ? asOpen(i) : null; },
    comments: async (n, repo) => ((await find(n, repo)) || {}).comments || [],
    openIssues: async prefix => (await open()).issues.filter(x => x.title.startsWith(prefix)).sort(byUpdated).map(asOpen),
    bots: c.forgeBots || [],
    // Not part of the forge interface: open edit pull requests, for the site plug-in's proposed edits.
    pulls: async () => ((await open()).pulls || []).slice().sort(byUpdated),
  });
})();
