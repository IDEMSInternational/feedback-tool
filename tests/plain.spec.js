// The tool's own behaviour, on the plain demo site (tests/demo/plain/): what any site gets.
const { test, expect, decode, block, fab, dialog, inFeedbackMode, comment, commentOnWords, cards, send, thanked } = require("./fixtures");

const PAGE = "plain/index.html", REPO = "demo/plain";

test("the 💬 button opens the entry dialog, which checks a GitHub username", async ({ page }) => {
  await page.goto(PAGE);
  await expect(fab(page)).toHaveText("💬 Feedback and comments");
  await fab(page).click();
  await expect(page.locator("dialog.fb-gate[open]")).toBeVisible();
  await page.fill("dialog.fb-gate input[name=u]", "nobody-at-all");
  await page.click("dialog.fb-gate button[type=submit]");
  await expect(page.locator("dialog.fb-gate[open]")).toContainText("nobody-at-all");
  await expect(page.locator("[data-fbbar=send]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.fb-gate[open]")).toHaveCount(0);
  await fab(page).click();
  await page.fill("dialog.fb-gate input[name=u]", "@tester");
  await page.click("dialog.fb-gate button[type=submit]");
  await expect(page.locator("[data-fbbar=send]")).toBeVisible();
});

test.describe("anonymous feedback", () => {
  test.use({ identity: { via: "anon", name: "Ann" } });

  test("comments on parts and on words go to the relay, with a private link", async ({ page, forge }) => {
    await inFeedbackMode(page, PAGE);
    await comment(page, "[data-part=sources-1]", "A comment on a paragraph");
    await commentOnWords(page, "[data-part=mouths-1]", "sand and mud", "A comment on some words");
    await comment(page, "[data-part=fig-delta]", "A comment on a figure");
    expect(await cards(page)).toEqual(["A comment on a paragraph", "A comment on a figure", "A comment on some words"]);

    await send(page);
    await thanked(page);
    const [post] = forge.relayPosts(), sent = JSON.parse(post.body);
    expect(sent.repository).toBe(REPO);
    expect(sent.title).toMatch(/^\[feedback\] Rivers: /);
    expect(sent.body).toContain("Page: [index.html](http://127.0.0.1:8123/tests/demo/plain/index.html)");
    const data = decode(sent.body);
    expect(data.from).toEqual({ via: "anon", name: "Ann" });
    expect(data.comments.map(c => c.target)).toEqual(["sources-1", "mouths-1", "fig-delta"]);
    expect(data.comments[1].quote.exact).toBe("sand and mud");
    expect(data.comments.map(c => c.where)).toEqual(["Paragraph in “Where rivers start”", "Paragraph in “Where rivers end”", "Figure: a delta"]);
    await expect(dialog(page).locator(".fb-linkbox input")).toHaveValue(/#fb=100-beef100$/);

    // More feedback later is added to the same issue, as a comment.
    await dialog(page).locator("[data-r=back]").click();
    await comment(page, "[data-part=intro]", "One more thing");
    await send(page);
    await thanked(page);
    const again = JSON.parse(forge.relayPosts()[1].body);
    expect([again.follows, again.key]).toEqual([100, "beef100"]);
    expect(forge.issue(REPO, 100).comments).toHaveLength(1);
    expect(decode(forge.issue(REPO, 100).comments[0].body).comments.map(c => c.text)).toContain("One more thing");
  });
});

// In a browser that doesn't know the reader yet.
test("a private link brings the feedback back in another browser, and more is added to the same issue", async ({ page, forge }) => {
  const n = forge.addIssue(REPO, { title: "[feedback] Rivers: About sources", user: "demo-bot",
    body: `Page: [index.html](http://127.0.0.1:8123/tests/demo/plain/index.html)\n\n${block({ version: 1, kind: "feedback", page: "index.html", from: { via: "anon", name: "Pat" },
      comments: [{ id: "c1", target: "sources-1", where: "Paragraph", text: "Sent from my phone" }] })}` });
  forge.keys[`${REPO}#${n}`] = "5ec7e7";
  await page.goto(`${PAGE}#fb=${n}-5ec7e7`); await page.waitForSelector("[data-fbbar=send]");
  expect(await cards(page)).toEqual(["Sent from my phone"]);
  await comment(page, "[data-part=intro]", "Added on my laptop");
  await send(page); await thanked(page);
  expect(forge.issue(REPO, n).comments).toHaveLength(1);
  expect(decode(forge.issue(REPO, n).comments[0].body).comments.map(c => c.text).sort()).toEqual(["Added on my laptop", "Sent from my phone"]);
});

test.describe("anonymous feedback, continued", () => {
  test.use({ identity: { via: "anon", name: "" } });

  test("comments not sent yet are kept in the browser, and can be changed and deleted", async ({ page }) => {
    await inFeedbackMode(page, PAGE);
    await comment(page, "[data-part=intro]", "First draft");
    await comment(page, "[data-part=sources-2]", "Second draft");
    await page.reload(); await page.waitForSelector("[data-fbbar=send]");
    expect(await cards(page)).toEqual(["First draft", "Second draft"]);
    await page.locator(".fb-card:not(.fb-other)", { hasText: "First draft" }).locator("[data-fb=edit]").click();
    await page.fill(".fb-composer textarea", "Changed draft");
    await page.click(".fb-composer [data-fb=save]");
    await page.locator(".fb-card:not(.fb-other)", { hasText: "Second draft" }).locator("[data-fb=del]").click();
    await page.reload(); await page.waitForSelector("[data-fbbar=send]");
    expect(await cards(page)).toEqual(["Changed draft"]);
    // Each page keeps its own.
    await page.goto("plain/second.html?feedback"); await page.waitForSelector("[data-fbbar=send]");
    expect(await cards(page)).toEqual([]);
  });


  test("when the relay fails, the comments stay, not sent", async ({ page, forge }) => {
    forge.relayFails = true;
    await inFeedbackMode(page, PAGE);
    await comment(page, "[data-part=intro]", "Kept for later");
    await send(page);
    await expect(dialog(page).locator("h2")).toHaveText("That didn't work");
    await dialog(page).locator("[data-r=back]").click();
    await expect(page.locator(".fb-card:not(.fb-other)", { hasText: "Kept for later" })).toContainText("not sent yet");
  });
});

test.describe("with a GitHub account", () => {
  test.use({ identity: { via: "github", user: "tester" } });

  test("feedback opens a pre-filled new-issue page, and later feedback follows it", async ({ page, github, forge }) => {
    github.who = "tester";
    await inFeedbackMode(page, PAGE);
    await comment(page, "[data-part=sources-1]", "From my account");
    await send(page);
    await expect(dialog(page).locator("h2")).toHaveText("Almost done");
    const first = new URL(github.opened[0]);
    expect(first.origin + first.pathname).toBe(`https://github.com/${REPO}/issues/new`);
    expect(first.searchParams.get("title")).toMatch(/^\[feedback\] Rivers: /);
    const data = decode(first.searchParams.get("body"));
    expect(data.from).toEqual({ via: "github", user: "tester" });
    expect(data.comments.map(c => [c.target, c.text])).toEqual([["sources-1", "From my account"]]);

    // "I've sent it: keep going" finds the new issue, so the next feedback follows it.
    await dialog(page).locator("[data-r=sentkeep]").click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(page.locator(".fb-bar")).toContainText("#100");
    await comment(page, "[data-part=intro]", "And another thing");
    await send(page);
    await expect(dialog(page).locator("h2")).toHaveText("Almost done");
    const second = decode(new URL(github.opened[1]).searchParams.get("body"));
    expect(second.follows).toBe(100);
    expect(second.comments.map(c => c.text)).toContain("And another thing");
  });

  test("feedback too long for a link is copied, to paste on GitHub", async ({ page, github, clipboard }) => {
    await inFeedbackMode(page, PAGE);
    await comment(page, "[data-part=intro]", "Long ".repeat(1500).trim());
    await send(page);
    await expect(dialog(page)).toContainText("copied");
    expect(new URL(github.opened[0]).searchParams.get("body")).toMatch(/^Paste your feedback here/);
    expect(decode(clipboard.at(-1)).comments[0].text).toMatch(/^Long Long/);
  });
});

test.describe("others' feedback", () => {
  test.use({ identity: { via: "github", user: "reader2" } });

  test("open feedback on this page is listed and shown beside its parts; other pages' isn't", async ({ page, forge }) => {
    const issue = (page, target, text) => forge.addIssue(REPO, { title: `[feedback] ${page}: ${text}`, user: "someone",
      body: `Page: [${page}](http://example.org/${page})\n\n${block({ version: 1, kind: "feedback", page, from: { via: "github", user: "someone" }, comments: [{ id: "x", target, where: "Paragraph", text }] })}` });
    issue("index.html", "sources-2", "On the rivers page");
    issue("second.html", "intro", "On the lakes page");
    await inFeedbackMode(page, PAGE);
    await page.click("[data-fbbar=others]");
    const picker = page.locator("dialog.fb-pick[open]");
    await expect(picker.locator(".fb-pick-list li")).toHaveCount(1);
    await expect(picker).toContainText("#100");
    await picker.locator("[data-p=all]").click();
    await picker.locator("[data-p=show]").click();
    const card = page.locator(".fb-card.fb-other");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("On the rivers page");
    expect(await card.evaluate(c => c.closest(".fb-stack").previousElementSibling.dataset.part)).toBe("sources-2");
  });

  test("when GitHub can't be reached, the list says so", async ({ page, forge }) => {
    forge.githubDown = true;
    await inFeedbackMode(page, PAGE);
    await page.click("[data-fbbar=others]");
    await expect(page.locator("dialog.fb-pick[open]")).toContainText(/couldn't|can't|try again/i);
  });
});

test.describe("on a phone", () => {
  test.use({ identity: { via: "anon", name: "" }, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, options: { markers: "touch" } });

  test("markers beside the parts, and the bar above the site's bottom toolbar", async ({ page }) => {
    await page.goto(PAGE);
    const toolbar = await page.locator(".demo-toolbar").boundingBox();
    const button = await fab(page).boundingBox();
    expect(button.y + button.height).toBeLessThanOrEqual(toolbar.y + 0.5);
    await fab(page).tap();
    await page.waitForSelector("[data-fbbar=send]");
    await expect(page.locator(".fb-marker").first()).toBeVisible();
    const bar = await page.locator(".fb-bar").boundingBox();
    expect(bar.y + bar.height).toBeLessThanOrEqual(toolbar.y + 0.5);
    const marker = page.locator(".fb-marker").first();
    await marker.scrollIntoViewIfNeeded();
    await marker.tap();
    await expect(page.locator(".fb-composer, .fb-chooser").first()).toBeVisible();
  });
});
