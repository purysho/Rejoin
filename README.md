# Rejoin

**Miss the lesson, not the next one.**

![Rejoin home](docs/screenshots/01-home.png)

- **Download v0.2.0 below** once the owner publishes the release (split macOS DMGs included; v0.1.0 had a single architecture-ambiguous DMG — see Install). **Web app:** https://purysho.github.io/Rejoin/ (live; owner runs *Deploy GitHub Pages* after pushing). No account, no internet needed after first load — the service worker precaches the shell, CSS, JS and manifest, and real offline Playwright tests prove reload, navigation and a full create → import → plan → backup workflow with no network.
- **No upload, ever:** packs, lessons and pupil results stay on your device. A pupil pack is a single self-contained `.html` file that opens on its own.

Rejoin is a local-first catch-up pack builder for teachers. A returning pupil missed Tuesday's lesson and faces a new activity on Wednesday. Rejoin helps the teacher prepare a short, focused practice pack covering only the recorded prerequisites that pupil actually needs — not a recreation of every missed lesson.

> **Status: v0.2.0 technical preview.** Illustrative demo content; educator review is pending before real classroom use. Nothing here has been validated with real pupils yet.

## How it works

1. Add the material you taught — paste text, or import a text PDF / PowerPoint slides with extractable text.
2. Approve the exact excerpts pupils will see. Rejoin never rewrites them silently.
3. Choose what the pupil missed and what comes next. Rejoin lists only the prerequisites the teacher recorded.
4. Export a self-contained practice file (or print), and review the small result file the pupil returns.

Rejoin runs entirely on this device. There is no account, no tracking and no network needed after the app has loaded. Practice files are **not secure assessments** — the practice keys are inside them by design, and Rejoin says so wherever a pupil starts a check.

## Screenshots

Genuine captures from the Playwright suite, using the shipped illustrative examples.

| Projects | Studio — Materials | Studio — Lessons & objectives |
| --- | --- | --- |
| ![Projects](docs/screenshots/02-projects.png) | ![Studio Materials](docs/screenshots/03-studio-materials.png) | ![Studio Lessons and objectives](docs/screenshots/04-studio-lessons.png) |

| Studio — Plan & pack | Pupil practice | Pupil help & feedback |
| --- | --- | --- |
| ![Studio Plan and pack](docs/screenshots/05-studio-plan.png) | ![Student practice](docs/screenshots/07-student-practice.png) | ![Student hint](docs/screenshots/08-student-hint.png) |

More: [Evidence & review](docs/screenshots/06-studio-evidence.png) · [Print](docs/screenshots/09-print.png) · [Help & settings](docs/screenshots/10-help.png) · [Mobile practice](docs/screenshots/11-mobile-student.png) · [Mobile home](docs/screenshots/12-mobile-home.png)

## Download (desktop — one-click installers)

[![Download for Windows](https://img.shields.io/badge/Download_for_Windows-.exe-14604A?style=for-the-badge&logo=windows)](https://github.com/purysho/Rejoin/releases/latest/download/Rejoin-Windows-Setup.exe)
[![Download for macOS Apple Silicon](https://img.shields.io/badge/macOS_Apple_Silicon-arm64.dmg-0C4A38?style=for-the-badge&logo=apple)](https://github.com/purysho/Rejoin/releases/latest/download/Rejoin-macOS-arm64.dmg)
[![Download for macOS Intel](https://img.shields.io/badge/macOS_Intel-x64.dmg-0C4A38?style=for-the-badge&logo=apple)](https://github.com/purysho/Rejoin/releases/latest/download/Rejoin-macOS-x64.dmg)
[![Download for Linux](https://img.shields.io/badge/Download_for_Linux-.AppImage-C07F2E?style=for-the-badge&logo=linux&logoColor=black)](https://github.com/purysho/Rejoin/releases/latest/download/Rejoin-Linux.AppImage)

**v0.1.0 was published** (full release): Windows, Linux, Web ZIP and `SHA256SUMS.txt`. Its single `Rejoin-macOS.dmg` was architecture-ambiguous — **do not rely on it**. **v0.2.0** (in preparation) ships the split `Rejoin-macOS-arm64.dmg` / `Rejoin-macOS-x64.dmg` installers; until the owner publishes it, the `releases/latest` links above resolve to v0.1.0 assets where they exist (the split macOS links will 404 until v0.2.0). Desktop builds are unsigned (your OS may warn) in this preview; check every download against `SHA256SUMS.txt` in the release. Installers have **not** been independently installed/launched by the maintainers yet — build/test reports welcome.

## Install

Platform support: Windows 10/11 (x64), macOS (Apple Silicon `arm64` and Intel `x64` DMGs from v0.2.0; v0.1.0's single DMG is architecture-ambiguous — see above), Linux (x64 AppImage), and any modern evergreen browser (web PWA after first load).

- **Windows:** ✅ Published v0.1.0; v0.2.0 in preparation — `Rejoin-Windows-Setup.exe`
- **macOS:** ⚠️ v0.1.0 single DMG (arch ambiguous — do not use); split `Rejoin-macOS-arm64.dmg` / `Rejoin-macOS-x64.dmg` arrive with v0.2.0
- **Linux:** ✅ Published v0.1.0; v0.2.0 in preparation — `Rejoin-Linux.AppImage`
- **Web:** ✅ Live at https://purysho.github.io/Rejoin/ (owner re-runs *Deploy GitHub Pages* after each push; Settings → Pages source = GitHub Actions)
- **Offline web ZIP:** ✅ Published v0.1.0; v0.2.0 in preparation — `Rejoin-Web.zip` (serve with any static host; see *Self-hosting* below)

Desktop installers are unsigned in this preview: your OS may show a security prompt. Do not bypass platform warnings with workarounds — use the browser/web version if a prompt blocks you.

Integrity: releases include `SHA256SUMS.txt`. Verify a download with `sha256sum Rejoin-Windows-Setup.exe` (Linux/macOS) or `Get-FileHash` (Windows PowerShell) and compare against that file.

## Teacher workflow

- **Materials:** paste text or import `.txt` / `.md`, a text PDF, or `.pptx` (up to 50 MB). Images, diagrams, animations, speaker notes and spoken explanation may not be captured — always check excerpts against the original and mark manual-review warnings.
- **Lessons:** record lessons, objectives and prerequisite edges once; reuse them for every returning pupil.
- **Plan:** pick missed lessons and the next activity, set a time budget, confirm partial coverage explicitly when the budget is too small. Rejoin proposes; it never invents prerequisites.
- **Pupil view:** export a standalone pupil `.html` (opens via `file://`, works offline, no network), a pack data file, or print a learner pack / teacher guide (kept separate).
- **Evidence:** import the pupil's result file to see duplicate/conflict classification and reviewed observations. Manual notes stay inert until a teacher confirms them.

## Examples

Four original illustrative projects ship built in: multi-step equations (maths), interpreting a historical claim in the fictional town of Harbourton, planning fair comparisons in a digital simulation (science), and an evidence-supported paragraph (English). The history and English packs include a teacher-discussion step that is never counted as covered practice.

## Self-hosting the web version

`Rejoin-Web.zip` contains a static build. Serve its contents with any static file server under any base path it is configured for, or place it under `/Rejoin/` on GitHub Pages. Hash routing (`#/project/…`) means no server rewrites are required. After the first load the app precaches its shell, compiled CSS/JS (including lazy PDF chunks) and manifest, and works offline (proven by `tests/e2e/offline.spec.ts`); a standalone pupil `.html` file always opens on its own with no connection at all.

## Development

```sh
npm ci            # clean install from the pinned lockfile (Node 24)
npm run verify    # typecheck + lint + tests + student/web builds + artifact checks
npm run dev       # local development server
```

**Known limits (honest):** browser tests include screenshots/rendering checks plus a genuine offline reload+navigation test — they do not by themselves prove full accessibility conformance or native-installer behaviour, and installers have not been independently installed/launched. The standalone pupil `.html` player is an **inline vanilla-JS duplicate** of the shared reducer semantics (single-file constraint); its result hashing is canonical and round-trips through the core verifier, but it is a recorded deviation from the ideal shared controller (spec §9.4).

Six internal engines share versioned models: **Extract** (bounded PDF/PPTX/ZIP/XML parsing), **Map** (prerequisite graph), **Trace** (scope cut), **Recover** (deterministic planner + immutable pack export), **Verify** (exact-rational check reducer) and **Reconnect** (result verification and import classification). All functionality is free and offline; there are no paid APIs, accounts, telemetry, ads or cloud services.

## Documentation

- [Teacher guide](docs/TEACHER_GUIDE.md) · [Student guide](docs/STUDENT_GUIDE.md)
- [GitHub setup (owner Actions)](docs/GITHUB_SETUP.md) · [Release & signing notes](docs/RELEASE.md)
- [Acceptance matrix](docs/ACCEPTANCE_MATRIX.md) · [Decisions](docs/DECISIONS.md)
- [Privacy](docs/PRIVACY.md) · [Accessibility](docs/ACCESSIBILITY.md) · [Security](docs/SECURITY.md)

## Licence

MIT — see [LICENSE](LICENSE). Bundled third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
