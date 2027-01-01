# Release and signing notes

## Artifacts (v0.2.0 — in preparation; the live latest release is still v0.1.0)

- `Rejoin-Windows-Setup.exe` — NSIS per-user installer, Windows x64.
- `Rejoin-macOS-arm64.dmg` / `Rejoin-macOS-x64.dmg` — split macOS DMGs with accurate architecture labels. (v0.1.0 shipped a single `Rejoin-macOS.dmg` whose architecture is ambiguous — do not rely on it; never publish that name again.)
- `Rejoin-Linux.AppImage` — Linux x64 AppImage.
- `Rejoin-Web.zip` — static self-host build (see README *Self-hosting*).
- `SHA256SUMS.txt` — SHA-256 of every asset above, alphabetical.

## Signing

Preview installers are **unsigned / ad-hoc** unless a signing identity is configured by the owner. Operating systems may warn (“unknown publisher”, Gatekeeper, SmartScreen). That is expected for an unsigned preview: do not instruct users to disable platform protections. The browser/web version needs no install and is the fallback on managed school devices.

## Verification

After download, compare the file hash with `SHA256SUMS.txt`:

```sh
sha256sum Rejoin-Linux.AppImage   # Linux / macOS
```
```powershell
Get-FileHash .\Rejoin-Windows-Setup.exe -Algorithm SHA256   # Windows
```

## Publishing

Publishing is owner-only, via *Build Desktop App* with `publish_release` checked, version `0.2.0`, and a matching existing `v0.2.0` tag pointing at the run commit (see `docs/GITHUB_SETUP.md`). The coding workspace never pushes, tags or publishes.
