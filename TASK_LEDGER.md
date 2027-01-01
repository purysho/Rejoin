# Rejoin development ledger (RJ-SRS-001 rev 1.1)

Baseline: spec SHA-256 `7ec75247…` and prompt `29f64499…` verified against audit hashes; package SHA256SUMS all OK.
Repo: workspace root (prior skill/tooling artifacts preserved: `.agents/skills/`, `tools/`, `INSTALLED-SKILLS.md`, `SKILL-CLASSIFICATION.md`, `devpkg/`). Not a git repo; nothing pushed/published.

| Stage | RJ-F / RJ-N | AC | Fixtures | State | Evidence |
|---|---|---|---|---|---|
| B00 Intake | all (map) | all | — | complete | ledger, HANDOFF, DECISIONS, SKILLS_REGISTER, ACCEPTANCE_MATRIX |
| B01 Foundations | F33,F47,N01,N02,N12 | AC30 | S01 (storage atomicity core) | complete | typecheck clean; canonical/hash/storage unit tests; IndexedDB adapter (S01 headless not executed — see matrix) |
| B02 Engines | F03–F18,N02,N04,N06 | AC03–AC13 | E01–E18,M01–M18,G01–G12,P01–P09 | complete | extract/map-trace/planner-fixtures + property vs oracle (300 seeded graphs) |
| B03 Teacher studio | F01,F02,F05–F20,F35,F38–F40,F43,F45,F46 | AC01,AC02,AC04–AC09,AC13,AC14,AC26,AC27 | M/P suites via UI | complete (in-app) | Studio wired in App; Playwright e2e scripted for CI, not run locally (AC01 Not run) |
| B04 Student & output | F20–F27,N03,N05,N09 | AC15,AC16,AC18,AC19,AC36 | V01–V10,X01–X06 | complete (code); file:// gate Not run | verify/pack-reconnect tests; standaloneHtml canonical hash round-trip; X03/X05 browser gates pending B09 |
| B05 Reconnect & demos | F28–F34,F43,N11,N16 | AC20–AC24 | R01–R08,S02–S06,Q08 | complete (code) | pack-reconnect R01–R06/R08; demo.test.ts 4 demos/12 ready blocks; Q08 benchmark Not run |
| B06 Integration | F36,F37,F41,F48,N03,N08,N10 | AC17,AC25,AC32,AC33,AC37,AC38 | Q01–Q05 | complete (code); Q fixtures Not run | PWA manifest/SW + verify-build; Electron shell + desktop-smoke settings check; offline/benchmark/AT fixtures not executed |
| B07 Delivery | F41,F42,N13,N14,N18 | AC28,AC29 | Q06,Q07 | complete (files); remote runs Not run | .github/workflows/{ci,pages,release}.yml; electron-builder.yml exact asset names; README/docs; publishing owner-gated |
| B08 Final audit | N18 | AC01–AC38 rerun | all | complete | `npm run verify` exit 0 (104 tests/9 files); ACCEPTANCE_MATRIX final with actual Pass/Fail/Not run |
| B09 External gates | — | AC34 + manual | Q05/Q06 live | pending (owner) | Not run without owner authority: push, Pages deploy, native installs, file:// pupil test, educator validation, AT pass |

Requirement counts: RJ-F01–F48 (48), RJ-N01–N18 (18), AC01–AC38 (38). Fixtures executed by name: E01–E18, G01–G08/G11/G12, M01–M18, P01–P09, R01–R06/R08, S02–S06, V01–V10, X01/X02/X04/X06 (see ACCEPTANCE_MATRIX). Not executed: G09, G10, Q01–Q08, R07 (named), S01 (headless), X03, X05 — recorded as Not run, never claimed.

- Hardening R01–R09 (v0.2.0): R01 project library + Studio CRUD complete; R02 shared pupil controller + X03 file:// e2e complete; R03 offline-full workflow e2e complete; R04 G09/G10/R07/X05 named fixtures + property targets (1000/500/500/200/100) complete in code; R05 axe serious/critical gating complete (manual AT still pending); R06 version 0.2.0 bumped everywhere + bundle regenerated; R07 Pages verified live, v0.1.0 still latest release; R08 docs updated; R09 final verify + fix7 zip. Owner gates remaining: push/tag v0.2.0, publish release run, re-deploy Pages, native install checks, educator validation.
