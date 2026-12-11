# Feedback tool

Lets readers of a website or online book comment on any part of a page, such as a paragraph, a figure or a heading. Their feedback goes to the site's issues on GitHub or Forgejo, and contributors see open feedback beside the parts it's about.

It's used on:

- the **case studies**: IDEMS's case studies site (IDEMSInternational/IDEMS-case-studies), where it started;
- the **stats books**: svc's statistics textbooks on git.idems.international;
- the **cbc books**: the Kenyan Grade 10 maths textbook (IDEMSInternational/CBC-Grade-10-Maths-with-Feedback).

## What's here

| Folder | What it is |
|---|---|
| `web/` | What a site serves: the tool, the script that starts it (`start.js`), and plug-ins (`plugins/`) for PreTeXt books and for Forgejo |
| `action/` | The script a site's workflow runs when feedback arrives as an issue |
| `relay/` | A Google Apps Script web app that turns anonymous feedback into issues |
| `docs/` | How to add the tool to a site |
| `tests/` | Browser tests on demo sites: a plain page, a PreTeXt book keyed by ids and by svc-ids, and a site on Forgejo |

## Status

This repository was started from the case studies, keeping the files' history. For now each site still uses its own copy. The plan for moving them here is in IDEMSInternational/IDEMS-case-studies#19.

To add the tool to a site, see `docs/setup.md`.

To run the tests: `npm ci`, `npx playwright install chromium`, then `npm test`.

## Licence

GPL-3.0: see `LICENSE`.
