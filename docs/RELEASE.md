# Release and signing notes

## Artifacts (v0.1.0)

- `Rejoin-Windows-Setup.exe` — NSIS per-user installer, Windows x64.
- `Rejoin-macOS.dmg` — macOS DMG (universal Intel + Apple Silicon when the builder prints a universal binary; otherwise split AppleSilicon/Intel DMGs with accurate labels).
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

Publishing is owner-only, via *Build Desktop App* with `publish_release` checked and a matching existing `v0.1.0` tag (see `docs/GITHUB_SETUP.md`). The coding workspace never pushes, tags or publishes.
