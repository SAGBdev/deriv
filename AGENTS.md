# AGENTS.md

## Project Overview

**deriv** is a client-side SPA (`ssr = false`, `@sveltejs/adapter-static`) with an infinite math canvas, handwritten math OCR (in-browser ONNX Web Worker, local Ollama, and BYOK Gemini/OpenAI), and KaTeX rendering.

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
   - If requirements are genuinely ambiguous or involve a major architectural trade-off, ask briefly before writing code.

2. **Implement Safely**
   - **Svelte 5 Runes Only**: Runes mode is forced compiler-wide (`$state`, `$derived`, `$effect`, `$props`, `$bindable`). Never use legacy Svelte 4 reactivity (`export let`, `$:`, `createEventDispatcher`, `<slot>`).
   - **SPA & Browser Boundaries**: Because this app builds as a static SPA (`ssr = false`), do not introduce server-only SvelteKit endpoints (`+server.ts`, `+page.server.ts`, `src/lib/server/`) unless explicitly asked to change the deployment model. Keep heavy compute (like ONNX inference) off the main UI thread (e.g., in Web Workers).
   - **Strict TypeScript**: Respect `strict: true` and type-checked ESLint rules. Avoid `any`, unsafe `as` casts, floating promises, and unhandled rejections. Validate external/untrusted payloads (API responses, `localStorage`, IndexedDB, worker messages) at boundaries.
   - **UI Icons (Lucide Inline SVGs)**: Standardize all UI icons on [Lucide](https://lucide.dev/) by copying the official SVG markup inline (`viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="2"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, `aria-hidden="true"`). Do not install an icon library or use Unicode symbols/emojis for UI icons.
   - **Design System, Color & Typography Tokens**: All colors, typography (`Inter` via `--font-sans`, `--font-mono`, and `--text-{xs,sm,base,lg}`), radii, elevation, and motion tokens live in [`src/lib/styles/tokens.css`](./src/lib/styles/tokens.css) (imported globally in `src/routes/+layout.svelte`). Use semantic tokens (`--color-bg`, `--color-bg-subtle`, `--color-bg-muted`, `--color-shell`, `--color-fg`, `--color-fg-muted`, `--color-fg-subtle`, `--color-border-subtle`, `--color-border`, `--color-border-strong`, `--color-accent`, `--color-accent-fg`, `--color-accent-subtle`, `--color-focus`, and `--color-{info,success,warning,danger}` + `-subtle`) driven by `light-dark()` + `data-theme`. Never hardcode ad-hoc hex/rgb colors or font families in components; keep the shared Warm Editorial Stone (light) / Warm Obsidian (dark) OKLCH neutral palette while preserving Deriv's soft rounded surface radii.
   - **Secrets & Privacy**: BYOK API keys and user canvas data live strictly on the client. Never hardcode credentials, log API keys, or send user data to unintended endpoints.

3. **Test Changes**
   - Add or update tests alongside behavior changes (`expect.requireAssertions` is enabled — every test must execute at least one `expect(...)`).
   - **Pure TS / logic tests**: `src/**/*.spec.ts` (runs in the `server` / Node Vitest project).
   - **Component / browser DOM tests**: `src/**/*.svelte.spec.ts` (runs in headless Chromium via `vitest-browser-svelte` + Playwright).

4. **Verify & Commit (Required Definition of Done)**
   Before finishing a task, run the verification gates (`mise run verify`, or individually below), resolve any issues, and create an atomic git commit:
   - **Svelte Autofixer**: Run the `svelte-autofixer` MCP tool on every modified `.svelte` file until zero issues remain.
   - **Typecheck**: `pnpm check`
   - **Lint & Format**: `pnpm lint`. If Prettier reports formatting errors, run `pnpm format` and **re-read or `git diff` the formatted files** so your in-context file state matches the modified text on disk.
   - **Tests**: `pnpm test` (or `pnpm vitest run <path>` during iteration, followed by `pnpm test` before committing).
   - **Autocommit**: Once all checks pass, stage only the task's files and commit using Conventional Commits (`feat(ocr): ...`, `fix(canvas): ...`, `chore: ...`). The `.githooks/pre-commit` hook runs check-only gates (partially staged file check, Prettier `--check`, ESLint, `svelte-check`) and **fails loudly without auto-formatting**, and `.githooks/commit-msg` enforces Conventional Commits and blocks `Co-authored-by` / AI trailers — never bypass hooks with `--no-verify`.

---

## Safety Guardrails

- **No Unapproved Dependencies**: Never install, upgrade, or remove packages (`pnpm add`, `npx`, `pnpm dlx`, etc.) without asking the user and getting explicit approval first.
- **No Destructive Git or File Operations**: Autocommitting completed work locally is expected, but **never push (`git push`) unless explicitly asked**. Never run `git commit --no-verify`, `git reset --hard`, `git checkout -- .`, `git clean -fd`, `git push --force`, amend published commits, or delete unrelated user files without explicit confirmation.
- **Git Commit Convention**: Use Conventional Commits (`feat(ocr): ...`, `fix(canvas): ...`, etc.) matching `git log`, and never add `Co-authored-by` or AI attribution trailers.
- **Config & Hook Protection**: Do not weaken TypeScript strictness, disable ESLint/svelte-check rules with blanket comments, bypass `.githooks/pre-commit`, or alter Vite/adapter configs merely to make an error disappear — fix the underlying issue.

---

## Svelte MCP Server Usage

You have access to the Svelte MCP server for Svelte 5 and SvelteKit documentation and static analysis:

1. **`list-sections`**: Use FIRST when looking up Svelte 5 or SvelteKit APIs/patterns to discover available documentation sections (`titles`, `use_cases`, `paths`).
2. **`get-documentation`**: After analyzing `list-sections`, fetch full documentation for all sections relevant to the task.
3. **`svelte-autofixer`**: **Required** whenever writing or modifying Svelte code. Run it on changed `.svelte` code and iterate until no issues or suggestions remain.
4. **`playground-link`**: Generates a Svelte Playground link. Only call after user confirmation, and NEVER if code was written to files in this repository.
