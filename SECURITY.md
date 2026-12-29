# Security Policy

## Architecture & Privacy Model

Deriv is a static, client-only Single Page Application (`ssr = false`, zero backend):

- **Local data:** Drawn strokes, imported screenshots, captures, and preferences stay in your browser (`IndexedDB` and `localStorage`).
- **BYOK API keys:** Gemini and OpenAI API keys are stored only in `localStorage` on your device and sent directly from your browser to the chosen vendor's official HTTPS endpoint.
- **External requests:** Deriv never phones home or loads third-party analytics/fonts. Network requests occur only when downloading ONNX model weights from Hugging Face (cached locally in browser Cache Storage) or when you explicitly invoke Ollama / BYOK providers.
- **Safe math rendering:** KaTeX runs with `trust: false` and bounded `maxSize` / `maxExpand` to mitigate XSS and macro-expansion DoS from untrusted OCR output.
- **Content Security Policy:** Enforced via SvelteKit hash-mode CSP in `vite.config.ts` (`object-src 'none'`, `base-uri 'self'`, strict `connect-src` allowlist).

## Supported Versions

Only the latest release on `main` receives security updates.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via [GitHub Security Advisories](https://github.com/SAGBdev/deriv/security/advisories/new) with:

- A clear description of the issue and potential impact.
- Reproduction steps or a minimal proof of concept.
- Browser and version details if relevant.

You can expect an initial acknowledgment within 7 days.
