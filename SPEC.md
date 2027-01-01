# Deriv Specification

## 1. Identity & Visual Language

A browser-only static SPA (`ssr = false`, `@sveltejs/adapter-static`) for **Deriv** (`deriv.sagb.dev`) — a math scratchpad for writing or importing handwritten equations, selecting regions, and turning them into editable LaTeX with OCR. No account, backend, or server-side workspace.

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
   │     ├─ <CanvasStage>          (Canvas2D world, CaptureTabBar, ImageTabBar, DraftCaptureControls, ModeGuide)
   │     ├─ <InspectorPanel>       (docked CapturePopover stack, Outline, OcrSettingsPanel, reopen button)
   │     └─ Modals & overlays      (ConfirmDialog)
   │
   └─ /simple (src/routes/simple/+page.svelte — Quick OCR Mode)
      ├─ <SimpleHeader>            (BrandMark, theme, OCR settings trigger, link to /)
      ├─ <SimpleFeed>              (SimpleTurnCard list, sample buttons)
      ├─ <SimpleComposer>          (upload, native camera input, paste, sample actions)
      └─ Modals & overlays         (SimpleCropModal, OcrSettingsPanel [modal])
```

### Routes

| Route     | Purpose                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------- |
| `/`       | Infinite math canvas workspace with drawing, erasing, capture OCR, and a docked inspector                     |
| `/simple` | Lightweight mobile-first single-expression quick OCR feed with interactive cropping and per-turn model reruns |

Both routes build as client-side static pages (`@sveltejs/adapter-static`).

## 3. Architecture & Module Map

Deriv runs two distinct rendering loops to keep drawing responsive at 60fps:

1. **Svelte 5 DOM loop:** Runes-based stores and top-down props drive the tool rail, inspector, popovers, dialogs, and `/simple` feed. Workspace component props are grouped via narrow structural interfaces in `src/lib/components/workspace/contracts.ts`.
2. **Canvas2D `requestAnimationFrame` loop:** `src/lib/workspace/renderer.ts` renders the dot grid, pressure-sensitive ink strokes, capture outlines, imported screenshots, selection, hover, and shrink animations. High-frequency stroke data (`_strokes`) and the image blob registry (`imageBlobs`) stay plain non-reactive structures inside `CanvasDocumentState`.

### Module Map (`src/lib/`)

| Area                         | Modules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shared app stores & a11y** | `theme.ts` (pure preference storage/resolution), `theme.svelte.ts` (`themeStore` singleton), `ui/toast.svelte.ts` (`toastStore` singleton), `ui/lazy-component.svelte.ts`, `ui/modal-stack.ts`, `a11y/announcer.svelte.ts` (`LiveAnnouncer` state), `a11y/focus.ts`, `a11y/focus-registry.ts`                                                                                                                                                                                                   |
| **Workspace runtime**        | `workspace/canvas-controller.svelte.ts` (orchestrator), `workspace-runtime.ts` (shared `WorkspaceRuntime` bundle), `canvas-document-state.svelte.ts` (domain collections, non-reactive `_strokes`, `imageBlobs` registry), `canvas-ui-state.svelte.ts` (ephemeral capture UI flags), `canvas-input-state-machine.ts` (discriminated `ActiveGesture` union), `canvas-draft-capture.ts` (`shrinkAnims` owner), `canvas-camera-controller.ts`, `canvas-selection-modes.ts`, `canvas-ocr-runner.ts` |
| **Workspace support**        | `workspace/canvas-media-ingestion.ts`, `canvas-keyboard-router.ts`, `canvas-viewport-adapter.ts` (viewport sizing & placement), `viewport-image-decoder.ts`, `canvas-hit-testing.ts`, `browser-env.ts` (media/dialog/selection/file-picker/clipboard adapters), `renderer.ts` (Canvas2D loop + `BackdropCacheKey`), `history.ts`, `clipboard.ts`, `keyboard.ts`, `types.ts`                                                                                                                     |
| **LaTeX & KaTeX**            | `latex/alignment.ts` (depth-aware alignment scanner used by `latex/format.ts`), `latex/format.ts` (LaTeX normalization, `formatForLlm`, `formatAllForLlm`), `latex/katex.ts` (lazy KaTeX loader)                                                                                                                                                                                                                                                                                                |
| **Persistence (acyclic)**    | `workspace/canvas-persistence-manager.ts` (debounced & coalesced state saves with `strokesDirty` tracking, batched image blob writes/deletes, FIFO write queue), `workspace/storage.ts` (single-schema `deriv-scratchpad` v1 IndexedDB layer with `state` split keys `meta`/`strokes`/`imageSizes` plus legacy `current`, and `images` store; zero migrations, wipe-on-incompatible)                                                                                                            |
| **Canvas primitives**        | `canvas/types.ts`, `canvas/camera.ts` (world/screen transforms, zoom, viewport fitting), `canvas/geometry.ts` (bounds, segment distance, stroke hit-testing, tiled placement), `canvas/stroke-renderer.ts` (cached & incremental pressure-sensitive ribbon strokes), `canvas/smoother.ts`, `canvas/export.ts` (PNG export, image decoding, `computeOcrStrokeWidth`)                                                                                                                             |
| **OCR engine**               | `ocr/types.ts`, `ocr/metadata.ts`, `ocr/settings.svelte.ts`, `ocr/settings-repository.ts`, `ocr/provider-runner.ts`, `ocr/onnx.ts` + `onnx.worker.ts`, `ocr/preprocess.ts`, `ocr/ollama.ts`, `ocr/byok.ts`, `ocr/latex.ts` (`MATH_OCR_PROMPT`), `ocr/cache.ts` + `cache-store.svelte.ts`, `ocr/samples.ts` + `samples.svelte.ts` (guarded `SampleLoader`), `ocr/selection.ts`, `ocr/http.ts`, `ocr/image-encoding.ts`                                                                           |
| **Simple mode**              | `simple/controller.svelte.ts`, `simple/crop-geometry.ts` (pure rect clamping & SVG scrim path), `simple/image.ts`, `simple/types.ts`                                                                                                                                                                                                                                                                                                                                                            |
| **PWA & offline shell**      | `pwa/service-worker-policy.ts` (pure cache-key, precache filter, and fetch-strategy classifier), `src/service-worker/index.ts` (SvelteKit Service Worker precaching immutable/static/prerendered shell assets into `deriv-shell-<version>` without touching `transformers-cache` or cross-origin requests), `static/manifest.webmanifest` (`start_url: "./"`, `id: "./"`, shortcuts for `/` and `/simple`)                                                                                      |
| **Component layers**         | `components/layout/` (`WorkspaceShell`), `components/ui/` (`Icon`, `ConfirmDialog`, `ModalDialog`, `MathPreview`, `ScrollableMath`, `LiveAnnouncer`, `Toast`, `Tooltip`, `roving.ts`), `components/shared/` (`BrandMark`), `components/ocr/` (`OcrSettingsPanel`, `OcrModelSelect`), `components/workspace/` (rail, stage, inspector, `CapturePopover`, `CaptureActionBar`, `contracts.ts`), `components/simple/`                                                                               |

ESLint `no-restricted-imports` rules enforce server-only, deep-relative, `src/lib/components/ui/`, domain-to-toast, and `/simple`-to-workspace boundaries.

## 4. Core Features, Runtime Flow & Boundaries

### Canvas Workspace (`/`)

- **Modes:** `Select`, `Write`, `Erase`, and `Capture`. Holding `Ctrl`/`Cmd` temporarily activates Select. Dragging a capture moves the selected group along with intersecting strokes and screenshots.
- **Handwriting & screenshots:** Capture mode normalizes a drag rectangle, tightens bounds around intersecting ink, renders a PNG crop, and invokes the active `OcrProvider`. Images imported via picker, drag-and-drop, paste, native camera capture (`<input type="file" accept="image/*" capture="environment">`), or samples are decoded, tiled near viewport center, and remain visible on the canvas.
- **Result views:** Docked `CapturePopover` cards render inside `InspectorPanel` alongside an `Outline` view (with an inset corner reopen button when collapsed and items exist). Open captures can be reordered via Up/Down controls or `Alt+↑`/`Alt+↓`, and the inspector header provides a **Copy all** action (`formatAllForLlm`) that copies all ready open captures in order. Shared `CaptureActionBar`, `MathPreview`, and `OcrModelSelect` eliminate duplicate controls across routes and views.
- **Undo/redo & clipboard:** Bounded 50-snapshot stacks cover stroke edits, clearing, deleting selected captures, moving ink with captures, and pasting copied captures. System image paste takes precedence over in-app capture paste.

### Quick OCR Mode (`/simple`)

- Mobile-first single-expression feed supporting file upload, clipboard paste, native camera capture (`<input type="file" accept="image/*" capture="environment">`), and guarded sample loading (`SampleLoader` blocks overlapping fetches).
- Interactive `SimpleCropModal` delegates all pointer, keyboard, numeric percent clamping, and SVG scrim math to `src/lib/simple/crop-geometry.ts`.
- Each turn uses `<MathPreview />` and `<OcrModelSelect />` for live KaTeX preview and per-turn model reruns. Notifications flow through the global `toastStore`.

### OCR Providers & Worker Boundary

- **In-Browser ONNX:** Runs off the main thread in `onnx.worker.ts` (FormulaNet and TexTeller custom preprocessing and Hugging Face image-to-text pipelines). Shipped presets in `src/lib/ocr/metadata.ts`: `Pix2Text MFR 1.5` (default), `FormulaNet`, `Texify 2 q8`, and `TexTeller 3 fp16` (marked heavy in the model hub). Each preset declares `preferredDevices` (`['webgpu', 'wasm']` for `fp16`/`fp32`, `['wasm']` for `q8`), combined with a runtime WebGPU (`shader-f16`) probe, an `Auto / WebGPU / WASM` backend toggle in `OcrSettingsPanel`, and automatic fallback to WASM on init failure. One runner is cached per model/dtype/subfolder/device-preference tuple. Model weights live in browser Cache Storage and can be flushed independently of canvas data.
- **Ollama (Local):** Direct browser HTTP request to a user-configured endpoint (requires CORS configured on Ollama).
- **BYOK (Gemini / OpenAI):** API key stays strictly in `localStorage` and is sent directly from the browser to the chosen vendor endpoint.
- Rerunning aborts any prior in-flight request for that capture. Switching providers closes open capture panels without auto-rerunning existing captures.

### Persistence & Privacy

- **IndexedDB (`deriv-scratchpad`, v1):** Two-store schema (`state` and `images`, where `images` stores raw `Blob`s keyed by image ID) with zero migrations and a wipe-on-incompatible policy (mismatched `schemaVersion` or malformed state wipes both stores and opens an empty canvas). The `state` store uses split keys — `'meta'` (camera, captures, image refs, `updatedAt`), `'strokes'` (stroke data), and `'imageSizes'` (per-image byte-size map reconciled on load) — with `'current'` kept only as a legacy read key (`LEGACY_STATE_KEY`) deleted on the next stroke write. `CanvasPersistenceManager` debounces state saves (`350 ms`), coalesces queued state writes in a FIFO queue, skips rewriting `'strokes'` when only camera or metadata changed, and batches image blob writes/deletes so panning, zooming, and drawing strokes never rewrite image blobs. Screenshot storage is capped at 10 MB total (`MAX_PERSISTED_SCREENSHOT_BYTES`).
- **`localStorage`:** OCR settings and BYOK API keys, theme preference (`deriv:theme:v1`), and sidebar width.
- **Ephemeral (lost on reload):** Selection, in-app copy buffer, undo/redo history, active gesture state, and capture open/copied UI state (`CanvasUiState`). Restored captures start collapsed.
- **Clear all data:** Wipes the `deriv-scratchpad` IndexedDB database, cached ONNX models in Cache Storage, and app `localStorage` entries after confirmation.

### Keyboard Shortcuts (`src/lib/workspace/keyboard.ts`)

| Key / gesture                       | Action                                                              |
| ----------------------------------- | ------------------------------------------------------------------- |
| `S` / `W` / `E` / `C`               | Switch to Select / Write / Erase / Capture mode                     |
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
| `Alt+↑` / `Alt+↓` (inspector card)  | Reorder open capture up / down                                      |
| `Escape`                            | Close settings, cancel active gesture/draft, hide/restore, deselect |

Shortcuts other than `Escape` are ignored in text inputs, selects, textareas, and editable elements. Single-key shortcuts can be toggled off in the inspector and are suppressed on interactive controls.

## 5. Engineering, UI & Verification Guardrails

- **Svelte 5 runes only:** Runes mode is enforced compiler-wide (`$state`, `$derived`, `$effect`, `$props`, `$bindable`). No legacy `export let`, `$:`, `createEventDispatcher`, or `<slot>`.
- **SPA & worker boundaries:** No server-only SvelteKit routes or modules (`+server.ts`, `+page.server.ts`, `src/lib/server/`). Heavy compute (ONNX inference) stays in Web Workers; KaTeX stays lazily loaded via `src/lib/latex/katex.ts`.
- **Strict TypeScript & validation:** `strict: true` + `recommendedTypeChecked` ESLint. No `any`, unsafe casts, or floating promises. Validate untrusted external payloads (`localStorage`, IndexedDB, HTTP responses, worker messages) at boundaries.
- **Tokens & styling:** Import `src/lib/styles/index.css` as the single CSS entry point, reuse `src/lib/styles/primitives.css` (`.ui-btn*`, `.ui-input`, `.ui-field`, `.ui-panel*`, `.ui-badge`, `.ui-label`, `.sr-only`), and consume semantic `--md-sys-*`, `--z-*`, and Deriv-specific tokens from `src/lib/styles/tokens.css` only — no hardcoded colors, numeric `z-index`, font stacks, or spacing literals. Use logical CSS properties (`inline`/`block`), fluid `clamp()` combining `rem` + viewport units for headings, and `rem` for UI controls. `tokens.spec.ts` fails on unreferenced `:root` tokens, undefined `var()`/`getPropertyValue()` refs, raw numeric `z-index` or hex/rgb/hsl color literals in `.svelte` `<style>` blocks, and WCAG contrast regressions.
- **Semantic HTML & states:** One `<h1>` per view, native `<button>`/`<a>`/`<dialog>` elements, labeled landmarks and icon-only controls, visible `:focus-visible` outlines, and complete interactive states (default, hover/focus, active, disabled, loading, empty, error).
- **Module aliases & imports:** Prefer `#lib/*` (or `$lib/*`) over deep relative paths. ESLint `no-restricted-imports` enforces domain-agnostic `src/lib/components/ui/`, `/simple` isolation from `workspace/`, domain-to-toast isolation, no server-only imports, and no deep relative imports inside `src/lib/`.
- **Tests & verification:**
  - **Philosophy:** Test user-visible behavior and non-trivial edge cases once, at the right layer. Let strict TypeScript, `svelte-check`, and ESLint verify prop plumbing and import boundaries instead of writing tests for trivial wrappers, constants, static copy, or CSS class names.
  - **Pure TS / logic specs (`src/**/*.spec.ts`, Node):** Use for pure math, parsers, formatters, security/payload/storage boundaries, and tricky async state machines. Keep mocks minimal and at external boundaries.
  - **Browser / component specs (`src/**/*.svelte.spec.ts`, headless Chromium via `vitest-browser-svelte` + Playwright):** Use for real user workflows, accessibility/focus contracts, and stateful UI behavior, mocking only external boundaries (e.g. `fetch`, OCR providers).
  - **Avoid brittle or redundant tests:** Do not assert private fields, pixel-exact styles, mock Canvas2D/DOM call counts, or duplicate coverage already exercised by page-level browser specs. Prefer ESLint rules over source-scraping regex tests.
  - `expect.requireAssertions` is enabled — every test must execute at least one assertion.
  - Gates: `pnpm check` (Svelte/TypeScript), `pnpm lint` (Prettier + ESLint), `pnpm test` (full Vitest suite), `pnpm build` (static production bundle), or `mise run verify`.

---

## Frontend UI & Styling Standards

### 1. Document Structure & Semantic HTML (No Div Soup)

- Build page structure with native landmarks first: `<header>`, `<nav>`, `<main>`, `<aside>`, `<footer>`, `<section>`, `<article>`, `<figure>`, `<figcaption>`.
- **Zero decorative wrapper `<div>`s:** Never wrap an element in a `<div>` solely to add padding, margin, width, flex/grid, or a border when the element itself (or its semantic parent) can hold those styles. Before adding a `<div>`, check if a real HTML element fits or if CSS Grid/Flexbox on the parent handles it.
- Keep one `<h1>` per view and never skip heading levels for visual size — style heading classes/tokens separately from heading rank.
- Native interactive controls only: `<button type="button">` for actions, `<a href>` for navigation. Never put click handlers, `role="button"`, or `tabindex` on `<div>`/`<span>`.
- Use `<dl>`/`<dt>`/`<dd>` for label–value pairs, `<ul>`/`<ol>` for lists (including nav lists), `<table>` with `<th>` scopes for tabular data, and `<dialog>` / Popover API before custom JS overlays.
- Label landmarks and icon-only controls (`aria-label` or `aria-labelledby` when multiple `<nav>`s or repeated labels like "Edit"/"Open" exist). Use ARIA only to fill gaps HTML cannot express.

### 2. Layout Architecture (Do Not Guess Grids)

- **Layout shells belong at the layout layer, not repeated inside pages.** Define page shell regions (header, rails/sidebar, main content, footer) once with named CSS Grid areas or explicit track tokens.
- **Avoid nested card boxes.** Do not put bordered/elevated cards inside bordered/elevated cards, and do not default to "everything is a rounded white box with a drop shadow." Use whitespace, alignment, hairlines (`border-block-start`), and typography hierarchy first.
- **Intrinsic sizing before breakpoints:** Use `grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--card-min)), 1fr))`, Flexbox with `gap`, and `minmax(0, 1fr)` on shrinkable grid tracks (prevents horizontal overflow from long words, code blocks, or tables).
- Reserve `@media` queries for macro page-shell shifts only; use `@container` queries for components that adapt to their slot.
- Never use negative margins, magic pixel offsets, `height: 100vh` (use `dvh` or intrinsic flow), or `position: absolute` to fake normal document layout.
- Respect content width: prose caps at `60ch–72ch`; wide tables, diagrams, and code scroll inside their own `overflow-x: auto` container so the document itself never scrolls horizontally.
- **Media:** Always reserve intrinsic dimensions (`aspect-ratio` or `width`/`height`). Eager-load above-the-fold hero/LCP images (`fetchpriority="high"`); lazy-load the rest.

### 3. Tokens & Color (`oklch`)

- Enforce a strict 2-tier token system:
  1. **Primitives:** raw palette, type scale, space scale, radii, z-index layers, breakpoints.
  2. **Semantics:** surface (`--bg`, `--bg-subtle`), text (`--fg`, `--fg-muted`), border (`--border`), interactive/accent (`--accent`, `--signal`), status.
- Components consume **semantic tokens only**. No hardcoded hex/RGB/HSL values, arbitrary z-indexes, or one-off pixel spacing inside component styles.
- Define colors in `oklch` with restrained chroma so text and UI stay inside sRGB gamut and meet WCAG AA contrast (`4.5:1` body text, `3:1` large text and non-text UI boundaries).
- Derive light/dark and interaction states (`hover`, `active`, `subtle`, `tint`) with `light-dark()` and `color-mix(in oklch, ...)` rather than inventing extra palette tokens.

### 4. Typography & Spacing

- Fluid display headings use `clamp(min, preferred, max)` where `preferred` **always** combines `rem` with a viewport/container unit (e.g., `clamp(2rem, 1.4rem + 2.5vw, 3.5rem)`) so browser zoom works properly.
- Body text, metadata, labels, and UI controls stay in stable `rem` units — never scale body copy below `0.875rem` for readability or let labels shrink with viewport width.
- Set unitless `line-height` (tight for display `1.05–1.2`, comfortable for body `1.5–1.65`).
- Apply `text-wrap: balance` on headings and `text-wrap: pretty` on prose.
- Use logical properties everywhere (`margin-inline`, `padding-block`, `border-inline-start`, `inset-block-start`, `text-align: start`) — no physical `left`/`right`/`top`/`bottom` unless strictly geometric.
- Space rhythm uses `gap` on flex/grid containers instead of fragile child `margin-top`/`margin-bottom` hacks.

### 5. CSS Architecture

- Declare `@layer` order once upfront (`@layer reset, tokens, base, components, utilities;`) to avoid specificity wars and `!important`.
- Keep global component styles minimal and reusable; avoid deeply nested selectors or tying CSS selectors to generated DOM structure.
- Stick to Baseline Widely Available CSS features; do not pull in JS layout libraries or heavy polyfills when native CSS covers it.
- Do not add duplicate inline utility strings across multiple components — extract a shared primitive or component class when a pattern repeats 3+ times.

### 6. Components, States & Motion

- Keep three clean layers:
  1. **Layout primitives** (shell, stack, container, split)
  2. **UI primitives** (button, link, icon, dialog, popover, tooltip)
  3. **Domain compositions** (canvas toolbar, inspector panels, modals, quick OCR view)
- Every interactive control must have: visible `:focus-visible` ring (`outline` with `outline-offset`, never `outline: none` without a replacement), comfortable hit target (at least `24×24px` CSS minimum; `44×44px` preferred on touch), and clear `hover`, `active`, and `disabled` states.
- Cover `loading`, `empty`, and `error` states **only where data is async or user-driven** — do not invent dead branches on static components.
- Keep motion restrained and always honor `@media (prefers-reduced-motion: reduce)`. Prefer `transform` and `opacity`; only animate other properties when it materially improves the design, and check frame cost for large or frequent effects.

### 7. Anti-Defaults Checklist (Review Before Finishing UI Work)

- [ ] No unnecessary wrapper `<div>`s or nested bordered cards.
- [ ] No horizontal page overflow on narrow (`390px`) or desktop (`1280px+`) viewports.
- [ ] No hardcoded colors, magic pixel offsets, or arbitrary `z-index` values.
- [ ] Keyboard navigation works end-to-end with visible `:focus-visible` states.
- [ ] One `<h1>`, logical heading hierarchy, proper landmark labels.
- [ ] Changed _only_ what was asked — no unrequested layout drift, extra dependencies, or new test files.

### Deriv-Specific Implementation Conventions

- **Single CSS entry point:** Import [`src/lib/styles/index.css`](./src/lib/styles/index.css) once in `src/routes/+layout.svelte` (and in isolated `.svelte.spec.ts` files). It declares `@layer reset, tokens, base, components, utilities;` and imports `./tokens.css` and `./primitives.css`. Do not import `tokens.css` or `primitives.css` separately.
- **Canonical tokens:** All design tokens live in [`src/lib/styles/tokens.css`](./src/lib/styles/tokens.css) (Warm Matte Paper / Mid-Dark Graphite primitives → `--md-sys-color-*`, `--md-sys-state-*`, `--md-sys-shape-*`, `--md-sys-space-*`, `--md-sys-elevation-*`, `--font-sans` (`Inter`), `--font-mono`, `--text-{xs,sm,base,lg}`, and `--z-*`). Theme/contrast states derive via `light-dark()` + `data-theme`, `color-mix(in oklch, ...)`, and `@media (prefers-contrast: more)`. `tokens.spec.ts` enforces zero raw hex/rgb/hsl color literals and zero raw numeric `z-index` literals in `.svelte` `<style>` blocks.
- **Focus ring:** Use `--md-sys-color-primary` for `:focus-visible` outlines.
- **Shared primitives:** Reuse classes from [`src/lib/styles/primitives.css`](./src/lib/styles/primitives.css) (`.ui-btn*`, `.ui-input`, `.ui-field`, `.ui-panel*`, `.ui-badge`, `.ui-label`, `.sr-only`).
- **Icons:** Standardize all UI icons on [Lucide](https://lucide.dev/) inline SVGs (`viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="2"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, `aria-hidden="true"`). Do not install an icon library or use Unicode symbols/emojis for UI icons.
