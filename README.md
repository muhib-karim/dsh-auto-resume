<p align="center">
  <img src="assets/banner.png" alt="DSH Auto Resume" width="100%">
</p>

<p align="center">
  <img src="assets/logo.svg" alt="DSH Auto Resume logo" width="64" height="64">
</p>

<p align="center">
  <a href="https://muhib-karim.github.io/dsh-auto-resume/"><img src="assets/btn-homepage.svg" alt="Live Homepage"></a>
  <a href="#one-click-installation"><img src="assets/btn-install.svg" alt="One-Click Install"></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/releases/latest"><img src="assets/btn-releases.svg" alt="Releases"></a>
  <a href="CHANGELOG.md"><img src="assets/btn-changelog.svg" alt="Changelog"></a>
</p>

<p align="center">
  <strong>English</strong> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.ko.md">한국어</a> ·
  <a href="https://muhib-karim.github.io/dsh-auto-resume/">Live Homepage and 1-Click Installer</a>
</p>

<p align="center">
  <a href="https://github.com/muhib-karim/dsh-auto-resume/actions/workflows/ci.yml"><img src="https://github.com/muhib-karim/dsh-auto-resume/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/actions/workflows/codeql.yml"><img src="https://github.com/muhib-karim/dsh-auto-resume/actions/workflows/codeql.yml/badge.svg" alt="CodeQL"></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/releases/latest"><img src="https://img.shields.io/github/v/release/muhib-karim/dsh-auto-resume?style=flat-square&color=0f766e" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-15181c?style=flat-square" alt="MIT License"></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/releases"><img src="https://img.shields.io/github/downloads/muhib-karim/dsh-auto-resume/total?style=for-the-badge&color=22C55E&label=Total%20Downloads" alt="Total Downloads"></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/stargazers"><img src="https://img.shields.io/github/stars/muhib-karim/dsh-auto-resume?style=for-the-badge&color=FBBF24&label=Stars" alt="GitHub Stars"></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/network/members"><img src="https://img.shields.io/github/forks/muhib-karim/dsh-auto-resume?style=for-the-badge&color=38BDF8&label=Forks" alt="GitHub Forks"></a>
  <a href="https://buymeacoffee.com/muhib.karim"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-Support-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=071222&labelColor=0B192E" alt="Buy Me a Coffee"></a>
</p>

# DSH Auto Resume

**Engine restarted? Never open every chat and tap Continue again.**

**DSH Auto Resume** is a host-level plugin for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) that automatically resumes interrupted conversations and re-arms active `/goal` tasks after any engine restart, whether from Android background kills, memory pressure, plugin reloads, or clicking *Restart Engine*. Installing it once protects **Desktop, `dsh web`, CLI/headless, SSH hosts, and DSH-Go mobile**.

<p align="center">
  <img src="assets/poster.png" alt="DSH Auto Resume architecture overview" width="100%">
</p>

## One-Click Installation

Visit the **[Interactive Homepage (1-Click Copy & Installer)](https://muhib-karim.github.io/dsh-auto-resume/)**, or pick the fastest path below:

### Option 1  -  Add via DSH Plugin Market Source *(GUI 1-Click Install & Updates)*
Add our official DSH Format-1 Market Index URL in **Settings → Plugins → Market Indexes** (or `plugin-market.indexes`), then click **Install** right inside DSH:

```text
https://muhib-karim.github.io/dsh-auto-resume/market.json
```

### Option 2  -  Ask Your DSH Agent *(No Terminal Needed)*
Paste this into any DSH chat (Desktop, Web, or DSH-Go):

```text
Please install the DSH Auto Resume plugin into my web profile: dsh plugin --profile web add github:muhib-karim/dsh-auto-resume
```

### Option 3  -  Terminal / CLI
```sh
# Desktop / dsh web / SSH / DSH-Go
dsh plugin --profile web add github:muhib-karim/dsh-auto-resume

# Headless / CLI profile
dsh plugin add github:muhib-karim/dsh-auto-resume
```

> Prebuilt `lib/` artifacts are committed directly in this repository  -  zero local build step required. Restart the engine once after installing to activate.

## Before vs. With DSH Auto Resume

| Scenario | Default DSH Behavior | With **DSH Auto Resume** |
|---|---|---|
| **Android OOM / SIGKILL / crash** | Every active chat stops at *"The engine restarted, interrupting this turn"* | **Auto-resumes** in seconds after engine recovery |
| **Manual Restart / plugin reload** | In-flight turns abort (`aborted/disposed`) and stay stopped | **Auto-resumes** automatically *(toggleable)* |
| **Active `/goal` autonomous tasks** | Goal drops to `disarmed` and waits for manual **Resume** | **Re-arms natively** via `goals.resume()`  -  no duplicate `"Continue"` |
| **Queued user messages in inbox** | Stay parked in the persisted inbox on idle | **Wakes queued input** directly without extra noise |
| **Waiting on approval / question** | Interrupted mid-prompt | **Skipped safely** by default so nothing runs without consent |
| **Crash-looping task** | Could retry endlessly if naively resumed | **Built-in circuit breaker** pauses after N consecutive restarts |

## Works Everywhere DSH Runs

| Host / Client | Support | Experience |
|---|---|---|
| **DSH Desktop** *(macOS / Windows / Linux)* | Full | Auto-recovery on boot, custom Settings console (`plugins.bundle.config`), `/auto-resume` commands |
| **`dsh web`** *(Browser / Server / SSH)* | Full | Auto-recovery, live Protected Running Chats & Recovery Log console, `/auto-resume` commands |
| **`dsh` CLI / Headless** | Full | Zero-UI pure host runtime, `/auto-resume` commands, atomic `state.json` |
| **DSH-Go Mobile (`>=1.3.0`)** | Full Native | Native View v2 **Auto Resume** panel (*Features* & *Chat Details → Plugins*) + live `.volatile()` Plugin Settings |

## Multilingual Out of the Box (8 Languages)

Full localization across the Web/Desktop console, DSH-Go native panel, live Schemastery settings, and slash commands:

`English (en)` · `简体中文 (zh)` · `日本語 (ja)` · `한국어 (ko)` · `Español (es)` · `Français (fr)` · `Deutsch (de)` · `Русский (ru)`

Auto-detects your host/app language (`locale: "auto"`), or pin any language anytime.

## Slash Commands

Available in Web, Desktop, CLI, and DSH-Go (`/auto-resume`, with automatic fallback to `/ar` on collision):

| Command | Description |
|---|---|
| `/auto-resume` or `/auto-resume status` | Show live status, tracked runs, guardrails, and last scan summary |
| `/auto-resume on` / `/auto-resume off` | Enable or pause automatic recovery immediately (no restart) |
| `/auto-resume now` | Scan and resume interrupted chats & active goals right now |
| `/auto-resume resume <sessionId>` | Manually inspect and resume one specific session |
| `/auto-resume pause` / `/auto-resume allow` | Exclude or re-include the current chat from auto-resume |
| `/auto-resume reset` | Reset consecutive-restart circuit breakers |
| `/auto-resume history` / `/auto-resume clear-history` | View or clear recent recovery history |
| `/auto-resume help` | Show command reference |

## Live Configuration (Zero Restarts)

Every setting is `.volatile()`, so edits in **DSH Web / Desktop**, **DSH-Go** (*Settings → Plugins → DSH Auto Resume → Settings*), or `cordis.yml` apply immediately:

| Option | Type | Default | Description |
|---|---|---|---|
| `enabled` | `boolean` | `true` | Master switch for automatic recovery after restarts |
| `resumeMode` | `'all' \| 'turns-only' \| 'goals-only'` | `'all'` | Recover interrupted turns, re-arm active `/goal` runs, or both |
| `includeGracefulRestart` | `boolean` | `true` | Also resume turns stopped by manual engine restarts / plugin reloads |
| `includeColdScan` | `boolean` | `true` | Also scan recent persisted logs on boot (activity-ordered, up to 120 sessions) |
| `skipAwaitingUserInput` | `boolean` | `true` | Skip turns paused waiting on command approval or `ask_user_question` |
| `startupDelaySeconds` | `0–120` | `4` | Grace delay after engine startup before firing recoveries |
| `staggerMs` | `0–30000` | `1500` | Spacing between actual resumed sessions (zero sleep during read-only triage) |
| `maxConcurrentResumes` | `1–10` | `3` | Max conversations resumed in parallel |
| `maxAgeMinutes` | `1–1440` | `60` | Only recover sessions active within the last N minutes |
| `maxAutoResumesPerSession` | `1–10` | `2` | Crash-loop circuit breaker limit per session |
| `cooldownWindowMinutes` | `1–120` | `15` | Rolling window for the circuit breaker |
| `continuePrompt` | `string` | *(built-in safe prompt)* | Message sent to resume a normal interrupted turn |
| `locale` | `'auto' \| 'en' \| 'zh' \| 'ja' \| 'ko' \| 'es' \| 'fr' \| 'de' \| 'ru'` | `'auto'` | Display language for host commands & DSH-Go console |

## Official DSH Marketplaces (`dsh-go-market` & `dshfind`)

* **Immediate 1-click Market Index:** `https://muhib-karim.github.io/dsh-auto-resume/market.json` (auto-updated on every commit to `main`).
* **Official `ccch1mneyyy/dsh-go-market` & `dshfind`:** A ready-to-submit catalog entry lives in [`market/dsh-go-market.json`](./market/dsh-go-market.json) alongside [`.github/workflows/publish-npm.yml`](./.github/workflows/publish-npm.yml). Once published to npm (`npm publish --access public --ignore-scripts`), submitting `market/dsh-go-market.json` to `ccch1mneyyy/dsh-go-market` enables auto-merge listing and `https://go.dshtui.com/p/dsh-auto-resume` deep links, and `dshfind` auto-indexes the package from npm + GitHub topics.

## Privacy & Local State

DSH Auto Resume stores only lightweight operational state locally at `$DSH_HOME/plugins/dsh-auto-resume/state.json` (active session IDs/titles, excluded IDs, breaker timestamps, and latest 50 recovery outcomes). It never reads credentials or API keys and makes **zero external network requests**.

## Rust Native Engine (`rust/resume-fast`) & Hardening

DSH Auto Resume ships with an optional Rust N-API v3 cdylib crate (`rust/resume-fast`, compiled with `opt-level = 3`, `lto = "fat"`, `codegen-units = 1`, `strip = "symbols"`) and a zero-dependency pure-TypeScript fallback with 100% behavioral parity (`DSH_AUTO_RESUME_ENGINE=auto|rust|js`):

- **Parallel cold-boot JSONL & transcript scanning**: streams persisted DSH JSONL logs directly in Rust across CPU cores with early subagent bailout.
- **Deterministic exponential backoff + decorrelated jitter & breaker budgets**: FNV-1a/SplitMix64 seeded ±15% jitter with clock-skew-safe sliding-window circuit breakers.
- **8-language command & locale engine**: O(1) BCP-47/POSIX primary-subtag resolution, single-pass `t()` interpolation, and localized `/auto-resume` subcommands across all 8 languages (`状态`, `再開`, `일시정지`, `ayuda`, `historique`, `zurücksetzen`, `продолжить`, etc.).
- **State-machine & durability hardening**: per-session `inFlightResumes` deduplication, exact `resumeSession()` triage outcomes, `/goal` already-armed stand-down guard, idempotent `scheduleBootRecovery()`, `O_EXCL` (`0600`) + `fsync()` coalesced state writes, corrupt `state.json` forensic backup, and O(1) `pausedSet` lookups.

### Measured Benchmarks (`benchmarks/bench_rust_accel.mjs`)

Measured on Linux x86_64 (12 vCPU, Node v22.23.5, `rustc 1.100.1`):

| Workload | Pure JS/TS (ms) | Accelerated (ms) | Speedup |
|---|---:|---:|---:|
| Cold-boot JSONL scan (120 files, 24,000 events) | 35.174 | **7.239** | **4.86x** |
| 8-language bulk command classifier (50,000 lines, zero-JSON Buffer) | 20.039 | **9.610** | **2.09x** |
| Wave & exponential backoff schedule (120 sessions) | 0.379 | **0.115** | **3.30x** |
| 8-language locale normalization (50,000 probes, O(1) vs O(L)) | 13.659 | **2.752** | **4.96x** |

Build the optional native engine and reproduce locally:

```sh
pnpm run build:rust
pnpm run bench
```

## Development

```sh
pnpm install --ignore-scripts
pnpm typecheck
pnpm test
pnpm build
node scripts/build-market-index.mjs
```


## Support

<p align="center">
  If <strong>dsh-auto-resume</strong> saves you time, consider supporting ongoing development:
</p>
<p align="center">
  <a href="https://buymeacoffee.com/muhib.karim" target="_blank" rel="noopener noreferrer">
    <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="48">
  </a>
</p>
## License

MIT © 2026 muhib-karim
