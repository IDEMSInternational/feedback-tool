// Writes open.json: the feedback that is open on a site's repository, for pages that can't ask the forge themselves.
// Forgejo, for one, doesn't let pages on other sites read its API (see web/plugins/forgejo.js, which reads the file).
// Run it when the site is built, on GitHub or Forgejo:
//
//   node action/open-json.js --out <file> [--topics owner/name,...] [--repository owner/name]
//
//   --out         where to write it, e.g. the site's copy of the tool: _site/feedback/open.json
//   --topics      for a site whose feedback goes to several repositories (the tool's topics option): the others
//   --repository  the site's repository (default: GITHUB_REPOSITORY)
//
// Environment: FEEDBACK_TOKEN, a token that can read the repository's issues (none: read anonymously, which works for
// a public repository); FEEDBACK_TOPICS_TOKEN, one for the topics' repositories (default: FEEDBACK_TOKEN), which are
// read anonymously if it is refused; and the forge, as in forge.js.
//
// open.json: { generated, repository, issues: [{ repo, number, title, body, user, url, created, updated,
//   comments: [{ user, body }] }] }: every open issue whose title starts "[feedback]", the topics' repositories' first.
// A site can add its own open pull requests of proposed edits as `pulls` (svc's books do; see web/plugins/forgejo.js).
"use strict";
const fs = require("fs");
const path = require("path");
const { parseArgs } = require("util");
const forges = require("./forge.js");

// The open feedback on one repository, each entry tagged with it.
async function openFeedback(repo, client) {
  const issues = [];
  for (const i of await client.listIssues(repo)) {
    if (!i.title.startsWith("[feedback]")) continue;
    const comments = (await client.listComments(repo, i.number)).map(c => ({ user: c.author, body: c.body }));
    issues.push({ repo, number: i.number, title: i.title, body: i.body, user: i.author, url: i.url,
      created: i.created, updated: i.updated, comments });
  }
  return issues;
}

// open.json's contents, and a report of what is in it. The site's own repository has to be read; a topic's that can't
// be, even anonymously, is left out (`missing` in the report), so the site still lists the rest.
async function openJSON({ repository, client, topics = [], topicsClient = client, anonymous = null, log = console.log }) {
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const own = await openFeedback(repository, client), theirs = [], missing = [];
  for (const repo of topics.filter((r, i) => !same(r, repository) && topics.findIndex(t => same(t, r)) === i)) {
    try {
      try {
        theirs.push(...await openFeedback(repo, topicsClient));
      } catch (err) {
        if (!anonymous) throw err;
        log(`reading ${repo} anonymously: ${err.message}`);
        theirs.push(...await openFeedback(repo, anonymous));
      }
    } catch (err) {
      log(`open.json lists nothing from ${repo}: ${err.message}`);
      missing.push(repo);
    }
  }
  const issues = [...theirs, ...own];
  return {
    data: { generated: new Date().toISOString().replace(/\.\d+Z$/, "+00:00"), repository, issues },
    report: { issues: issues.length, ...(missing.length ? { missing } : {}) },
  };
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const { values: o } = parseArgs({ args: argv, options: {
    out: { type: "string" }, repository: { type: "string" }, topics: { type: "string", multiple: true } } });
  const repository = o.repository || env.GITHUB_REPOSITORY;
  if (!o.out || !repository) throw new Error("usage: open-json.js --out <file> [--topics owner/name,...] [--repository owner/name]");
  const topics = (o.topics || []).flatMap(t => t.split(",")).map(t => t.trim()).filter(Boolean);
  const forge = forges.forgeOf(env), api = forges.apiOf(forge, env);
  const make = token => forges.client({ forge, api, token: token || null });
  const topicsToken = env.FEEDBACK_TOPICS_TOKEN || env.FEEDBACK_TOKEN;
  const { data, report } = await openJSON({ repository, topics, client: make(env.FEEDBACK_TOKEN),
    topicsClient: make(topicsToken), anonymous: topicsToken ? make(null) : null });
  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
  fs.writeFileSync(o.out, JSON.stringify(data, null, 1) + "\n");
  console.log(JSON.stringify(report));
}

if (require.main === module) main().catch(err => { console.error(err.message); process.exitCode = 1; });

module.exports = { openJSON, openFeedback };
