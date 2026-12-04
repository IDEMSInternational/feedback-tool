// Handles a feedback issue ("[feedback] …") when it is opened, on GitHub or Forgejo. Run by action.yml, beside this
// file (see README.md there).
// - Labels it "feedback", and thanks the person who sent it.
// - If it is more feedback from the same person ("follows" in its feedback-v1 block) and their earlier issue is still
//   open, copies it into that issue as a comment and closes this one, so each person's feedback stays in one place.
// Issues are never turned into pull requests. The issue is untrusted text: it is only parsed, never run.
//
// Environment: GITHUB_EVENT_PATH and GITHUB_REPOSITORY, as a workflow has them; FEEDBACK_TOKEN, a token that can
// label, comment on and close the repository's issues; optionally FEEDBACK_FORGE (see forge.js), and DRY_RUN, which
// reads but changes nothing.
"use strict";
const fs = require("fs");
const zlib = require("zlib");
const forges = require("./forge.js");

const BLOCK = "feedback-v1";
const MAX_BLOCK = 2000000;   // a small block can't inflate into a large one

// The decoded ```name block in an issue's body: null if there is none. Throws if it is there but unreadable.
function readBlock(body, name) {
  const m = String(body || "").match(new RegExp("```" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\n([\\s\\S]*?)\\n```"));
  if (!m) return null;
  return JSON.parse(zlib.inflateRawSync(Buffer.from(m[1].trim(), "base64url"), { maxOutputLength: MAX_BLOCK }).toString("utf8"));
}

// Labels the event's issue, or adds it to the earlier one it follows. Returns what it did.
async function handleFeedback(event, repo, client, { dry = false } = {}) {
  const issue = event.issue || {}, number = issue.number, author = (issue.user || {}).login || "";
  if (!String(issue.title || "").startsWith("[feedback]")) return `#${number} isn't feedback`;
  let payload = null;
  try { payload = readBlock(issue.body, BLOCK); } catch (_) { /* unreadable: treated as new feedback */ }
  const f = payload && typeof payload === "object" ? payload.follows : null;
  const follows = Number.isSafeInteger(f) && f > 0 && f !== number ? f : null;

  if (follows) {
    let target = null;
    try { target = await client.getIssue(repo, follows); } catch (_) { /* gone, or never there */ }
    if (target && !target.pull && target.state === "open" && target.title.startsWith("[feedback]")
        && target.author.toLowerCase() === author.toLowerCase()) {
      if (dry) return `would add #${number} to #${follows}`;
      await client.comment(repo, follows, `${issue.body || ""}\n\n<sub>Sent as #${number}.</sub>`);
      await client.comment(repo, number, `✅ Added to #${follows}, so all of this feedback stays in one place. Closing this one.`);
      await client.closeIssue(repo, number);
      return `added #${number} to #${follows}`;
    }
  }

  if (dry) return `would label #${number}`;
  await client.addLabel(repo, number, "feedback", { color: "fbca04", description: "Feedback from the website" });
  const extra = follows ? `\n\n_This couldn't be added to #${follows} (it may have been closed), so it starts new feedback._` : "";
  await client.comment(repo, number, "Thank you for your feedback! The team will look at it, and it stays open here until they have."
    + `${extra}\n\nTo add more, use the 💬 Feedback and comments button on the page again: it will be added here.`);
  return `labelled #${number}`;
}

async function main(env = process.env) {
  const dry = !!env.DRY_RUN;
  if (!env.FEEDBACK_TOKEN && !dry) throw new Error("FEEDBACK_TOKEN is not set");
  const forge = forges.forgeOf(env);
  const client = forges.client({ forge, api: forges.apiOf(forge, env), token: env.FEEDBACK_TOKEN || null });
  const event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  console.log(await handleFeedback(event, env.GITHUB_REPOSITORY, client, { dry }));
}

if (require.main === module) main().catch(err => { console.error(err.message); process.exitCode = 1; });

module.exports = { handleFeedback, readBlock };
