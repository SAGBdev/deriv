# Contributing to Deriv

Thanks for your interest in contributing to **Deriv**.

## Scope & Non-Goals

Deriv is intentionally a focused, single-user math scratchpad and LaTeX capture tool. Before opening a PR for new features, review `AGENTS.md` and `SPEC.md`:

- No user accounts, backend services, cloud sync, or multi-user sharing.
- No multi-board note vaults, folders, or embedded LLM chat threads.
- Keep `/simple` ephemeral and isolated from Canvas2D and IndexedDB persistence.

Bug fixes, OCR accuracy/UX improvements, accessibility enhancements, and documentation improvements are always welcome.

## Local Setup

With [`mise`](https://mise.jdx.dev/) installed (recommended):

```sh
mise trust
mise install
mise run setup
```

Without `mise`, use Node `>=26` and pnpm `>=10`:

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
```

## Verification Before Opening a PR

Run the full verification gate and production build:

```sh
pnpm check && pnpm lint && pnpm build && pnpm test
```

## Commit Style

This repository enforces [Conventional Commits](https://www.conventionalcommits.org/) via `.githooks/commit-msg` (e.g., `feat(ocr): ...`, `fix(canvas): ...`, `docs: ...`). Do not bypass git hooks with `--no-verify`.

## License

By contributing, you agree that your contributions will be licensed under the [GNU Affero General Public License v3.0](./LICENSE).
