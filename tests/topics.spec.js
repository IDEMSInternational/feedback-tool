// Topics (the topics option): a translated book's feedback about its content goes to one repository, and about its
// translation to another. Both repositories number their issues from 100, so reading the wrong one shows up as the
// wrong comments.
const { test, expect, decode, block, dialog, inFeedbackMode, comment, cards, send, thanked } = require("./fixtures");

const A = "demo/plain", B = "demo/plain-fr", PAGE = "plain/index.html";
const TOPICS = [
  { id: "content", label: "Something about the content", short: "About the content", repository: A, payload: { about: "content" } },
  { id: "translation", label: "Something about the translation", short: "About the translation", repository: B, payload: { about: "translation", lang: "fr" } },
];
const tags = page => page.locator(".fb-card:not(.fb-other):not(.fb-composer)").evaluateAll(cs => cs.map(c =>
  `${(c.querySelector(".fb-tag-about") || {}).textContent || "-"}: ${c.querySelector(".fb-text").textContent}`).sort());
test.use({ options: { topics: TOPICS } });

test.describe("anonymous", () => {
  test.use({ identity: { via: "anon", name: "" } });

  test("each topic's comments go to its own repository, each with a private link", async ({ page, forge }) => {
    await inFeedbackMode(page, PAGE);
    await comment(page, "[data-part=sources-1]", "Content comment");
    await comment(page, "[data-part=sources-2]", "Translation comment", { about: "translation" });
    await comment(page, "[data-part=title]", "Second translation comment");   // starts on the topic used last
    expect(await tags(page)).toEqual(["About the content: Content comment", "About the translation: Second translation comment", "About the translation: Translation comment"]);
    await page.click("[data-fbbar=send]");
    await expect(dialog(page).locator("h3.fb-group")).toHaveText([`About the content → ${A}`, `About the translation → ${B}`]);
    await dialog(page).locator("[data-r=send]").click();
    await thanked(page);
    expect(forge.relayPosts()).toHaveLength(2);
    expect(forge.issue(A, 100).body).toContain("Content comment");
    expect(forge.issue(A, 100).body).not.toContain("Translation comment");
    const fr = decode(forge.issue(B, 100).body);
    expect([fr.about, fr.lang, fr.comments.length, fr.comments.some(c => "about" in c)]).toEqual(["translation", "fr", 2, false]);
    expect(forge.issue(B, 100).body.split("\n")[0]).toBe("**Feedback on Rivers** · About the translation");
    const links = await dialog(page).locator(".fb-linkbox input").evaluateAll(xs => xs.map(x => x.value));
    expect(links).toEqual([expect.stringMatching(/#fb=content\.100-beef100$/), expect.stringMatching(/#fb=translation\.100-beef100$/)]);
  });

  test("the translation's private link reads only the translation repository", async ({ page, forge }) => {
    const data = { version: 1, kind: "feedback", page: "index.html", from: { via: "anon", name: "" }, about: "translation", lang: "fr",
      comments: [{ id: "t1", target: "sources-2", where: "x", text: "Translation comment" }] };
    forge.addIssue(A, { title: "[feedback] Rivers: content", user: "demo-bot", body: `Page: [index.html](x)\n\n${block({ ...data, about: "content", comments: [{ id: "c1", target: "intro", where: "x", text: "Content comment" }] })}` });
    forge.addIssue(B, { title: "[feedback] Rivers: translation", user: "demo-bot", body: `Page: [index.html](x)\n\n${block(data)}` });
    forge.keys[`${B}#100`] = "beef100";
    await page.goto(`${PAGE}#fb=translation.100-beef100`); await page.waitForSelector("[data-fbbar=send]");
    expect(await tags(page)).toEqual(["About the translation: Translation comment"]);
    const reads = forge.log.filter(l => /\/issues\/100/.test(l.path));
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every(l => l.path.includes(B))).toBe(true);
    await comment(page, "[data-part=intro]", "Added from the link", { about: "translation" });
    await send(page); await thanked(page);
    expect(forge.issue(B, 100).comments).toHaveLength(1);
    expect(forge.issue(A, 100).comments).toHaveLength(0);
  });

  test("others' feedback comes from both repositories", async ({ page, forge }) => {
    const issue = (repo, text) => forge.addIssue(repo, { title: `[feedback] Rivers: ${text}`, user: "someone",
      body: `Page: [index.html](x)\n\n${block({ version: 1, kind: "feedback", page: "index.html", from: { via: "github", user: "someone" }, comments: [{ id: text, target: "intro", where: "x", text }] })}` });
    issue(A, "In English"); issue(B, "En français");
    await inFeedbackMode(page, PAGE);
    await page.click("[data-fbbar=others]");
    const search = forge.log.find(l => l.path === "/search/issues");
    expect(search.query).toContain(`repo:${A}`);
    expect(search.query).toContain(`repo:${B}`);
    const items = page.locator("dialog.fb-pick[open] .fb-pick-list li");
    await expect(items).toHaveCount(2);
    await expect(items.filter({ hasText: `${A}#100` })).toHaveCount(1);
    await expect(items.filter({ hasText: `${B}#100` })).toHaveCount(1);
    await page.locator("dialog.fb-pick[open] [data-p=all]").click();
    await page.locator("dialog.fb-pick[open] [data-p=show]").click();
    await expect(page.locator(".fb-card.fb-other")).toHaveCount(2);
    expect((await page.locator(".fb-card.fb-other .fb-text").allTextContents()).sort()).toEqual(["En français", "In English"]);
  });
});

test.describe("with a GitHub account", () => {
  test.use({ identity: { via: "github", user: "someone" } });

  test("one pre-filled page per repository, each with its own comments", async ({ page, github }) => {
    await inFeedbackMode(page, PAGE);
    await comment(page, "[data-part=sources-1]", "Signed-in content", { about: "content" });
    await comment(page, "[data-part=sources-2]", "Signed-in translation", { about: "translation" });
    await send(page);
    await dialog(page).locator("[data-r=next]").click();
    await expect(dialog(page).locator("[data-r=sentdone]")).toBeVisible();
    expect(github.opened.map(u => new URL(u).origin + new URL(u).pathname)).toEqual([`https://github.com/${A}/issues/new`, `https://github.com/${B}/issues/new`]);
    const bodies = github.opened.map(u => new URL(u).searchParams.get("body"));
    expect(bodies[0]).toContain("Signed-in content"); expect(bodies[0]).not.toContain("Signed-in translation");
    expect(bodies[1]).toContain("Signed-in translation");
  });
});
