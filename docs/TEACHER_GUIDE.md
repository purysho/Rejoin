# Teacher guide

Rejoin helps you prepare a short catch-up pack for a pupil who missed a lesson. Everything stays on this device: no account, no upload, no tracking.

## 1. Start from an example or blank

Open **Projects**. Four illustrative examples are built in (maths, fictional history, science simulation, English) — open one to see a complete pack, or start a new project from the Materials tab by pasting text.

## 2. Add material and approve excerpts

In **Materials**, paste the text you taught or import a `.txt`, `.md`, text PDF or `.pptx`. Rejoin extracts selectable text only and lists every warning (scanned pages, hidden slides, truncated text). Select a start/end span and approve it as a pupil excerpt. Nothing reaches a pupil pack unless it is approved, and excerpts are never silently rewritten — if the source changes, the excerpt is flagged for re-review.

Images, diagrams, animations, speaker notes and anything you only *said* cannot be captured. Check each excerpt against the original before approving.

## 3. Map lessons and prerequisites

In **Lessons**, record each lesson's objectives and the prerequisite edges between them (“you need X before Y”), with a reason. Only recorded edges are ever used. Rejoin flags cycles, orphan objectives and unapproved steps before you plan.

## 4. Plan for one pupil

In **Plan**, choose the lessons this pupil missed, the next classroom activity, and a time budget (presets such as 10/20/30 minutes, or a custom 5–120). Rejoin computes the required prerequisite closure, fits it to the budget deterministically, and shows exactly what is included and what is deferred. If the budget cannot cover everything required, Rejoin says **partial** and asks for your confirmation — it never hides the gap. Teacher-discussion steps are listed separately and never counted as covered practice.

You can also import a simple CSV of pupil aliases to missed lesson IDs. Unknown IDs are rejected, never guessed.

## 5. Build and share the pack

Choose **Build pack** to preview the pupil view and teacher guide. Export either:

- a **standalone pupil page** (`.html`) — opens by double-clicking, works fully offline; or
- the **pack data file** (`.rejoin.json`) — open it here via *Open student pack*; or
- a **print** pack (learner and teacher versions are separate).

Practice keys are inside pupil files by design: packs are formative practice, not secure tests. Keep the teacher guide separate.

## 6. Review returned work

In **Evidence**, import the pupil's result file (or paste its text). Rejoin verifies its content hash, then classifies it as imported, duplicate, same observations, conflict, unknown pack or quarantined. Record manual observations explicitly; they stay inert until you confirm any future use.

## 7. Back up

Export a backup from **Evidence** before relying on this browser profile, and store it somewhere safe — backups are unencrypted. Restore replaces workspace data atomically; a corrupt backup leaves existing projects intact.
