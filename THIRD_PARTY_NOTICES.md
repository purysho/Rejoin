# Third-party notices

Rejoin is MIT-licensed (see `LICENSE`). Bundled/runtime dependencies, pinned in `package.json`/`package-lock.json`:

| Package | Version | Licence | Role |
| --- | --- | --- | --- |
| react / react-dom | 19.1.0 | MIT | Teacher + hosted pupil UI |
| pdfjs-dist | 5.3.31 | Apache-2.0 | Bounded PDF text extraction |
| electron | 45.8.3 | MIT | Desktop shell (build/dev only) |
| electron-builder | 26.18.0 | MIT | Native packaging (build only) |
| typescript | 5.8.3 | Apache-2.0 | Compiler (build only) |
| vite / @vitejs/plugin-react | 7.0.0 / 5.0.0 | MIT | Web build (build only) |
| vitest / fast-check | 3.2.4 / 4.1.1 | MIT | Tests (build only) |
| eslint / typescript-eslint | 9.30.0 / 8.35.1 | MIT | Lint (build only) |

Full texts ship with each package under `node_modules/<pkg>/LICENSE`. No fonts, icons or media are fetched at runtime; the app icon is an original inline SVG.
