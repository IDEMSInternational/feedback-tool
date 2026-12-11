# Anonymous feedback relay

Readers without an account on GitHub or Forgejo can't open issues themselves. So the site sends their feedback to this small Google Apps Script web app, which opens the issue for them. It runs on Google's servers for free, so there is nothing to host. Setting it up takes about 10 minutes and needs no admin rights on the repository.

Until a site has one, its "Without an account" option says that anonymous feedback is coming soon.

**Only for public repositories.** On a private repository, readers sign in and open issues themselves, so there is no relay.

## 1. The account the issues come from

Anonymous issues show as opened by this account. Use a separate one, such as `idems-feedback-bot`, so they are easy to tell apart.

**Never make this account a collaborator** on a repository whose workflows apply edits from issues, as svc's books do. Every anonymous submission arrives as this account, so a collaborator bot would let anyone on the internet make edits. The relay only needs to open issues, which any account can do on a public repository.

## 2. A token for that account

Signed in as that account:

- **GitHub:** **Settings → Developer settings → Personal access tokens**. A fine-grained token needs **Issues: Read and write** on the site's repositories. The IDEMSInternational organisation holds fine-grained tokens for an admin to approve (they show as "Pending", and the relay answers "something went wrong"). Without an admin, use a classic token with only the `public_repo` scope. Give it an expiry date, and note when to renew it.
- **Forgejo:** **Settings → Applications → Generate new token**, with the `write:issue` scope, limited to the site's repositories if Forgejo offers it.

## 3. The script

At [script.google.com](https://script.google.com), create a **New project** named after the site, and replace the contents of `Code.gs` with [`Code.gs`](Code.gs) from this folder.

## 4. Script properties

**Project Settings → Script properties**:

| Property | GitHub | Forgejo |
|---|---|---|
| The forge's address | (none) | `FORGEJO_URL`, e.g. `https://git.idems.international` |
| The token from step 2 | `GITHUB_TOKEN` | `FORGEJO_TOKEN` |
| The repositories it may open issues on, `owner/name`, separated by commas | `GITHUB_REPOSITORIES` | `FORGEJO_REPOSITORIES` |

A relay with `FORGEJO_URL` sends to Forgejo; otherwise it sends to GitHub.

Most sites send to one repository. A site whose feedback goes to several lists them all, for example a translated book, whose comments about the content go to the original book's repository and comments about the translation to the translation's. One relay can also serve several sites on the same forge, as long as every repository it lists is public.

Private links only work on the repository they were made for, so taking a repository off the list breaks the links people already have for it.

## 5. Deploy

**Deploy → New deployment → Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Authorise it when asked: Google warns that the app is unverified, because it's your own script, so choose *Advanced → Go to … (unsafe)*. Copy the **Web app URL**.

## 6. Connect the site

On the tool's script tag, set `data-relay` to the Web app URL and `data-bot` to the account from step 1 (see [the setup guide](../docs/setup.md)). A site that starts the tool itself sets `feedbackEndpoint` and `feedbackBot` instead.

If readers are told that something went wrong, the forge's reason is in the script's **Executions**.

## Updating the script

After changing `Code.gs`, use **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. The URL stays the same. Until then, the web app keeps running the previous version.

A relay set up from an older copy of `Code.gs` keeps its settings: `GITHUB_REPOSITORY` and `FORGEJO_REPOSITORY`, for a single repository, still work. The one exception is the case studies' first relay, which had its repository written into the script: before updating it, add `GITHUB_REPOSITORY` set to `IDEMSInternational/IDEMS-case-studies`.

## How it guards against misuse

- Each anonymous thread has a secret key, which is part of the reader's private link. Only the key's hash is stored, under the repository and issue number, and adding to a thread needs the key.
- A hidden honeypot field catches simple bots, and the relay accepts at most 30 submissions every 10 minutes.
- Only `[feedback]` titles are accepted, so edits always come from someone signed in.
- The relay only opens issues on the repositories it lists, and its token should only be able to touch issues there.
