/**
 * Scoped responsive stylesheet for the Web/Desktop Settings card.
 * Uses `@container` queries and DSH theme CSS variables with clean fallbacks.
 * @module dsh-auto-resume/client/styles
 */

const STYLE_ID = 'dsh-auto-resume-styles'

const CSS = `
.dar-root {
  container-type: inline-size;
  font-family: inherit;
  color: var(--dsh-text-primary, inherit);
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 820px;
}

.dar-card {
  border: 1px solid var(--dsh-border, rgba(128, 128, 128, 0.22));
  border-radius: 14px;
  background: var(--dsh-surface, rgba(128, 128, 128, 0.04));
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.dar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.dar-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1 1 220px;
}

.dar-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  flex-shrink: 0;
  overflow: hidden;
}

.dar-title-wrap {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dar-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.dar-title {
  font-size: 16px;
  font-weight: 600;
  line-height: 1.25;
}

.dar-version {
  font-size: 11px;
  opacity: 0.65;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.dar-subtitle {
  font-size: 12.5px;
  opacity: 0.78;
  line-height: 1.45;
}

.dar-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.dar-pill-good {
  background: rgba(16, 185, 129, 0.16);
  color: #10b981;
}

.dar-pill-warn {
  background: rgba(245, 158, 11, 0.16);
  color: #f59e0b;
}

.dar-pill-bad {
  background: rgba(239, 68, 68, 0.16);
  color: #ef4444;
}

.dar-pill-info {
  background: rgba(56, 189, 248, 0.16);
  color: #38bdf8;
}

.dar-pill-muted {
  background: rgba(148, 163, 184, 0.16);
  color: #94a3b8;
}

.dar-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

@container (max-width: 520px) {
  .dar-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.dar-metric {
  border: 1px solid var(--dsh-border, rgba(128, 128, 128, 0.18));
  border-radius: 10px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dar-metric-val {
  font-size: 20px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.dar-metric-label {
  font-size: 11.5px;
  opacity: 0.72;
}

.dar-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.dar-btn {
  appearance: none;
  border: 1px solid var(--dsh-border, rgba(128, 128, 128, 0.28));
  background: transparent;
  color: inherit;
  border-radius: 8px;
  padding: 6px 12px;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease, opacity 120ms ease;
}

.dar-btn:focus-visible,
.dar-switch:focus-visible,
.dar-select:focus-visible,
.dar-input:focus-visible,
.dar-textarea:focus-visible {
  outline: 2px solid #0d9488;
  outline-offset: 2px;
}

.dar-btn:hover:not(:disabled) {
  background: rgba(128, 128, 128, 0.12);
}

.dar-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.dar-btn-primary {
  background: #0d9488;
  border-color: #0d9488;
  color: #ffffff;
}

.dar-btn-primary:hover:not(:disabled) {
  background: #0f766e;
  border-color: #0f766e;
}

.dar-btn-sm {
  padding: 4px 9px;
  font-size: 11.5px;
}

.dar-section-title {
  font-size: 13px;
  font-weight: 600;
  opacity: 0.9;
}

.dar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 0;
}

.dar-row-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.dar-row-label {
  font-size: 13px;
  font-weight: 500;
}

.dar-row-hint {
  font-size: 12px;
  opacity: 0.72;
  line-height: 1.4;
}

.dar-switch {
  position: relative;
  width: 40px;
  height: 22px;
  border-radius: 999px;
  border: none;
  padding: 0;
  cursor: pointer;
  flex-shrink: 0;
  background: rgba(148, 163, 184, 0.35);
  transition: background 140ms ease;
}

.dar-switch[aria-checked="true"] {
  background: #10b981;
}

.dar-switch:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.dar-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  transition: transform 140ms ease;
}

.dar-switch[aria-checked="true"] .dar-switch-thumb {
  transform: translateX(18px);
}

.dar-select,
.dar-input,
.dar-textarea {
  border: 1px solid var(--dsh-border, rgba(128, 128, 128, 0.28));
  background: var(--dsh-input-bg, rgba(128, 128, 128, 0.06));
  color: inherit;
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 12.5px;
  font-family: inherit;
}

.dar-textarea {
  width: 100%;
  min-height: 76px;
  resize: vertical;
  box-sizing: border-box;
  line-height: 1.45;
}

.dar-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

@container (max-width: 560px) {
  .dar-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.dar-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dar-field label {
  font-size: 11.5px;
  opacity: 0.78;
}

.dar-field input {
  width: 100%;
  box-sizing: border-box;
}

.dar-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dar-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--dsh-border, rgba(128, 128, 128, 0.16));
  flex-wrap: wrap;
}

.dar-item-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 180px;
}

.dar-item-title {
  font-size: 12.5px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dar-item-sub {
  font-size: 11.5px;
  opacity: 0.7;
}

.dar-toast {
  font-size: 12px;
  padding: 8px 12px;
  border-radius: 9px;
  background: rgba(16, 185, 129, 0.14);
  color: #10b981;
}

.dar-error {
  font-size: 12px;
  padding: 8px 12px;
  border-radius: 9px;
  background: rgba(239, 68, 68, 0.14);
  color: #ef4444;
}

.dar-muted {
  font-size: 12px;
  opacity: 0.68;
}
`

export function installStyles(): void {
  if (typeof document === 'undefined') return
  if (document.getElementById(STYLE_ID) !== null) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}
