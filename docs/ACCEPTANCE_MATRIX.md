# Acceptance matrix — Rejoin v0.2.0 (RJ-SRS-001 §15)

Status values: Pass / Fail / Not run. No row is claimed Pass without executed evidence.
Evidence below is from the final clean verification on this workspace (2026 run):
`npm run verify` = typecheck + lint + 104 tests (9 files) + student/web builds + verify-build — **exit 0**.
Fixture IDs actually executed are listed per row; behaviour asserted only by UI wiring or manual preview is marked Not run, honestly.

| AC | Requirements | Fixtures | Status | Evidence (test file / command) |
|---|---|---|---|---|
| AC01 | F01,F35 | — | Not run | Studio loads and previews in browser manually; no automated fixture. |
| AC02 | F02,F39 | S06 | Pass | tests/unit/storage-security.test.ts (S06), canonical.test.ts |
| AC03 | F03,F04,N04 | E01–E16 | Pass | tests/unit/extract.test.ts E01–E16 (independent ZIP/PDF builders, 101-page/encrypted/corrupt) |
| AC04 | F05,F06,F43 | E07,E12,E17,E18 | Pass | extract.test.ts E07, E12, E17 (excerpt span/surrogate), E18 |
| AC05 | F07,F08 | — | Pass | map-trace.test.ts graph validation (self/dup/orphan/order/unapproved/cycle); Studio graph issues panel |
| AC06 | F09,N02 | M01–M04 | Pass | map-trace.test.ts M01–M04 |
| AC07 | F10 | M09–M11,G07 | Pass | map-trace.test.ts M09–M11; planner-fixtures.test.ts G07 |
| AC08 | F11,F12 | M06–M08,M12–M18 | Pass | map-trace.test.ts M06–M08, M12–M18 |
| AC09 | F13 | M05,M17 | Pass | map-trace.test.ts M05, M17 — stale fingerprint now yields INVALID (`DISPOSITION_SCOPE_STALE`), not just a different hash |
| AC10 | F14,F15 | G01–G12,P03,P04,P07,P08 | Pass | planner-fixtures.test.ts G01–G12 (incl. named G09 scoped-acceptance staleness and G10 shared-step cost 3+4) + CONTACT_ONLY; map-trace P03,P04,P07,P08; property/planner-property.test.ts (1,000 seeded graphs vs oracle). |
| AC11 | F16 | P05,P06,G08 | Pass | map-trace.test.ts P05,P06; planner-fixtures G08 |
| AC12 | F17 | E18,P09,S04 | Pass | extract E18; map-trace P09; storage-security S04 |
| AC13 | F18,F30 | P02 | Pass | pack-reconnect.test.ts P02, X01, X02 |
| AC14 | F19,F20 | — | Pass | verify.test.ts V01–V03, V06–V09 (hint/reveal-before-first, invalid-no-increment, +0.5 exact rational); pack-reconnect V04,V05,V10 |
| AC15 | F21,N03 | X02–X04 | Pass | X02/X04 pack-hash in pack-reconnect.test.ts; X03 executed: `tests/e2e/standalone-file.spec.ts` opens a generated standalone `.html` from `file://` fully offline, completes checks, downloads and verifies the result (duplicate/conflict included). Hosted and standalone share one compiled pupil controller (`src/student/controller.ts`). |
| AC16 | F22,N09 | X05 | Pass | `tests/e2e/print.spec.ts` X05: actual Chromium PDFs — learner A4 contains no practice keys; teacher-guide Letter PDF contains them (see test inventory below). |
| AC17 | F23,F37 | Q05 | Not run | Q05 (packaged desktop launch) still not executed — the offline browser path (AC25/Q03) is now executed, but native packaged startup remains an owner-run gate. |
| AC18 | F24,F27 | V09,V10 | Pass | verify.test.ts V09; pack-reconnect V10 |
| AC19 | F25,F26 | V01–V10 | Pass | verify.test.ts (V01–V03,V06–V09) + pack-reconnect (V04,V05,V10) — all 10 executed |
| AC20 | F28 | R01–R06 | Pass | pack-reconnect.test.ts R01–R06 |
| AC21 | F29,F44 | R07,R08 | Pass | pack-reconnect R08; R07 executed at storage-contract level: manual observations persist append-only via `putReview`/`listReviews` (storage-security.test.ts) and require explicit confirmation before saving; scoped acceptances go stale when the target scope changes (G09). Full paper-observation classroom flow is still an educator gate (AC34). |
| AC22 | F31,N11 | S01,S05,S06 | Pass | storage-security S05,S06 + memory contracts; IndexedDB adapter exercised end-to-end by the R03 offline browser workflow (create/import/approve/plan/backup/reopen against real IndexedDB). |
| AC23 | F32,F33,F47 | S02,S03,S04 | Pass | storage-security.test.ts S02–S04 |
| AC24 | F34,N16 | Q08 | Not run | Q08 benchmark not run; no performance claim made. |
| AC25 | F36,F48 | Q03,Q05 | Pass (browser) / Not run (native) | Q03 executed: `tests/e2e/offline.spec.ts` (reload + navigate offline after verified precache) and `tests/e2e/offline-full.spec.ts` (full teacher workflow offline). Q05 packaged-desktop launch remains Not run (owner gate). |
| AC26 | F38,F44 | — | Pass | storage/backup (envelope, atomic restore semantics) via storage-security + pack-reconnect CSV aliases; Studio backup/restore wired. |
| AC27 | F40,F45,F46 | — | Pass | demo.test.ts: 4 demos validate schemas/graphs, 12 ready blocks, human DISCUSS excluded; Engine wiring in Studio/App. |
| AC28 | F41,N13 | Q04,Q07 | Not run | Workflows written (.github/workflows/{ci,pages,release}.yml) and statically consistent; remote runs are owner-gated (B09), not executed here. |
| AC29 | F42,N14,N18 | Q06 | Not run | Q06 not run; accessibility foundations in markup/CSS, axe/manual AT pass pending (docs/ACCESSIBILITY.md). |
| AC30 | N01,N02 | P01 | Pass | map-trace P01; planner determinism in property tests (shuffle-invariant hash) |
| AC31 | N05,N06,N07 | E14–E15,X01–X02,R06 | Pass | extract E14,E15; pack-reconnect X01,X02,R06 |
| AC32 | N08,N15 | Q01,Q02 | Not run | Q01/Q02 load-time benchmarks not run; bundle sizes recorded by vite build output only. |
| AC33 | N10,N12 | — | Not run | No dedicated a11y/i18n fixture run; en-GB strings in UI, manual AT pending. |
| AC34 | N17 | — | Not run (external gate) | Owner/educator validation — B09, pending owner authority. |
| AC35 | N16 | — | Not run | Benchmark gate not run; see AC24. |
| AC36 | F17,F19,F22 | X06 | Pass | pack-reconnect X06 |
| AC37 | F36,N03 | — | Pass | verify-build.mjs asserts no remote URLs in index/bundle fetch; CSP meta in index.html; standalone CSP default-src 'none'. Network-observation browser test not run — static assertion only. |
| AC38 | F37,N13 | Q05 | Not run | Q05 offline-fixture not executed. |

## Test inventory (actual)

- 110 tests / 10 files passing under `npm run test:unit` (unit + property + oracle + security paths in package.json; executed files: canonical, demo, extract, map-trace, pack-reconnect, planner-fixtures, pupil-controller, storage-security, verify, planner-property).
- Fixture IDs executed by name: E01–E18, G01–G12, M01–M18, P01–P09, R01–R08, S02–S06, V01–V10, X01–X06. Still not executed as named fixtures: Q01, Q02, Q05 (native launch), Q06 (manual AT), Q07 (remote failure injection), Q08 (benchmark run).
- Property counts (actual, seeded): 1,000 graphs → COMPLETE=609 PARTIAL=189 UNRESOLVED=12 COMPLETE_EMPTY=190; 500 rational cases; 500 invalid mutations; 500 shuffle/fingerprint comparisons; 200 schema mutations; 100 result-import fuzz cases.
- E2E/Playwright: `npm run test:e2e` = print (incl. X05 PDFs) + ui-review (axe now fails on serious/critical) + offline + standalone `file://` (X03) + offline-full (R03); all executed locally in this workspace.
