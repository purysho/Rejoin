# Rejoin handoff

- Updated: 2027-01-01 (review-fix pass) — **B00–B08 complete; v0.1.0 published on GitHub (`purysho/Rejoin`, full release). Code fixes for the repository review are in fix5 (see below). Remaining: owner Pages run, next release with split macOS DMGs, native installer installs, educator validation, manual AT pass — all still NOT run / NOT claimed.**
- Environment: Debian 12 x86_64, Node 24.24.0, npm 11.21.3. Workspace root = Rejoin repo root. Prior skill/tooling artifacts preserved (`.agents/skills/`, `tools/`, `INSTALLED-SKILLS.md`, `SKILL-CLASSIFICATION.md`, `devpkg/`). Not a git repo in this workspace; remote `purysho/Rejoin` HEAD `86f4ef9` at last check.
- **Live state (verified via unauthenticated GitHub API 2027-01-01):** CI green on `b1bd6a1`/`86f4ef9` (104 unit tests + browser suite); **v0.1.0 full release published** with `Rejoin-Windows-Setup.exe` (~132 MB), `Rejoin-Linux.AppImage` (~143 MB), `Rejoin-Web.zip` (~327 KB), `SHA256SUMS.txt`, and a **single** `Rejoin-macOS.dmg` (~141 MB, architecture ambiguous — the old builder wrote both arches to one filename; treat as unreliable). **GitHub Pages still 404** (`GET /pages` → 404): the workflow exists but the owner has not yet set Settings → Pages source = GitHub Actions and run it. Installers are **published but not independently installed/launched**.
- Spec: RJ-SRS-001 rev 1.1 SHA-256 `7ec75247…` (verified vs audit). Prompt RJ-DEV-001 `29f64499…`.

## What exists

- **App:** React 19 + strict TS + Vite 7, base `/Rejoin/`, hash routing. Teacher studio (`src/app/Studio.tsx`: Materials/Lessons/Plan/Evidence, import/approve/graph/plan/pack/result/backup), hosted pupil player (`src/student/player.tsx`), standalone pupil HTML generator (`standaloneHtml()`, canonical result hashing), print learner/teacher views in `src/app/App.tsx`.
- **Core:** six engines under `src/core/` (extract/map/trace/recover/verify/reconnect), model/canonical/hash, IndexedDB storage + backup. Demo content: `src/content/demo.ts` (4 demos, 12 ready blocks; history/english human DISCUSS excluded from packs).
- **Builds:** `scripts/build-student.mjs` (web build + `dist/student-template.html`), `build-static.mjs` (`Rejoin-Web.zip` + alphabetical `SHA256SUMS.txt`, python-zip fallback), `verify-build.mjs`, `packaging-checks.mjs`, `build-desktop.mjs`, `desktop-smoke.mjs`. PWA: `public/manifest.webmanifest` + `public/service-worker.js` (`rejoin-v2`: build-templated precache of shell + CSS + JS incl. lazy PDF chunks + manifest + student template, runtime cache for same-origin static GETs; registration in `src/main.tsx` via `document.baseURI`, skipped under Electron flag). Real offline Playwright test: `tests/e2e/offline.spec.ts` (online load → precache verified → offline → app renders + navigates).
- **Desktop:** `desktop/main.mjs` (contextIsolation/sandbox/no nodeIntegration, `rejoin://app/` protocol, navigation locked), `electron-builder.yml` naming `Rejoin-Windows-Setup.exe` / `Rejoin-macOS-${arch}.dmg` (split `arm64`/`x64` targets — never one ambiguous file again) / `Rejoin-Linux.AppImage`; `release.yml` assemble step fails if either macOS DMG is missing. electron 45.8.3 + electron-builder 26.18.0 pinned exact in devDependencies. **No native installer built/launched on this Linux workspace** — CI runners / owner machines only.
- **Workflows:** `.github/workflows/ci.yml` ("Continuous Integration"), `pages.yml` ("Deploy GitHub Pages", manual, `/Rejoin/`), `release.yml` ("Build Desktop App", `publish_release` boolean default false, version must match package.json + existing tag to publish). Not run remotely; no Pages URL or release asset claimed.
- **Docs:** README, LICENSE (MIT), CHANGELOG, THIRD_PARTY_NOTICES, docs/{TEACHER_GUIDE,STUDENT_GUIDE,GITHUB_SETUP,RELEASE,PRIVACY,ACCESSIBILITY,SECURITY}.md, DECISIONS, SKILLS_REGISTER, ACCEPTANCE_MATRIX (actual Pass/Fail/Not run), TASK_LEDGER.

## Evidence (final clean verification, this workspace)

- `npm run verify` → exit 0: typecheck, lint (max-warnings 0), **104 tests / 9 files** (`test:unit`), student+web builds, verify-build OK.
- `npm run build:static` → `Rejoin-Web.zip` written; `packaging-checks` OK (8-entry alphabetical SHA256SUMS); `desktop-smoke` OK (shell settings; no release/ on this host).
- Fixtures executed by name: E01–E18, G01–G08/G11/G12, M01–M18, P01–P09, R01–R06/R08, S02–S06, V01–V10, X01/X02/X04/X06. Not executed: G09, G10, Q01–Q08, R07 (named), S01 (IndexedDB headless), X03 (file:// browser), X05 (print PDF). See ACCEPTANCE_MATRIX rows — AC15/AC16/AC17/AC24/AC25/AC28/AC29/AC32–AC35/AC38 remain Not run honestly.
- Property (actual): 300 seeded graphs COMPLETE=192 PARTIAL=58 UNRESOLVED=2 COMPLETE_EMPTY=48; 500 rational; 200 mutations. Spec count targets not claimed.
- Preview: Vite dev server served on $PORT and returned HTTP (302 → app) during development; full manual click-through of every tab was not completed headlessly — open the preview and walk Home → Projects → maths-demo → Plan → Build pack → Pupil view → Download result → Evidence to confirm visually.

## Known deviations / limits

- Standalone pupil HTML uses an inline vanilla-JS player duplicating reducer semantics (not the shared React reducer) — spec §9.4 prefers shared compiled controller. Hashing is canonical and round-trips through `parseAndVerifyResult` (demo.test.ts). Recorded here and in DECISIONS.
- `build:student` writes a template shell; complete per-pack standalone files are generated by the teacher app at export time.
- Playwright now runs locally (ui-review screenshots/axe annotations + print + genuine offline test; CI runs `test:e2e` which includes offline.spec.ts). Still NOT done: benchmarks (Q01/Q02/Q08), manual screen-reader pass (Q06 — axe annotations ≠ AT validation), print-PDF inspection (X05), native installer installs. Screenshot/basic browser tests do **not** establish complete accessibility, offline operation beyond the tested path, or native installation — do not overclaim.
- Demo excerpt builder now slices true source spans (case-insensitive locate, exact slice stored).
- Large RE tooling caches live outside the project (`~/.cache/freecode-deps/`, `~/.dotnet`); rerun `bash tools/bootstrap-ghidra.sh && source tools/env.sh` after a restore. IDA Pro/Hopper remain unavailable (commercial/OS) — not blockers for Rejoin.

## B09 owner checklist (do not skip)

1. Push to GitHub (owner authorises), set Pages source = GitHub Actions.
2. Run "Continuous Integration" — confirm green on the real runner; download failure evidence if red.
3. Run "Deploy GitHub Pages" (default branch) → open the printed URL → open maths demo → export sample pack → confirm offline reload after full load.
4. Run "Build Desktop App" with `publish_release=false` → inspect artifacts (names, formats, arch) → install on Windows/macOS/Linux test machines → launch → build a pack → open standalone pupil HTML via file:// offline → return result → import in Evidence.
5. Only then: tag `v0.1.0` at that commit → rerun with `publish_release=true` + version `0.1.0` → verify release URLs + SHA256SUMS → update README "Pending" labels.
6. Educator validation (AC34): 6–10 practitioners, consent-based, synthetic or authorised cases only; record raw counts, not population claims.
7. Accessibility pass (Q06): axe-core + NVDA/VoiceOver keyboard walk of teacher and pupil flows; fix and rerun `npm run verify`.

## Resume instructions

Read `TASK_LEDGER.md`, `docs/ACCEPTANCE_MATRIX.md`, this file. Earliest incomplete work = B09 owner gates above; anything else is enhancement. Re-run `npm run verify` after any change. Never publish/push/Pages-deploy without owner authority.

## UI/UX overhaul (2027-01-01, same day)

- Skills/tools installed & verified: ui-ux-pro-max (+5 sibling skills), frontend-design, web-design-guidelines 1.1.0, vercel-react-best-practices 1.0.0 (also skill-loaded), webapp-testing; @playwright/test 1.66.1 + axe-core 4.14.1 devDeps, Chromium headless working. Playwright MCP: not wired (no MCP host) — Playwright Test is the recorded alternative. Details: docs/UI_UX_PROGRAMME.md.
- Redesign: branded deep-green rail w/ grouped icon nav, hero + how-it-works cards on Home, project cards, styled studio tabs, student progress bar + check-option cards, loading/empty/success states, standalone pupil HTML restyled. Functionality/hashes unchanged.
- Evidence: Playwright ui-review 6/6 passed, screenshots at 1440/390 for all 6 screens in artifacts/screenshots/; genuine captures copied to docs/assets/. `npm run verify` exit 0 (104 tests). eslint now ignores .agents/** skill scripts.
- Still pending (B09): manual screen-reader pass, axe annotation review in CI, educator validation. No zero-violation a11y claim made.
- GitHub-Desktop zip prep: .gitignore added; README Parallax-style Shields badges (Rejoin palette) -> releases/latest/download/* (live only post-tag rule documented inline) + hero screenshot + live-web line; electron-builder icon build/icon.png (generated bridge mark) and universal macOS DMG; release.yml now fails if an expected installer is missing before checksumming.
- CI first-run fix (2027-01-01): setup-node SHA in all 3 workflows was 39 chars (shortened) and upload-artifact SHA bogus in ci.yml -> "Unable to resolve action" at Set up job (3s). Fixed to full verified SHA 49933ea5...820 (API 200) / @v4 tag. YAML valid. Zip: Rejoin-GitHub-Source-v0.1.0-fix1.zip (only 3 workflow files changed) — owner commits those 3 files (or re-unzips) then CI re-runs automatically.
- CI second failure (run #2, v0.1.1): packaging-checks required Rejoin-Web.zip but ci.yml never ran build:static before it. Fixed ci.yml to `npm run build:static` between verify-build and packaging-checks; reproduced CI order locally, packaging-checks OK. fix2 zip = fix1 + this ci.yml change only.
- Desktop build #run 53092537188 fix: electron-builder error "Application entry file index.js was not found" on all 3 OS because root package.json had no "main" (launcher is desktop/main.mjs). Fixed root package.json "main":"desktop/main.mjs"; verified locally `npm run build:desktop` exits 0 and produces Rejoin-Linux.AppImage (144MB, deleted after test). fix3 zip = fix2 + package.json/electron-builder.yml/icon. Owner: commit those, move tag v0.1.0 to new commit (delete+recreate or new v0.1.1 tag+version bump), re-run Build Desktop App publish_release.
- README screenshots (2027-01-01): 12 genuine Playwright captures in docs/screenshots/ (home, projects, all 4 studio tabs incl. computed COMPLETE plan, pupil practice+hint, print, help, mobile x2) via tests/e2e/readme-shots.spec.ts; README now mirrors EduBoard (hero + 3-col grids) / Mosaic ("More:" links) pattern in Rejoin style. fix4 zip = fix3 + README/docs/screenshots/readme-shots spec.

## Repository review fixes (2027-01-01, fix5)

Independent review verdict: "Substantially complete, but not yet ready to add to our completed projects list." Fixes applied in this workspace for owner to commit/push (fix5 zip):

1. **GitHub Pages 404 — owner-only.** Code side is correct (base `/Rejoin/`, hash routing, workflow `publish-on-manual`, templates correct). Owner must: Settings → Pages → Source = **GitHub Actions**, then Actions → **Deploy GitHub Pages** → Run workflow, then open `https://purysho.github.io/Rejoin/`. Cannot be done from this workspace (no GitHub auth). Still 404 until then — not claimed live.
2. **macOS architecture clash — fixed (code).** `electron-builder.yml`: two dmg targets `[arm64]`,`[x64]`, `artifactName: Rejoin-macOS-${arch}.${ext}`. `release.yml` copies both and fails if either missing. `scripts/packaging-checks.mjs` checks `Rejoin-macOS-${arch}`. Ships with the **next** release (needs version bump/tag, e.g. 0.1.1/`v0.1.1`; the workflow refuses a mismatched existing tag). Live v0.1.0 single DMG remains ambiguous — README now warns against relying on it.
3. **Offline precache — fixed + tested.** SW `rejoin-v2` is build-templated (`const PRECACHE = __PRECACHE_URLS__;` → 8 URLs incl. CSS, main JS, both PDF chunks) plus runtime static cache. Two real bugs found & fixed: placeholder also in header comment (naive replace hit the comment → ReferenceError; now assignment-line needle in `scripts/build-student.mjs`), and SW registration using `import.meta.url` (pointed into `assets/`); now `document.baseURI` in `src/main.tsx`. `tests/e2e/offline.spec.ts` green locally: online precache → `context.setOffline(true)` → app renders + `#/projects` navigates with no network. Wired into `test:e2e` (CI).
4. **README/HANDOFF/GITHUB_SETUP — updated to published state.** README badges/lines no longer say Pending for Windows/Linux/Web (split macOS badges, single-DMG warning, not-installed honesty, standalone-player deviation + test-scope limits stated). This handoff updated. `docs/GITHUB_SETUP.md` updated with Pages steps, split-macOS release flow, next-release instructions.
5. **Testing honesty — kept explicit.** Screenshot/basic tests ≠ full a11y/offline/native proof. Standalone pupil player duplicates reducer logic (recorded deviation, spec §9.4) — disclosed in HANDOFF/DECISIONS/README. B09 gates remain pending: Pages deploy, native installs on Win/macOS/Linux, educator validation, manual AT pass.
