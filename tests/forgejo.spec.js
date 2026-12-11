// A site whose repository is on a Forgejo host (tests/demo/forgejo/), started by web/start.js from the page's script
// tag. Forgejo's API can't be read from a page, so the Forgejo plug-in (web/plugins/forgejo.js) reads open feedback
// from the site's open.json, and people send through Forgejo's pre-filled new-issue page or the relay.
const { test, expect, decode, block, RELAY, fab, dialog, inFeedbackMode, comment, cards, send, thanked } = require("./fixtures");

const PAGE = "forgejo/index.html", REPO = "demo/ponds", WEB = "https://forgejo.example";
const HERE = "http://127.0.0.1:8123";
const feedbackIssue = (forge, { page = "index.html", user = "someone", from = { via: "forgejo", user }, comments }) =>
  forge.addIssue(REPO, { title: `[feedback] Ponds: ${comments[0].text}`, user,
    body: `Page: [${page}](${HERE}/tests/demo/forgejo/${page})\n\n${block({ version: 1, kind: "feedback", page, from, comments })}` });

// The site's open.json, as if the site had just been built, and nothing asked of Forgejo itself.
test.beforeEach(async ({ context, forge }) => {
  await context.route("**/tests/demo/forgejo/open.json", route => route.fulfill({ json: forge.openJSON(WEB, [REPO]) }));
});
test.afterEach(({ forge }) => {
  expect(forge.log.filter(l => l.host === "forgejo.example"), "requests to Forgejo").toEqual([]);
});

test("the script tag's settings start the tool, and the entry dialog names the Forgejo host", async ({ page }) => {
  await page.goto(PAGE);
  await expect(fab(page)).toBeVisible();
  expect(await page.evaluate(() => ({ ...FeedbackTool.config }))).toEqual({
    repository: REPO, root: `${HERE}/tests/demo/forgejo/`, site: `${HERE}/tests/demo/plain/site.js`,
    forge: `${HERE}/web/plugins/forgejo.js`, forgeURL: WEB, openFeedback: `${HERE}/tests/demo/forgejo/open.json`,
    feedbackEndpoint: RELAY, feedbackBot: "demo-bot", showOpenFeedback: true, markers: "touch",
  });
  await expect(page.locator("link[rel=stylesheet][href$='/web/feedback.css']")).toHaveCount(1);

  await fab(page).click();
  const gate = page.locator("dialog.fb-gate[open]");
  await expect(gate).toContainText("forgejo.example username");
  await expect(gate.locator(`a[href="${WEB}/user/login"]`)).toBeVisible();
  await page.fill("dialog.fb-gate input[name=u]", "tester");
  await page.click("dialog.fb-gate button[type=submit]");
  await expect(page.locator("[data-fbbar=send]")).toBeVisible();
});

test.describe("with a Forgejo account", () => {
  test.use({ identity: { via: "forgejo", user: "tester" } });

  test("feedback opens Forgejo's pre-filled new-issue page; once it's sent, those comments are done with", async ({ page, github: pages }) => {
    await inFeedbackMode(page, PAGE);
    await comment(page, "[data-part=life-1]", "About frogs");
    await send(page);
    await expect(dialog(page).locator("h2")).toHaveText("Almost done");
    await expect(dialog(page)).toContainText("forgejo.example has opened in a new tab");
    const first = new URL(pages.opened[0]);
    expect(first.origin + first.pathname).toBe(`${WEB}/${REPO}/issues/new`);
    expect(first.searchParams.get("title")).toMatch(/^\[feedback\] Ponds: /);
    const data = decode(first.searchParams.get("body"));
    expect(data.from).toEqual({ via: "forgejo", user: "tester" });
    expect(data.comments.map(c => [c.target, c.text])).toEqual([["life-1", "About frogs"]]);

    // Forgejo can't be asked for the new issue, so later comments are new feedback, not added to it.
    await dialog(page).locator("[data-r=sentkeep]").click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    expect(await cards(page)).toEqual([]);
    await comment(page, "[data-part=intro]", "About ponds");
    await send(page);
    await expect(dialog(page).locator("h2")).toHaveText("Almost done");
    const second = decode(new URL(pages.opened[1]).searchParams.get("body"));
    expect(second.follows).toBeUndefined();
    expect(second.comments.map(c => c.text)).toEqual(["About ponds"]);
  });
});

// In a browser that doesn't know the reader yet.
test("a private link brings anonymous feedback back from open.json, and more is added to it through the relay", async ({ page, forge }) => {
  const first = { id: "c1", target: "life-2", where: "Paragraph", text: "Sent from my phone" };
  const n = feedbackIssue(forge, { user: "demo-bot", from: { via: "anon", name: "Pat" }, comments: [first] });
  // Pat added to it later, through the relay: a comment by its account, with all of Pat's comments so far.
  forge.issue(REPO, n).comments.push({ user: { login: "demo-bot" }, body: block({ version: 1, kind: "feedback", page: "index.html", follows: n,
    from: { via: "anon", name: "Pat" }, comments: [first, { id: "c2", target: "intro", where: "Paragraph", text: "And later" }] }) });
  forge.keys[`${REPO}#${n}`] = "5ec7e7";

  await page.goto(`${PAGE}#fb=${n}-5ec7e7`); await page.waitForSelector("[data-fbbar=send]");
  expect(await cards(page)).toEqual(["And later", "Sent from my phone"]);
  await comment(page, "[data-part=life-1]", "Added on my laptop");
  await send(page); await thanked(page);
  const sent = JSON.parse(forge.relayPosts()[0].body);
  expect([sent.repository, sent.follows, sent.key]).toEqual([REPO, n, "5ec7e7"]);
  expect(decode(sent.body).comments.map(c => c.text)).toEqual(["Sent from my phone", "And later", "Added on my laptop"]);
});

test.describe("others' feedback", () => {
  test.use({ identity: { via: "forgejo", user: "reader2" } });

  test("is read from open.json and shown beside its parts; other pages' isn't", async ({ page, forge }) => {
    feedbackIssue(forge, { comments: [{ id: "x", target: "life-1", where: "Paragraph", text: "On the ponds page" }] });
    feedbackIssue(forge, { page: "other.html", comments: [{ id: "y", target: "intro", where: "Paragraph", text: "On another page" }] });
    await inFeedbackMode(page, PAGE);
    await page.click("[data-fbbar=others]");
    const picker = page.locator("dialog.fb-pick[open]");
    await expect(picker.locator(".fb-pick-list li")).toHaveCount(1);
    await picker.locator("[data-p=all]").click();
    await picker.locator("[data-p=show]").click();
    const card = page.locator(".fb-card.fb-other");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("On the ponds page");
    expect(await card.evaluate(c => c.closest(".fb-stack").previousElementSibling.dataset.part)).toBe("life-1");
  });

  test("when open.json can't be read, the list says so", async ({ page, context }) => {
    await context.route("**/tests/demo/forgejo/open.json", route => route.abort());
    await inFeedbackMode(page, PAGE);
    await page.click("[data-fbbar=others]");
    await expect(page.locator("dialog.fb-pick[open]")).toContainText(/couldn't|can't|try again/i);
  });
});
