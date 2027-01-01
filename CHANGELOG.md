# Changelog

## 0.2.0 — hardening programme (R01–R09)

- Teacher project library: create blank projects, rename/duplicate/archive/delete, backup & restore; full lesson/objective/prerequisite/block creation and editing in the studio; demo templates stay read-only with an editable-copy path.
- Pupil pathways share one controller between the hosted player and the generated standalone `.html` (verified from `file://` fully offline, including result import with duplicate/conflict handling).
- Offline proof extended: create/import/approve/plan/backup/reopen with no network after precache, verified in a real browser.
- Planner hardening: acceptance dispositions are bound to the exact target set/mode and go invalid if the scope changes; named fixtures G09/G10 added; property runs raised to 1,000 graphs, 500 invalid mutations, 200 schema mutations and 100 result-import fuzz cases.
- Print verified with actual A4 (learner, no keys) and US Letter (teacher guide) PDFs; axe now fails on serious/critical violations.
- Split macOS installers (`Rejoin-macOS-arm64.dmg`, `Rejoin-macOS-x64.dmg`) replace the single ambiguous v0.1.0 DMG.
- Still pending owner gates: publishing the v0.2.0 release from GitHub Actions, native install/launch checks per platform, and educator/classroom validation.

## 0.1.0 — technical preview

First complete integrated preview of Rejoin.

- Teacher studio: paste/import materials (text, PDF, PPTX), approve excerpts, map lessons and prerequisites, plan within a time budget, export packs.
- Six engines: Extract, Map, Trace, Recover, Verify, Reconnect.
- Pupil pathways: hosted practice, standalone self-contained `.html`, learner print and separate teacher guide.
- Result return: signed-hash result files with duplicate/conflict import classification and manual review.
- Four original illustrative demos (maths, fictional history, science simulation, English); 12 ready blocks plus upcoming targets.
- Local-first storage (IndexedDB), backup/restore, offline PWA shell, Electron desktop packaging, GitHub Actions workflows (CI, Pages, release — publish is manual/opt-in).
- Known preview limits: educator/classroom validation pending; native install launches and live Pages load are owner-run (B09); accessibility audit beyond automated checks pending; demo content is illustrative only.
