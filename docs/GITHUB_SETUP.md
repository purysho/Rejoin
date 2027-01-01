# GitHub setup (owner)

Rejoin's workflows are manual by design. Nothing deploys or publishes without the repository owner running it.

## Uploading from GitHub Desktop (source zip)

`Rejoin-GitHub-Source-v0.1.0.zip` (this package) contains only source, docs, workflows and the lockfile — no `node_modules`, no build output. To publish it:

1. Create an empty repo named **`Rejoin`** on GitHub (so Pages is `purysho.github.io/Rejoin/` and release links match the README badges).
2. In GitHub Desktop: **File → Clone repository** won't apply yet; instead unzip the package, then **File → Add local repository…** pointing at the unzipped `Rejoin` folder, or use `git init` inside it and commit.
3. **Publish repository** in GitHub Desktop (creates the remote and pushes `main`).
4. Then follow the one-time settings below, run **Deploy GitHub Pages**, and cut the first release (tag `v0.1.0`) — the README download buttons go live only then (until then they 404, by design, rather than pointing at a fake file).

Excluded on purpose (see `.gitignore`): installers, `dist/`, `Rejoin-Web.zip`, `node_modules`, Playwright results and the dev-package zip in `devpkg/` if present locally.


## Repository settings (one-time, owner)

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. Confirm the default branch contains `.github/workflows/{ci,pages,release}.yml`.
3. The site base path is `/Rejoin/` (case-sensitive) with hash routing, so no SPA rewrite rules are needed.

## Continuous Integration

Pushes to `main`, pull requests and manual runs execute typecheck, lint, unit/property/security tests, student + web builds, artifact verification, and Playwright browser/print tests. CI has read-only permissions and is **not** deployment evidence.

## Deploy GitHub Pages (manual)

Actions → **Deploy GitHub Pages** → Run workflow (default branch). The build job verifies the `/Rejoin/` base, manifest `start_url`/`scope`, service worker and student template, then uploads `dist/` exactly. The deploy job publishes via Pages OIDC and reports the page URL. After it finishes, actually open the URL and export the sample pack before claiming the site is live.

Troubleshooting: Source set to GitHub Actions · workflow discovered on the default branch · build artifact present · `/Rejoin/` case · a 404 after deploy means hold publication and inspect the job log — do not paper over it.

## Build Desktop App (manual, artifact-only by default)

Actions → **Build Desktop App** → Run workflow with:

- `publish_release` = **false** (default): builds Windows x64, macOS and Linux x64 installers plus `Rejoin-Web.zip`, assembles `SHA256SUMS.txt`, and uploads them as workflow artifacts only. Nothing is published.
- `publish_release` = **true**: additionally requires an existing tag `vX.Y.Z` (matching `package.json` and pointing at the run's commit) and creates a **prerelease** with those exact assets. Existing releases are never clobbered.

Version input must match `package.json` exactly. After a publish run, verify each release URL downloads the named file and its hash matches `SHA256SUMS.txt` before linking it anywhere.

## Release status

No live Pages URL or release asset is claimed until the owner has run the relevant workflow and verified the result (see B09 in `HANDOFF.md`).
