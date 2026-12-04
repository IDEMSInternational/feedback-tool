# The feedback workflow

Two scripts for a site's workflows, on GitHub or Forgejo. They need Node 18 or later, and nothing else.

- **`feedback.js`** runs when feedback arrives as an issue. It labels the issue "feedback" and thanks the person who sent it. When a reader with an account sends more feedback on the same page, it moves the new issue into their earlier one, so each reader's feedback stays in one place.
- **`open-json.js`** writes `open.json`, the open feedback on the site's repository, when the site is built. Pages on a Forgejo site read it, because Forgejo doesn't let pages on other sites read its API.

## Handling feedback

**On GitHub,** add `.github/workflows/feedback.yml`:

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
      - uses: IDEMSInternational/feedback-tool/action@main
```

**On Forgejo,** add `.forgejo/workflows/feedback.yml`, which fetches the tool and runs the script:

```yaml
name: Handle website feedback
on:
  issues:
    types: [opened]
jobs:
  feedback:
    if: startsWith(github.event.issue.title, '[feedback]')
    runs-on: ubuntu-latest
    steps:
      - run: |
          git clone -q --depth 1 --branch main https://github.com/IDEMSInternational/feedback-tool.git
          node feedback-tool/action/feedback.js
        env:
          FEEDBACK_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

Replace `main` with a release once there is one.

The issue is only read, never run, and it is never turned into a pull request. To see what the script would do without changing anything, set `DRY_RUN` to `1`.

## Writing open.json

Run `open-json.js` in the step that builds the site, after the site is built, and write the file where the page looks for it (by default, beside the tool's `start.js`):

```yaml
      - run: node feedback-tool/action/open-json.js --out _site/feedback/open.json
        env:
          FEEDBACK_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

If the site's feedback goes to several repositories (the tool's `topics` option), list the others with `--topics owner/name,owner/name`. The workflow's token often can't read another repository's issues, so give one that can in `FEEDBACK_TOPICS_TOKEN`; otherwise a public repository is read without one. A topic's repository that can't be read is left out, with a warning, so the site still lists the rest.

The file only changes when the site is built, so feedback sent since then isn't listed until the next build.
