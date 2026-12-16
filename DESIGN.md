---
version: alpha
name: DSH Auto Resume Host Daemon Spec
description: Minimalist host daemon specification — cool slate paper paired with a dark-ink monospace supervision timeline across 8 locales, Geist + JetBrains Mono typography, and a single deep-teal recovery accent.
---

# DSH Auto Resume Design System

## Overview

DSH Auto Resume is a host-level restart recovery plugin for DeepSeek Harness (DSH) supporting Desktop, `dsh web`, CLI, and DSH-Go mobile in 8 languages, accelerated by the `rust/resume-fast` N-API v3 crate. Its documentation surface pairs cool neutral paper with an authentic dark-ink monospace boot supervision timeline.

## Colors

- **Cool Paper (`#f3f5f8`)**: Primary viewport floor.
- **Spec Surface (`#ffffff`)**: Pure white panel surface for guard matrices and installer controls.
- **Dark-Ink Timeline (`#0b1018`)**: Deep slate-ink terminal spine displaying deterministic boot recovery stages and millisecond timestamps.
- **Hairline (`#d9dfe7`)** and **Hairline Strong (`#bcc5d3`)**: 1 px borders.
- **Ink (`#0f172a`)**, **Body (`#475569`)**, **Muted (`#64748b`)**: Cool ink text ramp.
- **Daemon Teal (`#0d7a6e` / `#e6f4f2` soft / `#99d6ce` border)**: Primary functional accent for active locale/channel state, `goals.resume()` completion, and recovery triggers.

```yaml
colors:
  primary: "#0d7a6e"
  on-primary: "#ffffff"
  primary-soft: "#e6f4f2"
  primary-border: "#99d6ce"
  canvas: "#f3f5f8"
  surface: "#ffffff"
  surface-dark-ink: "#0b1018"
  hairline: "#d9dfe7"
  hairline-strong: "#bcc5d3"
  ink: "#0f172a"
  body: "#475569"
  muted: "#64748b"
  emerald: "#10b981"
  amber: "#f59e0b"
```

## Typography

**Geist** (`400`, `500`, `600`) carries headings, 8-language translated copy, and form labels; **JetBrains Mono** (`400`, `500`) carries supervision timeline timestamps (`+4007ms`), DSH slash commands, JSONL scan counts, and benchmarks (`tnum`).

```yaml
typography:
  display-lg:
    fontFamily: "'Geist', system-ui, sans-serif"
    fontSize: 40px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.025em
  heading-md:
    fontFamily: "'Geist', system-ui, sans-serif"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.25
  body-md:
    fontFamily: "'Geist', system-ui, sans-serif"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.55
  timeline-mono:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.6
    fontFeature: "tnum"
```

## Layout

- **Max Width**: 1120 px container with 24 px desktop padding, 16 px mobile padding.
- **Locale-Aware Header**: Language switcher supporting `en`, `zh`, `ja`, `ko`, `es`, `fr`, `de`, `ru` synchronized with the installer hints and copy.
- **Dark-Ink Supervision Timeline**: Chronological event rail (`t+0ms` -> `t+4000ms` -> `t+4007ms` -> `t+4012ms` -> `t+4020ms`) showing exact crash-loop breaker and approval-wait safeguards.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  section: 48px
```

## Elevation & Depth

Flat surface stepping (`#f3f5f8` -> `#ffffff`) anchored by `1px` hairlines and a single dark-ink `#0b1018` supervision spine. Zero shadows or blur effects.

## Shapes

Consistent `6px` radii on buttons, tabs, and specification cards; `4px` on inline badges.

```yaml
rounded:
  xs: 4px
  sm: 6px
```

## Motion & Micro-interaction

Clean `140ms cubic-bezier(0.22, 1, 0.36, 1)` transitions on tab switches and copy states; zero looping animations.

```yaml
motion:
  state-change:
    duration: 140ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
```

## Voice & Content Strategy

- Direct operational recovery prose in 8 languages; zero `#F6F4EE` beige clones, zero inline `shields.io` badge dumps, zero emojis.

## Components

```yaml
components:
  timeline-spine:
    backgroundColor: "{colors.surface-dark-ink}"
    textColor: "#e2e8f0"
    typography: "{typography.timeline-mono}"
    rounded: "{rounded.sm}"
    padding: "{spacing.lg}"
  install-tab-active:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.xs}"
    padding: "6px 12px"
```

## Do's and Don'ts

- **Do** preserve all 8 locale keys (`en`, `zh`, `ja`, `ko`, `es`, `fr`, `de`, `ru`) and the `./market.json` DSH Market Index link.
- **Do** cap font weights at `600` across both docs and `src/client/styles.ts`.
- **Don't** include inline `img.shields.io` badge strips or beige 3-card clones.
