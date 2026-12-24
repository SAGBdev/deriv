# AGENTS.md

## Project Overview

**deriv** is a client-side SPA (`ssr = false`, `@sveltejs/adapter-static`) with an infinite math canvas workspace at `/` and a lightweight mobile-first quick OCR mode at `/simple`, featuring handwritten math OCR (in-browser ONNX Web Worker, local Ollama, and BYOK Gemini/OpenAI) and KaTeX rendering.

- **Specs**: [`SPEC.md`](./SPEC.md) documents the canvas workspace as shipped.
- **Stack**: Svelte 5 (runes mode enforced), SvelteKit, TypeScript (`strict: true` + `recommendedTypeChecked` ESLint), Vite, Vitest (Node + Playwright browser projects), KaTeX, `@huggingface/transformers`.
- **Toolchain & Tasks**: Managed via [`mise.toml`](./mise.toml) (`node@26`, `pnpm@12`). Use `mise run setup` on a fresh machine (installs deps, configures `.githooks`, syncs SvelteKit, installs Playwright Chromium), `mise run hooks` to re-wire git hooks, and `mise run verify` to run all verification gates.
- **Package Manager**: `pnpm` (do not use `npm`, `yarn`, or `bun` to manage dependencies).
- **Module Aliases**: Prefer `$lib/*` (or `#lib/*`) over deep relative paths across `src/lib/`.

---

## Scope & Non-Goals

`deriv` is a settled, single-user math scratchpad and LaTeX capture tool — not a note-taking app, document database, or chat client. Long-term storage belongs in Obsidian; back-and-forth conversation belongs in an external LLM.

- **Single scratchpad persistence only**: IndexedDB (`deriv-scratchpad` v1, 2 stores: `state['current']` and `images[id]` with a 10 MB screenshot cap via `MAX_PERSISTED_SCREENSHOT_BYTES`, zero migrations, wipe-on-incompatible) exists strictly for tab-close/crash recovery. Do not add named sessions, boards, folders, session lists, history browsers, or search.
- **No sharing, sync, or accounts**: Do not add authentication, cloud sync, backend services, shareable session URLs, or multi-user collaboration.
- **No embedded LLM chat or note vault**: Stop at recognition, LaTeX formatting, and clipboard handoff. Do not add conversation threads, prompt-history libraries, or document-management UI.
- **Keep `/simple` ephemeral and isolated**: Do not add persistence or Canvas2D imports to `/simple`.
- **No speculative features or canvas rewrites**: Treat the v1 feature set as frozen. Do not expand scope or replace `src/lib/canvas/` with a canvas/whiteboard library unless solving a confirmed, reproduced blocker with explicit approval.

---

## Development Workflow

Follow this loop on every task so changes stay safe and predictable without needing step-by-step prompting:

1. **Understand & Scope**
   - Read the target files and their callers/tests before editing.
   - Keep changes minimal and focused on the requested behavior — avoid drive-by refactors, speculative abstractions, or unrelated formatting churn.
   - If requirements are genuinely ambiguous or involve a major architectural trade-off, ask briefly before writing code.

2. **Implement Safely**
   - **Svelte 5 Runes Only**: Runes mode is forced compiler-wide (`$state`, `$derived`, `$effect`, `$props`, `$bindable`). Never use legacy Svelte 4 reactivity (`export let`, `$:`, `createEventDispatcher`, `<slot>`).
   - **SPA & Browser Boundaries**: Because this app builds as a static SPA (`ssr = false`), do not introduce server-only SvelteKit endpoints (`+server.ts`, `+page.server.ts`, `src/lib/server/`) unless explicitly asked to change the deployment model. Keep heavy compute (like ONNX inference) off the main UI thread (e.g., in Web Workers).
   - **Strict TypeScript**: Respect `strict: true` and type-checked ESLint rules. Avoid `any`, unsafe `as` casts, floating promises, and unhandled rejections. Validate external/untrusted payloads (API responses, `localStorage`, IndexedDB, worker messages) at boundaries.
   - **Secrets & Privacy**: BYOK API keys and user canvas data live strictly on the client. Never hardcode credentials, log API keys, or send user data to unintended endpoints.

3. **Test Changes**
   - Add or update tests alongside behavior changes (`expect.requireAssertions` is enabled — every test must execute at least one `expect(...)`).
   - **Pure TS / logic tests**: `src/**/*.spec.ts` (runs in the `server` / Node Vitest project).
   - **Component / browser DOM tests**: `src/**/*.svelte.spec.ts` (runs in headless Chromium via `vitest-browser-svelte` + Playwright).

4. **Verify & Commit (Required Definition of Done)**
   Before finishing a task, run the verification gates (`mise run verify`, or individually below), resolve any issues, and create an atomic git commit:
   - **Svelte Autofixer**: When the Svelte MCP server is available, run `svelte-autofixer` on every modified `.svelte` file until zero issues remain. (In headless/scheduled environments without Svelte MCP, rely on `mise run verify` + `pnpm build`.)
   - **Typecheck**: `pnpm check`
   - **Lint & Format**: `pnpm lint`. If Prettier reports formatting errors, run `pnpm format` and **re-read or `git diff` the formatted files** so your in-context file state matches the modified text on disk.
   - **Tests**: `pnpm test` (or `pnpm vitest run <path>` during iteration, followed by `pnpm test` before committing).
   - **Autocommit**: Once all checks pass, stage only the task's files and commit using Conventional Commits (`feat(ocr): ...`, `fix(canvas): ...`, `chore: ...`). The `.githooks/pre-commit` hook runs check-only gates (partially staged file check, Prettier `--check`, ESLint, `svelte-check`) and **fails loudly without auto-formatting**, and `.githooks/commit-msg` enforces Conventional Commits and blocks `Co-authored-by` / AI trailers — never bypass hooks with `--no-verify`.

---

## Frontend UI & Styling Standards

### HTML & Accessibility

- Use semantic HTML before ARIA or JS handlers; never use clickable `<div>`/`<span>` (`<button>` for actions, `<a>` for navigation).
- Keep one `<h1>` per view; never skip heading levels for styling.
- Provide visible `:focus-visible` states (using `--md-sys-color-primary`) and comfortable hit targets on all interactive controls.
- Reserve media space upfront (`aspect-ratio` or explicit dimensions); prioritize above-the-fold media and lazy-load the rest.

### Tokens & Color (`oklch`)

- **Single CSS entry point**: Import [`src/lib/styles/index.css`](./src/lib/styles/index.css) once in `src/routes/+layout.svelte` (and in isolated `.svelte.spec.ts` files). It declares `@layer reset, tokens, base, components, utilities;` upfront and imports `./tokens.css` and `./primitives.css`. Do not import `tokens.css` or `primitives.css` separately.
- **Canonical tokens**: All design tokens live in [`src/lib/styles/tokens.css`](./src/lib/styles/tokens.css) using a 2-tier system: raw primitives (Warm Matte Paper / Mid-Dark Graphite neutral palette, status hues, radii, elevation, motion) → canonical Material 3–inspired semantic tokens (`--md-sys-color-*`, `--md-sys-state-*`, `--md-sys-shape-*`, `--md-sys-space-*`, `--md-sys-elevation-*`), plus Deriv-specific canvas, typography, layout, motion, and layering (`--z-*`) tokens. Components consume semantic tokens only.
- **Layering & contrast**: Use semantic `--z-*` tokens (or `auto`) for all `z-index` declarations — raw numeric `z-index` literals in `.svelte` `<style>` blocks fail `tokens.spec.ts`. `@media (prefers-contrast: more)` in `tokens.css` steps up border/outline tokens automatically for OS high-contrast preferences.
- **Shared primitives (anti-duplication)**: Reuse classes from [`src/lib/styles/primitives.css`](./src/lib/styles/primitives.css) (`.ui-btn*`, `.ui-input`, `.ui-field`, `.ui-panel*`, `.ui-badge`, `.ui-label`, `.sr-only`). When a CSS pattern repeats 3+ times across components, extract it into a shared primitive in `@layer components` or `@layer utilities` so unlayered scoped styles can override cleanly without `!important`.
- Ban hardcoded color, font-family, spacing, and sizing literals inside component styles (`tokens.spec.ts` enforces zero raw hex/rgb/hsl color literals in `.svelte` `<style>` blocks).
- Use `oklch` instead of hex/RGB; keep chroma restrained for sRGB gamut and readable contrast while preserving Deriv's soft rounded surface radii.
- Derive theme and interaction states with `light-dark()` + `data-theme` and `color-mix()` in `oklch` instead of hardcoding extra values.

### Typography & Spacing

- Use `--font-sans` (`Inter`), `--font-mono`, and the `--text-{xs,sm,base,lg}` scale from `tokens.css`.
- Use `clamp()` for fluid display headings, always combining `rem` with viewport/container units in the preferred value so browser zoom works.
- Keep body text and UI controls in stable `rem` units.
- Constrain prose line length with `ch`, use unitless `line-height`, and apply `text-wrap` (`balance` for headings, `pretty` for body).
- Use logical properties (`inline`/`block`) instead of physical directions (`left`/`right`/`top`/`bottom`).

### Layout & CSS

- Prefer intrinsic CSS Grid/Flexbox with `gap` over rigid media-query grids; use `@container` queries for context-dependent components.
- Declare `@layer` order once upfront (`src/lib/styles/index.css`) to prevent specificity wars.
- Stick to Baseline Widely Available CSS features; avoid heavy polyfills.

### Components, Icons & Motion

- Keep layout primitives, core UI primitives, and domain compositions separate.
- Standardize all UI icons on [Lucide](https://lucide.dev/) inline SVGs (`viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="2"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, `aria-hidden="true"`). Do not install an icon library or use Unicode symbols/emojis for UI icons.
- Implement complete states on interactive and data-driven components: default, hover/focus, active, disabled, loading, empty, and error.
- Keep motion restrained and respect `prefers-reduced-motion`. Prefer `transform` and `opacity` for smooth, low-cost animations. Use other properties when they materially improve the design, and check performance when the effect is large or frequent.

---

## Safety Guardrails

- **No Unapproved Dependencies**: Never install, upgrade, or remove packages (`pnpm add`, `npx`, `pnpm dlx`, etc.) without asking the user and getting explicit approval first.
- **No Destructive Git or File Operations**: Autocommitting completed work locally is expected, but **never push (`git push`) unless explicitly asked**. Never run `git commit --no-verify`, `git reset --hard`, `git checkout -- .`, `git clean -fd`, `git push --force`, amend published commits, or delete unrelated user files without explicit confirmation.
- **Git Commit Convention**: Use Conventional Commits (`feat(ocr): ...`, `fix(canvas): ...`, etc.) matching `git log`, and never add `Co-authored-by` or AI attribution trailers.
- **Config & Hook Protection**: Do not weaken TypeScript strictness, disable ESLint/svelte-check rules with blanket comments, bypass `.githooks/pre-commit`, or alter Vite/adapter configs merely to make an error disappear — fix the underlying issue.

---

## Svelte MCP Server Usage

When you have access to the Svelte MCP server for Svelte 5 and SvelteKit documentation and static analysis:

1. **`list-sections`**: Use FIRST when looking up Svelte 5 or SvelteKit APIs/patterns to discover available documentation sections (`titles`, `use_cases`, `paths`).
2. **`get-documentation`**: After analyzing `list-sections`, fetch full documentation for all sections relevant to the task.
3. **`svelte-autofixer`**: **Required** whenever writing or modifying Svelte code (when the MCP server is available). Run it on changed `.svelte` code and iterate until no issues or suggestions remain.
4. **`playground-link`**: Generates a Svelte Playground link. Only call after user confirmation, and NEVER if code was written to files in this repository.
