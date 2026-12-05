# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| 0.2.x | Yes |
| < 0.2.0 | No |

## Security Model

- Web control endpoints enforce strict loopback `Host` and `Origin` checks (including strict bracketed IPv6 validation) to prevent DNS rebinding.
- All mutating POST actions require a per-process 32-byte random header token (`x-dsh-auto-resume-key`) checked with `crypto.timingSafeEqual`.
- Request bodies are capped at 16 KB (returning `413 Payload Too Large` on overflow), arrays are rejected, and all JSON responses set `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- Sessions paused on human approvals (`ask_user_question` or command approval) are never resumed automatically by default.

## Reporting a Vulnerability

Report security issues privately via GitHub Security Advisories:
https://github.com/muhib-karim/dsh-auto-resume/security/advisories/new
