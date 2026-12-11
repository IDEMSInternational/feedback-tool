// The PreTeXt plug-in (web/plugins/pretext-site.js), on the demo book built with PreTeXt (tests/demo/built/): once
// with its parts keyed by id, as in the cbc books, and once with svc-ids, as in the stats books.
const crypto = require("crypto");
const { test, expect, decode, block, inFeedbackMode, comment, send, thanked, markersOutOfPlace } = require("./fixtures");

// The svc-id tests/demo/build.py gives a part with this id.
const svcId = id => crypto.createHash("sha1").update(`demo:${id}`).digest("hex").slice(0, 12);
const PAGES = ["frontmatter.html", "preface.html", "ch-shapes.html", "sec-triangles.html", "sec-circles.html", "ch-shapes-end.html"];

// Every part on the page: its key, its name, and whether the key leads back to it. A section is commented on through
// its heading, and so is its title: their cards go after the heading. All a book's authors share the book's key, and
// their cards go after the last of them.
const parts = page => page.evaluate(() => {
  const S = window.PreTeXtFeedbackSite, heading = ":is(.heading, h1, h2, h3, h4, h5, h6)";
  return [...document.querySelectorAll(S.targets)].map(t => {
    const key = S.keyOf(t), at = S.elFor(key);
    const found = at === t || at === t.closest(heading) || (t.matches(".author") && at.matches(".author") && !at.nextElementSibling.matches(".author"));
    return { key, label: S.labelFor(key), found, copy: !!t.closest(":not(details) > .knowl__content") };
  });
});

for (const [book, keyOf] of [["pretext", id => id], ["pretext-svc", svcId]]) test.describe(book, () => {
  const BOOK = `built/${book}/`;
  test.use({ identity: { via: "anon", name: "" } });

  test("every part's key leads back to it, and has a name", async ({ page }) => {
    for (const p of PAGES) {
      await inFeedbackMode(page, BOOK + p);
      const all = await parts(page);
      expect(all.length, p).toBeGreaterThan(0);
      expect(all.filter(x => !x.found), p).toEqual([]);
      expect(all.filter(x => !x.label), p).toEqual([]);
      if (p !== "frontmatter.html") expect(new Set(all.map(x => x.key)).size, `${p}: one key per part`).toBe(all.length);
    }
  });

  test("parts are named as PreTeXt numbers them", async ({ page }) => {
    await inFeedbackMode(page, BOOK + "sec-triangles.html");
    const label = Object.fromEntries((await parts(page)).map(x => [x.key, x.label]));
    expect(label[keyOf("sec-triangles")]).toBe("Section 1.1: Triangles");
    expect(label[keyOf("tri-what")]).toBe("Paragraph in 1.1");
    expect(label[keyOf("sec-triangles-3")]).toBe("Paragraph in 1.1");
    expect(label[keyOf("tri-equilateral")]).toBe("Item 1");
    expect(label[keyOf("tri-equilateral-1")]).toBe("Paragraph in Item 1");
    expect(label[keyOf("fig-triangle")]).toBe("Figure 1.1.1");
    expect(label[keyOf("tab-sides")]).toBe("Table 1.1.2: Sides of each kind of triangle");
    expect(label[keyOf("tri-angles")]).toBe("Paragraphs: Angles: Part 2");
    expect(label[keyOf("tri-quote")]).toBe("Quotation in 1.1");
    expect(label[keyOf("tri-remark")]).toBe("Remark 1.1.3");
    expect(label[keyOf("tri-example")]).toBe("Example 1.1.4: A right triangle");
    expect(label[keyOf("tri-example-p")]).toBe("Paragraph in 1.1.4");
    expect(label[keyOf("tri-exercise")]).toBe("Checkpoint 1.1.5");
    await inFeedbackMode(page, BOOK + "sec-circles.html");
    const circles = Object.fromEntries((await parts(page)).map(x => [x.key, x.label]));
    expect(circles[keyOf("subsec-circle-parts")]).toBe("Subsection 1.2.1: Parts of a circle");
    expect(circles[keyOf("circ-radius")]).toBe("Item in 1.2.1");
    expect(circles[keyOf("circ-area")]).toBe("Paragraph in 1.2.2");
  });

  test("an opened cross-reference is a copy: it isn't commented on, and its part is still found", async ({ page }) => {
    await inFeedbackMode(page, BOOK + "sec-triangles.html");
    const before = await parts(page);
    await page.locator("#tri-see-figure a.xref", { hasText: "Figure" }).click();
    await expect(page.locator(".knowl__content figure")).toBeVisible();
    const after = await parts(page);
    expect(after.filter(x => x.copy)).toEqual([]);
    expect(after.map(x => x.key)).toEqual(before.map(x => x.key));
    expect(await page.evaluate(k => !window.PreTeXtFeedbackSite.elFor(k).closest(":not(details) > .knowl__content"), keyOf("fig-triangle"))).toBe(true);
  });

  test("comments are keyed by the parts' keys, on a page named relative to the book", async ({ page, forge }) => {
    await inFeedbackMode(page, BOOK + "sec-triangles.html");
    await comment(page, "#tri-what", "On a paragraph");
    await comment(page, "#tri-isosceles-1", "On an item");
    await comment(page, "#fig-triangle", "On a figure");
    await comment(page, "#sec-triangles > .heading", "On the section");
    await send(page); await thanked(page);
    const sent = JSON.parse(forge.relayPosts()[0].body);
    expect(sent.repository).toBe("demo/book");
    expect(sent.title).toMatch(/^\[feedback\] Triangles: /);
    expect(sent.body).toContain(`Page: [sec-triangles.html](http://127.0.0.1:8123/tests/demo/${BOOK}sec-triangles.html)`);
    expect(decode(sent.body).comments.map(c => [c.target, c.where])).toEqual([
      [keyOf("tri-what"), "Paragraph in 1.1"], [keyOf("tri-isosceles-1"), "Paragraph in Item 2"],
      [keyOf("fig-triangle"), "Figure 1.1.1"], [keyOf("sec-triangles"), "Section 1.1: Triangles"]]);
  });

  test("a page PreTeXt leaves untitled is named by its place in the contents, or else by the book", async ({ page, forge }) => {
    await inFeedbackMode(page, BOOK + "ch-shapes-intro.html");
    expect(await page.title()).toBe("");
    await comment(page, "#ch-shapes-intro-p", "On the introduction");
    await send(page); await thanked(page);
    const sent = JSON.parse(forge.relayPosts()[0].body);
    expect(sent.title).toBe("[feedback] Introduction (Shapes): On the introduction");
    expect(sent.body).toContain("**Feedback on Introduction (Shapes)**");
    expect(decode(sent.body).comments[0].where).toBe("Paragraph in Introduction (Shapes)");
    await inFeedbackMode(page, BOOK + "ch-shapes-end.html");
    expect((await parts(page)).find(x => x.key === keyOf("ch-shapes-end-p")).label).toBe("Paragraph in Conclusion (Shapes)");
    // An interactive's page of its own has no contents.
    await page.evaluate(() => document.getElementById("ptx-toc").remove());
    expect(await page.evaluate(() => window.PreTeXtFeedbackSite.pageTitle())).toBe("Shapes for Everyone");
  });

  test("others' feedback goes after its parts, and a section's after its heading", async ({ page, forge }) => {
    forge.addIssue("demo/book", { title: "[feedback] Triangles: two things", user: "someone",
      body: `Page: [sec-triangles.html](https://example.org/book/sec-triangles.html)\n\n${block({ version: 1, kind: "feedback", page: "sec-triangles.html", from: { via: "github", user: "someone" },
        comments: [{ id: "a", target: keyOf("tri-kinds"), where: "x", text: "About the list" }, { id: "b", target: keyOf("sec-triangles"), where: "x", text: "About the section" }] })}` });
    await inFeedbackMode(page, BOOK + "sec-triangles.html");
    await page.click("[data-fbbar=others]");
    await page.locator("dialog.fb-pick[open] [data-p=all]").click();
    await page.locator("dialog.fb-pick[open] [data-p=show]").click();
    await expect(page.locator(".fb-card.fb-other")).toHaveCount(2);
    const after = text => page.locator(".fb-card.fb-other", { hasText: text }).evaluate(c => {
      const prev = c.closest(".fb-stack").previousElementSibling; return prev.id || prev.className;
    });
    expect(await after("About the list")).toBe("tri-kinds");
    expect(await after("About the section")).toMatch(/heading/);
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("the 💬 button, the bar and markers sit above PreTeXt's toolbar", async ({ page }) => {
      await page.goto(BOOK + "sec-triangles.html");
      const toolbar = await page.evaluate(() => document.querySelector(".ptx-navbar").getBoundingClientRect().top);
      const fab = await page.locator(".fb-fab").boundingBox();
      expect(fab.y + fab.height).toBeLessThanOrEqual(toolbar + 0.5);
      await inFeedbackMode(page, BOOK + "sec-triangles.html");
      const bar = await page.locator(".fb-bar").boundingBox();
      expect(bar.y + bar.height).toBeLessThanOrEqual(toolbar + 0.5);
      expect(await page.locator(".fb-marker").count()).toBeGreaterThan(10);
      const marker = page.locator(".fb-marker").nth(3);
      await marker.scrollIntoViewIfNeeded();
      await marker.tap();
      await expect(page.locator(".fb-composer, .fb-chooser").first()).toBeVisible();
    });

    test("every marker is level with its parts, even for a part that is behind PreTeXt's toolbar when they're placed", async ({ page }) => {
      await page.goto(BOOK + "sec-triangles.html");
      // The table just behind the toolbar, as a part often is when a page opens.
      await page.evaluate(() => {
        const bar = document.querySelector(".ptx-navbar").getBoundingClientRect(), table = document.getElementById("tab-sides");
        scrollBy(0, table.getBoundingClientRect().top - bar.top - 4);
      });
      await page.locator(".fb-fab").tap();
      await page.waitForSelector(".fb-marker"); await page.waitForTimeout(300);
      expect(await markersOutOfPlace(page)).toEqual([]);
      // They scroll with the page, and stay level.
      await page.locator("#tab-sides").evaluate(e => e.scrollIntoView({ block: "center" })); await page.waitForTimeout(300);
      expect(await markersOutOfPlace(page)).toEqual([]);
    });
  });
});

test.describe("svc-ids: titles and authors", () => {
  const BOOK = "built/pretext-svc/";
  test.use({ identity: { via: "anon", name: "" } });

  test("a heading's title and the book's authors can be commented on", async ({ page, forge }) => {
    await inFeedbackMode(page, BOOK + "frontmatter.html");
    const front = Object.fromEntries((await parts(page)).map(x => [x.key, x.label]));
    expect(front).toEqual({ [svcId("demo-book:title")]: "Title of the book", [svcId("demo-book")]: "Authors, as part of the book" });
    await inFeedbackMode(page, BOOK + "sec-triangles.html");
    const label = Object.fromEntries((await parts(page)).map(x => [x.key, x.label]));
    expect(label[svcId("sec-triangles:title")]).toBe("Title of Section 1.1");
    expect(label[svcId("tri-example:title")]).toBe("Title of Example 1.1.4");
    await comment(page, "#sec-triangles > .heading .title", "On the title");
    await send(page); await thanked(page);
    expect(decode(JSON.parse(forge.relayPosts()[0].body).body).comments.map(c => [c.target, c.where]))
      .toEqual([[svcId("sec-triangles:title"), "Title of Section 1.1"]]);
  });
});
