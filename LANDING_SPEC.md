# LANDING_SPEC.md

This specification guides automated and human updates to Deriv's landing page at `/` (`src/routes/+page.svelte` and `src/lib/components/landing/`). It defines what must stay true, where the agent has creative freedom, and how scheduled runs stay useful without churn.

---

## 1. Purpose & Audience

- **Goal**: Show what Deriv does at a glance, serve as the product's lightweight onboarding (since `/app` opens straight onto a clean, uncluttered canvas), and guide visitors directly into `/app`.
- **Audience**: Students, researchers, engineers, and technical writers who already have intuition for canvas/LaTeX tools and want a fast, lean math scratchpad without accounts, babysitting modals, or SaaS fluff.
- **Primary Action**: One unmistakable primary CTA linking to `/app` (e.g., **"Open scratchpad"**) paired with a secondary link to `/simple`. Never gate `/app` behind a signup, waitlist, or modal.

---

## 2. Source of Truth, Positioning & Anti-Vaporware Rule

Only describe capabilities that are actually shipped in this repository:

- Read [`SPEC.md`](./SPEC.md), recent `git log` commits since the last landing-page update, and `src/lib/` to verify current features.
- **Never invent** features, roadmaps, pricing tiers, user counts, benchmarks, testimonials, press logos, or cloud sync claims.
- **Honest Positioning (Lean & Close to the User)**: Frame Deriv around **speed, responsiveness, and leanness**—running small, purpose-built models as close to the user as possible so feedback feels immediate, with no backend round-trips or login friction. Do **not** pitch Deriv as a "privacy-first" or "local-first" manifesto; browser-side storage and zero accounts are simply natural consequences of keeping the tool lean.
- Core truths worth highlighting as they evolve:
  - Infinite, client-side math canvas with smooth handwriting, touch/stylus/mouse support, and automatic browser persistence (IndexedDB).
  - Region capture over handwriting, pasted/dropped screenshots, or camera captures.
  - Multi-provider math OCR: **In-Browser ONNX** (small math models running off-main-thread in a Web Worker for near-instant feedback), **Local Ollama** (direct to your own machine), and **BYOK** (Gemini / OpenAI) when you want larger cloud models.
  - Editable LaTeX with instant **KaTeX** rendering, linked multiline derivation chains with step comments, and one-click copy for LaTeX / Markdown / LLMs.
  - Simplified mobile-first mode at `/simple` for quick camera/crop-to-LaTeX capture.
  - Lean static SPA—no accounts, no backend infrastructure, open `/app` and start writing immediately.

---

## 3. Visual Identity & Non-Negotiables (Invariants)

- **Shared Shell Language (Desktop Left Rail + Elevated Canvas Sheet)**: On desktop (`>= 48rem`), `/` shares `/app`'s exact shell geometry—a pinned left `--color-shell` rail (`--sidebar-width-wide: 14rem`) with `BrandMark` anchored at the **bottom-left** and the theme switch right above it, framing an elevated, scrollable dot-grid `--color-bg` canvas sheet. No desktop top navbar; on mobile (`< 48rem`), the rail collapses into a slim top bar matching `WorkspaceShell`.
- **Breathing Centered Hero + Scrollable Bento Grid**: Give the centered hero (eyebrow, headline, concise lead, dual CTAs) generous macro-whitespace directly on the dot-grid canvas paper so the top of the bento grid peeks cleanly above the fold as a natural scroll affordance. Use scrolling diligently to showcase real features cleanly without cramping cards or adding filler copy.
- **Semantic Sidebar Spotlight**: Use the pinned desktop rail to give semantic meaning to the bento tiles—hovering or clicking a feature item spotlights its corresponding card on the canvas (with a brief contextual hint in the rail) and smoothly scrolls it into view.
- **Reuse Deriv's Real UI Language**: Build the bento tiles out of Deriv's own visual primitives rather than generic marketing cards—recessed `--color-shell` frame around an elevated dot-grid `--color-bg` sheet, `--color-info` capture boxes with corner handles and dashed/solid outlines, `CapturePopover`-style KaTeX preview cards, `--color-chain` violet directed arrows and linked-step pills, compact engine selector controls, and `<kbd>` shortcut chips.
- **Shared Design Tokens**: Consume semantic tokens from [`src/lib/styles/tokens.css`](./src/lib/styles/tokens.css) only—**Warm Matte Paper** (light) and **Mid-Dark Graphite** (dark), monochrome accent (`--color-accent`), soft rounded surfaces, and semantic status hues reserved for functional meaning.
- **Both Themes First-Class**: The page must look cohesive and high-contrast in both light and dark modes (via `light-dark()` / `data-theme`).
- **Aesthetic Direction**: Calm, utilitarian math instrument—generous whitespace around the hero, crisp `1px` subtle borders, subtle dot-grid texture (`--color-canvas-dot`), sharp typographic hierarchy (`Inter` + monospace + real KaTeX equations), and zero generic AI-SaaS clichés (no neon gradients, floating blobs, or hype copy).
- **Icons & Media**: Use [Lucide](https://lucide.dev/) inline SVGs (or `#lib/components/ui/Icon.svelte`) and `#lib/components/workspace/BrandMark.svelte`. No external CDN images, no stock photos, and no new npm packages.
- **Performance & Isolation**: Never import `@huggingface/transformers`, `onnx.worker.ts`, or heavy `/app` runtime state on `/`. Using `katex` for lightweight static or interactive equation previews is encouraged.
- **Accessibility & Responsiveness**: Follow all HTML, semantic landmark, single-`<h1>`, `:focus-visible`, `prefers-reduced-motion`, and responsive layout standards in [`AGENTS.md`](./AGENTS.md).

---

## 4. Creative Freedom

Within the invariants above, the agent is encouraged to make tasteful, bold design decisions rather than waiting for wireframes:

- **Bento Grid Composition**: Choose the tile proportions, spans, and visual hierarchy that best showcase the current feature set with generous whitespace and zero filler.
- **Interactive Workspace Micro-Demos**: Build lightweight, self-contained interactive tiles using inline SVG, CSS, Canvas2D, or KaTeX (for example, switching handwritten capture examples, toggling `aligned` / `gather` / `markdown` chain exports, or previewing OCR engine modes).
- **Compact Onboarding & Copy**: Keep copy terse, concrete, and scannable—show how Deriv works through real UI artifacts, KaTeX equations, and `<kbd>` shortcuts rather than paragraphs of marketing prose.
- **Theme Preview / Polish**: Lightweight controls (such as a theme toggle sharing `deriv:theme:v1`) are welcome if they stay unobtrusive and keyboard-accessible.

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
   - Desktop (`1440x900`) — Light & Dark (verify generous hero breathing room, pinned left rail with bottom-left `BrandMark`, and clean bento scrolling)
   - Mobile (`390x844`) — Light & Dark (verify clean vertical stacking and `0px` horizontal overflow)
3. Check the screenshots yourself for horizontal overflow, cramped spacing, low contrast, broken KaTeX rendering, clipped headings, or awkward wrapping, and fix any issues before committing.
4. Commit only landing-page files on a dedicated branch (e.g., `chore/landing-refresh` or `feat/landing-update`) using Conventional Commits (no `Co-authored-by` or AI attribution trailers).
5. Open or update a Pull Request against `main` with:
   - A concise 3–5 bullet summary of **what changed and why** (referencing the recent app commits/features highlighted).
   - Any notable design judgment calls made.
   - Verification results (build/test status and Playwright visual check notes across desktop/mobile and light/dark).

---

## 6. Design Steering Notes

_Maintainer taste notes for steering future automated runs without micromanaging code. Agents must treat these bullets as high-priority creative direction._

- Keep `/` in `/app`'s desktop shell language: pinned left rail (`BrandMark` anchored bottom-left) + elevated dot-grid canvas sheet, with no desktop top bar.
- Give the centered hero generous whitespace ("let the design breathe") with the bento grid peeking below the fold; scrolling inside the canvas sheet is welcome when used diligently to showcase real features with zero filler.
- Use the left sidebar to provide semantic meaning and interactive spotlighting for the bento cards rather than crowding cards with explanatory prose.
- Reuse Deriv's actual UI vocabulary (capture boxes, dashed/solid borders, corner handles, popovers, violet chain arrows, `<kbd>` chips) so `/` doubles as intuitive visual onboarding before entering `/app`.
- Frame small in-browser/local models around **speed, immediate feedback, and keeping compute close to the user**—avoid "privacy-first" or "local-first" marketing blocks.
- Keep copy brief and respect the user's intelligence—show the tool in action rather than writing explanatory paragraphs.
