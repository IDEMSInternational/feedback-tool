# Adding the feedback tool to a site

A site needs:

- **A public repository** on GitHub or a Forgejo host, with issues turned on. Feedback arrives there as issues.
- **Permanent ids on the parts people comment on**, so comments stay attached as the site changes. A PreTeXt book has them already: its `xml:id`s, or svc-ids where svc adds them. Any other site needs a small site plug-in of its own for now: see the top of `web/tool.js`, and `tests/demo/plain/site.js` for an example.

## 1. The tool's files

Copy the `web/` folder into the site, for example as `feedback-tool/`. Tagged releases are coming, and so is loading the tool from a CDN.

## 2. The script tag

Every page gets one script tag:

```html
<script src="feedback-tool/start.js" data-repo="owner/name" data-site="pretext"></script>
```

| Attribute | |
|---|---|
| `data-repo` | The repository that receives feedback, `owner/name` |
| `data-site` | The site plug-in: `pretext` for a PreTeXt book, or the address of the site's own |
| `data-root` | Optional: the site's home folder. By default, the page's own folder, as in a PreTeXt book |
| `data-forge` | Optional: the address of the Forgejo host the repository is on, such as `https://git.idems.international`. By default, the repository is on GitHub |
| `data-open` | Optional, with `data-forge`: the site's `open.json` (step 5). By default, `open.json` beside `start.js` |
| `data-relay`, `data-bot` | Optional: the relay for anonymous feedback, and the account it posts as (step 3) |
| `data-markers` | Optional: `touch` (the default) shows a 💬 beside each part on touch screens, `always` on every screen, `no` on none |
| `data-others` | Optional: `no` leaves out the button that shows everyone else's open feedback |

Addresses are relative to the page.

**In a PreTeXt book**, PreTeXt can add a script to every page, but can't give it attributes. So the book has a small script that adds the tag. In `project.ptx`:

```xml
<target name="web" format="html">
  <stringparams html.js.extra="external/feedback-setup.js" />
</target>
```

and in the book's external folder, `feedback-setup.js`, beside the `feedback-tool/` folder:

```js
(function () {
  const tag = document.createElement("script");
  tag.src = new URL("feedback-tool/start.js", document.currentScript.src).href;
  Object.assign(tag.dataset, { repo: "owner/name", site: "pretext" });
  document.head.append(tag);
})();
```

The demo book in `tests/demo/pretext-book/` is set up this way.

A site that needs more than the attributes give, such as topics or an editor for contributors, can set the tool's other options in `window.FeedbackToolOptions` before the page loads, or start the tool itself. The options are listed at the top of `web/tool.js`.

## 3. Anonymous feedback

Without a relay, readers need an account on the forge to send feedback. To let anyone send it, set up the relay (`relay/README.md`), then add `data-relay` and `data-bot` to the tag.

## 4. The feedback workflow

When feedback arrives, a workflow labels the issue. When a reader with an account sends more feedback on the same page, it moves the new issue into their first one, so each reader's feedback stays in one place.

**On GitHub**, copy `action/feedback.js` into the repository as `.github/scripts/feedback.js`, and add `.github/workflows/feedback.yml`:

```yaml
name: Handle website feedback
on:
  issues:
    types: [opened]
permissions:
  issues: write
jobs:
  feedback:
    if: startsWith(github.event.issue.title, '[feedback]')
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: node .github/scripts/feedback.js
        env:
          GH_TOKEN: ${{ github.token }}
```

**On Forgejo**, svc's books have a workflow of their own for now. One workflow for both forges is coming.

## 5. Open feedback on Forgejo

Forgejo, as git.idems.international runs it, doesn't let pages on other sites read its API. So on Forgejo, the site's build writes the open feedback into `open.json`, and the page reads that. Its format is at the top of `web/plugins/forgejo.js`. svc's builds write it for the stats books; a script here that writes it for any site is coming. On GitHub, the page asks GitHub directly.

## The issues

Each issue has a summary for people, then a `Page:` line naming the page, then a collapsed `feedback-v1` block for the workflow. The block is JSON, compressed with raw deflate, in base64url without padding:

```json
{ "version": 1, "kind": "feedback", "page": "sec-triangles.html",
  "from": { "via": "anon", "name": "Ann" },
  "follows": 15,
  "comments": [ { "id": "…", "target": "<the part's key>", "where": "Paragraph in 1.1", "text": "…",
                  "quote": { "exact": "selected words", "prefix": "…", "suffix": "…" } } ] }
```

- `from` is `{ "via": "anon", "name" }` for anonymous feedback, or `{ "via": "github" or "forgejo", "user" }`.
- `follows`, when present, is the reader's earlier issue that this one adds to.
- Each block holds all of the reader's comments on the page so far, not only the new ones.
- `quote` is only there for a comment on selected words.
- With topics, a topic's own fields are added (see `topics` in `web/tool.js`).

Old issues and private links have to keep working, so any change to this format makes a new version.
