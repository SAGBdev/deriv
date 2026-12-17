# LANDING_SPEC.md

This specification guides automated and human updates to Deriv's landing page at `/` (`src/routes/+page.svelte` and `src/lib/components/landing/`). It defines what must stay true, where the agent has creative freedom, and how scheduled runs stay useful without churn.

---

## 1. Purpose & Audience

- **Goal**: Clearly communicate what Deriv is, showcase its best shipped capabilities with visual craft, and guide visitors straight into the workspace at `/app`.
- **Audience**: Students, researchers, engineers, and technical writers who work through math by hand or from screenshots and want clean, editable LaTeX without accounts, cloud lock-in, or noisy SaaS chrome.
- **Primary Action**: One unmistakable primary CTA linking to `/app` (e.g., **"Open canvas"**). Never gate `/app` behind a signup, waitlist, or modal.

---

## 2. Source of Truth & Anti-Vaporware Rule

Only describe capabilities that are actually shipped in this repository:

- Read [`SPEC.md`](./SPEC.md), recent `git log` commits since the last landing-page update, and `src/lib/` to verify current features.
- **Never invent** features, roadmaps, pricing tiers, user counts, benchmarks, testimonials, press logos, or cloud sync claims.
- Core truths worth highlighting as they evolve:
  - Infinite, client-side math canvas with smooth handwriting, touch/stylus/mouse support, and local IndexedDB persistence.
  - Region capture over handwriting, pasted/dropped screenshots, or camera captures.
  - Multi-provider math OCR: **In-Browser ONNX** (off-main-thread Web Worker, cached locally), **Local Ollama**, and **BYOK** (Gemini / OpenAI) with keys kept strictly in browser `localStorage`.
  - Editable LaTeX with instant **KaTeX** rendering, linked multiline derivation chains with step comments, and one-click copy for LaTeX / Markdown / LLMs.
  - Zero accounts, zero telemetry, local-first privacy, and one-click full browser data wipe.

---

## 3. Visual Identity & Non-Negotiables (Invariants)

- **Shared Design Language**: Consume semantic tokens from [`src/lib/styles/tokens.css`](./src/lib/styles/tokens.css) only—**Warm Matte Paper** (light) and **Mid-Dark Graphite** (dark), monochrome accent (`--color-accent`), soft rounded surfaces, and semantic status hues reserved for functional highlights.
- **Both Themes First-Class**: The page must look cohesive and high-contrast in both light and dark modes (via `light-dark()` / `data-theme`).
- **Aesthetic Direction**: Calm, utilitarian editorial math notebook—generous whitespace, crisp `1px` borders, subtle dot-grid texture (`--color-canvas-dot`), sharp typographic hierarchy (`Inter` + monospace + real KaTeX equations), and zero generic AI-SaaS clichés (no neon purple/pink gradients, floating glassmorphism blobs, or hype buzzwords like _"revolutionary AI-powered"_).
- **Icons & Media**: Use [Lucide](https://lucide.dev/) inline SVGs (or `#lib/components/ui/Icon.svelte`) and `#lib/components/workspace/BrandMark.svelte`. No external CDN images, no stock photos, and no new npm packages.
- **Performance & Isolation**: Never import `@huggingface/transformers`, `onnx.worker.ts`, or heavy `/app` runtime state on `/`. Using `katex` for lightweight static or interactive equation previews is encouraged.
- **Accessibility & Responsiveness**: Follow all HTML, semantic landmark, single-`<h1>`, `:focus-visible`, `prefers-reduced-motion`, and responsive layout standards in [`AGENTS.md`](./AGENTS.md).

---

## 4. Creative Freedom

Within the invariants above, the agent is encouraged to make tasteful, bold design decisions rather than waiting for wireframes:

- **Layout & Composition**: Choose the layout rhythm that best presents the current feature set (split hero, editorial stack, bento feature grid, side-by-side before/after showcase, etc.).
- **Visual Demos**: Build lightweight, self-contained visual demonstrations using inline SVG, CSS, Canvas2D, or KaTeX (for example, an animated or interactive handwritten-stroke → capture-box → rendered-KaTeX showcase, or a visual walkthrough of linked derivation chains).
- **Copy & Feature Spotlight**: Craft crisp, direct headlines and feature highlights based on what actually shipped recently—prioritizing clarity and specificity over marketing fluff.
- **Theme Preview / Polish**: Optional lightweight controls (like a theme toggle or interactive equation example) are welcome if they stay unobtrusive and keyboard-accessible.

---

## 5. Scheduled Run Workflow (Gemini Task / Unattended Agents)

Scheduled runs operate non-interactively with a fine-grained GitHub token (branch + Pull Request permissions, no direct push to `main`).

### When to Update vs. No-Op

1. Inspect `git log` for commits since the last commit that touched `src/routes/+page.svelte`, `src/lib/components/landing/`, or `LANDING_SPEC.md`.
2. **Exit cleanly without opening a PR** if the only changes since then are internal refactors, dependency bumps, test-only tweaks, or minor bug fixes that do not meaningfully change user-facing capabilities or `SPEC.md` (unless the run was explicitly triggered to refresh the design or `## Design Steering Notes` changed).
3. When meaningful user-facing features (`feat(...)`), `SPEC.md` updates, or new steering notes have landed, update the landing page to reflect them cleanly.

### Visual Verification & Pull Request Delivery

Before opening or updating a PR:

1. Run `pnpm check`, `pnpm lint`, `pnpm test`, and `pnpm build` until all gates pass.
2. Start the preview server (`pnpm preview`) and use **Playwright** to visually inspect the rendered `/` page across **at least four viewports/themes**:
   - Desktop (`1440x900`) — Light & Dark
   - Mobile (`390x844`) — Light & Dark
3. Check the screenshots yourself for horizontal overflow, cramped spacing, low contrast, broken KaTeX rendering, clipped headings, or awkward wrapping, and fix any issues before committing.
4. Commit only landing-page files on a dedicated branch (e.g., `chore/landing-refresh` or `feat/landing-update`) using Conventional Commits (no `Co-authored-by` or AI attribution trailers).
5. Open or update a Pull Request against `main` with:
   - A concise 3–5 bullet summary of **what changed and why** (referencing the recent app commits/features highlighted).
   - Any notable design judgment calls made.
   - Verification results (build/test status and Playwright visual check notes across desktop/mobile and light/dark).

---

## 6. Design Steering Notes

_Maintainer taste notes for steering future automated runs without micromanaging code. Agents must treat these bullets as high-priority creative direction._

- _(Add high-level feedback here after reviewing PRs—for example: "Keep the hero compact so the primary CTA and visual demo sit above the fold on 1440×900", or "Favor real KaTeX derivation examples over generic feature cards".)_
