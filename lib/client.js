window.__ModuleLoader__.load({
	id: "dsh-auto-resume",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		// src/brand.ts
		/** Stable identity and wire constants for DSH Auto Resume. */
		const PLUGIN_PACKAGE_NAME = "dsh-auto-resume";
		const CLIENT_PLUGIN_NAME = "auto-resume-client";
		const LOCALE_NAMESPACE = "autoResume";
		const STATUS_ROUTE_PATH = "/plugins/dsh-auto-resume/status";
		const CONTROL_ROUTE_PATH = "/plugins/dsh-auto-resume/control";
		const CONTROL_KEY_HEADER = "x-dsh-auto-resume-key";
		const DEFAULT_CONTINUE_PROMPT = "The engine restarted while this turn was in progress. Check the current workspace, files, and prior tool outputs before repeating any side-effecting step, then continue and finish the task.";
		const DEFAULT_SUBAGENT_CONTINUE_PROMPT = "The engine restarted while this subagent/teammate task was in progress. Check the current workspace, files, and prior tool outputs before repeating any side-effecting step, finish your assigned task, and report back to your parent/lead agent.";
		// src/client/host.ts
		/**
		* Same-origin HTTP client for the Web/Desktop Settings card.
		* @module dsh-auto-resume/client/host
		*/
		async function readStatus() {
			const res = await fetch(STATUS_ROUTE_PATH, {
				method: "GET",
				credentials: "same-origin",
				headers: { Accept: "application/json" }
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		}
		async function sendControl(controlKey, action) {
			const res = await fetch(CONTROL_ROUTE_PATH, {
				method: "POST",
				credentials: "same-origin",
				headers: {
					"Content-Type": "application/json",
					Accept: "application/json",
					[CONTROL_KEY_HEADER]: controlKey
				},
				body: JSON.stringify(action)
			});
			const data = await res.json().catch(() => ({
				ok: false,
				error: `HTTP ${res.status}`
			}));
			if (!res.ok || !data.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			return data;
		}
		// src/client/styles.ts
		/**
		* Scoped responsive stylesheet for the Web/Desktop Settings card.
		* Uses `@container` queries and DSH theme CSS variables with clean fallbacks.
		* @module dsh-auto-resume/client/styles
		*/
		const STYLE_ID = "dsh-auto-resume-styles";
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
`;
		function installStyles() {
			if (typeof document === "undefined") return;
			if (document.getElementById(STYLE_ID) !== null) return;
			const style = document.createElement("style");
			style.id = STYLE_ID;
			style.textContent = CSS;
			document.head.appendChild(style);
		}
		// src/client/AutoResumeConfigPage.tsx
		/**
		* Web & Desktop Settings Console rendered inside `plugins.bundle.config`.
		* @module dsh-auto-resume/client/AutoResumeConfigPage
		*/
		function BrandIcon() {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
				className: "dar-icon",
				viewBox: "0 0 256 256",
				"aria-hidden": "true",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("defs", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("linearGradient", {
						id: "dar-bg",
						x1: "0%",
						y1: "0%",
						x2: "100%",
						y2: "100%",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("stop", {
								offset: "0%",
								stopColor: "#0F172A"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("stop", {
								offset: "52%",
								stopColor: "#134E4A"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("stop", {
								offset: "100%",
								stopColor: "#10B981"
							})
						]
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("linearGradient", {
						id: "dar-arc",
						x1: "0%",
						y1: "0%",
						x2: "100%",
						y2: "100%",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("stop", {
								offset: "0%",
								stopColor: "#A7F3D0"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("stop", {
								offset: "55%",
								stopColor: "#34D399"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("stop", {
								offset: "100%",
								stopColor: "#38BDF8"
							})
						]
					})] }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
						width: "256",
						height: "256",
						fill: "url(#dar-bg)"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
						d: "M 192 128 A 64 64 0 1 1 174 83",
						fill: "none",
						stroke: "url(#dar-arc)",
						strokeWidth: "18",
						strokeLinecap: "round"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("polygon", {
						points: "184,54 196,98 152,92",
						fill: "#A7F3D0"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("polygon", {
						points: "110,96 164,128 110,160",
						fill: "#FFFFFF"
					})
				]
			});
		}
		function SwitchRow({ label, hint, checked, disabled, onToggle }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dar-row",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dar-row-text",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dar-row-label",
						children: label
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dar-row-hint",
						children: hint
					})]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					role: "switch",
					className: "dar-switch",
					"aria-checked": checked,
					"aria-label": label,
					disabled,
					onClick: () => onToggle(!checked),
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dar-switch-thumb" })
				})]
			});
		}
		function outcomeBadge(outcome) {
			switch (outcome) {
				case "resumed-turn": return {
					key: "outcomeResumedTurn",
					cls: "dar-pill-good"
				};
				case "rearmed-goal": return {
					key: "outcomeRearmedGoal",
					cls: "dar-pill-good"
				};
				case "woke-inbox": return {
					key: "outcomeWokeInbox",
					cls: "dar-pill-good"
				};
				case "circuit-broken": return {
					key: "outcomeCircuitBroken",
					cls: "dar-pill-warn"
				};
				case "failed": return {
					key: "outcomeFailed",
					cls: "dar-pill-bad"
				};
				case "skipped-awaiting-input": return {
					key: "outcomeSkippedAwaiting",
					cls: "dar-pill-info"
				};
				case "skipped-busy": return {
					key: "outcomeSkippedBusy",
					cls: "dar-pill-info"
				};
				case "skipped-archived": return {
					key: "outcomeSkippedArchived",
					cls: "dar-pill-muted"
				};
				case "skipped-paused": return {
					key: "outcomeSkippedPaused",
					cls: "dar-pill-muted"
				};
				case "skipped-stale": return {
					key: "outcomeSkippedStale",
					cls: "dar-pill-muted"
				};
				case "skipped-mode": return {
					key: "outcomeSkippedMode",
					cls: "dar-pill-muted"
				};
				case "skipped-no-work": return {
					key: "outcomeSkippedNoWork",
					cls: "dar-pill-muted"
				};
			}
		}
		function relativeTime(ts, now) {
			const sec = Math.max(0, Math.floor((now - ts) / 1e3));
			if (sec < 60) return `${sec}s ago`;
			const min = Math.floor(sec / 60);
			if (min < 60) return `${min}m ago`;
			const hr = Math.floor(min / 60);
			if (hr < 24) return `${hr}h ago`;
			return `${Math.floor(hr / 24)}d ago`;
		}
		function AutoResumeConfigPage({ t }) {
			const [status, setStatus] = (0, react.useState)(void 0);
			const [busy, setBusy] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(void 0);
			const [toast, setToast] = (0, react.useState)(void 0);
			const [delayDraft, setDelayDraft] = (0, react.useState)("4");
			const [staggerDraft, setStaggerDraft] = (0, react.useState)("1500");
			const [concurrentDraft, setConcurrentDraft] = (0, react.useState)("3");
			const [maxAgeDraft, setMaxAgeDraft] = (0, react.useState)("60");
			const [maxAttemptsDraft, setMaxAttemptsDraft] = (0, react.useState)("2");
			const [cooldownDraft, setCooldownDraft] = (0, react.useState)("15");
			const [depthDraft, setDepthDraft] = (0, react.useState)("3");
			const [promptDraft, setPromptDraft] = (0, react.useState)(DEFAULT_CONTINUE_PROMPT);
			const [subagentPromptDraft, setSubagentPromptDraft] = (0, react.useState)(DEFAULT_SUBAGENT_CONTINUE_PROMPT);
			const syncDrafts = (0, react.useCallback)((doc) => {
				setDelayDraft(String(doc.config.startupDelaySeconds));
				setStaggerDraft(String(doc.config.staggerMs));
				setConcurrentDraft(String(doc.config.maxConcurrentResumes));
				setMaxAgeDraft(String(doc.config.maxAgeMinutes));
				setMaxAttemptsDraft(String(doc.config.maxAutoResumesPerSession));
				setCooldownDraft(String(doc.config.cooldownWindowMinutes));
				setDepthDraft(String(doc.config.maxSubagentDepth));
				setPromptDraft(doc.config.continuePrompt);
				setSubagentPromptDraft(doc.config.subagentContinuePrompt);
			}, []);
			const load = (0, react.useCallback)(async (hydrateDrafts) => {
				try {
					const next = await readStatus();
					setStatus(next);
					setError(void 0);
					if (hydrateDrafts) syncDrafts(next);
				} catch {
					setError(t("errorLoad"));
				}
			}, [syncDrafts, t]);
			(0, react.useEffect)(() => {
				installStyles();
				load(true);
				const timer = window.setInterval(() => {
					load(false);
				}, 8e3);
				return () => window.clearInterval(timer);
			}, [load]);
			const patchConfig = (0, react.useCallback)(async (patch, showSaved = false) => {
				if (status === void 0) return;
				setBusy(true);
				setError(void 0);
				try {
					const res = await sendControl(status.controlKey, {
						action: "update-config",
						patch
					});
					if (res.status !== void 0) {
						setStatus(res.status);
						syncDrafts(res.status);
					}
					if (showSaved) setToast(t("savedToast"));
				} catch (err) {
					setError(err instanceof Error ? err.message : String(err));
				} finally {
					setBusy(false);
				}
			}, [
				status,
				syncDrafts,
				t
			]);
			const handleScanNow = (0, react.useCallback)(async () => {
				if (status === void 0) return;
				setBusy(true);
				setError(void 0);
				try {
					const res = await sendControl(status.controlKey, { action: "scan-now" });
					if (res.status !== void 0) setStatus(res.status);
					if (res.summary !== void 0) setToast(t("scanToast").replace("{resumed}", String(res.summary.resumed)).replace("{skipped}", String(res.summary.skipped + res.summary.circuitBroken)).replace("{failed}", String(res.summary.failed)));
				} catch (err) {
					setError(err instanceof Error ? err.message : String(err));
				} finally {
					setBusy(false);
				}
			}, [status, t]);
			const handleResetBreakers = (0, react.useCallback)(async (sessionId) => {
				if (status === void 0) return;
				setBusy(true);
				setError(void 0);
				try {
					const res = await sendControl(status.controlKey, {
						action: "reset-breakers",
						...sessionId !== void 0 ? { sessionId } : {}
					});
					if (res.status !== void 0) setStatus(res.status);
					setToast(t("resetToast").replace("{count}", String(res.cleared ?? 0)));
				} catch (err) {
					setError(err instanceof Error ? err.message : String(err));
				} finally {
					setBusy(false);
				}
			}, [status, t]);
			const handleSetSessionPaused = (0, react.useCallback)(async (sessionId, paused) => {
				if (status === void 0) return;
				setBusy(true);
				setError(void 0);
				try {
					const res = await sendControl(status.controlKey, {
						action: "set-session-paused",
						sessionId,
						paused
					});
					if (res.status !== void 0) setStatus(res.status);
				} catch (err) {
					setError(err instanceof Error ? err.message : String(err));
				} finally {
					setBusy(false);
				}
			}, [status]);
			const handleClearHistory = (0, react.useCallback)(async () => {
				if (status === void 0) return;
				setBusy(true);
				setError(void 0);
				try {
					const res = await sendControl(status.controlKey, { action: "clear-history" });
					if (res.status !== void 0) setStatus(res.status);
					setToast(t("clearedToast"));
				} catch (err) {
					setError(err instanceof Error ? err.message : String(err));
				} finally {
					setBusy(false);
				}
			}, [status, t]);
			const handleSaveNumbersAndPrompt = (0, react.useCallback)(async () => {
				await patchConfig({
					startupDelaySeconds: Number(delayDraft),
					staggerMs: Number(staggerDraft),
					maxConcurrentResumes: Number(concurrentDraft),
					maxAgeMinutes: Number(maxAgeDraft),
					maxAutoResumesPerSession: Number(maxAttemptsDraft),
					cooldownWindowMinutes: Number(cooldownDraft),
					maxSubagentDepth: Number(depthDraft),
					continuePrompt: promptDraft,
					subagentContinuePrompt: subagentPromptDraft
				}, true);
			}, [
				cooldownDraft,
				depthDraft,
				concurrentDraft,
				delayDraft,
				maxAgeDraft,
				maxAttemptsDraft,
				patchConfig,
				promptDraft,
				subagentPromptDraft,
				staggerDraft
			]);
			if (status === void 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dar-root",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dar-card",
					children: error !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dar-error",
						children: error
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dar-muted",
						children: t("loading")
					})
				})
			});
			const c = status.config;
			const badgeClass = status.scanning ? "dar-pill-info" : c.enabled ? "dar-pill-good" : "dar-pill-muted";
			const badgeText = status.scanning ? t("badgeScanning") : c.enabled ? t("badgeActive") : t("badgePaused");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dar-root",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dar-card",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dar-header",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dar-brand",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(BrandIcon, {}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-title-wrap",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dar-title-row",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dar-title",
													children: t("title")
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: `dar-pill ${badgeClass}`,
													children: badgeText
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
													className: "dar-version",
													children: ["v", status.version]
												})
											]
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-subtitle",
											children: t("subtitle")
										})]
									})]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									role: "switch",
									className: "dar-switch",
									"aria-checked": c.enabled,
									"aria-label": t("fieldEnabled"),
									disabled: busy,
									onClick: () => void patchConfig({ enabled: !c.enabled }),
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dar-switch-thumb" })
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dar-metrics",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-metric",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-metric-val",
											children: status.trackedSessions.length
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-metric-label",
											children: t("metricRunning")
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-metric",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-metric-val",
											children: status.lastBoot?.resumed ?? 0
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-metric-label",
											children: t("metricResumed")
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-metric",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-metric-val",
											children: status.pausedSessions.length
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-metric-label",
											children: t("metricExcluded")
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-metric",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-metric-val",
											children: status.circuitBrokenSessions.length
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-metric-label",
											children: t("metricBroken")
										})]
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dar-actions",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dar-btn dar-btn-primary",
										disabled: busy,
										onClick: () => void handleScanNow(),
										children: t("btnScanNow")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dar-btn",
										disabled: busy || status.circuitBrokenSessions.length === 0,
										onClick: () => void handleResetBreakers(),
										children: t("btnResetBreakers")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dar-btn",
										disabled: busy,
										onClick: () => void load(true),
										children: t("btnRefresh")
									})
								]
							}),
							toast !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dar-toast",
								children: toast
							}),
							error !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dar-error",
								children: error
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dar-card",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dar-section-title",
								children: t("secBehavior")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dar-row",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dar-row-text",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dar-row-label",
										children: t("fieldMode")
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dar-row-hint",
										children: t("hintMode")
									})]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
									className: "dar-select",
									value: c.resumeMode,
									disabled: busy,
									onChange: (e) => void patchConfig({ resumeMode: e.target.value }),
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
											value: "all",
											children: t("modeAll")
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
											value: "turns-only",
											children: t("modeTurnsOnly")
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
											value: "goals-only",
											children: t("modeGoalsOnly")
										})
									]
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
								label: t("fieldGraceful"),
								hint: t("hintGraceful"),
								checked: c.includeGracefulRestart,
								disabled: busy,
								onToggle: (next) => void patchConfig({ includeGracefulRestart: next })
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
								label: t("fieldColdScan"),
								hint: t("hintColdScan"),
								checked: c.includeColdScan,
								disabled: busy,
								onToggle: (next) => void patchConfig({ includeColdScan: next })
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
								label: t("fieldSkipAwaiting"),
								hint: t("hintSkipAwaiting"),
								checked: c.skipAwaitingUserInput,
								disabled: busy,
								onToggle: (next) => void patchConfig({ skipAwaitingUserInput: next })
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwitchRow, {
								label: t("fieldResumeSubagents"),
								hint: t("hintResumeSubagents"),
								checked: c.resumeSubagents,
								disabled: busy,
								onToggle: (next) => void patchConfig({ resumeSubagents: next })
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dar-card",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dar-section-title",
								children: t("secGuards")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dar-grid",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-field",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
											htmlFor: "dar-delay",
											children: t("fieldDelay")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											id: "dar-delay",
											className: "dar-input",
											type: "number",
											min: 0,
											max: 120,
											value: delayDraft,
											onChange: (e) => setDelayDraft(e.target.value)
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-field",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
											htmlFor: "dar-stagger",
											children: t("fieldStagger")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											id: "dar-stagger",
											className: "dar-input",
											type: "number",
											min: 0,
											max: 3e4,
											step: 100,
											value: staggerDraft,
											onChange: (e) => setStaggerDraft(e.target.value)
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-field",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
											htmlFor: "dar-concurrent",
											children: t("fieldConcurrent")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											id: "dar-concurrent",
											className: "dar-input",
											type: "number",
											min: 1,
											max: 10,
											value: concurrentDraft,
											onChange: (e) => setConcurrentDraft(e.target.value)
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-field",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
											htmlFor: "dar-maxage",
											children: t("fieldMaxAge")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											id: "dar-maxage",
											className: "dar-input",
											type: "number",
											min: 1,
											max: 1440,
											value: maxAgeDraft,
											onChange: (e) => setMaxAgeDraft(e.target.value)
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-field",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
											htmlFor: "dar-attempts",
											children: t("fieldMaxAttempts")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											id: "dar-attempts",
											className: "dar-input",
											type: "number",
											min: 1,
											max: 10,
											value: maxAttemptsDraft,
											onChange: (e) => setMaxAttemptsDraft(e.target.value)
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-field",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
											htmlFor: "dar-cooldown",
											children: t("fieldCooldown")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											id: "dar-cooldown",
											className: "dar-input",
											type: "number",
											min: 1,
											max: 120,
											value: cooldownDraft,
											onChange: (e) => setCooldownDraft(e.target.value)
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-field",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
											htmlFor: "dar-depth",
											children: t("fieldMaxSubagentDepth")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											id: "dar-depth",
											className: "dar-input",
											type: "number",
											min: 1,
											max: 10,
											value: depthDraft,
											onChange: (e) => setDepthDraft(e.target.value)
										})]
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dar-section-title",
								children: t("secPrompt")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dar-row-hint",
								children: t("hintPrompt")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
								className: "dar-textarea",
								value: promptDraft,
								onChange: (e) => setPromptDraft(e.target.value)
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dar-section-title",
								children: t("secSubagentPrompt")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dar-row-hint",
								children: t("hintSubagentPrompt")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
								className: "dar-textarea",
								value: subagentPromptDraft,
								onChange: (e) => setSubagentPromptDraft(e.target.value)
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dar-actions",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "dar-btn dar-btn-primary",
									disabled: busy,
									onClick: () => void handleSaveNumbersAndPrompt(),
									children: t("btnSave")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "dar-btn",
									disabled: busy,
									onClick: () => {
										setPromptDraft(DEFAULT_CONTINUE_PROMPT);
										setSubagentPromptDraft(DEFAULT_SUBAGENT_CONTINUE_PROMPT);
										patchConfig({
											continuePrompt: DEFAULT_CONTINUE_PROMPT,
											subagentContinuePrompt: DEFAULT_SUBAGENT_CONTINUE_PROMPT
										}, true);
									},
									children: t("btnResetPrompt")
								})]
							})
						]
					}),
					status.trackedSessions.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dar-card",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dar-section-title",
							children: t("secRunning")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dar-list",
							children: status.trackedSessions.slice(0, 10).map((rec) => {
								const isPaused = status.pausedSessions.includes(rec.sessionId);
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dar-item",
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dar-item-main",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dar-item-title",
												children: rec.title ?? rec.sessionId
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dar-item-sub",
												children: relativeTime(rec.updatedAt, status.now)
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: `dar-pill ${rec.hadArmedGoal ? "dar-pill-good" : "dar-pill-info"}`,
											children: rec.isSubagent ? t("tagSubagent") : rec.hadArmedGoal ? t("tagGoal") : t("tagRunning")
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: "dar-btn dar-btn-sm",
											disabled: busy,
											onClick: () => void handleSetSessionPaused(rec.sessionId, !isPaused),
											children: isPaused ? t("btnAllow") : t("btnExclude")
										})
									]
								}, `run-${rec.sessionId}`);
							})
						})]
					}),
					(status.pausedSessions.length > 0 || status.circuitBrokenSessions.length > 0) && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dar-card",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dar-section-title",
							children: t("secExcluded")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dar-list",
							children: [status.circuitBrokenSessions.map((b) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dar-item",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-item-main",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-item-title",
											children: b.sessionId
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-item-sub",
											children: b.reason ?? `${b.attempts} attempts`
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dar-pill dar-pill-warn",
										children: t("outcomeCircuitBroken")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dar-btn dar-btn-sm",
										disabled: busy,
										onClick: () => void handleResetBreakers(b.sessionId),
										children: t("btnUnblock")
									})
								]
							}, `brk-${b.sessionId}`)), status.pausedSessions.map((sid) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dar-item",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dar-item-main",
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-item-title",
											children: sid
										})
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dar-pill dar-pill-muted",
										children: t("badgePaused")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dar-btn dar-btn-sm",
										disabled: busy,
										onClick: () => void handleSetSessionPaused(sid, false),
										children: t("btnAllow")
									})
								]
							}, `psd-${sid}`))]
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dar-card",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dar-header",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dar-section-title",
								children: t("secHistory")
							}), status.history.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "dar-btn dar-btn-sm",
								disabled: busy,
								onClick: () => void handleClearHistory(),
								children: t("btnClearLog")
							})]
						}), status.history.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dar-muted",
							children: t("emptyHistory")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dar-list",
							children: status.history.slice(0, 15).map((entry) => {
								const badge = outcomeBadge(entry.outcome);
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dar-item",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dar-item-main",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dar-item-title",
											children: entry.title ?? entry.sessionId
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
											className: "dar-item-sub",
											children: [
												relativeTime(entry.at, status.now),
												" · ",
												entry.trigger,
												entry.detail !== void 0 ? ` · ${entry.detail}` : ""
											]
										})]
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: `dar-pill ${badge.cls}`,
										children: t(badge.key)
									})]
								}, entry.id);
							})
						})]
					})
				]
			});
		}
		// src/client/locales.ts
		/**
		* 8-language browser UI copy (en, zh, ja, ko, es, fr, de, ru) for the Web/Desktop Settings card.
		* @module dsh-auto-resume/client/locales
		*/
		const en = {
			title: "DSH Auto Resume",
			subtitle: "Automatically resumes interrupted conversations and re-arms active /goal runs after engine restarts.",
			badgeActive: "Active",
			badgePaused: "Paused",
			badgeScanning: "Scanning…",
			metricRunning: "Running now",
			metricResumed: "Resumed (boot)",
			metricExcluded: "Excluded chats",
			metricBroken: "Circuit-broken",
			btnScanNow: "Scan & Resume Now",
			btnResetBreakers: "Reset Breakers",
			btnClearLog: "Clear Log",
			btnRefresh: "Refresh",
			btnSave: "Save changes",
			btnResetPrompt: "Reset default",
			btnExclude: "Exclude",
			btnAllow: "Allow",
			btnUnblock: "Reset",
			secRunning: "Protected Running Chats",
			secBehavior: "Recovery Behavior",
			secGuards: "Timing & Crash-Loop Guard",
			secPrompt: "Continuation Prompt",
			secExcluded: "Excluded & Circuit-Broken Chats",
			secHistory: "Recent Recovery Log",
			fieldEnabled: "Enable Auto Resume",
			hintEnabled: "Automatically continue interrupted work once the engine comes back online.",
			fieldMode: "Recovery scope",
			hintMode: "Choose whether to resume normal turns, re-arm active /goal sessions, or both.",
			modeAll: "Turns + Active Goals",
			modeTurnsOnly: "Interrupted Turns Only",
			modeGoalsOnly: "Active Goals Only",
			fieldGraceful: "Resume after manual engine restarts",
			hintGraceful: "Also continue chats interrupted by clicking Restart Engine or reloading plugins (aborted/disposed).",
			fieldColdScan: "Cold-scan recent sessions on startup",
			hintColdScan: "Inspect recent session logs on disk at boot in case an abrupt kill bypassed the live tracker.",
			fieldSkipAwaiting: "Skip turns waiting on approval or questions",
			hintSkipAwaiting: "Avoid auto-continuing chats that paused waiting for your confirmation or answer.",
			fieldResumeSubagents: "Resume subagents & teammates",
			hintResumeSubagents: "Also auto-continue interrupted continuable subagents and Agent Team teammates before resuming their parent lead.",
			fieldMaxSubagentDepth: "Max subagent depth",
			secSubagentPrompt: "Subagent Continuation Prompt",
			hintSubagentPrompt: "Sent when resuming an interrupted continuable subagent or teammate.",
			tagSubagent: "Subagent",
			fieldDelay: "Startup delay (sec)",
			fieldStagger: "Stagger interval (ms)",
			fieldConcurrent: "Max concurrent resumes",
			fieldMaxAge: "Max session age (min)",
			fieldMaxAttempts: "Max auto-resumes / session",
			fieldCooldown: "Breaker window (min)",
			hintPrompt: "Sent when resuming a normal interrupted turn. Active /goal sessions re-arm natively without using this prompt.",
			emptyRunning: "No conversations are currently running.",
			emptyHistory: "No recovery events yet. When an engine restart interrupts active work, it will appear here.",
			emptyExcluded: "No excluded or circuit-broken chats.",
			loading: "Loading Auto Resume status…",
			errorLoad: "Could not reach the DSH Auto Resume host service.",
			savedToast: "Settings saved.",
			clearedToast: "Recovery log cleared.",
			scanToast: "Scan complete: {resumed} resumed, {skipped} skipped, {failed} failed.",
			resetToast: "Cleared {count} circuit breaker(s).",
			tagGoal: "Goal",
			tagRunning: "Running",
			outcomeResumedTurn: "Resumed turn",
			outcomeRearmedGoal: "Re-armed goal",
			outcomeWokeInbox: "Woke queued input",
			outcomeSkippedArchived: "Skipped (archived)",
			outcomeSkippedPaused: "Skipped (excluded)",
			outcomeSkippedAwaiting: "Skipped (awaiting user)",
			outcomeSkippedStale: "Skipped (stale)",
			outcomeSkippedMode: "Skipped (mode)",
			outcomeSkippedBusy: "Skipped (running)",
			outcomeSkippedNoWork: "No work needed",
			outcomeCircuitBroken: "Circuit-broken",
			outcomeFailed: "Failed"
		};
		const zh = {
			title: "DSH 自动续跑",
			subtitle: "引擎重启或崩溃恢复后，自动接续被打断的对话并重新激活运行中的 /goal 长期目标。",
			badgeActive: "运行中",
			badgePaused: "已暂停",
			badgeScanning: "扫描中…",
			metricRunning: "追踪运行中",
			metricResumed: "本次已恢复",
			metricExcluded: "已排除对话",
			metricBroken: "防循环熔断",
			btnScanNow: "立即扫描并恢复",
			btnResetBreakers: "重置熔断",
			btnClearLog: "清空记录",
			btnRefresh: "刷新",
			btnSave: "保存更改",
			btnResetPrompt: "恢复默认",
			btnExclude: "排除",
			btnAllow: "允许续跑",
			btnUnblock: "解除熔断",
			secRunning: "正在受保护的运行中对话",
			secBehavior: "恢复策略",
			secGuards: "时机与防崩溃循环保护",
			secPrompt: "续跑提示词",
			secExcluded: "已排除 / 已熔断对话",
			secHistory: "最近恢复记录",
			fieldEnabled: "开启自动续跑",
			hintEnabled: "引擎重启就绪后，自动恢复被打断的对话与活跃目标。",
			fieldMode: "恢复范围",
			hintMode: "选择恢复普通被打断对话、重新激活 /goal 目标，或两者同时恢复。",
			modeAll: "中断对话 + 活跃目标",
			modeTurnsOnly: "仅恢复中断对话",
			modeGoalsOnly: "仅重新激活长期目标",
			fieldGraceful: "手动重启引擎也自动续跑",
			hintGraceful: "包括点击“重启引擎”或重载插件造成的中断（aborted/disposed），不仅限于崩溃/OOM。",
			fieldColdScan: "启动时扫描磁盘最近会话",
			hintColdScan: "即使进程被强杀来不及写状态，启动时仍从磁盘日志识别最近被打断的会话。",
			fieldSkipAwaiting: "跳过等待审批或提问的对话",
			hintSkipAwaiting: "重启前若正等待你确认命令审批或回答问题，则保持暂停不盲目续跑。",
			fieldResumeSubagents: "自动续跑子代理与团队成员",
			hintResumeSubagents: "重启后自动恢复被打断的可续跑子代理与 Agent Team 队友，并在父会话提示已恢复的子任务。",
			fieldMaxSubagentDepth: "子代理最大深度",
			secSubagentPrompt: "子代理续跑提示词",
			hintSubagentPrompt: "恢复被打断的可续跑子代理或团队成员时发送的提示词。",
			tagSubagent: "子代理",
			fieldDelay: "启动等待（秒）",
			fieldStagger: "多会话间隔（毫秒）",
			fieldConcurrent: "最大并发恢复数",
			fieldMaxAge: "会话最大时效（分钟）",
			fieldMaxAttempts: "单会话连续恢复上限",
			fieldCooldown: "熔断统计窗口（分钟）",
			hintPrompt: "仅用于恢复普通被打断的对话；/goal 长期目标会通过原生目标引擎直接续跑。",
			emptyRunning: "当前没有正在运行的对话。",
			emptyHistory: "暂无恢复记录。当引擎重启打断正在进行的任务时，恢复详情会显示在这里。",
			emptyExcluded: "当前没有被排除或熔断的对话。",
			loading: "正在加载自动续跑状态…",
			errorLoad: "无法连接到 DSH Auto Resume 宿主机服务。",
			savedToast: "设置已保存。",
			clearedToast: "已清空恢复记录。",
			scanToast: "扫描完成：恢复 {resumed} 个，跳过 {skipped} 个，失败 {failed} 个。",
			resetToast: "已重置 {count} 个熔断会话。",
			tagGoal: "目标",
			tagRunning: "运行中",
			outcomeResumedTurn: "已续跑对话",
			outcomeRearmedGoal: "已激活目标",
			outcomeWokeInbox: "已唤醒待发消息",
			outcomeSkippedArchived: "已跳过（归档）",
			outcomeSkippedPaused: "已跳过（排除）",
			outcomeSkippedAwaiting: "已跳过（待确认）",
			outcomeSkippedStale: "已跳过（超时）",
			outcomeSkippedMode: "已跳过（模式）",
			outcomeSkippedBusy: "已跳过（运行中）",
			outcomeSkippedNoWork: "无需恢复",
			outcomeCircuitBroken: "防循环熔断",
			outcomeFailed: "恢复失败"
		};
		const ja = {
			...en,
			title: "DSH 自動再開",
			subtitle: "エンジン再起動後、中断された会話とアクティブな /goal 目標を自動的に再開します。",
			badgeActive: "有効",
			badgePaused: "一時停止",
			badgeScanning: "スキャン中…",
			metricRunning: "実行中",
			metricResumed: "再開済",
			metricExcluded: "対象外",
			metricBroken: "保護停止",
			btnScanNow: "今すぐスキャンして再開",
			btnResetBreakers: "保護をリセット",
			btnClearLog: "履歴をクリア",
			btnRefresh: "更新",
			btnSave: "保存",
			btnResetPrompt: "既定に戻す",
			btnExclude: "除外",
			btnAllow: "許可",
			btnUnblock: "解除",
			secRunning: "保護中の実行チャット",
			secBehavior: "再開ポリシー",
			secGuards: "タイミングとループ防止",
			secPrompt: "続行プロンプト",
			secExcluded: "除外・保護停止中のチャット",
			secHistory: "最近の再開履歴",
			fieldEnabled: "自動再開を有効にする",
			hintEnabled: "エンジン復帰後、中断された作業を自動的に再開します。",
			fieldMode: "再開対象",
			modeAll: "会話 + 目標",
			modeTurnsOnly: "中断された会話のみ",
			modeGoalsOnly: "アクティブな目標のみ",
			fieldGraceful: "手動再起動後も再開する",
			fieldColdScan: "起動時にディスク上の最近の会話をスキャン",
			fieldSkipAwaiting: "承認・質問待ちの会話をスキップ",
			savedToast: "設定を保存しました。",
			clearedToast: "履歴をクリアしました。",
			outcomeResumedTurn: "会話を再開",
			outcomeRearmedGoal: "目標を再有効化",
			outcomeWokeInbox: "待機入力を実行",
			outcomeCircuitBroken: "ループ防止停止",
			outcomeFailed: "失敗"
		};
		const ko = {
			...en,
			title: "DSH 자동 재개",
			subtitle: "엔진 재시작 후 중단된 대화와 활성 /goal 작업을 자동으로 이어갑니다.",
			badgeActive: "활성",
			badgePaused: "일시중지",
			badgeScanning: "스캔 중…",
			metricRunning: "실행 중",
			metricResumed: "재개됨",
			metricExcluded: "제외됨",
			metricBroken: "차단됨",
			btnScanNow: "지금 스캔 및 재개",
			btnResetBreakers: "차단 해제",
			btnClearLog: "기록 지우기",
			btnRefresh: "새로고침",
			btnSave: "저장",
			btnResetPrompt: "기본값 복원",
			btnExclude: "제외",
			btnAllow: "허용",
			btnUnblock: "초기화",
			secRunning: "보호 중인 실행 대화",
			secBehavior: "복구 동작",
			secGuards: "타이밍 및 무한 재시작 방지",
			secPrompt: "재개 프롬프트",
			secExcluded: "제외 및 차단된 대화",
			secHistory: "최근 복구 기록",
			fieldEnabled: "자동 재개 사용",
			modeAll: "대화 + 활성 목표",
			modeTurnsOnly: "중단된 대화만",
			modeGoalsOnly: "활성 목표만",
			fieldGraceful: "수동 재시작 후에도 재개",
			fieldColdScan: "시작 시 최근 세션 스캔",
			fieldSkipAwaiting: "승인/질문 대기 중인 대화 건너뛰기",
			savedToast: "설정이 저장되었습니다.",
			clearedToast: "복구 기록을 지웠습니다.",
			outcomeResumedTurn: "대화 재개됨",
			outcomeRearmedGoal: "목표 재활성화됨",
			outcomeWokeInbox: "대기 입력 실행됨",
			outcomeCircuitBroken: "반복 방지 차단",
			outcomeFailed: "실패"
		};
		const es = {
			...en,
			subtitle: "Reanuda automáticamente conversaciones interrumpidas y metas /goal activas tras reiniciar el motor.",
			badgeActive: "Activo",
			badgePaused: "Pausado",
			badgeScanning: "Escaneando…",
			metricRunning: "Activos",
			metricResumed: "Reanudados",
			metricExcluded: "Excluidos",
			metricBroken: "Bloqueados",
			btnScanNow: "Escanear y reanudar",
			btnResetBreakers: "Reiniciar guardas",
			btnClearLog: "Borrar registro",
			btnRefresh: "Actualizar",
			btnSave: "Guardar cambios",
			btnResetPrompt: "Restablecer",
			btnExclude: "Excluir",
			btnAllow: "Permitir",
			btnUnblock: "Reiniciar",
			secRunning: "Chats activos protegidos",
			secBehavior: "Comportamiento de recuperación",
			secGuards: "Tiempos y protección anti-bucle",
			secPrompt: "Mensaje de continuación",
			secExcluded: "Chats excluidos o bloqueados",
			secHistory: "Registro reciente",
			fieldEnabled: "Activar Auto Resume",
			modeAll: "Turnos + Metas activas",
			modeTurnsOnly: "Solo turnos interrumpidos",
			modeGoalsOnly: "Solo metas activas",
			savedToast: "Configuración guardada.",
			clearedToast: "Registro borrado."
		};
		const fr = {
			...en,
			subtitle: "Reprend automatiquement les conversations interrompues et les objectifs /goal actifs après un redémarrage.",
			badgeActive: "Actif",
			badgePaused: "En pause",
			badgeScanning: "Analyse…",
			metricRunning: "En cours",
			metricResumed: "Repris",
			metricExcluded: "Exclus",
			metricBroken: "Bloqués",
			btnScanNow: "Scanner et reprendre",
			btnResetBreakers: "Réinitialiser",
			btnClearLog: "Effacer le journal",
			btnRefresh: "Actualiser",
			btnSave: "Enregistrer",
			btnResetPrompt: "Par défaut",
			btnExclude: "Exclure",
			btnAllow: "Autoriser",
			btnUnblock: "Débloquer",
			secRunning: "Chats actifs protégés",
			secBehavior: "Comportement de reprise",
			secGuards: "Délais et protection anti-boucle",
			secPrompt: "Message de reprise",
			secExcluded: "Chats exclus ou bloqués",
			secHistory: "Journal des reprises",
			fieldEnabled: "Activer Auto Resume",
			modeAll: "Tours + Objectifs actifs",
			modeTurnsOnly: "Tours interrompus uniquement",
			modeGoalsOnly: "Objectifs actifs uniquement",
			savedToast: "Paramètres enregistrés.",
			clearedToast: "Journal effacé."
		};
		const de = {
			...en,
			subtitle: "Setzt unterbrochene Chats und aktive /goal-Ziele nach Engine-Neustarts automatisch fort.",
			badgeActive: "Aktiv",
			badgePaused: "Pausiert",
			badgeScanning: "Prüfe…",
			metricRunning: "Laufend",
			metricResumed: "Fortgesetzt",
			metricExcluded: "Ausgeschlossen",
			metricBroken: "Gesperrt",
			btnScanNow: "Jetzt prüfen & fortsetzen",
			btnResetBreakers: "Sperren löschen",
			btnClearLog: "Verlauf leeren",
			btnRefresh: "Aktualisieren",
			btnSave: "Speichern",
			btnResetPrompt: "Standard",
			btnExclude: "Ausschließen",
			btnAllow: "Erlauben",
			btnUnblock: "Entsperren",
			secRunning: "Geschützte laufende Chats",
			secBehavior: "Wiederaufnahme-Verhalten",
			secGuards: "Timing & Schleifenschutz",
			secPrompt: "Fortsetzungs-Prompt",
			secExcluded: "Ausgeschlossene & gesperrte Chats",
			secHistory: "Letzte Wiederherstellungen",
			fieldEnabled: "Auto Resume aktivieren",
			modeAll: "Chats + Aktive Ziele",
			modeTurnsOnly: "Nur unterbrochene Chats",
			modeGoalsOnly: "Nur aktive Ziele",
			savedToast: "Einstellungen gespeichert.",
			clearedToast: "Verlauf gelöscht."
		};
		const ru = {
			...en,
			subtitle: "Автоматически продолжает прерванные чаты и активные цели /goal после перезапуска движка.",
			badgeActive: "Активно",
			badgePaused: "На паузе",
			badgeScanning: "Проверка…",
			metricRunning: "В работе",
			metricResumed: "Продолжено",
			metricExcluded: "Исключено",
			metricBroken: "Блокировано",
			btnScanNow: "Проверить и продолжить",
			btnResetBreakers: "Сбросить защиту",
			btnClearLog: "Очистить журнал",
			btnRefresh: "Обновить",
			btnSave: "Сохранить",
			btnResetPrompt: "По умолчанию",
			btnExclude: "Исключить",
			btnAllow: "Разрешить",
			btnUnblock: "Сбросить",
			secRunning: "Защищённые активные чаты",
			secBehavior: "Поведение восстановления",
			secGuards: "Тайминги и защита от цикла",
			secPrompt: "Промпт продолжения",
			secExcluded: "Исключённые и заблокированные чаты",
			secHistory: "Журнал восстановлений",
			fieldEnabled: "Включить Auto Resume",
			modeAll: "Чаты + Активные цели",
			modeTurnsOnly: "Только прерванные чаты",
			modeGoalsOnly: "Только активные цели",
			savedToast: "Настройки сохранены.",
			clearedToast: "Журнал очищен."
		};
		// src/client/index.tsx
		const name = CLIENT_PLUGIN_NAME;
		const BUNDLE_NAME = PLUGIN_PACKAGE_NAME;
		const inject = ["slots", "locale"];
		const FAILED_PREFIX = `[${PLUGIN_PACKAGE_NAME}] client contribution failed (host runtime unaffected):`;
		const NOOP_DISPOSER = () => {};
		function guard(label, fn) {
			try {
				return fn();
			} catch (error) {
				console.error(`${FAILED_PREFIX} ${label}`, error);
				return;
			}
		}
		function apply(ctx) {
			guard("stylesheet", () => {
				installStyles();
			});
			guard("locale copy", () => {
				ctx.effect(() => ctx.locale.register(LOCALE_NAMESPACE, {
					en,
					zh,
					ja,
					ko,
					es,
					fr,
					de,
					ru
				}), `${PLUGIN_PACKAGE_NAME}: copy`);
			});
			guard("plugins.bundle.config page", () => {
				ctx.slots.inject("plugins.bundle.config", () => guard("plugins.bundle.config page", () => ctx.slots.register({
					name: "plugins.bundle.config",
					key: BUNDLE_NAME,
					locale: "autoResume"
				}, AutoResumeConfigPage)) ?? NOOP_DISPOSER);
			});
		}
		exports.BUNDLE_NAME = BUNDLE_NAME;
		exports.apply = apply;
		exports.inject = inject;
		exports.name = name;
		return module.exports;
	}
});
