# UI/UX development & QA programme (from 2027-01-01)

Mandatory programme for all Rejoin interface work. Tools/skills below are development aids only — the shipped app keeps zero runtime UI dependencies, no CDN, no online fonts.

## Installed & verified (this workspace)

| Item | Source | Installed where | Verified |
|---|---|---|---|
| UI/UX Pro Max | github.com/nextlevelbuilder/ui-ux-pro-max-skill | `.agents/skills/ui-ux-pro-max` (+ banner-design, brand, design-system, slides, ui-styling from same repo) | `skills add … -y --agent '*'`; `search.py --design-system` produced palette/typography/motion plan (adapted, see Decisions) |
| Frontend Design | anthropics/skills (pre-installed) | `.agents/skills/frontend-design/SKILL.md` | read & applied (subject-grounded, anti-template rules) |
| Web Design Guidelines | vercel-labs/agent-skills | `.agents/skills/web-design-guidelines` v1.1.0 (refreshed by vercel-labs install) | `references/command.md` pinned SHA recorded in skill |
| React Best Practices | vercel-labs/agent-skills | `.agents/skills/vercel-react-best-practices` v1.0.0; also loaded via skill tool | 70-rule checklist applied to bundle/dynamic-import & re-render choices |
| Web App Testing | anthropics/skills (pre-installed) | `.agents/skills/webapp-testing` (`scripts/with_server.py`) | Playwright test style followed; repo config uses webServer block instead |
| Playwright | microsoft/playwright (@playwright/test 1.66.1) | devDependency, Chromium installed to ~/.cache/ms-playwright | `npx playwright test tests/e2e/ui-review.spec.ts` — 6 passed; screenshots under `artifacts/screenshots/` |
| Playwright MCP | microsoft/playwright-mcp (@playwright/mcp 0.0.88 on npm) | **Not installed as a live MCP server** — this environment has no MCP host wiring for it; local alternative used: Playwright Test + webapp-testing scripts (same browser engine, reproducible in CI). Recorded honestly, not claimed. |
| axe-core | dequelabs/axe-core 4.14.1 | devDependency; injected into pages by ui-review.spec.ts via same-origin route fulfilment (production CSP blocks inline scripts) | 6 screens scanned at desktop+mobile; annotated results in test run (see Limitations) |

## Programme rules for future UI work

1. Screenshot first: capture changed screens at 1440px and 390px (`npm run build:student` + Playwright) before/after; critique in writing.
2. Design-token changes only in `src/shared/tokens.css`; pupil reading matter stays serif, teacher chrome sans; system font stacks only.
3. Accessibility gate: axe zero critical/serious on changed screens; keyboard walk; focus-visible; `prefers-reduced-motion` respected; contrast ≥4.5:1 body text.
4. States mandatory: loading (spinner), empty, error (role=alert), success (success-box), disabled — never a blank card.
5. Performance: no new runtime deps without licence/byte review; dynamic-import heavy paths (PDF) stay lazy; check bundle output in build log.
6. Preserve spec behaviour: redesign must not change engine semantics, hashes, or file formats. `npm run verify` must pass.

## Visual review findings (before → after)

**Before (generic):** plain white rail with text-only logo, no brand mark; flat single-green palette; `h1` at body size; hero occupying ~15% of the viewport over empty space; lists instead of cards for projects; studio read as one long undifferentiated dump; student screen indistinguishable from teacher chrome; no progress affordance; focus/hover feedback minimal.

**After (this pass):**
- Brand: deep-green rail, bridge-swoosh mark (same motif as favicon), grouped nav (Teacher / Pupil / Support) with SVG icons, privacy footer.
- Colour/type: warm paper background with soft radial tints, teal primary + amber signal accent for warnings/eyebrows; editorial type scale, serif pupil reading text, ≥68ch ledes.
- Home: real hero (“Miss the lesson, not the next one.”), dual CTA, four-card how-it-works, “Honest by design” card.
- Projects: subject-labelled cards with hover lift.
- Studio: proper tab bar (selected tab filled), success-box confirmations, spinners; cards with soft shadows/radius.
- Student: “Your practice pack” eyebrow, plan-status line, animated progress bar with `progressbar` semantics, bordered check-option cards with `:has(:checked)` highlight, success vs hint feedback colours.
- Mobile (390px): rail collapses to wrapped top bar, cards full-width, tabs wrap — verified by screenshot.
- Standalone pupil HTML restyled to match (same tokens inline).

Genuine captures: `docs/assets/rejoin-hero.png`, `rejoin-teacher.png`, `rejoin-student.png` (from production build via Playwright, synthetic demo data only).

## Remaining limitations

- axe annotations are attached to the Playwright run; a zero-violation claim is **not** made here — read the annotated output of `npx playwright test tests/e2e/ui-review.spec.ts` in CI. Manual screen-reader (NVDA/VoiceOver) pass still pending (B09).
- Playwright MCP server not wired in this environment (see table); browser automation is via Playwright Test.
- No dark mode, no icon font, no animation library (intentional: offline, bundle, reduced-motion).
- Colour-vision: feedback never colour-only (text labels everywhere); amber/teal pairing checked by eye, not simulator-verified.
