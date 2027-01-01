# Privacy

Rejoin is local-first:

- Projects, packs and results are stored only in this browser/desktop profile (IndexedDB). Nothing is uploaded, synced or tracked.
- There are no accounts, analytics, ads, fonts, CDNs or remote API calls. The app's Content-Security-Policy blocks network connections (`connect-src 'none'`).
- A standalone pupil `.html` file works offline and transmits nothing. Its result file records only activity visit/skip/help flags and check-attempt summaries — no pupil name, grade or free text is requested by the app.
- Backups are **unencrypted** JSON exports you create explicitly. Store them somewhere safe and treat them like the source material they contain. “Share resources only” backups exclude cases/results.
- Alias CSVs map your own nicknames to lessons; they never leave the device except inside a backup you export.
- Teachers remain responsible for school policy: use aliases rather than real pupil identifiers where possible, and do not store special-category data in teacher texts.
