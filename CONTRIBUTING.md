# Contributing to DSH Auto Resume

## Local Development

Requirements: Node.js `^22.19.0 || >=24.0.0` and `pnpm`.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm test
pnpm build
```

## Pull Request Checklist

1. Run `pnpm typecheck`, `pnpm test`, and `pnpm build` before submitting.
2. Keep prebuilt `lib/` artifacts synchronized with `src/` (checked in CI via `git diff --exit-code lib/`).
3. Add unit tests in `tests/` for analyzer, recovery, circuit-breaker, or web-route changes.
4. Keep all 8 locale tables aligned in `src/i18n.ts` when adding user-facing strings.
