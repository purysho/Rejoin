# Security

Rejoin treats every imported file as untrusted.

- **Parsing bounds:** ZIP/PDF/PPTX extraction enforces byte, entry, page, ratio and depth limits; XML rejects DTDs/entities (XXE); decompression bombs and zip-slip paths are refused. Extractors run with metered, bounded work.
- **Strict data:** JSON import rejects duplicate keys, dangerous keys (`__proto__` etc.), unpaired surrogates and non-finite numbers. Every pack/result/backup carries a canonical-content SHA-256; mismatches are refused, never silently repaired.
- **No code from content:** pupil files render with `textContent`/escaped React output, a `default-src 'none'` CSP, and no `eval`, workers, fetch or service worker in the standalone artifact.
- **Web:** CSP meta (`default-src 'self'`, `connect-src 'none'`), hash routing under the configured base, precache-only service worker scoped to the app.
- **Desktop:** Electron with `contextIsolation`, `sandbox`, `nodeIntegration: false`, window-open denied, navigation locked to the packaged protocol, permissions denied, no updater.
- **Not a secure assessment:** practice keys ship inside pupil files by design. Rejoin must never be used where answer secrecy matters, and integrity hashes detect accidents/corruption — a deliberately rehashed tampered file is not treated as malicious-authentic, only as schema-valid practice data.
- **Secrets:** the app has no credentials, tokens (beyond an optional pack correlation token shown to the teacher) or network endpoints. Report issues to the repository owner privately; do not attach real pupil data to reports.
