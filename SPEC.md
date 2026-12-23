# Deriv Specification

## 1. Identity & Visual Language

A browser-only static SPA (`ssr = false`, `@sveltejs/adapter-static`) for **Deriv** (`deriv.sagb.dev`) — a math scratchpad for writing or importing handwritten equations, selecting regions, linking derivation steps, and turning them into editable LaTeX with OCR. No account, backend, or server-side workspace.

- **Surfaces & palette:** Warm Matte Paper in light mode and Mid-Dark Graphite in dark mode, defined in `oklch` with restrained chroma (`C <= 0.01` neutrals) and dark canvas luminance bounded to avoid glare and halation. Theme state (`System`, `Light`, `Dark`) drives `light-dark()` tokens via `data-theme`.
- **Token layer:** `src/lib/styles/index.css` is the single CSS entry point (`@layer reset, tokens, base, components, utilities;`), importing the canonical Material 3 `--md-sys-*` semantic tokens in `src/lib/styles/tokens.css` (plus Deriv-specific canvas, typography, layout, motion, `--z-*` layering scale, and `@media (prefers-contrast: more)` outline overrides) and shared UI primitives in `src/lib/styles/primitives.css`. Typed `@property --canvas-*` color custom properties bridge resolved CSS theme values to Canvas2D.
- **Geometry, typography & icons:** Soft rounded surface radii, `Inter` (`--font-sans`) for UI copy, monospace (`--font-mono`) for LaTeX/shortcuts/code, and lazily loaded KaTeX for math rendering. All UI icons are inline Lucide SVGs via `Icon.svelte` (no icon libraries or emoji UI icons).
- **Motion & accessibility:** Restrained transitions honoring `prefers-reduced-motion`. Native `<dialog>` modals, live announcements (`LiveAnnouncer`), roving keyboard focus (`roving.ts`), visible `:focus-visible` states (`--md-sys-color-primary`), and automated WCAG contrast + token/z-index/color hygiene checks in `src/lib/styles/tokens.spec.ts`.

## 2. Application Structure, Landmarks & Routes

```text
src/routes/+layout.svelte
├─ <LiveAnnouncer />  (global aria-live polite/assertive regions)
├─ <Toast />          (global toastStore notifications)
├─ Global index.css (tokens + primitives), themeStore dataset.theme & matchMedia sync
└─ Route content
   ├─ / (src/routes/+page.svelte — Infinite Math Canvas)
   │  └─ <WorkspaceShell>
   │     ├─ <ToolRail>             (modes, pen, history, import, OCR/theme controls, BrandMark)
   │     ├─ <CanvasStage>          (Canvas2D world, CaptureTabBar, DraftCaptureControls, ModeGuide)
   │     ├─ <InspectorPanel>       (docked CapturePopover, ChainPopover, OcrSettingsPanel)
   │     └─ Modals & overlays      (CapturePopover [modal], ChainPopover [modal],
   │                                CameraCaptureModal, ConfirmDialog)
   │
   └─ /simple (src/routes/simple/+page.svelte — Quick OCR Mode)
      ├─ <SimpleHeader>            (BrandMark, theme, OCR settings trigger, link to /)
      ├─ <SimpleFeed>              (SimpleTurnCard list, sample buttons)
      ├─ <SimpleComposer>          (upload, camera, paste, sample actions)
      └─ Modals & overlays         (SimpleCropModal, CameraCaptureModal, OcrSettingsPanel [modal])
```

### Routes

| Route     | Purpose                                                                                                                                      |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`       | Infinite math canvas workspace with drawing, erasing, capture OCR, derivation chain linking, docked inspector, and zoomed modal result views |
| `/simple` | Lightweight mobile-first single-expression quick OCR feed with interactive cropping and per-turn model reruns                                |

Both routes build as client-side static pages (`@sveltejs/adapter-static`).

## 3. Architecture & Module Map

Deriv runs two distinct rendering loops to keep drawing responsive at 60fps:

1. **Svelte 5 DOM loop:** Runes-based stores and top-down props drive the tool rail, inspector, popovers, dialogs, and `/simple` feed. Workspace component props are grouped via narrow structural interfaces in `src/lib/components/workspace/contracts.ts`.
2. **Canvas2D `requestAnimationFrame` loop:** `src/lib/workspace/renderer.ts` renders the dot grid, pressure-sensitive ink strokes, capture outlines, derivation links, imported screenshots, selection, hover, and shrink animations. High-frequency stroke data (`_strokes`) and the image blob registry (`imageBlobs`) stay plain non-reactive structures inside `CanvasDocumentState`.

### Module Map (`src/lib/`)

| Area                         | Modules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shared app stores & a11y** | `theme.ts` (pure preference storage/resolution), `theme.svelte.ts` (`themeStore` singleton), `ui/toast.svelte.ts` (`toastStore` singleton), `a11y/announcer.svelte.ts` (`LiveAnnouncer` state)                                                                                                                                                                                                                                                                                                        |
| **Workspace runtime**        | `workspace/canvas-controller.svelte.ts` (orchestrator), `workspace-runtime.ts` (shared `WorkspaceRuntime` bundle), `canvas-document-state.svelte.ts` (domain collections, non-reactive `_strokes`, `imageBlobs` registry), `canvas-ui-state.svelte.ts` (ephemeral capture/chain UI flags), `canvas-input-state-machine.ts` (discriminated `ActiveGesture` union), `canvas-draft-capture.ts` (`shrinkAnims` owner), `canvas-camera-controller.ts`, `canvas-selection-modes.ts`, `canvas-ocr-runner.ts` |
| **Workspace support**        | `workspace/canvas-media-ingestion.ts`, `canvas-keyboard-router.ts`, `canvas-viewport-adapter.ts` (viewport sizing & placement), `canvas-hit-testing.ts`, `browser-env.ts` (media/transition/dialog/selection/file-picker/clipboard adapters), `renderer.ts` (Canvas2D loop + `BackdropCacheKey`), `history.ts`, `clipboard.ts`, `keyboard.ts`, `types.ts`                                                                                                                                             |
| **Chains & LaTeX alignment** | `workspace/graph.ts` (DAG topology & cycle detection), `workspace/chain-format.ts` (LaTeX/Markdown export), `workspace/link-geometry.ts` (quadratic Bézier curve math & hit-testing), `latex/alignment.ts` (shared depth-aware alignment scanner used by `latex/format.ts` and `workspace/chain-format.ts`), `latex/format.ts` (LaTeX normalization and `formatForLlm`), `latex/katex.ts` (lazy KaTeX loader)                                                                                         |
| **Persistence (acyclic)**    | `workspace/canvas-persistence-manager.ts` (debounced persistence orchestration via flat `DocumentChange`), `workspace/storage.ts` (public facade over `storage-schema.ts`, `storage-validation.ts`, `storage-image-budget.ts`, `storage-idb.ts`, `storage-migration.ts`, and `persistence-codec.ts`)                                                                                                                                                                                                  |
| **Canvas primitives**        | `canvas/types.ts`, `canvas/camera.ts` (world/screen transforms, zoom, viewport fitting), `canvas/geometry.ts` (bounds, segment distance, stroke hit-testing, tiled placement), `canvas/stroke-renderer.ts` (cached & incremental pressure-sensitive ribbon strokes), `canvas/smoother.ts`, `canvas/export.ts` (PNG export, image decoding, `computeOcrStrokeWidth`)                                                                                                                                   |
| **OCR engine**               | `ocr/types.ts`, `ocr/settings.svelte.ts`, `ocr/settings-repository.ts`, `ocr/provider-runner.ts`, `ocr/onnx.ts` + `onnx.worker.ts`, `ocr/preprocess.ts`, `ocr/ollama.ts`, `ocr/byok.ts`, `ocr/mock.ts`, `ocr/latex.ts` (`MATH_OCR_PROMPT`), `ocr/cache.ts` + `cache-store.svelte.ts`, `ocr/samples.ts` + `samples.svelte.ts` (guarded `SampleLoader`), `ocr/selection.ts`, `ocr/http.ts`, `ocr/image-encoding.ts`                                                                                     |
| **Simple mode**              | `simple/controller.svelte.ts`, `simple/crop-geometry.ts` (pure rect clamping & SVG scrim path), `simple/image.ts`, `simple/types.ts`                                                                                                                                                                                                                                                                                                                                                                  |
| **Component layers**         | `components/layout/` (`WorkspaceShell`), `components/ui/` (`Icon`, `ConfirmDialog`, `ModalDialog`, `MathPreview`, `ScrollableMath`, `LiveAnnouncer`, `Toast`, `Tooltip`, `roving.ts`), `components/shared/` (`BrandMark`, `CameraCaptureModal`), `components/ocr/` (`OcrSettingsPanel`, `OcrModelSelect`), `components/workspace/` (rail, stage, inspector, capture/chain popovers, `CaptureActionBar`, `contracts.ts`), `components/simple/`                                                         |

Static import checks across `src/lib/` (`src/lib/architecture.spec.ts`) enforce **zero runtime import cycles** and KaTeX bundle isolation; ESLint `no-restricted-imports` rules enforce server-only, deep-relative, `src/lib/components/ui/`, and `storage.ts` facade boundaries.

## 4. Core Features, Runtime Flow & Boundaries

### Canvas Workspace (`/`)

- **Modes:** `Select`, `Write`, `Erase`, `Capture`, and `Link`. Holding `Ctrl`/`Cmd` temporarily activates Select. Dragging a capture moves the selected group along with intersecting strokes and screenshots.
- **Handwriting & screenshots:** Capture mode normalizes a drag rectangle, tightens bounds around intersecting ink, renders a PNG crop, and invokes the active `OcrProvider`. Images imported via picker, drag-and-drop, paste, camera, or samples are decoded, tiled near viewport center, and remain visible on the canvas.
- **Derivation chains:** Link mode connects captures into a DAG (`wouldCreateCycle` prevents cycles). Linked chains compute topological order and export aligned multi-line LaTeX or Markdown through `chain-format.ts` and `latex/alignment.ts`.
- **Result views:** `CapturePopover` and `ChainPopover` support `presentation: 'docked' | 'modal'` (inside `InspectorPanel` or as a zoomed modal overlay). Shared `CaptureActionBar`, `MathPreview`, and `OcrModelSelect` eliminate duplicate controls across routes and views.
- **Undo/redo & clipboard:** Bounded 50-snapshot stacks cover stroke edits, clearing, deleting selected captures, moving ink with captures, and pasting copied captures. System image paste takes precedence over in-app capture paste.

### Quick OCR Mode (`/simple`)

- Mobile-first single-expression feed supporting file upload, clipboard paste, camera capture, and guarded sample loading (`SampleLoader` blocks overlapping fetches).
- Interactive `SimpleCropModal` delegates all pointer, keyboard, numeric percent clamping, and SVG scrim math to `src/lib/simple/crop-geometry.ts`.
- Each turn uses `<MathPreview />` and `<OcrModelSelect />` for live KaTeX preview and per-turn model reruns. Notifications flow through the global `toastStore`.

### OCR Providers & Worker Boundary

- **In-Browser ONNX:** Runs off the main thread in `onnx.worker.ts` (FormulaNet custom preprocessing and Hugging Face image-to-text pipelines). One runner is cached per model/dtype/subfolder tuple. Model weights live in browser Cache Storage and can be flushed independently of canvas data.
- **Ollama (Local):** Direct browser HTTP request to a user-configured endpoint (requires CORS configured on Ollama).
- **BYOK (Gemini / OpenAI):** API key stays strictly in `localStorage` and is sent directly from the browser to the chosen vendor endpoint.
- **Mock OCR:** Deterministic local provider for UI testing with no network calls.
- Rerunning aborts any prior in-flight request for that capture. Switching providers closes open capture panels without auto-rerunning existing captures.

### Persistence & Privacy

- **IndexedDB (`deriv-v1`):** Persists strokes, camera, capture groups, derivation links, editable LaTeX, and compressed screenshot blobs after a 350 ms debounce via `CanvasPersistenceManager.applyDocumentChange(...)`. Screenshot storage is capped at 10 MB total (oldest evicted first) with a quota fallback that preserves non-image slices if blob writes fail.
- **`localStorage`:** OCR settings and BYOK API keys, theme preference (`deriv:theme:v1`), and sidebar width.
- **Ephemeral (lost on reload):** Selection, in-app copy buffer, undo/redo history, active gesture state, and capture/chain open/zoomed/copied UI state (`CanvasUiState`). Restored captures start collapsed.
- **Clear all data:** Wipes the `deriv-v1` IndexedDB database, cached ONNX models in Cache Storage, and app `localStorage` entries after confirmation.

### Keyboard Shortcuts (`src/lib/workspace/keyboard.ts`)

| Key / gesture                       | Action                                                              |
| ----------------------------------- | ------------------------------------------------------------------- |
| `S` / `W` / `E` / `C` / `L`         | Switch to Select / Write / Erase / Capture / Link mode              |
| Hold `Ctrl` / `Cmd`                 | Temporarily activate Select mode                                    |
| `Space` + drag / middle-button drag | Pan the canvas                                                      |
| `Arrow` / `Shift+Arrow` (canvas)    | Pan the canvas in small / large steps                               |
| `Enter` (canvas focused)            | Trigger canvas capture flow                                         |
| Scroll wheel / `+` (`=`) / `-`      | Zoom at the pointer / zoom in / zoom out                            |
| `F` / `0`                           | Fit all strokes and captures in view / reset camera to origin 100%  |
| `Ctrl+Z` / `Cmd+Z`                  | Undo                                                                |
| `Ctrl+Y` / `Cmd+Y` / `Ctrl+Shift+Z` | Redo                                                                |
| `Ctrl+C` / `Cmd+C`                  | Copy selected captures and intersecting handwriting                 |
| `Ctrl+V` / `Cmd+V`                  | Paste copied captures; system image clipboard imports a screenshot  |
| `Delete` / `Backspace`              | Delete selected captures and intersecting handwriting               |
| `X`                                 | Open the clear-canvas confirmation dialog                           |
| `[`                                 | Toggle tool rail width                                              |
| `Escape`                            | Close settings, cancel active gesture/draft, hide/restore, deselect |

Shortcuts other than `Escape` are ignored in text inputs, selects, textareas, and editable elements. Single-key shortcuts can be toggled off in the inspector and are suppressed on interactive controls.

## 5. Engineering, UI & Verification Guardrails

- **Svelte 5 runes only:** Runes mode is enforced compiler-wide (`$state`, `$derived`, `$effect`, `$props`, `$bindable`). No legacy `export let`, `$:`, `createEventDispatcher`, or `<slot>`.
- **SPA & worker boundaries:** No server-only SvelteKit routes or modules (`+server.ts`, `+page.server.ts`, `src/lib/server/`). Heavy compute (ONNX inference) stays in Web Workers; KaTeX stays lazily loaded (`src/lib/architecture.spec.ts` enforces bundle isolation across `src/`).
- **Strict TypeScript & validation:** `strict: true` + `recommendedTypeChecked` ESLint. No `any`, unsafe casts, or floating promises. Validate untrusted external payloads (`localStorage`, IndexedDB, HTTP responses, worker messages) at boundaries.
- **Tokens & styling:** Import `src/lib/styles/index.css` as the single CSS entry point, reuse `src/lib/styles/primitives.css` (`.ui-btn*`, `.ui-input`, `.ui-field`, `.ui-panel*`, `.ui-badge`, `.ui-label`, `.sr-only`), and consume semantic `--md-sys-*`, `--z-*`, and Deriv-specific tokens from `src/lib/styles/tokens.css` only — no hardcoded colors, numeric `z-index`, font stacks, or spacing literals. Use logical CSS properties (`inline`/`block`), fluid `clamp()` combining `rem` + viewport units for headings, and `rem` for UI controls. `tokens.spec.ts` fails on unreferenced `:root` tokens, undefined `var()`/`getPropertyValue()` refs, raw numeric `z-index` or hex/rgb/hsl color literals in `.svelte` `<style>` blocks, and WCAG contrast regressions.
- **Semantic HTML & states:** One `<h1>` per view, native `<button>`/`<a>`/`<dialog>` elements, labeled landmarks and icon-only controls, visible `:focus-visible` outlines, and complete interactive states (default, hover/focus, active, disabled, loading, empty, error).
- **Module aliases & imports:** Prefer `#lib/*` (or `$lib/*`) over deep relative paths. ESLint `no-restricted-imports` enforces the `storage.ts` facade, domain-agnostic `src/lib/components/ui/`, no server-only imports, and no deep relative imports inside `src/lib/`; `src/lib/architecture.spec.ts` enforces zero runtime import cycles across `src/lib/`.
- **Tests & verification:**
  - Pure TS specs (`src/**/*.spec.ts`) run in Vitest's Node project; component/DOM specs (`src/**/*.svelte.spec.ts`) run in headless Chromium via `vitest-browser-svelte` + Playwright.
  - `expect.requireAssertions` is enabled — every test must execute at least one assertion.
  - Gates: `pnpm check` (Svelte/TypeScript), `pnpm lint` (Prettier + ESLint), `pnpm test` (full Vitest suite), `pnpm build` (static production bundle), or `mise run verify`.
