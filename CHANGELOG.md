# Changelog

All notable changes to DSH Auto Resume are documented in this file.

## [0.2.5] - 2026-12-15

### Added
- Optional Rust N-API v3 accelerator crate (`rust/resume-fast`, compiled with `opt-level = 3`, `lto = "fat"`, `codegen-units = 1`, `strip = "symbols"`) with 100% parity pure-TypeScript fallbacks (`DSH_AUTO_RESUME_ENGINE=auto|rust|js`):
  - Parallel streaming JSONL & batch session transcript scanner (`analyzeJsonlTranscriptsBatch`, `analyzeSessionsBatch`) — **4.86x faster** on 120-session / 24,000-event cold-boot scans (35.17 ms -> 7.24 ms).
  - Deterministic exponential attempt backoff + ±15% decorrelated jitter & wave scheduler (`computeBackoffDelayMs`, `planRecoveryScheduleJson`) — **3.30x faster** (0.379 ms -> 0.115 ms).
  - Clock-skew-safe sliding-window circuit breaker budget evaluator (`evaluateBreakerBudget`).
  - Zero-JSON 8-language command opcode classifier (`classifyCommandInput`, `classifyCommandOpcodes`) — **2.09x faster** on 50,000-line multi-locale batches (20.04 ms -> 9.61 ms), enabling localized slash-command aliases across all 8 languages.
- Reproducible benchmark suite (`benchmarks/bench_rust_accel.mjs`) and incident-stopping hardening + Rust-vs-TS parity tests (`tests/hardening_parity.spec.ts`).

### Fixed
- **Concurrent resume deduplication**: coalesced overlapping `resumeSession()` and `scanAndResume()` calls per session ID via `inFlightResumes`, preventing duplicate continuation prompts.
- **Exact `resumeSession()` triage outcome**: eliminated wrong-session outcome leakage from `history.at(-1)` when inspecting non-interrupted chats.
- **`/goal` already-armed guard**: return `skipped-busy` immediately when a live `/goal` is already armed instead of falling through to duplicate turn continuation.
- **Store durability & O(1) lookups**: added `O_EXCL` (`0600`) + explicit `fsync()` atomic writes, corrupt `state.json` forensic backup, write coalescing, bounded `activeSessions`/`pausedSessions`, and O(1) `pausedSet` / record lookups (eliminating per-candidate `structuredClone()` during cold triage).
- **Timer & map leak hygiene**: made `scheduleBootRecovery()` idempotent, evicted `liveTitles` on agent disposal (capped at 500), cleared internal maps in `dispose()`, reused `Set` instances in `analyzeSessionLog()`, and sped up 8-language `resolveHostLocale()` by **4.96x** (O(1) primary-subtag dispatch) + single-pass `t()` interpolation.
- **Portable `Config` declaration**: added explicit `z<RawAutoResumeConfig>` annotation so `tsdown` `.d.ts` builds cleanly across pnpm multi-version graphs.

## [0.2.3] - 2026-12-06

### Added
- Automatic restart recovery for interrupted continuable DSH subagents and Agent Team teammates (`resumeSubagents`, `maxSubagentDepth`, and `subagentContinuePrompt` volatile settings across all 8 languages, CLI, Web/Desktop card, and DSH-Go console).
- Two-wave recovery ordering: interrupted continuable subagents/teammates resume shallower-first via `ctx.subagents` (with direct parent activation when needed) before top-level parent sessions, and parent continuation prompts list auto-resumed child workers to avoid duplicate spawns.
- Full guardrails for subagents: completed and one-shot subagents are never woken, children of paused or archived parents are skipped, and per-subagent crash-loop circuit breakers apply cleanly.
- `/auto-resume subagents [on|off]` slash command and status line reporting.

## [0.2.2] - 2026-12-05

### Security
- Hardened loopback IPv6 bracket parsing in `isLoopbackHostname`, rejecting malformed host headers.
- Added `X-Content-Type-Options: nosniff`, `413 Payload Too Large` handling, and array-body rejection on the control endpoint, covered by new unit tests.
- Added `SECURITY.md`, `CONTRIBUTING.md`, CodeQL workflow, Dependabot config, and least-privilege CI permissions.

### Changed
- Upgraded README, brand kit (logo, banner, architecture poster, action buttons), and GitHub Pages homepage (`docs/index.html`) to v0.2.2.

## [0.2.1] - 2026-12-05

### Added
- Complete 8-language localization for DSH-Go tabs, accents, and live settings.
- Fixed DSH-Go panel `BootSummary` timestamp field usage.

## [0.2.0] - 2026-12-05

### Added
- Host-level restart recovery for interrupted conversations and active `/goal` tasks across Desktop, Web, CLI, and DSH-Go.
- Crash-loop circuit breaker, approval-wait protection, 8-language UI, interactive homepage, and DSH Format-1 Market Index.
