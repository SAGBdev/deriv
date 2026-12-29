# Changelog

All notable changes to **Deriv** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Self-hosted variable `Inter` (`@fontsource-variable/inter`) for zero third-party UI font requests and full offline typography parity.
- Static Open Graph and Twitter Card fallback metadata in `src/app.html`, plus route-specific canonical URLs aware of both GitHub Pages (`/deriv`) and the upcoming `deriv.sagb.dev` root domain.
- Dedicated `180×180` Apple touch icon and wide/narrow PWA install-prompt screenshots in `static/manifest.webmanifest`.
- Compact **About & Privacy** section in OCR Settings showing version, AGPL-3.0 license, GitHub source link, and local-first data summary.
- Release plumbing: `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, and tag-triggered GitHub Release workflow.

### Changed

- Standardized canonical display name casing to **Deriv**.
- Bumped `package.json` `engines.node` requirement to `>=26.0.0` to match `mise.toml` and CI.
- Tightened Content Security Policy by removing external Google Fonts origins.

## [0.6.0]

- Infinite math canvas workspace (`/`) with pressure-sensitive handwriting, screenshot/camera import, region capture OCR, live KaTeX preview, inline LaTeX editing, docked resizable inspector, undo/redo history, and IndexedDB crash recovery.
- Ephemeral mobile-first Quick OCR mode (`/simple`) with interactive crop modal and per-turn model reruns.
- Multi-provider off-main-thread OCR: in-browser ONNX Web Worker (`Pix2Text MFR 1.5`, `FormulaNet`, `Texify 2 q8`, `TexTeller 3 fp16` with WebGPU/WASM selection), local Ollama, and BYOK Gemini/OpenAI.
- Installable offline-capable PWA with versioned SvelteKit Service Worker shell caching.
