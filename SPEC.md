# Deriv — Current App Specification

This document describes the app as it works today. It is a client-side math scratchpad for writing or importing math, selecting a region, and turning it into editable LaTeX with OCR.

## App shape

- The canvas workspace lives at `/`, implemented in `src/routes/+page.svelte`. The toolbar, settings, confirmation dialog, canvas, and capture result surfaces all live in this view, while `/simple` (`src/routes/simple/+page.svelte`) serves the focused single-expression mode.
- It runs as a browser-only static SPA. There is no account, server-side workspace, or multi-page navigation.
- The main work surface is an effectively infinite canvas. A tool rail sits beside it on desktop and above it on narrow screens; settings and OCR results appear as panels over the workspace.
- Handwriting, camera position, capture groups, editable OCR results, and compressed imported screenshots (bounded to a 10 MB total storage cap) are saved locally in IndexedDB. OCR settings, theme preference, and sidebar width are saved in localStorage. Selection, the in-app copy buffer, and undo/redo history are temporary and disappear on reload.

## Agent-oriented architecture

- `src/routes/+page.svelte` is the workspace composition root. It owns page-level UI state such as settings visibility, clear-confirmation visibility, sidebar width, and the provider store, then wires the controller and composable components together. Theme and toast state are shared stores (`src/lib/theme.svelte.ts`, `src/lib/ui/toast.svelte.ts`) mounted once in `src/routes/+layout.svelte`.
- `src/lib/workspace/canvas-controller.svelte.ts` owns the canvas runtime: Svelte runes state, pointer and keyboard event flow, capture groups and selection/movement/copy behavior, undo/redo history, persistence scheduling, OCR lifecycle, and temporary interaction state.
- `src/lib/components/layout/WorkspaceShell.svelte` provides the responsive application shell. `CanvasStage`, `ToolRail`, `InspectorPanel`, `OcrSettingsPanel`, `CapturePopover`, `ChainPopover`, `ConfirmDialog`, and `Toast` consume callbacks and state from the page/controller rather than coordinating the application globally.
- `src/lib/workspace/renderer.ts` owns Canvas2D workspace rendering (dot grid, strokes, capture rectangles, screenshots, selection, hover, and shrink animations), backed by workspace persistence under `src/lib/workspace/storage.ts` (facade over focused `storage-*.ts` and `persistence-codec.ts` modules).
- `src/lib/canvas/` contains the reusable canvas primitives: types in `types.ts`, viewport transforms in `camera.ts`, 2D bounds/hit-testing/tiling in `geometry.ts`, stroke drawing in `stroke-renderer.ts`, smoothing in `smoother.ts`, and image/crop helpers in `export.ts`.
- `src/lib/latex/alignment.ts` provides the shared depth-aware LaTeX alignment scanner used by OCR cleanup and derivation chain formatting.
- `src/lib/ocr/` implements provider contracts and adapters behind `OcrProvider`. `types.ts` is the shared boundary; each provider translates a common `OcrInput` into a provider-specific request and returns a common `OcrResult`.
- `src/lib/ocr/settings.svelte.ts` owns provider/model state and localStorage persistence behind the `OcrSettingsStore` used by the page and settings panel.
- The browser API boundary is intentionally thin: canvas and pointer events enter `CanvasStage` and `CanvasController`, capture/export code creates PNG inputs, providers recognize those inputs, and capture state stores the returned LaTeX.
- Rendering has two loops: Svelte renders the tool rail and result DOM, while a requestAnimationFrame loop renders the Canvas2D world (background, dot grid, strokes, capture rectangles, and pasted screenshots). High-frequency stroke and geometry state is kept outside Svelte reactivity to avoid unnecessary component updates.

## Runtime data flow

1. `src/routes/+layout.svelte` initializes the shared `themeStore` (`src/lib/theme.svelte.ts`) and mounts `<LiveAnnouncer />` and `<Toast />`; `src/routes/+page.svelte` initializes `OcrSettingsStore` and sidebar width from localStorage.
2. `CanvasController.attachCanvas` restores saved strokes, camera state, and capture groups (including compressed screenshot blobs) from IndexedDB. Stroke, capture, and camera changes are persisted after a 350 ms debounce.
3. Pointer drawing creates or updates `Stroke` values in world coordinates. Camera transforms convert between those coordinates and the canvas viewport.
4. Capture mode normalizes a drag rectangle, tightens it around intersecting strokes, adds padding, and creates a temporary `CaptureGroup`.
5. Screenshot imports are decoded to a canvas and placed in a tiled capture rectangle. Handwriting captures export the selected world rectangle to PNG first.
6. `runCaptureGroup` exports or supplies the image, creates an abort controller, and calls the currently selected `OcrProvider`. Progress callbacks update the capture tab; completion opens the result panel.
7. A rerun aborts the previous request for that capture and runs the provider selected at rerun time. Switching providers closes open result panels but does not automatically rerun existing captures. Changing a provider-specific model does not close panels or rerun captures.
8. The result panel uses KaTeX for preview and persists editable LaTeX in IndexedDB along with its capture group. Restored captures load collapsed so they stay unobtrusive until opened.

## Provider and worker behavior

- In-Browser ONNX runs in `onnx.worker.ts` so model loading and inference stay off the UI thread. `onnx.ts` owns worker lifecycle, request IDs, progress forwarding, abort handling, and provider metadata.
- The ONNX worker caches one loaded runner by runner/model/dtype/subfolder tuple. FormulaNet uses custom image preprocessing; pipeline presets use Hugging Face image-to-text pipelines.
- Ollama and BYOK providers make direct browser HTTP requests. Ollama requires browser CORS configuration; BYOK sends the API key directly from localStorage to the selected provider endpoint.
- The Mock provider is deterministic UI/test support and does not make network requests.
- Cache flushing disposes the worker and clears matching browser Cache Storage entries. It is separate from capture/OCR state and does not delete IndexedDB canvas data.

## Layout

### Tool rail

The rail contains the main canvas and OCR controls:

- **Select, Write, Erase, Capture** switch the pointer mode. Holding Ctrl/Cmd temporarily activates Select. The active mode is shown, and a short usage guide is shown in the rail and at the bottom of the canvas.
- **Delete** removes selected captures and the handwriting strokes inside them. It is disabled when nothing is selected.
- **Import** opens the browser image picker. Images can also be dropped on the canvas or pasted from the clipboard.
- **Pen size** offers three sizes. Choosing one also switches back to Write mode.
- **Undo / Redo** restore recent canvas edits. **Clear** opens a confirmation dialog before removing strokes and all capture groups. The zoom readout shows the current zoom; activating it resets the view.
- **Center** fits all strokes and capture regions in view; when the canvas is empty it resets the camera.
- The **OCR settings** control shows the selected model/provider and opens its settings panel.
- The **theme** control cycles System → Light → Dark → System.
- The rail can be collapsed to a narrow form. Its width preference is remembered.
- The Deriv brand mark sits at the bottom of the rail.

### Canvas stage

The remaining workspace is the canvas. It displays a subtle dot grid, ink strokes, capture outlines, and imported screenshots. It resizes with the viewport and supports mouse, stylus, and touch pointer events. A bottom hint describes the active mode and shortcuts. Dragging an image over the stage shows a drop target state.

### OCR settings panel

The panel opens from the rail and can be closed with its close button or Escape. It lets the user select one of four providers:

- **In-Browser ONNX** runs a selected model in a Web Worker. The models are downloaded to browser cache on use; the panel can flush model caches.
- **Ollama (Local)** accepts a base URL and model name. The browser sends the image crop to the configured local Ollama endpoint; the panel notes the CORS setup expected by the app.
- **BYOK (Gemini / OpenAI)** accepts a vendor, API key, and model. The key is stored in this browser's localStorage and sent with the OCR request to the chosen provider.
- **Mock OCR** returns a sample formula for UI testing.

Provider and model settings are saved as they change. Switching providers closes any open OCR result panels. The active provider is used for new captures and when an existing capture is rerun.

A **Clear all data** button at the bottom of the settings panel opens a confirmation dialog to wipe all browser storage created by Deriv: the `deriv-v1` IndexedDB database (strokes, captures, screenshots), cached ONNX models in Cache Storage, and `localStorage` preferences/API keys.

## Canvas interaction

### Write and erase

- In Write mode, dragging creates a smoothed stroke. Stylus pressure is used when available; mouse input uses a default pressure. The selected pen size applies to new strokes.
- In Erase mode, dragging removes strokes near the pointer. A stroke is removed as a whole when the eraser passes near it; individual stroke segments are not cut out.
- Undo and redo cover stroke edits, clearing, deleting selected captures, moving handwriting with captures, and adding copied handwriting. Each history stack is limited to the most recent 50 snapshots. Camera movement and capture-only changes (such as creating or moving a screenshot without handwriting) are not part of the edit history.
- Strokes and camera position are saved to IndexedDB after a short debounce. On load, saved strokes and camera are restored when the current canvas is empty.

### Pan and zoom

- Hold Space and drag to pan. Middle-button drag also pans.
- Scroll to zoom around the pointer location.
- Press `0` or activate the zoom percentage to reset to the origin at 100%.
- Camera coordinates and zoom are stored with the canvas.

### Capture handwriting

1. Switch to Capture mode and drag a rectangle around the math.
2. The rectangle is normalized regardless of drag direction. Very small selections are ignored.
3. If the selection overlaps ink, the app tightens its bounds around the strokes and adds padding. A capture outline is shown at that region.
4. The selected region is rendered to a PNG and sent to the active OCR provider. ONNX runs in a Web Worker; Ollama and BYOK providers make browser HTTP requests.
5. The capture's action tab is anchored below its region. While OCR runs it shows progress where available; when complete, the result panel opens automatically. Errors are shown in the result panel.

An empty selection or one that contains no strokes does not create a handwriting capture. A small click inside an existing capture selects it instead of starting OCR.

### Select and arrange captures

- Select mode highlights captures on hover. Clicking selects one capture; Ctrl/Cmd- or Shift-click toggles captures in a multi-selection. Clicking empty canvas clears selection unless a multi-select modifier is held.
- Dragging a selected capture moves the selected group. Handwriting strokes intersecting capture regions move with them; imported screenshot content moves with its capture. A click with a multi-select modifier toggles the clicked capture off.
- Double-clicking a capture in Select or Capture mode opens or closes its result panel. Double-clicking a result panel toggles it, except when the click is on a control or editable field.
- Ctrl/Cmd+C copies selected captures and intersecting handwriting into an in-memory app buffer. Ctrl/Cmd+V pastes a tiled copy near the viewport center and selects the pasted captures. Pasting an image from the system clipboard imports it as a screenshot instead.
- Delete/Backspace or the toolbar Delete button removes selected captures and their intersecting handwriting. Undo can restore the deletion.

### Import screenshots

An image can be added using Import, drag-and-drop, or paste. It is placed near the center of the current viewport, scaled down to fit when necessary, and shown inside a capture region. OCR runs on the whole imported image. Unlike a handwriting capture, the imported screenshot itself remains visible in the canvas region.

## Capture result panels

Each capture has an anchored action tab with controls to:

- Rerun OCR using the currently selected provider. Rerun is disabled while recognition is in progress; starting a rerun aborts the prior request for that capture.
- Copy the recognized LaTeX for an LLM. The copied text is wrapped in display-math delimiters. Copy is disabled until nonempty LaTeX is available.
- Expand the result into a zoomed modal view, or exit that view.
- Delete the capture.
- Open or close the result panel.

The action tab also supports dragging the capture. Captures can be selected as a group and moved together. Selecting multiple captures and deleting them removes their associated intersecting handwriting as well.

The panel is placed inside the capture when its screen-space size and viewport position allow; otherwise it is positioned beside the capture. In the panel, recognized LaTeX is rendered with KaTeX and can be edited in a textarea. Edits update the rendered preview. The provider/model or result note is shown with the panel. In zoomed view, a backdrop is shown and clicking it exits zoom; the panel also provides rerun, copy, exit, delete, and close actions.

The clear action opens a native modal confirmation dialog with Cancel and Clear actions; Enter confirms and Escape cancels. Escape otherwise closes settings first, cancels an active capture rectangle, hides open result panels, restores panels hidden by the previous Escape, opens closed results when captures exist, or clears selection. Capture groups, edited LaTeX, and compressed screenshots (newest retained up to 10 MB total) are saved across reloads in IndexedDB.

## Keyboard shortcuts

| Key / gesture                  | Action                                                              |
| ------------------------------ | ------------------------------------------------------------------- |
| `S`                            | Switch to Select mode                                               |
| Hold `Ctrl` / `Cmd`            | Temporarily activate Select mode                                    |
| `W`                            | Switch to Write mode                                                |
| `E`                            | Switch to Erase mode                                                |
| `C`                            | Switch to Capture mode                                              |
| `Space` + drag                 | Pan the canvas                                                      |
| Middle-button drag             | Pan the canvas                                                      |
| Scroll wheel                   | Zoom at the pointer                                                 |
| `F`                            | Fit all strokes and captures in view                                |
| `0`                            | Reset camera                                                        |
| `Ctrl+Z` / `Cmd+Z`             | Undo                                                                |
| `Ctrl+Y` / `Cmd+Y`             | Redo                                                                |
| `Ctrl+Shift+Z` / `Cmd+Shift+Z` | Redo                                                                |
| `Ctrl+C` / `Cmd+C`             | Copy selected captures and associated handwriting                   |
| `Ctrl+V` / `Cmd+V`             | Paste copied captures; image clipboard content imports a screenshot |
| `Delete` / `Backspace`         | Delete selected captures and associated handwriting                 |
| `X`                            | Open the clear-canvas confirmation dialog                           |
| `[`                            | Toggle rail width                                                   |
| `Escape`                       | Close settings, cancel selection, hide/restore results, or deselect |

Shortcuts other than Escape are ignored while focus is in a text input, select, textarea, or editable content. Paste-to-import and app-buffer paste are also ignored in those typing targets. Image clipboard paste takes precedence over app-buffer paste.

## Where to look in the code

- `src/routes/+page.svelte` — workspace composition root at `/`; provider/sidebar state, settings and clear-dialog visibility, and wiring of the controller to layout, rail, stage, and overlays.
- `src/routes/+layout.svelte` — global token stylesheet, app shell, shared `themeStore` lifecycle, `<LiveAnnouncer />`, and `<Toast />`; `src/routes/+layout.ts` — static SPA/prerender settings.
- `src/lib/components/layout/WorkspaceShell.svelte` — responsive rail/stage/overlay shell.
- `src/lib/components/workspace/` — tool rail, canvas stage, inspector panel, mode guide, capture tabs/action bar/popovers, chain popover, and colocated `contracts.ts`.
- `src/lib/components/shared/` — cross-route components (`BrandMark.svelte`, `CameraCaptureModal.svelte`).
- `src/lib/components/ocr/` — `OcrSettingsPanel.svelte` and `OcrModelSelect.svelte`.
- `src/lib/components/ui/` — shared icon, confirmation/modal dialogs, `MathPreview`, `ScrollableMath`, `LiveAnnouncer`, and `Toast`.
- `src/lib/workspace/canvas-controller.svelte.ts` — canvas state machine, interactions, history, persistence, capture lifecycle, and keyboard/paste handling.
- `src/lib/workspace/renderer.ts` — Canvas2D rendering loop.
- `src/lib/workspace/types.ts` — workspace-only capture, history, drag, and copy types.
- `src/lib/workspace/` modules — `canvas-document-state.svelte.ts`, `canvas-ui-state.svelte.ts`, `canvas-input-state-machine.ts`, `canvas-draft-capture.ts`, `canvas-persistence-manager.ts`, `browser-env.ts`, `graph.ts`, `chain-format.ts`, `link-geometry.ts`, and `storage.ts` (facade over `storage-*.ts` and `persistence-codec.ts`).
- `src/lib/canvas/types.ts` — canvas, stroke, camera, and export data types.
- `src/lib/canvas/camera.ts` — world/screen transforms, zoom, and viewport fitting.
- `src/lib/canvas/geometry.ts` — bounds, stroke hit testing, and tiled placement.
- `src/lib/canvas/stroke-renderer.ts` — pressure-sensitive ribbon stroke rendering.
- `src/lib/canvas/smoother.ts` — handwriting point smoothing.
- `src/lib/canvas/export.ts` — render a handwriting crop to PNG and decode imported images.
- `src/lib/latex/alignment.ts` — shared depth-aware LaTeX alignment scanner used by `src/lib/ocr/latex.ts` and `src/lib/workspace/chain-format.ts`.
- `src/lib/simple/` — focused `/simple` mode controller (`controller.svelte.ts`), pure crop geometry (`crop-geometry.ts`), and image helpers (`image.ts`).
- `src/lib/ocr/types.ts` — shared provider, input, result, and progress contracts.
- `src/lib/ocr/settings.svelte.ts` — provider/model runes state and localStorage persistence.
- `src/lib/ocr/onnx.ts` and `src/lib/ocr/onnx.worker.ts` — in-browser model presets and worker inference.
- `src/lib/ocr/ollama.ts` — local Ollama request.
- `src/lib/ocr/byok.ts` — Gemini and OpenAI requests.
- `src/lib/ocr/mock.ts` — sample OCR provider.
- `src/lib/ocr/latex.ts` — OCR output cleanup and display-math copy formatting.
- `src/lib/ocr/cache.ts` — browser model-cache clearing.
- `src/lib/theme.ts` and `src/lib/theme.svelte.ts` — theme preference storage, resolution, and shared reactive store.
- `src/lib/ui/toast.svelte.ts` — shared reactive toast notification store.
- `src/lib/styles/tokens.css` — shared design tokens and global styles; visual palette details are intentionally outside this spec.

## Tests and verification

- `src/routes/page.svelte.spec.ts` — browser/component coverage for the composed toolbar, canvas shell, theme, settings, sidebar, screenshot paste, capture copy/paste, and clear behavior.
- `src/lib/canvas/*.spec.ts` — world/screen transforms, rectangle operations, stroke hit testing and drawing, smoothing, and screenshot tiling behavior.
- `src/lib/ocr/katex.spec.ts` — KaTeX lazy loading, safety bounds, and bundle-isolation checks.
- `src/lib/ocr/*.spec.ts` — provider request shapes and failures, OCR output cleanup, FormulaNet preprocessing, cache management, and in-browser provider behavior.
- `src/lib/theme.spec.ts` — theme preference cycling, system resolution, and localStorage fallback behavior.
- Pure logic specifications run in Vitest's Node project. Component specifications run in headless Chromium through `vitest-browser-svelte` and Playwright.
- Use `pnpm check` for Svelte and TypeScript checks, `pnpm lint` for formatting and ESLint, `pnpm test` for the full test suite, and `pnpm build` for a static production bundle.
