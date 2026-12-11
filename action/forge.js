// What the feedback Action and the open.json writer need from a forge, on GitHub or on Forgejo: read, comment on,
// label and close issues. It needs nothing but Node 18 or later.
"use strict";

const NAME = { github: "GitHub", forgejo: "Forgejo" };
const PAGE = { github: 100, forgejo: 50 };

class ForgeError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

// The forge a workflow runs on: FEEDBACK_FORGE ("github" or "forgejo") if it is set, otherwise GitHub when the server
// is github.com, and Forgejo when it is anything else.
function forgeOf(env = process.env) {
  const named = String(env.FEEDBACK_FORGE || "").trim().toLowerCase();
  if (named) {
    if (!NAME[named]) throw new Error(`FEEDBACK_FORGE is "${env.FEEDBACK_FORGE}": it can be github or forgejo`);
    return named;
  }
  const server = String(env.GITHUB_SERVER_URL || "https://github.com").replace(/\/+$/, "");
  return server === "https://github.com" ? "github" : "forgejo";
}

// The forge's API, as a workflow on it sees it.
function apiOf(forge, env = process.env) {
  if (forge === "github") return env.GITHUB_API_URL || "https://api.github.com";
  if (!env.GITHUB_SERVER_URL) throw new Error("GITHUB_SERVER_URL is not set");
  return `${env.GITHUB_SERVER_URL.replace(/\/+$/, "")}/api/v1`;
}

// A client for one forge's API and one token. A token of null or undefined makes an anonymous client, which can read
// public repositories only; an empty one is refused, as a likely mistake. `repo` arguments are "owner/name".
function client({ forge, api, token, retries = 2, retryDelay = 3000 }) {
  if (!NAME[forge]) throw new Error(`unknown forge "${forge}"`);
  if (token === "") throw new Error("the token is empty");
  const base = api.replace(/\/+$/, ""), name = NAME[forge], github = forge === "github";
  const auth = token == null ? {} : { Authorization: github ? `Bearer ${token}` : `token ${token}` };
  const headers = github
    ? { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "feedback-tool", ...auth }
    : { Accept: "application/json", ...auth };

  async function request(method, path, action, body) {
    // A busy server can time out a read. A GET is retried, as it is safe to repeat; a write could be duplicated.
    const attempts = 1 + (method === "GET" ? retries : 0);
    let res;
    for (let attempt = 1; ; attempt++) {
      try {
        res = await fetch(base + path, {
          method, headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
          body: body ? JSON.stringify(body) : undefined,
        });
        if (![502, 503, 504].includes(res.status) || attempt >= attempts) break;
      } catch (err) {
        if (attempt >= attempts) throw new ForgeError(`${name}: ${action}: ${err.message}`);
      }
      await new Promise(r => setTimeout(r, retryDelay * attempt));
    }
    const text = await res.text();
    if (!res.ok) throw new ForgeError(`${name} refused to ${action} (${res.status}): ${text.slice(0, 300)}`, res.status);
    return text ? JSON.parse(text) : null;
  }

  async function paged(path, action, params = "") {
    const out = [], size = PAGE[forge];
    for (let page = 1; ; page++) {
      const batch = await request("GET", `${path}?${params}${params ? "&" : ""}${github ? "per_page" : "limit"}=${size}&page=${page}`, action);
      if (!Array.isArray(batch) || !batch.length) return out;
      out.push(...batch);
      if (batch.length < size) return out;
    }
  }

  const issue = d => ({
    number: d.number, title: d.title || "", body: d.body || "", url: d.html_url || "", state: d.state || "",
    author: (d.user || {}).login || "", created: d.created_at || "", updated: d.updated_at || "",
    pull: !!d.pull_request,
  });

  return {
    forge,
    getIssue: async (repo, n) => issue(await request("GET", `/repos/${repo}/issues/${n}`, `read issue ${n}`)),
    // Open issues, without pull requests (GitHub lists both together).
    listIssues: async repo => (await paged(`/repos/${repo}/issues`, "list issues", `state=open${github ? "" : "&type=issues"}`))
      .map(issue).filter(i => !i.pull),
    listComments: async (repo, n) => (await paged(`/repos/${repo}/issues/${n}/comments`, `list issue ${n}'s comments`))
      .map(c => ({ author: (c.user || {}).login || "", body: c.body || "", created: c.created_at || "" })),
    comment: async (repo, n, body) => { await request("POST", `/repos/${repo}/issues/${n}/comments`, `comment on issue ${n}`, { body }); },
    closeIssue: async (repo, n) => { await request("PATCH", `/repos/${repo}/issues/${n}`, `close issue ${n}`, { state: "closed" }); },
    // Puts the label on an issue, creating it in the repository first if it isn't there.
    async addLabel(repo, n, label, { color = "fbca04", description = "" } = {}) {
      if (github) {
        try {
          await request("POST", `/repos/${repo}/labels`, "create a label", { name: label, color, description });
        } catch (err) {
          if (err.status !== 422) throw err;   // 422: it is there already
        }
        await request("POST", `/repos/${repo}/issues/${n}/labels`, `label issue ${n}`, { labels: [label] });
        return;
      }
      // Forgejo takes labels by id.
      let found = (await paged(`/repos/${repo}/labels`, "list labels")).find(l => l.name === label);
      if (!found) found = await request("POST", `/repos/${repo}/labels`, "create a label", { name: label, color: `#${color}`, description });
      await request("POST", `/repos/${repo}/issues/${n}/labels`, `label issue ${n}`, { labels: [found.id] });
    },
  };
}

module.exports = { client, forgeOf, apiOf, ForgeError };
