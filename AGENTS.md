# AGENTS.md

## Project Overview

**deriv** is a client-side SPA (`ssr = false`, `@sveltejs/adapter-static`) with a marketing landing page at `/` and an infinite math canvas workspace at `/app` featuring handwritten math OCR (in-browser ONNX Web Worker, local Ollama, and BYOK Gemini/OpenAI) and KaTeX rendering.

- **Specs**: [`SPEC.md`](./SPEC.md) documents the `/app` workspace as shipped; [`LANDING_SPEC.md`](./LANDING_SPEC.md) governs the `/` landing page and scheduled landing-page updates.
- **Stack**: Svelte 5 (runes mode enforced), SvelteKit, TypeScript (`strict: true` + `recommendedTypeChecked` ESLint), Vite, Vitest (Node + Playwright browser projects), KaTeX, `@huggingface/transformers`.
- **Toolchain & Tasks**: Managed via [`mise.toml`](./mise.toml) (`node@26`, `pnpm@12`). Use `mise run setup` on a fresh machine (installs deps, configures `.githooks`, syncs SvelteKit, installs Playwright Chromium), `mise run hooks` to re-wire git hooks, and `mise run verify` to run all verification gates.
- **Package Manager**: `pnpm` (do not use `npm`, `yarn`, or `bun` to manage dependencies).
- **Module Aliases**: Prefer `$lib/*` (or `#lib/*`) over deep relative paths across `src/lib/`.

---

## Development Workflow

Follow this loop on every task so changes stay safe and predictable without needing step-by-step prompting:

1. **Understand & Scope**
   - Read the target files and their callers/tests before editing.
   - Keep changes minimal and focused on the requested behavior — avoid drive-by refactors, speculative abstractions, or unrelated formatting churn.
   - If requirements are genuinely ambiguous or involve a major architectural trade-off, ask briefly before writing code (for unattended/scheduled runs, do not block on questions — resolve ambiguity via `LANDING_SPEC.md` or `SPEC.md` and note trade-offs in the PR description).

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

## Landing Page & Scheduled Runs

The landing page at `/` is maintained both manually and via scheduled unattended agent runs (e.g., Gemini Task with a fine-grained GitHub token).

- **Creative & Product Direction**: Always read and follow [`LANDING_SPEC.md`](./LANDING_SPEC.md) (including its `Design Steering Notes` and no-op threshold).
- **Strict Path Ownership**: Scheduled landing-page runs may only create or modify `src/routes/+page.svelte`, `src/routes/page.svelte.spec.ts`, and `src/lib/components/landing/**`. Do **not** modify `/app` workspace code (`src/routes/app/**`, `src/lib/canvas/**`, `src/lib/ocr/**`, `src/lib/workspace/**`), `src/lib/styles/tokens.css`, or build/config files.
- **Bundle Isolation**: Never import `@huggingface/transformers`, `onnx.worker.ts`, or `/app` canvas runtime modules on `/`.
- **Branch & PR Delivery**: Scheduled runs must never push directly to `main`. Commit to a dedicated branch (e.g., `chore/landing-refresh`) and open or update a Pull Request after running `mise run verify`, `pnpm build`, and a Playwright visual check across desktop/mobile in both light and dark modes.

---

## Frontend UI & Styling Standards

### HTML & Accessibility

- Use semantic HTML before ARIA or JS handlers; never use clickable `<div>`/`<span>` (`<button>` for actions, `<a>` for navigation).
- Keep one `<h1>` per view; never skip heading levels for styling.
- Provide visible `:focus-visible` states (using `--color-focus`) and comfortable hit targets on all interactive controls.
- Reserve media space upfront (`aspect-ratio` or explicit dimensions); prioritize above-the-fold media and lazy-load the rest.

### Tokens & Color (`oklch`)

- All design tokens live in [`src/lib/styles/tokens.css`](./src/lib/styles/tokens.css) (imported globally in `src/routes/+layout.svelte`) using a 2-tier system: raw primitives (Warm Matte Paper / Mid-Dark Graphite neutral palette, status hues, radii, elevation, motion) → semantic aliases (`--color-bg*`, `--color-shell`, `--color-fg*`, `--color-border*`, `--color-accent*`, `--color-focus`, `--color-{info,success,warning,danger}*`). Components consume semantic tokens only.
- Ban hardcoded color, font-family, spacing, and sizing literals inside component styles.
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
- Declare `@layer` order once upfront (reset/base → components → utilities) to prevent specificity wars.
- Stick to Baseline Widely Available CSS features; avoid heavy polyfills.

### Components, Icons & Motion

- Keep layout primitives, core UI primitives, and domain compositions separate.
- Standardize all UI icons on [Lucide](https://lucide.dev/) inline SVGs (`viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="2"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, `aria-hidden="true"`). Do not install an icon library or use Unicode symbols/emojis for UI icons.
- Implement complete states on interactive and data-driven components: default, hover/focus, active, disabled, loading, empty, and error.
- Keep motion restrained and respect `prefers-reduced-motion`. Prefer `transform` and `opacity` for smooth, low-cost animations. Use other properties when they materially improve the design, and check performance when the effect is large or frequent.

---

## Safety Guardrails

- **No Unapproved Dependencies**: Never install, upgrade, or remove packages (`pnpm add`, `npx`, `pnpm dlx`, etc.) without asking the user and getting explicit approval first.
- **No Destructive Git or File Operations**: Autocommitting completed work locally is expected, but **never push (`git push`) unless explicitly asked** (scheduled landing-page runs may push only to their own dedicated PR branch, never directly to `main`). Never run `git commit --no-verify`, `git reset --hard`, `git checkout -- .`, `git clean -fd`, `git push --force`, amend published commits, or delete unrelated user files without explicit confirmation.
- **Git Commit Convention**: Use Conventional Commits (`feat(ocr): ...`, `fix(canvas): ...`, etc.) matching `git log`, and never add `Co-authored-by` or AI attribution trailers.
- **Config & Hook Protection**: Do not weaken TypeScript strictness, disable ESLint/svelte-check rules with blanket comments, bypass `.githooks/pre-commit`, or alter Vite/adapter configs merely to make an error disappear — fix the underlying issue.

---

## Svelte MCP Server Usage

When you have access to the Svelte MCP server for Svelte 5 and SvelteKit documentation and static analysis:

1. **`list-sections`**: Use FIRST when looking up Svelte 5 or SvelteKit APIs/patterns to discover available documentation sections (`titles`, `use_cases`, `paths`).
2. **`get-documentation`**: After analyzing `list-sections`, fetch full documentation for all sections relevant to the task.
3. **`svelte-autofixer`**: **Required** whenever writing or modifying Svelte code (when the MCP server is available). Run it on changed `.svelte` code and iterate until no issues or suggestions remain.
4. **`playground-link`**: Generates a Svelte Playground link. Only call after user confirmation, and NEVER if code was written to files in this repository.
