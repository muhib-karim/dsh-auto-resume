# Changelog

All notable changes to DSH Auto Resume are documented in this file.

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
