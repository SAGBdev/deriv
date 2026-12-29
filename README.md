# Deriv

**Live:** [sagbdev.github.io/deriv](https://sagbdev.github.io/deriv) _(custom domain `deriv.sagb.dev` coming soon)_

Client-side infinite math scratchpad and mobile-first quick OCR workspace with handwritten derivation capture, multi-provider math OCR (in-browser ONNX Web Worker, local Ollama, and BYOK Gemini/OpenAI), and live KaTeX rendering — zero accounts, zero backend round-trips.

## Modes

### Canvas Mode (`/`)

Infinite math scratchpad for desktop, tablet, and stylus: smooth pressure-sensitive handwriting, pasted/dropped screenshots, region capture boxes, live KaTeX preview, inline LaTeX editing, docked/resizable inspector, and automatic IndexedDB persistence.

![Deriv Canvas Mode](./docs/screenshots/canvas-mode.png)

### Simplified Mode (`/simple`)

Mobile-first, ephemeral conversation-style UX for fast one-off math recognition: native camera capture or upload, quick preview with optional drag-to-crop, live OCR progress with cancellation, KaTeX preview, inline LaTeX editing, and one-tap `$$…$$` copy.

<p align="center">
  <img src="./docs/screenshots/simple-mode.png" alt="Deriv Simplified Mode on mobile" width="320" />
</p>

## Install as a PWA (Offline Support)

Deriv is installable as a standalone Progressive Web App on Chromium browsers (desktop & Android) and Safari (iOS _Share → Add to Home Screen_ / macOS _File → Add to Dock_):

- **Opens to Canvas (`/`)** by default, with app shortcuts to both **Canvas** (`/`) and **Quick OCR** (`/simple`).
- **Offline-capable:** A built-in SvelteKit Service Worker precaches the app shell and static assets in a versioned cache (`deriv-shell-*`), leaving ONNX model caches, IndexedDB, and `localStorage` untouched across routine updates. Once an in-browser ONNX model has been downloaded, OCR continues working offline.
- **Scratchpad storage note:** IndexedDB (`deriv-scratchpad`) is meant for tab-close and crash recovery, not permanent storage. Copy finished LaTeX to your notes app (e.g., Obsidian) — routine app updates preserve your canvas, but breaking schema updates may reset the scratchpad.

## Architecture

- **Static SPA (`@sveltejs/adapter-static`, `ssr = false`)**: Two isolated routes — `/` (infinite canvas workspace) and `/simple` (lightweight mobile OCR mode that never loads the Canvas2D render loop).
- **Svelte 5 Runes**: Compiler-enforced runes mode (`$state`, `$derived`, `$effect`, `$props`) with strict TypeScript (`strict: true`) and type-checked ESLint.
- **Canvas2D Render Loop**: World/screen camera transforms, stroke smoothing, dirty-rect rendering, undo/redo history, and IndexedDB persistence (`deriv-scratchpad`) for strokes, images, and captures.
- **Off-Main-Thread OCR**:
  - **In-Browser ONNX (`onnx.worker.ts`)**: Runs math OCR models (`Pix2Text MFR 1.5`, `FormulaNet`, `Texify 2 q8`, `TexTeller 3 fp16`) via `@huggingface/transformers` inside a dedicated Web Worker with browser cache persistence.
  - **Local Ollama**: Direct browser-to-localhost requests against vision models (e.g., `qwen2.5vl`).
  - **BYOK (Gemini / OpenAI)**: Client-side API calls using keys stored strictly in `localStorage`.
- **KaTeX Rendering**: Lazily loaded with bounded `maxSize`/`maxExpand` and `trust: false` for safe rendering of OCR output.

## Quickstart (Fresh Machine / Laptop)

With [`mise`](https://mise.jdx.dev/) installed:

```sh
mise trust
mise install
mise run setup
```

`mise run setup` installs dependencies (`pnpm install --frozen-lockfile`), wires `.githooks/` into `git config core.hooksPath`, runs `svelte-kit sync`, and installs the headless Chromium binary for Vitest browser component tests.

## Common Commands

| `mise` Task           | `pnpm` Equivalent                       | Purpose                                                 |
| --------------------- | --------------------------------------- | ------------------------------------------------------- |
| `mise run dev`        | `pnpm dev`                              | Start Vite dev server                                   |
| `mise run verify`     | `pnpm check && pnpm lint && pnpm test`  | Run all static & test verification gates                |
| `mise run check`      | `pnpm check`                            | Run `svelte-kit sync` + `svelte-check`                  |
| `mise run lint`       | `pnpm lint`                             | Check formatting (`prettier --check`) and ESLint        |
| `mise run format`     | `pnpm format`                           | Format files with Prettier (`prettier --write`)         |
| `mise run test`       | `pnpm test`                             | Run Node unit specs + headless Chromium component specs |
| `mise run build`      | `pnpm build`                            | Build static SPA bundle into `build/`                   |
| `mise run hooks`      | `git config core.hooksPath .githooks`   | Re-wire `.githooks` (`pre-commit` & `commit-msg`)       |
| `mise run playwright` | `pnpm exec playwright install chromium` | Install Playwright Chromium browser                     |

## Local ONNX Models (Optional, Dev Only)

In production, ONNX models download directly from Hugging Face into the browser cache on first use. During `pnpm dev`, Vite also serves local copies from `.local-models/` at `/models/` (gitignored and never copied into `build/`).

Put each model under `.local-models/<modelId>` matching `ONNX_MODEL_PRESETS` in `src/lib/ocr/onnx.ts`:

```sh
# Example: download the default Pix2Text MFR 1.5 preset (~73 MB)
hf download strangelab/pix2text-mfr-1.5-onnx-cache-fp16-storage \
  --local-dir .local-models/strangelab/pix2text-mfr-1.5-onnx-cache-fp16-storage

# Other presets (optional):
#   alephpi/FormulaNet
#   Xenova/texify2
#   onnx-community/TexTeller3-ONNX
```

To migrate an older `static/models/` folder without re-downloading:

```sh
mv static/models .local-models
```

To delete local dev models (and optionally clear cached browser copies via **OCR Settings → Flush cache**):

```sh
rm -rf .local-models
```

## Agent & Contributor Workflow

See [`AGENTS.md`](./AGENTS.md) for development conventions, Svelte 5 runes rules, SPA boundaries, and commit/hook guardrails.
