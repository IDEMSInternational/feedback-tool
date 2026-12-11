// Google Apps Script web app that turns anonymous feedback from a site into issues, on GitHub or on a Forgejo host.
// Setup: see README.md, beside this file. Only for public repositories: a private site's readers sign in and open
// issues themselves.
//
// Script properties:
//   On GitHub:  GITHUB_TOKEN          a token that can create issues and comments on the repositories below
//               GITHUB_REPOSITORIES   the repositories it may open issues on, "owner/name", comma-separated
//               GITHUB_REPOSITORY     the older setting for a single repository, used when the list isn't set
//   On Forgejo: FORGEJO_URL           e.g. https://git.idems.international. A relay with this set is for Forgejo.
//               FORGEJO_TOKEN         a token for the relay's account that can write issues there, and nothing else
//               FORGEJO_REPOSITORIES, FORGEJO_REPOSITORY   as on GitHub
// A site whose feedback goes to several repositories (the tool's topics option, e.g. a translated book's content and
// its translation) lists them all.
//
// Request (POST, JSON text): { repository?, title, body, follows?, key?, website }
//   - repository: "owner/name", which must be one of the repositories above. Without it, the relay uses its only
//     repository, and refuses if it has more than one.
//   - new feedback: creates an issue and returns { issue, key }. The key lets the same person add to that issue later
//     (it is the secret part of their private link); only its hash is stored here. The site's feedback workflow
//     labels the issue: the relay's account can't, as it isn't a collaborator, and on GitHub asking for a label the
//     repository doesn't have yet makes the whole request fail.
//   - follows + key: adds the body as a comment on that issue and returns { issue }.
// Keys are stored per repository ("key:<owner/name>:<issue>"), so a key only works on the issue it was made for.
// "website" is a honeypot field that real visitors never fill in. Only "[feedback]" titles are accepted, so edits
// always come from a signed-in author.

const MAX_BODY = 60000;
const MAX_PER_10_MIN = 30;
// The first relay, the case studies', stored its keys as "key:<issue>", all of them for this repository.
const OLD_KEYS_REPO = "IDEMSInternational/IDEMS-case-studies";

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (req.website) return reply({ issue: 0 });                       // bot filled in the honeypot: pretend success
    if (typeof req.title !== "string" || typeof req.body !== "string" || !req.title.startsWith("[feedback]")) return reply({ error: "invalid request" });
    if (req.body.length > MAX_BODY) return reply({ error: "feedback too long" });
    if (!withinRateLimit()) return reply({ error: "too many submissions just now, please try again in a few minutes" });
    const props = PropertiesService.getScriptProperties();
    const forge = forgeOf(props);
    const allowed = repositories(props, forge);
    if (!allowed.length) return reply({ error: "not configured" });
    const repo = chooseRepository(req.repository, allowed);
    if (!repo) return reply({ error: "this site can't send feedback to that repository" });
    const keyName = n => `key:${repo}:${n}`;

    if (req.follows) {
      const n = Number(req.follows);
      const old = !forge.forgejo && repo.toLowerCase() === OLD_KEYS_REPO.toLowerCase() ? props.getProperty("key:" + n) : null;
      const stored = props.getProperty(keyName(n)) || old;
      if (!stored || !req.key || stored !== hash(String(req.key))) return reply({ error: "this private link is not valid" });
      call(forge, "post", `/repos/${repo}/issues/${n}/comments`, { body: req.body });
      return reply({ issue: n });
    }

    const issue = call(forge, "post", `/repos/${repo}/issues`, { title: req.title.slice(0, 200), body: req.body });
    const key = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "").slice(0, 8);
    props.setProperty(keyName(issue.number), hash(key));
    return reply({ issue: issue.number, key: key });
  } catch (err) {
    console.error(err);   // the forge's answer, in the script's Executions
    return reply({ error: "something went wrong" });
  }
}

// Where the issues go: Forgejo when FORGEJO_URL is set, otherwise GitHub.
function forgeOf(props) {
  const url = (props.getProperty("FORGEJO_URL") || "").replace(/\/+$/, "");
  return url
    ? { forgejo: true, name: "Forgejo", prefix: "FORGEJO_", api: url + "/api/v1",
        headers: { Authorization: "token " + props.getProperty("FORGEJO_TOKEN"), Accept: "application/json" } }
    : { forgejo: false, name: "GitHub", prefix: "GITHUB_", api: "https://api.github.com",
        headers: { Authorization: "Bearer " + props.getProperty("GITHUB_TOKEN"), Accept: "application/vnd.github+json" } };
}

// The repositories this relay may open issues on, as they were written.
function repositories(props, forge) {
  const list = props.getProperty(forge.prefix + "REPOSITORIES") || props.getProperty(forge.prefix + "REPOSITORY") || "";
  return list.split(",").map(s => s.trim()).filter(Boolean);
}

// The allowed repository a request names (compared without regard to case), or the only one when it names none;
// otherwise null.
function chooseRepository(asked, allowed) {
  if (asked === undefined || asked === null || asked === "") return allowed.length === 1 ? allowed[0] : null;
  if (typeof asked !== "string") return null;
  return allowed.find(r => r.toLowerCase() === asked.trim().toLowerCase()) || null;
}

function call(forge, method, path, payload) {
  const res = UrlFetchApp.fetch(forge.api + path, {
    method: method,
    contentType: "application/json",
    headers: forge.headers,
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) throw new Error(forge.name + " " + res.getResponseCode() + ": " + res.getContentText());
  return JSON.parse(res.getContentText());
}

function withinRateLimit() {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get("count") || 0);
  if (n >= MAX_PER_10_MIN) return false;
  cache.put("count", String(n + 1), 600);
  return true;
}

function hash(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s).map(b => ((b + 256) % 256).toString(16).padStart(2, "0")).join("");
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
