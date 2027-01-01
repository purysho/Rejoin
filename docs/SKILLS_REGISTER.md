# Skills register (§17)

Installed locally in `.agents/skills/` (38 skills, see `INSTALLED-SKILLS.md` / `SKILL-CLASSIFICATION.md`). Selected for Rejoin build:

| Skill | Applied to | Decision |
|---|---|---|
| speckit-* (8) | B00–B01 requirements traceability | Used as method reference; canonical spec remains RJ-SRS-001, no competing spec generated |
| systematic-debugging | B02–B08 failures | Used |
| verification-before-completion | B08 final audit | Used |
| property-based-testing | B02 oracle/property suites (fast-check) | Used |
| differential-review | B06 security variant review | Used |
| frontend-design, web-design-guidelines | B03 UI | Used |
| webapp-testing | B03–B06 Playwright e2e | Used |
| reverse-engineer-anything + REA set | Not needed for Rejoin (spec §17: conditional only) | Skipped — owner tooling, not app dependency |

No skill overrides RJ-SRS-001. No remote content executed from skills.
