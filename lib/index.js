import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import z from "@deepseek-ai/schemastery";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
// src/brand.ts
/** Stable identity and wire constants for DSH Auto Resume. */
const PLUGIN_PACKAGE_NAME = "dsh-auto-resume";
const PLUGIN_DISPLAY_NAME = "DSH Auto Resume";
const CORDIS_PLUGIN_NAME = "auto-resume";
const LOG_PREFIX = "[dsh-auto-resume]";
const DSHGO_PANEL_ID = "auto-resume-console";
const STATUS_ROUTE_PATH = "/plugins/dsh-auto-resume/status";
const CONTROL_ROUTE_PATH = "/plugins/dsh-auto-resume/control";
const CONTROL_KEY_HEADER = "x-dsh-auto-resume-key";
const AUTO_RESUME_RPC_PREFIX = "dsh-auto-resume:";
const DEFAULT_CONTINUE_PROMPT = "The engine restarted while this turn was in progress. Check the current workspace, files, and prior tool outputs before repeating any side-effecting step, then continue and finish the task.";
const DEFAULT_SUBAGENT_CONTINUE_PROMPT = "The engine restarted while this subagent/teammate task was in progress. Check the current workspace, files, and prior tool outputs before repeating any side-effecting step, finish your assigned task, and report back to your parent/lead agent.";
function formatParentResumedChildrenNote(children) {
	if (children.length === 0) return "";
	return [
		"",
		"[DSH Auto Resume] The following interrupted child subagent/teammate sessions were also auto-resumed and are already running:",
		...children.map((child) => child.title !== void 0 && child.title.length > 0 ? `- ${child.sessionId} (${child.title})` : `- ${child.sessionId}`),
		"Wait for or coordinate with them instead of spawning duplicate workers."
	].join("\n");
}
const SUPPORTED_LOCALE_SET = /* @__PURE__ */ new Set([
	"en",
	"zh",
	"ja",
	"ko",
	"es",
	"fr",
	"de",
	"ru"
]);
function isHostLocale(value) {
	return typeof value === "string" && SUPPORTED_LOCALE_SET.has(value);
}
/** O(1) BCP-47 / POSIX primary-subtag probe (handles en-US, zh_CN.UTF-8, ja-JP, etc.). */
function probeLocaleTag(raw) {
	if (typeof raw !== "string") return void 0;
	let start = 0;
	let end = raw.length;
	while (start < end && raw.charCodeAt(start) <= 32) start++;
	while (end > start && raw.charCodeAt(end - 1) <= 32) end--;
	const len = end - start;
	if (len < 2) return void 0;
	if (len > 2) {
		const sep = raw.charCodeAt(start + 2);
		if (sep !== 45 && sep !== 95 && sep !== 46 && sep !== 64) return void 0;
	}
	const tag = raw.slice(start, start + 2).toLowerCase();
	return SUPPORTED_LOCALE_SET.has(tag) ? tag : void 0;
}
function resolveHostLocale(input) {
	return probeLocaleTag(input) ?? probeLocaleTag(process.env["LC_ALL"]) ?? probeLocaleTag(process.env["LC_MESSAGES"]) ?? probeLocaleTag(process.env["LANG"]) ?? "en";
}
function pickLocale(pref, runtimeLocale) {
	if (isHostLocale(pref)) return pref;
	return resolveHostLocale(runtimeLocale);
}
const EN = {
	title: "DSH Auto Resume",
	statusOn: "Active",
	statusOff: "Paused",
	modeAll: "Turns + Goals",
	modeTurnsOnly: "Turns only",
	modeGoalsOnly: "Goals only",
	cmdHelpTitle: "DSH Auto Resume — Commands",
	cmdEnabled: "Auto Resume is now ON. Interrupted conversations will resume automatically after engine restarts.",
	cmdDisabled: "Auto Resume is now OFF. Existing conversations will wait for manual continuation.",
	cmdSessionPaused: "Auto Resume paused for this conversation ({sessionId}).",
	cmdSessionAllowed: "Auto Resume re-enabled for this conversation ({sessionId}).",
	cmdNoSession: "Run this command inside a conversation to pause or allow that chat.",
	cmdBreakersReset: "Cleared {count} circuit-broken session(s).",
	cmdHistoryCleared: "Cleared recovery history.",
	cmdScanDone: "Scan finished in {ms}ms: {resumed} resumed, {skipped} skipped, {failed} failed (scanned {scanned}).",
	cmdScanEmpty: "No interrupted conversations or disarmed active goals found.",
	cmdNoHistory: "No auto-resume activity recorded yet.",
	cmdResumeMissing: "Provide a session ID: /auto-resume resume <sessionId>",
	cmdResumeOutcome: "Session {sessionId}: {outcome}.",
	cmdUnknown: "Unknown subcommand \"{sub}\". Run /auto-resume help for usage.",
	panelSubtitleOn: "Automatically continues interrupted work after restarts",
	panelSubtitleOff: "Paused — chats wait for manual Continue after restarts",
	metricStatus: "Status",
	metricTracked: "Running",
	metricResumed: "Resumed",
	metricBreakers: "Blocked",
	toggleEnabled: "Auto Resume after restarts",
	toggleGraceful: "Resume on manual engine restart",
	toggleSkipAwaiting: "Skip turns waiting for approval",
	toggleThisChat: "Allow Auto Resume in this chat",
	sectionTracked: "Protected running chats",
	sectionHistory: "Recent recoveries",
	actionScanNow: "Scan & Resume",
	actionResetBreakers: "Reset Guards",
	actionClearHistory: "Clear Log",
	chatIncluded: "Protected — will auto-resume if interrupted",
	chatExcluded: "Excluded — will stay paused after a restart",
	chatCircuitBroken: "Circuit-broken — too many consecutive restarts",
	toastEnabled: "Auto Resume turned ON",
	toastDisabled: "Auto Resume paused",
	toastScanned: "Resumed {resumed}, skipped {skipped}",
	toastBreakersReset: "Cleared {count} guard(s)",
	toastHistoryCleared: "Recovery log cleared",
	toastChatPaused: "Excluded this chat from Auto Resume",
	toastChatAllowed: "Re-included this chat in Auto Resume",
	outcomeResumedTurn: "Resumed turn",
	outcomeRearmedGoal: "Re-armed goal",
	outcomeWokeInbox: "Woke queued input",
	outcomeSkippedArchived: "Skipped (archived)",
	outcomeSkippedPaused: "Skipped (excluded)",
	outcomeSkippedAwaiting: "Skipped (waiting for user)",
	outcomeSkippedStale: "Skipped (too old)",
	outcomeSkippedMode: "Skipped (mode filter)",
	outcomeSkippedBusy: "Skipped (already running)",
	outcomeSkippedNoWork: "Skipped (not interrupted)",
	outcomeCircuitBroken: "Stopped (crash-loop guard)",
	outcomeFailed: "Failed",
	tabOverview: "Overview",
	tabActivity: "Activity",
	tabCustomize: "Customize",
	modeShortAll: "All",
	modeShortTurns: "Turns",
	modeShortGoals: "Goals",
	labelResumeScope: "Resume scope",
	labelLayout: "Panel layout",
	layoutTabs: "Tabs",
	layoutCompact: "Compact",
	labelAccent: "Accent color",
	labelDisplaySection: "Display & style",
	labelBehaviorSection: "Recovery rules",
	labelTimingSection: "Timing & guard limits",
	toggleColdScan: "Cold startup disk scan",
	toggleResumeSubagents: "Resume subagents & teammates",
	labelMaxSubagentDepth: "Max subagent depth",
	labelStartupDelay: "Startup delay (s)",
	labelMaxConcurrent: "Max parallel resumes",
	labelMaxGuard: "Crash-loop guard (max)",
	kvPolicyLabel: "Policy",
	kvGuardLabel: "Guard",
	kvLastBootLabel: "Last boot",
	openWebTitle: "Open full Web console",
	openWebSub: "Desktop-style config & recovery tools",
	toastLayoutUpdated: "Layout updated",
	toastAccentUpdated: "Accent color updated",
	toastOpenWeb: "Opening DSH Web",
	toastSaved: "Setting updated"
};
const CATALOG = {
	en: EN,
	zh: {
		title: "DSH 自动续跑",
		statusOn: "已开启",
		statusOff: "已暂停",
		modeAll: "对话 + 目标",
		modeTurnsOnly: "仅中断对话",
		modeGoalsOnly: "仅长期目标",
		cmdHelpTitle: "DSH 自动续跑 — 命令说明",
		cmdEnabled: "已开启自动续跑。引擎重启后，被打断的对话与活跃目标将自动继续执行。",
		cmdDisabled: "已暂停自动续跑。引擎重启后，对话将等待你手动点“继续”。",
		cmdSessionPaused: "已将当前对话（{sessionId}）排除在自动续跑之外。",
		cmdSessionAllowed: "已恢复当前对话（{sessionId}）的自动续跑。",
		cmdNoSession: "请在具体对话内运行此命令，以控制该对话的自动续跑状态。",
		cmdBreakersReset: "已重置 {count} 个触发防循环保护的会话。",
		cmdHistoryCleared: "已清空自动续跑历史记录。",
		cmdScanDone: "扫描完成（{ms}ms）：恢复 {resumed} 个，跳过 {skipped} 个，失败 {failed} 个（共检查 {scanned} 个）。",
		cmdScanEmpty: "未发现被打断的对话或待恢复的活跃目标。",
		cmdNoHistory: "暂无自动续跑记录。",
		cmdResumeMissing: "请提供会话 ID：/auto-resume resume <sessionId>",
		cmdResumeOutcome: "会话 {sessionId}：{outcome}。",
		cmdUnknown: "未知子命令“{sub}”。运行 /auto-resume help 查看用法。",
		panelSubtitleOn: "引擎重启后自动接续被打断的任务与活跃目标",
		panelSubtitleOff: "已暂停 — 引擎重启后需手动点击继续",
		metricStatus: "状态",
		metricTracked: "运行中",
		metricResumed: "已恢复",
		metricBreakers: "已熔断",
		toggleEnabled: "重启后自动续跑",
		toggleGraceful: "手动重启引擎也自动续跑",
		toggleSkipAwaiting: "跳过等待审批/提问的对话",
		toggleThisChat: "当前对话允许自动续跑",
		sectionTracked: "正在受保护的对话",
		sectionHistory: "最近恢复记录",
		actionScanNow: "立即扫描恢复",
		actionResetBreakers: "重置熔断",
		actionClearHistory: "清空记录",
		chatIncluded: "已受保护 — 引擎重启打断后会自动续跑",
		chatExcluded: "已排除 — 引擎重启后将保持暂停",
		chatCircuitBroken: "已熔断 — 连续多次重启，已停止自动续跑",
		toastEnabled: "已开启自动续跑",
		toastDisabled: "已暂停自动续跑",
		toastScanned: "已恢复 {resumed} 个，跳过 {skipped} 个",
		toastBreakersReset: "已重置 {count} 个熔断会话",
		toastHistoryCleared: "已清空恢复记录",
		toastChatPaused: "已排除当前对话",
		toastChatAllowed: "已恢复当前对话的自动续跑",
		outcomeResumedTurn: "已续跑对话",
		outcomeRearmedGoal: "已恢复目标",
		outcomeWokeInbox: "已唤醒待发消息",
		outcomeSkippedArchived: "已跳过（已归档）",
		outcomeSkippedPaused: "已跳过（已排除）",
		outcomeSkippedAwaiting: "已跳过（等待人工确认）",
		outcomeSkippedStale: "已跳过（超过时效）",
		outcomeSkippedMode: "已跳过（模式过滤）",
		outcomeSkippedBusy: "已跳过（已在运行）",
		outcomeSkippedNoWork: "已跳过（未被打断）",
		outcomeCircuitBroken: "已熔断（防重启循环）",
		outcomeFailed: "恢复失败",
		tabOverview: "概览",
		tabActivity: "记录",
		tabCustomize: "自定义",
		modeShortAll: "全部",
		modeShortTurns: "仅对话",
		modeShortGoals: "仅目标",
		labelResumeScope: "续跑范围",
		labelLayout: "面板布局",
		layoutTabs: "分标签",
		layoutCompact: "精简单页",
		labelAccent: "主题强调色",
		labelDisplaySection: "显示与外观",
		labelBehaviorSection: "恢复规则",
		labelTimingSection: "延迟与熔断参数",
		toggleColdScan: "启动时冷扫描磁盘会话",
		toggleResumeSubagents: "自动续跑子代理与团队成员",
		labelMaxSubagentDepth: "子代理最大嵌套深度",
		labelStartupDelay: "启动等待（秒）",
		labelMaxConcurrent: "最大并发恢复数",
		labelMaxGuard: "防循环上限（次）",
		kvPolicyLabel: "策略",
		kvGuardLabel: "熔断保护",
		kvLastBootLabel: "上次启动",
		openWebTitle: "打开完整网页控制台",
		openWebSub: "使用完整桌面级界面管理设置",
		toastLayoutUpdated: "已切换面板布局",
		toastAccentUpdated: "已更新主题色",
		toastOpenWeb: "正在打开 DSH 网页版",
		toastSaved: "设置已更新"
	},
	ja: {
		title: "DSH 自動再開",
		statusOn: "有効",
		statusOff: "一時停止",
		modeAll: "会話 + 目標",
		modeTurnsOnly: "会話のみ",
		modeGoalsOnly: "目標のみ",
		cmdHelpTitle: "DSH 自動再開 — コマンド",
		cmdEnabled: "自動再開をオンにしました。エンジン再起動後、中断された会話が自動で続行されます。",
		cmdDisabled: "自動再開をオフにしました。再起動後は手動で続行する必要があります。",
		cmdSessionPaused: "この会話（{sessionId}）を自動再開の対象外にしました。",
		cmdSessionAllowed: "この会話（{sessionId}）の自動再開を再度有効にしました。",
		cmdNoSession: "会話内で実行して対象チャットを指定してください。",
		cmdBreakersReset: "{count} 件のサーキットブレーカーをリセットしました。",
		cmdHistoryCleared: "再開履歴をクリアしました。",
		cmdScanDone: "スキャン完了（{ms}ms）：再開 {resumed} 件、スキップ {skipped} 件、失敗 {failed} 件（確認 {scanned} 件）。",
		cmdScanEmpty: "中断された会話や再開待ちの目標は見つかりませんでした。",
		cmdNoHistory: "自動再開の履歴はまだありません。",
		cmdResumeMissing: "セッション ID を指定してください: /auto-resume resume <sessionId>",
		cmdResumeOutcome: "セッション {sessionId}: {outcome}。",
		cmdUnknown: "不明なサブコマンド「{sub}」。/auto-resume help を確認してください。",
		panelSubtitleOn: "再起動後に中断された作業と目標を自動再開します",
		panelSubtitleOff: "一時停止中 — 再起動後は手動で続行が必要です",
		metricStatus: "状態",
		metricTracked: "実行中",
		metricResumed: "再開済",
		metricBreakers: "停止中",
		toggleEnabled: "再起動後に自動再開",
		toggleGraceful: "手動再起動でも自動再開",
		toggleSkipAwaiting: "承認・質問待ちの会話をスキップ",
		toggleThisChat: "この会話で自動再開を許可",
		sectionTracked: "保護中の実行チャット",
		sectionHistory: "最近の再開履歴",
		actionScanNow: "今すぐ再開",
		actionResetBreakers: "保護リセット",
		actionClearHistory: "履歴クリア",
		chatIncluded: "保護中 — 中断時に自動で再開されます",
		chatExcluded: "対象外 — 再起動後は停止したままになります",
		chatCircuitBroken: "連続再起動のため自動再開を停止中",
		toastEnabled: "自動再開をオンにしました",
		toastDisabled: "自動再開を一時停止しました",
		toastScanned: "再開 {resumed} 件、スキップ {skipped} 件",
		toastBreakersReset: "{count} 件リセットしました",
		toastHistoryCleared: "履歴をクリアしました",
		toastChatPaused: "この会話を対象外にしました",
		toastChatAllowed: "この会話を対象に戻しました",
		outcomeResumedTurn: "会話を再開",
		outcomeRearmedGoal: "目標を再有効化",
		outcomeWokeInbox: "待機メッセージを実行",
		outcomeSkippedArchived: "スキップ（アーカイブ済）",
		outcomeSkippedPaused: "スキップ（対象外）",
		outcomeSkippedAwaiting: "スキップ（ユーザー確認待ち）",
		outcomeSkippedStale: "スキップ（期限切れ）",
		outcomeSkippedMode: "スキップ（モード設定）",
		outcomeSkippedBusy: "スキップ（実行中）",
		outcomeSkippedNoWork: "スキップ（中断なし）",
		outcomeCircuitBroken: "停止（ループ防止）",
		outcomeFailed: "失敗",
		tabOverview: "概要",
		tabActivity: "履歴",
		tabCustomize: "カスタム",
		modeShortAll: "すべて",
		modeShortTurns: "会話",
		modeShortGoals: "目標",
		labelResumeScope: "再開範囲",
		labelLayout: "レイアウト",
		layoutTabs: "タブ",
		layoutCompact: "コンパクト",
		labelAccent: "アクセント色",
		labelDisplaySection: "表示とスタイル",
		labelBehaviorSection: "再開ルール",
		labelTimingSection: "待機時間・保護上限",
		toggleColdScan: "起動時にディスクをスキャン",
		toggleResumeSubagents: "サブエージェントも自動再開",
		labelMaxSubagentDepth: "サブエージェント最大深度",
		labelStartupDelay: "起動待機（秒）",
		labelMaxConcurrent: "同時再開の上限",
		labelMaxGuard: "ループ保護上限",
		kvPolicyLabel: "ポリシー",
		kvGuardLabel: "保護",
		kvLastBootLabel: "前回起動",
		openWebTitle: "Web コンソールを開く",
		openWebSub: "フル機能の Web 設定画面へ",
		toastLayoutUpdated: "レイアウトを変更しました",
		toastAccentUpdated: "アクセント色を変更しました",
		toastOpenWeb: "DSH Web を開いています",
		toastSaved: "設定を更新しました"
	},
	ko: {
		title: "DSH 자동 재개",
		statusOn: "활성",
		statusOff: "일시중지",
		modeAll: "대화 + 목표",
		modeTurnsOnly: "대화만",
		modeGoalsOnly: "목표만",
		cmdHelpTitle: "DSH 자동 재개 — 명령어",
		cmdEnabled: "자동 재개가 켜졌습니다. 엔진 재시작 후 중단된 대화가 자동으로 이어집니다.",
		cmdDisabled: "자동 재개가 꺼졌습니다. 재시작 후 수동으로 계속해야 합니다.",
		cmdSessionPaused: "이 대화({sessionId})를 자동 재개에서 제외했습니다.",
		cmdSessionAllowed: "이 대화({sessionId})의 자동 재개를 다시 허용했습니다.",
		cmdNoSession: "특정 대화 안에서 실행해 주세요.",
		cmdBreakersReset: "{count}개의 회로 차단기를 초기화했습니다.",
		cmdHistoryCleared: "복구 기록을 지웠습니다.",
		cmdScanDone: "스캔 완료({ms}ms): 재개 {resumed}건, 건너뜀 {skipped}건, 실패 {failed}건 (검사 {scanned}건).",
		cmdScanEmpty: "중단된 대화나 비활성화된 목표가 없습니다.",
		cmdNoHistory: "자동 재개 기록이 아직 없습니다.",
		cmdResumeMissing: "세션 ID를 입력해 주세요: /auto-resume resume <sessionId>",
		cmdResumeOutcome: "세션 {sessionId}: {outcome}.",
		cmdUnknown: "알 수 없는 하위 명령어 \"{sub}\". /auto-resume help 를 확인하세요.",
		panelSubtitleOn: "재시작 후 중단된 작업과 목표를 자동으로 이어갑니다",
		panelSubtitleOff: "일시중지됨 — 재시작 후 수동으로 계속해야 합니다",
		metricStatus: "상태",
		metricTracked: "실행 중",
		metricResumed: "재개됨",
		metricBreakers: "차단됨",
		toggleEnabled: "재시작 후 자동 재개",
		toggleGraceful: "수동 재시작 시에도 자동 재개",
		toggleSkipAwaiting: "승인/질문 대기 중인 대화 건너뛰기",
		toggleThisChat: "이 대화에서 자동 재개 허용",
		sectionTracked: "보호 중인 실행 대화",
		sectionHistory: "최근 복구 기록",
		actionScanNow: "지금 스캔 및 재개",
		actionResetBreakers: "차단 해제",
		actionClearHistory: "기록 지우기",
		chatIncluded: "보호 중 — 중단 시 자동으로 이어집니다",
		chatExcluded: "제외됨 — 재시작 후 멈춘 상태로 유지됩니다",
		chatCircuitBroken: "연속 재시작으로 자동 재개가 일시 차단됨",
		toastEnabled: "자동 재개 켜짐",
		toastDisabled: "자동 재개 일시중지됨",
		toastScanned: "재개 {resumed}건, 건너뜀 {skipped}건",
		toastBreakersReset: "{count}건 초기화됨",
		toastHistoryCleared: "복구 기록이 삭제되었습니다",
		toastChatPaused: "이 대화를 제외했습니다",
		toastChatAllowed: "이 대화를 다시 포함했습니다",
		outcomeResumedTurn: "대화 재개됨",
		outcomeRearmedGoal: "목표 재활성화됨",
		outcomeWokeInbox: "대기 입력 실행됨",
		outcomeSkippedArchived: "건너뜀 (보관됨)",
		outcomeSkippedPaused: "건너뜀 (제외됨)",
		outcomeSkippedAwaiting: "건너뜀 (사용자 응답 대기)",
		outcomeSkippedStale: "건너뜀 (오래됨)",
		outcomeSkippedMode: "건너뜀 (모드 필터)",
		outcomeSkippedBusy: "건너뜀 (실행 중)",
		outcomeSkippedNoWork: "건너뜀 (중단 없음)",
		outcomeCircuitBroken: "중지됨 (반복 재시작 방지)",
		outcomeFailed: "실패",
		tabOverview: "개요",
		tabActivity: "기록",
		tabCustomize: "맞춤설정",
		modeShortAll: "전체",
		modeShortTurns: "대화",
		modeShortGoals: "목표",
		labelResumeScope: "재개 범위",
		labelLayout: "패널 레이아웃",
		layoutTabs: "탭",
		layoutCompact: "컴팩트",
		labelAccent: "강조 색상",
		labelDisplaySection: "표시 및 스타일",
		labelBehaviorSection: "복구 규칙",
		labelTimingSection: "지연 및 보호 제한",
		toggleColdScan: "시작 시 디스크 세션 스캔",
		toggleResumeSubagents: "서브에이전트 및 팀원 자동 재개",
		labelMaxSubagentDepth: "서브에이전트 최대 깊이",
		labelStartupDelay: "시작 지연 (초)",
		labelMaxConcurrent: "최대 동시 재개",
		labelMaxGuard: "반복 방지 상한",
		kvPolicyLabel: "정책",
		kvGuardLabel: "보호",
		kvLastBootLabel: "이전 시작",
		openWebTitle: "전체 웹 콘솔 열기",
		openWebSub: "데스크톱 스타일 전체 설정 보기",
		toastLayoutUpdated: "레이아웃 변경됨",
		toastAccentUpdated: "강조 색상 변경됨",
		toastOpenWeb: "DSH 웹 여는 중",
		toastSaved: "설정 업데이트됨"
	},
	es: {
		...EN,
		title: "DSH Auto Resume",
		statusOn: "Activo",
		statusOff: "Pausado",
		modeAll: "Turnos + Metas",
		modeTurnsOnly: "Solo turnos",
		modeGoalsOnly: "Solo metas",
		cmdHelpTitle: "DSH Auto Resume — Comandos",
		cmdEnabled: "Auto Resume está ACTIVADO. Las conversaciones interrumpidas continuarán automáticamente tras reiniciar.",
		cmdDisabled: "Auto Resume está DESACTIVADO. Las conversaciones esperarán continuación manual.",
		cmdSessionPaused: "Auto Resume pausado para esta conversación ({sessionId}).",
		cmdSessionAllowed: "Auto Resume reactivado para esta conversación ({sessionId}).",
		cmdNoSession: "Ejecuta este comando dentro de una conversación.",
		cmdBreakersReset: "Se restablecieron {count} protecciones anti-bucle.",
		cmdHistoryCleared: "Historial de recuperación borrado.",
		cmdScanDone: "Escaneo en {ms}ms: {resumed} reanudadas, {skipped} omitidas, {failed} fallidas ({scanned} revisadas).",
		cmdScanEmpty: "No se encontraron conversaciones interrumpidas ni metas activas pausadas.",
		cmdNoHistory: "Aún no hay actividad de recuperación registrada.",
		panelSubtitleOn: "Continúa automáticamente las tareas interrumpidas tras reinicios",
		panelSubtitleOff: "Pausado — los chats esperan confirmación manual tras reinicios",
		metricStatus: "Estado",
		metricTracked: "Activos",
		metricResumed: "Reanudados",
		metricBreakers: "Bloqueados",
		toggleEnabled: "Reanudar tras reinicios",
		toggleGraceful: "Reanudar tras reinicio manual",
		toggleSkipAwaiting: "Omitir turnos esperando aprobación",
		toggleThisChat: "Permitir en este chat",
		sectionTracked: "Chats activos protegidos",
		sectionHistory: "Recuperaciones recientes",
		actionScanNow: "Escanear ahora",
		actionResetBreakers: "Reiniciar guardas",
		actionClearHistory: "Borrar registro",
		outcomeResumedTurn: "Turno reanudado",
		outcomeRearmedGoal: "Meta reactivada",
		outcomeWokeInbox: "Cola reactivada",
		outcomeCircuitBroken: "Detenido (anti-bucle)",
		outcomeFailed: "Error",
		tabOverview: "Resumen",
		tabActivity: "Actividad",
		tabCustomize: "Ajustes",
		modeShortAll: "Todo",
		modeShortTurns: "Turnos",
		modeShortGoals: "Metas",
		labelResumeScope: "Alcance de reanudación",
		labelLayout: "Diseño del panel",
		layoutTabs: "Pestañas",
		layoutCompact: "Compacto",
		labelAccent: "Color de acento",
		labelDisplaySection: "Pantalla y estilo",
		labelBehaviorSection: "Reglas de recuperación",
		labelTimingSection: "Tiempos y límites",
		toggleColdScan: "Escaneo en disco al iniciar",
		toggleResumeSubagents: "Reanudar subagentes y equipo",
		labelMaxSubagentDepth: "Profundidad máx. subagentes",
		labelStartupDelay: "Espera inicial (s)",
		labelMaxConcurrent: "Máx. en paralelo",
		labelMaxGuard: "Límite anti-bucle",
		kvPolicyLabel: "Política",
		kvGuardLabel: "Guarda",
		kvLastBootLabel: "Último inicio",
		openWebTitle: "Abrir consola Web completa",
		openWebSub: "Configuración y herramientas completas",
		toastLayoutUpdated: "Diseño actualizado",
		toastAccentUpdated: "Color de acento actualizado",
		toastOpenWeb: "Abriendo DSH Web",
		toastSaved: "Ajuste guardado"
	},
	fr: {
		...EN,
		title: "DSH Auto Resume",
		statusOn: "Actif",
		statusOff: "En pause",
		modeAll: "Tours + Objectifs",
		modeTurnsOnly: "Tours seuls",
		modeGoalsOnly: "Objectifs seuls",
		cmdHelpTitle: "DSH Auto Resume — Commandes",
		cmdEnabled: "Auto Resume est ACTIVÉ. Les conversations interrompues reprendront automatiquement après un redémarrage.",
		cmdDisabled: "Auto Resume est DÉSACTIVÉ. Les conversations attendront une reprise manuelle.",
		cmdSessionPaused: "Auto Resume mis en pause pour cette conversation ({sessionId}).",
		cmdSessionAllowed: "Auto Resume réactivé pour cette conversation ({sessionId}).",
		cmdNoSession: "Exécutez cette commande dans une conversation.",
		cmdBreakersReset: "{count} coupe-circuit réinitialisé(s).",
		cmdHistoryCleared: "Historique de reprise effacé.",
		cmdScanDone: "Analyse en {ms}ms : {resumed} reprises, {skipped} ignorées, {failed} échecs ({scanned} analysées).",
		cmdScanEmpty: "Aucune conversation interrompue ni objectif actif en pause.",
		cmdNoHistory: "Aucune reprise automatique enregistrée.",
		panelSubtitleOn: "Reprend automatiquement les tâches interrompues après redémarrage",
		panelSubtitleOff: "En pause — reprise manuelle requise après redémarrage",
		metricStatus: "État",
		metricTracked: "En cours",
		metricResumed: "Repris",
		metricBreakers: "Bloqués",
		toggleEnabled: "Reprendre après redémarrage",
		toggleGraceful: "Reprendre après redémarrage manuel",
		toggleSkipAwaiting: "Ignorer les tours en attente de validation",
		toggleThisChat: "Autoriser dans ce chat",
		sectionTracked: "Chats actifs protégés",
		sectionHistory: "Reprises récentes",
		actionScanNow: "Scanner maintenant",
		actionResetBreakers: "Réinitialiser",
		actionClearHistory: "Effacer le journal",
		outcomeResumedTurn: "Tour repris",
		outcomeRearmedGoal: "Objectif réarmé",
		outcomeWokeInbox: "File réveillée",
		outcomeCircuitBroken: "Arrêté (anti-boucle)",
		outcomeFailed: "Échec",
		tabOverview: "Aperçu",
		tabActivity: "Activité",
		tabCustomize: "Réglages",
		modeShortAll: "Tout",
		modeShortTurns: "Tours",
		modeShortGoals: "Objectifs",
		labelResumeScope: "Portée de reprise",
		labelLayout: "Disposition du panneau",
		layoutTabs: "Onglets",
		layoutCompact: "Compact",
		labelAccent: "Couleur d’accent",
		labelDisplaySection: "Affichage et style",
		labelBehaviorSection: "Règles de reprise",
		labelTimingSection: "Délais et limites",
		toggleColdScan: "Scan disque au démarrage",
		toggleResumeSubagents: "Reprendre sous-agents et équipe",
		labelMaxSubagentDepth: "Profondeur max sous-agents",
		labelStartupDelay: "Délai démarrage (s)",
		labelMaxConcurrent: "Reprises parallèles max",
		labelMaxGuard: "Seuil anti-boucle",
		kvPolicyLabel: "Politique",
		kvGuardLabel: "Protection",
		kvLastBootLabel: "Dernier démarrage",
		openWebTitle: "Ouvrir la console Web",
		openWebSub: "Paramètres complets style bureau",
		toastLayoutUpdated: "Disposition mise à jour",
		toastAccentUpdated: "Couleur mise à jour",
		toastOpenWeb: "Ouverture de DSH Web",
		toastSaved: "Paramètre enregistré"
	},
	de: {
		...EN,
		title: "DSH Auto Resume",
		statusOn: "Aktiv",
		statusOff: "Pausiert",
		modeAll: "Chats + Ziele",
		modeTurnsOnly: "Nur Chats",
		modeGoalsOnly: "Nur Ziele",
		cmdHelpTitle: "DSH Auto Resume — Befehle",
		cmdEnabled: "Auto Resume ist AN. Unterbrochene Chats werden nach Neustarts automatisch fortgesetzt.",
		cmdDisabled: "Auto Resume ist AUS. Chats warten nach Neustarts auf manuelles Fortsetzen.",
		cmdSessionPaused: "Auto Resume für diesen Chat pausiert ({sessionId}).",
		cmdSessionAllowed: "Auto Resume für diesen Chat wieder aktiviert ({sessionId}).",
		cmdNoSession: "Bitte innerhalb eines Chats ausführen.",
		cmdBreakersReset: "{count} Schutzsperre(n) zurückgesetzt.",
		cmdHistoryCleared: "Wiederherstellungsprotokoll gelöscht.",
		cmdScanDone: "Scan in {ms}ms: {resumed} fortgesetzt, {skipped} übersprungen, {failed} fehlgeschlagen ({scanned} geprüft).",
		cmdScanEmpty: "Keine unterbrochenen Chats oder pausierten Ziele gefunden.",
		cmdNoHistory: "Noch keine automatischen Wiederherstellungen.",
		panelSubtitleOn: "Setzt unterbrochene Aufgaben nach Neustarts automatisch fort",
		panelSubtitleOff: "Pausiert — Chats warten nach Neustarts auf manuelles Fortsetzen",
		metricStatus: "Status",
		metricTracked: "Aktiv",
		metricResumed: "Fortgesetzt",
		metricBreakers: "Gesperrt",
		toggleEnabled: "Nach Neustarts fortsetzen",
		toggleGraceful: "Auch bei manuellem Neustart",
		toggleSkipAwaiting: "Chats mit offener Freigabe überspringen",
		toggleThisChat: "In diesem Chat erlauben",
		sectionTracked: "Geschützte laufende Chats",
		sectionHistory: "Letzte Wiederherstellungen",
		actionScanNow: "Jetzt prüfen",
		actionResetBreakers: "Sperren löschen",
		actionClearHistory: "Verlauf leeren",
		outcomeResumedTurn: "Fortgesetzt",
		outcomeRearmedGoal: "Ziel reaktiviert",
		outcomeWokeInbox: "Warteschlange gestartet",
		outcomeCircuitBroken: "Gestoppt (Schleifenschutz)",
		outcomeFailed: "Fehlgeschlagen",
		tabOverview: "Übersicht",
		tabActivity: "Verlauf",
		tabCustomize: "Anpassen",
		modeShortAll: "Alle",
		modeShortTurns: "Chats",
		modeShortGoals: "Ziele",
		labelResumeScope: "Umfang",
		labelLayout: "Panel-Layout",
		layoutTabs: "Tabs",
		layoutCompact: "Kompakt",
		labelAccent: "Akzentfarbe",
		labelDisplaySection: "Darstellung & Stil",
		labelBehaviorSection: "Wiederaufnahme-Regeln",
		labelTimingSection: "Timing & Schutzlimits",
		toggleColdScan: "Disk-Scan beim Start",
		toggleResumeSubagents: "Subagenten & Team fortsetzen",
		labelMaxSubagentDepth: "Max. Subagenten-Tiefe",
		labelStartupDelay: "Startverzögerung (s)",
		labelMaxConcurrent: "Max. parallel",
		labelMaxGuard: "Schleifenschutz-Limit",
		kvPolicyLabel: "Strategie",
		kvGuardLabel: "Schutz",
		kvLastBootLabel: "Letzter Start",
		openWebTitle: "Volle Web-Konsole öffnen",
		openWebSub: "Desktop-Einstellungen & Werkzeuge",
		toastLayoutUpdated: "Layout aktualisiert",
		toastAccentUpdated: "Akzentfarbe aktualisiert",
		toastOpenWeb: "DSH Web wird geöffnet",
		toastSaved: "Einstellung gespeichert"
	},
	ru: {
		...EN,
		title: "DSH Auto Resume",
		statusOn: "Активно",
		statusOff: "На паузе",
		modeAll: "Чаты + Цели",
		modeTurnsOnly: "Только чаты",
		modeGoalsOnly: "Только цели",
		cmdHelpTitle: "DSH Auto Resume — Команды",
		cmdEnabled: "Auto Resume ВКЛЮЧЕН. Прерванные диалоги будут автоматически продолжены после перезапуска.",
		cmdDisabled: "Auto Resume ВЫКЛЮЧЕН. После перезапуска потребуется продолжить вручную.",
		cmdSessionPaused: "Auto Resume отключён для этого диалога ({sessionId}).",
		cmdSessionAllowed: "Auto Resume снова включён для этого диалога ({sessionId}).",
		cmdNoSession: "Запустите эту команду внутри нужного диалога.",
		cmdBreakersReset: "Сброшено блокировок защиты от цикла: {count}.",
		cmdHistoryCleared: "История восстановлений очищена.",
		cmdScanDone: "Проверка за {ms}мс: продолжено {resumed}, пропущено {skipped}, ошибок {failed} (проверено {scanned}).",
		cmdScanEmpty: "Прерванных диалогов или активных целей не найдено.",
		cmdNoHistory: "Записей о восстановлении пока нет.",
		panelSubtitleOn: "Автоматически продолжает прерванную работу после перезапусков",
		panelSubtitleOff: "На паузе — после перезапуска требуется ручной запуск",
		metricStatus: "Статус",
		metricTracked: "В работе",
		metricResumed: "Продолжено",
		metricBreakers: "Блокир.",
		toggleEnabled: "Продолжать после перезапуска",
		toggleGraceful: "Продолжать и при ручном перезапуске",
		toggleSkipAwaiting: "Пропускать ожидающие подтверждения",
		toggleThisChat: "Разрешить в этом чате",
		sectionTracked: "Защищённые активные чаты",
		sectionHistory: "Недавние восстановления",
		actionScanNow: "Проверить сейчас",
		actionResetBreakers: "Сбросить защиту",
		actionClearHistory: "Очистить журнал",
		outcomeResumedTurn: "Диалог продолжен",
		outcomeRearmedGoal: "Цель активирована",
		outcomeWokeInbox: "Очередь запущена",
		outcomeCircuitBroken: "Остановлено (защита от цикла)",
		outcomeFailed: "Ошибка",
		tabOverview: "Обзор",
		tabActivity: "Журнал",
		tabCustomize: "Настройка",
		modeShortAll: "Всё",
		modeShortTurns: "Чаты",
		modeShortGoals: "Цели",
		labelResumeScope: "Область восстановления",
		labelLayout: "Вид панели",
		layoutTabs: "Вкладки",
		layoutCompact: "Компактно",
		labelAccent: "Цвет акцента",
		labelDisplaySection: "Оформление",
		labelBehaviorSection: "Правила восстановления",
		labelTimingSection: "Задержки и лимиты",
		toggleColdScan: "Сканировать диск при старте",
		toggleResumeSubagents: "Продолжать субагентов и команду",
		labelMaxSubagentDepth: "Макс. глубина субагентов",
		labelStartupDelay: "Задержка старта (с)",
		labelMaxConcurrent: "Макс. параллельно",
		labelMaxGuard: "Лимит защиты от цикла",
		kvPolicyLabel: "Политика",
		kvGuardLabel: "Защита",
		kvLastBootLabel: "Последний старт",
		openWebTitle: "Открыть веб-консоль",
		openWebSub: "Полные настройки как на ПК",
		toastLayoutUpdated: "Вид панели обновлён",
		toastAccentUpdated: "Цвет акцента обновлён",
		toastOpenWeb: "Открытие DSH Web",
		toastSaved: "Настройка сохранена"
	}
};
const VAR_TOKEN_RE = /\{([A-Za-z0-9_]+)\}/g;
function t(locale, key, vars) {
	const template = CATALOG[locale]?.[key] ?? EN[key];
	if (vars === void 0) return template;
	if (template.indexOf("{") === -1) return template;
	return template.replace(VAR_TOKEN_RE, (match, token) => {
		const val = vars[token];
		return val !== void 0 ? String(val) : match;
	});
}
// src/native.ts
/**
* Optional Rust N-API v3 accelerator bridge (`rust/resume-fast`) with 100% parity
* pure-TypeScript fallbacks. Controlled via `DSH_AUTO_RESUME_ENGINE=auto|rust|js`.
*
* @module dsh-auto-resume/native
*/
const CLOCK_SKEW_TOLERANCE_MS = 6e4;
let cachedAddon = void 0;
function getResumeEngineMode() {
	const raw = (process.env["DSH_AUTO_RESUME_ENGINE"] ?? "auto").toLowerCase();
	if (raw === "rust" || raw === "js" || raw === "auto") return raw;
	return "auto";
}
function loadNativeEngine() {
	const mode = getResumeEngineMode();
	if (mode === "js") return null;
	if (cachedAddon !== void 0) return cachedAddon;
	try {
		const here = dirname(fileURLToPath(import.meta.url));
		const candidates = [join(here, "..", "rust", "resume-fast", "resume_fast.node"), join(here, "..", "rust", "resume-fast", "target", "release", "libresume_fast.so")];
		const req = createRequire(import.meta.url);
		for (const candidate of candidates) {
			if (!existsSync(candidate)) continue;
			try {
				const mod = req(candidate);
				if (mod !== null && typeof mod === "object" && typeof mod.computeBackoffDelayMs === "function" && typeof mod.analyzeSessionsBatchJson === "function" && typeof mod.classifyCommandJson === "function") {
					cachedAddon = mod;
					return cachedAddon;
				}
			} catch {}
		}
	} catch {}
	cachedAddon = null;
	if (mode === "rust") throw new Error("DSH_AUTO_RESUME_ENGINE=rust requested, but rust/resume-fast native addon is unavailable");
	return null;
}
function activeEngineName() {
	return loadNativeEngine() !== null ? "rust-napi" : "ts-fallback";
}
const MASK_64 = (1n << 64n) - 1n;
/** Bit-for-bit identical FNV-1a + SplitMix64 deterministic jitter matching rust/resume-fast. */
function deterministicJitterUnitJs(seed, slot, attempt) {
	let h = 14695981039346656037n;
	const bytes = Buffer.from(seed, "utf8");
	for (let i = 0; i < bytes.length; i++) {
		h ^= BigInt(bytes[i]);
		h = h * 1099511628211n & MASK_64;
	}
	h ^= BigInt(slot >>> 0) | BigInt(attempt >>> 0) << 32n;
	h = h + 11400714819323198485n & MASK_64;
	h = (h ^ h >> 30n) * 13787848793156543929n & MASK_64;
	h = (h ^ h >> 27n) * 10723151780598845931n & MASK_64;
	h ^= h >> 31n;
	return Number(h >> 11n) / 0x20000000000000 * 2 - 1;
}
function computeBackoffDelayMsJs(slotIndex, attempt, staggerMs, maxBackoffMs, seed) {
	const safeStagger = Math.max(0, Math.trunc(staggerMs));
	if (safeStagger === 0) return 0;
	const safeSlot = Math.max(0, Math.trunc(slotIndex));
	const safeAttempt = Math.max(0, Math.trunc(attempt));
	if (safeSlot === 0 && safeAttempt <= 1) return 0;
	const cap = Math.min(3e4, Math.max(safeStagger, Math.trunc(maxBackoffMs)));
	const shift = Math.min(4, Math.max(0, safeAttempt - 1));
	const expBase = Math.min(cap, safeStagger * (1 << shift));
	const jitterRatio = deterministicJitterUnitJs(seed, safeSlot, safeAttempt) * .15;
	const adjusted = Math.round(expBase * (1 + jitterRatio));
	return Math.max(0, Math.min(cap, adjusted));
}
/** Compute deterministic exponential backoff + bounded ±15% decorrelated jitter. */
function computeBackoffDelayMs(slotIndex, attempt, staggerMs, maxBackoffMs, seed) {
	const native = loadNativeEngine();
	if (native !== null) return native.computeBackoffDelayMs(Math.max(0, Math.trunc(slotIndex)), Math.max(0, Math.trunc(attempt)), Math.max(0, Math.trunc(staggerMs)), Math.max(0, Math.trunc(maxBackoffMs)), seed);
	return computeBackoffDelayMsJs(slotIndex, attempt, staggerMs, maxBackoffMs, seed);
}
function evaluateBreakerBudgetJs(attempts, nowMs, windowMs, maxResumes) {
	const win = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 9e5;
	const recent = [];
	for (let i = 0; i < attempts.length; i++) {
		const ts = attempts[i];
		if (Number.isFinite(ts) && ts <= nowMs + CLOCK_SKEW_TOLERANCE_MS && nowMs - ts <= win) recent.push(ts);
	}
	recent.sort((a, b) => a - b);
	const count = recent.length;
	const tripped = count >= maxResumes;
	return {
		tripped,
		recentAttempts: count,
		remainingBudget: Math.max(0, maxResumes - count),
		nextEligibleAt: tripped && recent[0] !== void 0 ? recent[0] + win : nowMs
	};
}
/** Clock-skew-safe sliding-window circuit breaker budget check. */
function evaluateBreakerBudget(attempts, nowMs, windowMs, maxResumes) {
	const native = loadNativeEngine();
	if (native !== null) return JSON.parse(native.evaluateBreakerBudgetJson(Array.isArray(attempts) ? [...attempts] : [], nowMs, windowMs, Math.max(1, Math.trunc(maxResumes))));
	return evaluateBreakerBudgetJs(attempts, nowMs, windowMs, maxResumes);
}
const COMMAND_ALIAS_MAP = /* @__PURE__ */ new Map([
	["status", ["status", "en"]],
	["help", ["help", "en"]],
	["-h", ["help", "en"]],
	["--help", ["help", "en"]],
	["on", ["on", "en"]],
	["enable", ["on", "en"]],
	["off", ["off", "en"]],
	["disable", ["off", "en"]],
	["subagents", ["subagents", "en"]],
	["teammates", ["subagents", "en"]],
	["now", ["now", "en"]],
	["scan", ["now", "en"]],
	["run", ["now", "en"]],
	["resume", ["resume", "en"]],
	["pause", ["pause", "en"]],
	["exclude", ["pause", "en"]],
	["allow", ["allow", "en"]],
	["include", ["allow", "en"]],
	["unpause", ["allow", "en"]],
	["reset", ["reset", "en"]],
	["unblock", ["reset", "en"]],
	["history", ["history", "en"]],
	["log", ["history", "en"]],
	["clear-history", ["clear-history", "en"]],
	["clear", ["clear-history", "en"]],
	["状态", ["status", "zh"]],
	["帮助", ["help", "zh"]],
	["开启", ["on", "zh"]],
	["启用", ["on", "zh"]],
	["关闭", ["off", "zh"]],
	["禁用", ["off", "zh"]],
	["子代理", ["subagents", "zh"]],
	["团队", ["subagents", "zh"]],
	["立即", ["now", "zh"]],
	["扫描", ["now", "zh"]],
	["恢复", ["resume", "zh"]],
	["续跑", ["resume", "zh"]],
	["暂停", ["pause", "zh"]],
	["排除", ["pause", "zh"]],
	["允许", ["allow", "zh"]],
	["取消暂停", ["allow", "zh"]],
	["重置", ["reset", "zh"]],
	["解封", ["reset", "zh"]],
	["历史", ["history", "zh"]],
	["记录", ["history", "zh"]],
	["清空", ["clear-history", "zh"]],
	["清空历史", ["clear-history", "zh"]],
	["ステータス", ["status", "ja"]],
	["ヘルプ", ["help", "ja"]],
	["オン", ["on", "ja"]],
	["有効", ["on", "ja"]],
	["オフ", ["off", "ja"]],
	["無効", ["off", "ja"]],
	["サブエージェント", ["subagents", "ja"]],
	["今すぐ", ["now", "ja"]],
	["スキャン", ["now", "ja"]],
	["再開", ["resume", "ja"]],
	["一時停止", ["pause", "ja"]],
	["除外", ["pause", "ja"]],
	["許可", ["allow", "ja"]],
	["リセット", ["reset", "ja"]],
	["履歴", ["history", "ja"]],
	["履歴クリア", ["clear-history", "ja"]],
	["상태", ["status", "ko"]],
	["도움말", ["help", "ko"]],
	["켜기", ["on", "ko"]],
	["활성화", ["on", "ko"]],
	["끄기", ["off", "ko"]],
	["비활성화", ["off", "ko"]],
	["서브에이전트", ["subagents", "ko"]],
	["지금", ["now", "ko"]],
	["스캔", ["now", "ko"]],
	["재개", ["resume", "ko"]],
	["일시정지", ["pause", "ko"]],
	["제외", ["pause", "ko"]],
	["허용", ["allow", "ko"]],
	["초기화", ["reset", "ko"]],
	["기록", ["history", "ko"]],
	["기록삭제", ["clear-history", "ko"]],
	["estado", ["status", "es"]],
	["ayuda", ["help", "es"]],
	["activar", ["on", "es"]],
	["desactivar", ["off", "es"]],
	["subagentes", ["subagents", "es"]],
	["ahora", ["now", "es"]],
	["escanear", ["now", "es"]],
	["reanudar", ["resume", "es"]],
	["pausar", ["pause", "es"]],
	["excluir", ["pause", "es"]],
	["permitir", ["allow", "es"]],
	["reiniciar", ["reset", "es"]],
	["historial", ["history", "es"]],
	["limpiar", ["clear-history", "es"]],
	["statut", ["status", "fr"]],
	["aide", ["help", "fr"]],
	["activer-fr", ["on", "fr"]],
	["allumer", ["on", "fr"]],
	["desactiver", ["off", "fr"]],
	["désactiver", ["off", "fr"]],
	["maintenant", ["now", "fr"]],
	["reprendre", ["resume", "fr"]],
	["exclure", ["pause", "fr"]],
	["autoriser", ["allow", "fr"]],
	["reinitialiser", ["reset", "fr"]],
	["réinitialiser", ["reset", "fr"]],
	["historique", ["history", "fr"]],
	["effacer", ["clear-history", "fr"]],
	["hilfe", ["help", "de"]],
	["ein", ["on", "de"]],
	["aus", ["off", "de"]],
	["jetzt", ["now", "de"]],
	["fortsetzen", ["resume", "de"]],
	["pausieren", ["pause", "de"]],
	["ausschliessen", ["pause", "de"]],
	["ausschließen", ["pause", "de"]],
	["erlauben", ["allow", "de"]],
	["zuruecksetzen", ["reset", "de"]],
	["zurücksetzen", ["reset", "de"]],
	["verlauf", ["history", "de"]],
	["leeren", ["clear-history", "de"]],
	["статус", ["status", "ru"]],
	["помощь", ["help", "ru"]],
	["справка", ["help", "ru"]],
	["вкл", ["on", "ru"]],
	["включить", ["on", "ru"]],
	["выкл", ["off", "ru"]],
	["выключить", ["off", "ru"]],
	["субагенты", ["subagents", "ru"]],
	["сейчас", ["now", "ru"]],
	["сканировать", ["now", "ru"]],
	["продолжить", ["resume", "ru"]],
	["пауза", ["pause", "ru"]],
	["исключить", ["pause", "ru"]],
	["разрешить", ["allow", "ru"]],
	["сброс", ["reset", "ru"]],
	["сбросить", ["reset", "ru"]],
	["история", ["history", "ru"]],
	["журнал", ["history", "ru"]],
	["очистить", ["clear-history", "ru"]]
]);
function classifyCommandInputJs(rawInput) {
	const trimmed = rawInput.trim();
	if (trimmed.length === 0) return {
		canonical: "status",
		subArg: null,
		detectedLocale: null,
		known: true
	};
	const tokens = trimmed.split(/\s+/);
	const first = tokens[0].toLowerCase();
	const subArg = tokens[1] ?? null;
	const hit = COMMAND_ALIAS_MAP.get(first);
	if (hit !== void 0) return {
		canonical: hit[0],
		subArg,
		detectedLocale: hit[1],
		known: true
	};
	return {
		canonical: first,
		subArg,
		detectedLocale: null,
		known: false
	};
}
const CANONICAL_OPCODE = {
	status: 1,
	help: 2,
	on: 3,
	off: 4,
	subagents: 5,
	now: 6,
	resume: 7,
	pause: 8,
	allow: 9,
	reset: 10,
	history: 11,
	"clear-history": 12
};
/** Multi-locale (8-language) command classifier (O(1) in-process Map lookup). */
function classifyCommandInput(rawInput) {
	return classifyCommandInputJs(rawInput);
}
function classifyCommandsBatch(inputs) {
	return inputs.map((s) => classifyCommandInputJs(s));
}
/** Zero-JSON bulk 8-language command opcode classifier (Rust N-API Buffer accelerated). */
function classifyCommandOpcodes(linesBlob) {
	const native = loadNativeEngine();
	if (native !== null) return native.classifyCommandsOpcodes(linesBlob);
	const lines = linesBlob.split("\n");
	const out = new Uint8Array(lines.length);
	for (let i = 0; i < lines.length; i++) {
		const c = classifyCommandInputJs(lines[i]);
		out[i] = c.known ? CANONICAL_OPCODE[c.canonical] ?? 0 : 0;
	}
	return out;
}
// src/commands.ts
function formatOutcome$1(locale, outcome) {
	switch (outcome) {
		case "resumed-turn": return t(locale, "outcomeResumedTurn");
		case "rearmed-goal": return t(locale, "outcomeRearmedGoal");
		case "woke-inbox": return t(locale, "outcomeWokeInbox");
		case "skipped-archived": return t(locale, "outcomeSkippedArchived");
		case "skipped-paused": return t(locale, "outcomeSkippedPaused");
		case "skipped-awaiting-input": return t(locale, "outcomeSkippedAwaiting");
		case "skipped-stale": return t(locale, "outcomeSkippedStale");
		case "skipped-mode": return t(locale, "outcomeSkippedMode");
		case "skipped-busy": return t(locale, "outcomeSkippedBusy");
		case "skipped-no-work": return t(locale, "outcomeSkippedNoWork");
		case "circuit-broken": return t(locale, "outcomeCircuitBroken");
		case "failed": return t(locale, "outcomeFailed");
	}
}
function formatMode(locale, mode) {
	switch (mode) {
		case "all": return t(locale, "modeAll");
		case "turns-only": return t(locale, "modeTurnsOnly");
		case "goals-only": return t(locale, "modeGoalsOnly");
	}
}
function formatRelative(ts, now) {
	const sec = Math.max(0, Math.floor((now - ts) / 1e3));
	if (sec < 60) return `${sec}s ago`;
	const min = Math.floor(sec / 60);
	if (min < 60) return `${min}m ago`;
	const hr = Math.floor(min / 60);
	if (hr < 24) return `${hr}h ago`;
	return `${Math.floor(hr / 24)}d ago`;
}
function sessionIdFrom(arg) {
	return arg?.agent?.id ?? arg?.session?.id ?? arg?.sessionId;
}
/** Pure command executor (tested directly in Vitest without Cordis). */
async function executeAutoResumeCommand(rawInput, deps, callCtx) {
	const status = deps.engine.getStatus();
	const locale = pickLocale(status.config.locale, deps.getLocale());
	const tokens = rawInput.trim().split(/\s+/).filter((s) => s.length > 0);
	const sub = classifyCommandInput(rawInput).canonical;
	if (sub === "help" || sub === "-h" || sub === "--help") return {
		kind: "success",
		text: (locale === "zh" ? [
			`${t(locale, "cmdHelpTitle")}`,
			"• /auto-resume [status]         查看当前状态、运行中对话与上次恢复结果",
			"• /auto-resume on | off         开启或暂停引擎重启后自动续跑",
			"• /auto-resume subagents on|off 开启或关闭子代理与团队成员自动续跑",
			"• /auto-resume now              立即扫描并恢复被打断的对话或活跃目标",
			"• /auto-resume resume <id>      手动尝试恢复指定会话 ID",
			"• /auto-resume pause            将当前对话排除在自动续跑之外",
			"• /auto-resume allow            恢复当前对话的自动续跑资格",
			"• /auto-resume reset            重置所有防循环熔断状态",
			"• /auto-resume history          查看最近自动续跑记录",
			"• /auto-resume clear-history    清空历史恢复记录"
		] : [
			`${t(locale, "cmdHelpTitle")}`,
			"• /auto-resume [status]         Show status, tracked runs, and last boot summary",
			"• /auto-resume on | off         Enable or pause automatic recovery after restarts",
			"• /auto-resume subagents on|off Enable or disable subagent & teammate auto-resume",
			"• /auto-resume now              Scan and resume interrupted chats / active goals now",
			"• /auto-resume resume <id>      Manually inspect and resume a single session ID",
			"• /auto-resume pause            Exclude the current conversation from auto-resume",
			"• /auto-resume allow            Re-include the current conversation in auto-resume",
			"• /auto-resume reset            Clear consecutive-restart circuit breakers",
			"• /auto-resume history          Show recent auto-resume activity",
			"• /auto-resume clear-history    Clear recorded recovery history"
		]).join("\n")
	};
	if (sub === "on" || sub === "enable") {
		await deps.updateConfig({ enabled: true });
		return {
			kind: "success",
			text: t(locale, "cmdEnabled")
		};
	}
	if (sub === "off" || sub === "disable") {
		await deps.updateConfig({ enabled: false });
		return {
			kind: "success",
			text: t(locale, "cmdDisabled")
		};
	}
	if (sub === "subagents" || sub === "teammates") {
		const flag = (tokens[1] ?? "").toLowerCase();
		if (flag === "on" || flag === "enable" || flag === "true") {
			await deps.updateConfig({ resumeSubagents: true });
			return {
				kind: "success",
				text: locale === "zh" ? "已开启子代理与团队成员自动续跑。" : "Subagent & teammate auto-resume is now ON."
			};
		}
		if (flag === "off" || flag === "disable" || flag === "false") {
			await deps.updateConfig({ resumeSubagents: false });
			return {
				kind: "success",
				text: locale === "zh" ? "已关闭子代理与团队成员自动续跑。" : "Subagent & teammate auto-resume is now OFF."
			};
		}
		return {
			kind: "success",
			text: locale === "zh" ? `子代理自动续跑: ${status.config.resumeSubagents ? "开启" : "关闭"}（最大深度 ${status.config.maxSubagentDepth}）` : `Subagents: ${status.config.resumeSubagents ? "on" : "off"} (max depth ${status.config.maxSubagentDepth})`
		};
	}
	if (sub === "now" || sub === "scan" || sub === "run") {
		const summary = await deps.engine.scanAndResume("manual");
		if (summary.resumed === 0 && summary.skipped === 0 && summary.failed === 0 && summary.circuitBroken === 0) return {
			kind: "success",
			text: t(locale, "cmdScanEmpty")
		};
		return {
			kind: "success",
			text: t(locale, "cmdScanDone", {
				ms: Math.max(0, (summary.completedAt ?? Date.now()) - summary.startedAt),
				resumed: summary.resumed,
				skipped: summary.skipped + summary.circuitBroken,
				failed: summary.failed,
				scanned: summary.scanned
			})
		};
	}
	if (sub === "resume") {
		const sid = tokens[1];
		if (sid === void 0 || sid.length === 0) return {
			kind: "error",
			text: t(locale, "cmdResumeMissing")
		};
		const outcome = await deps.engine.resumeSession(sid);
		return {
			kind: outcome === "failed" ? "error" : "success",
			text: t(locale, "cmdResumeOutcome", {
				sessionId: sid,
				outcome: formatOutcome$1(locale, outcome)
			})
		};
	}
	if (sub === "clear-history" || sub === "clear") {
		await deps.engine.clearHistory();
		return {
			kind: "success",
			text: t(locale, "cmdHistoryCleared")
		};
	}
	if (sub === "pause" || sub === "exclude") {
		const sid = tokens[1] ?? sessionIdFrom(callCtx);
		if (sid === void 0 || sid.length === 0) return {
			kind: "error",
			text: t(locale, "cmdNoSession")
		};
		await deps.engine.setSessionPaused(sid, true);
		return {
			kind: "success",
			text: t(locale, "cmdSessionPaused", { sessionId: sid })
		};
	}
	if (sub === "allow" || sub === "include" || sub === "unpause") {
		const sid = tokens[1] ?? sessionIdFrom(callCtx);
		if (sid === void 0 || sid.length === 0) return {
			kind: "error",
			text: t(locale, "cmdNoSession")
		};
		await deps.engine.setSessionPaused(sid, false);
		return {
			kind: "success",
			text: t(locale, "cmdSessionAllowed", { sessionId: sid })
		};
	}
	if (sub === "reset" || sub === "unblock") {
		const sid = tokens[1];
		return {
			kind: "success",
			text: t(locale, "cmdBreakersReset", { count: await deps.engine.resetCircuitBreakers(sid) })
		};
	}
	if (sub === "history" || sub === "log") {
		if (status.history.length === 0) return {
			kind: "success",
			text: t(locale, "cmdNoHistory")
		};
		const now = Date.now();
		return {
			kind: "success",
			text: status.history.slice(0, 12).map((entry) => {
				const name = entry.title ?? entry.sessionId;
				const outcome = formatOutcome$1(locale, entry.outcome);
				const detail = entry.detail !== void 0 ? ` — ${entry.detail}` : "";
				return `• [${formatRelative(entry.at, now)}] ${name}: ${outcome}${detail}`;
			}).join("\n")
		};
	}
	if (sub === "status") {
		const c = status.config;
		const stateLabel = c.enabled ? t(locale, "statusOn") : t(locale, "statusOff");
		const modeLabel = formatMode(locale, c.resumeMode);
		const lines = [
			`${t(locale, "title")} — ${stateLabel} (${modeLabel})`,
			locale === "zh" ? `追踪运行中: ${status.trackedSessions.length} · 已排除: ${status.pausedSessions.length} · 熔断: ${status.circuitBrokenSessions.length}` : `Tracked running: ${status.trackedSessions.length} · Excluded: ${status.pausedSessions.length} · Circuit-broken: ${status.circuitBrokenSessions.length}`,
			locale === "zh" ? `策略: 启动延迟 ${c.startupDelaySeconds}s · 最大并发 ${c.maxConcurrentResumes} · 时效 ${c.maxAgeMinutes}m · 防循环上限 ${c.maxAutoResumesPerSession}/${c.cooldownWindowMinutes}m · 子代理 ${c.resumeSubagents ? `开启(深度≤${c.maxSubagentDepth})` : "关闭"}` : `Policy: boot delay ${c.startupDelaySeconds}s · max concurrent ${c.maxConcurrentResumes} · max age ${c.maxAgeMinutes}m · breaker ${c.maxAutoResumesPerSession}/${c.cooldownWindowMinutes}m · Subagents: ${c.resumeSubagents ? `on (depth ≤${c.maxSubagentDepth})` : "off"}`
		];
		if (status.lastBoot !== void 0) {
			const b = status.lastBoot;
			lines.push(locale === "zh" ? `最近扫描 (${b.trigger}): 恢复 ${b.resumed} · 跳过 ${b.skipped} · 熔断 ${b.circuitBroken} · 失败 ${b.failed}` : `Last scan (${b.trigger}): resumed ${b.resumed} · skipped ${b.skipped} · broken ${b.circuitBroken} · failed ${b.failed}`);
		}
		const currentSid = sessionIdFrom(callCtx);
		if (currentSid !== void 0) {
			const paused = status.pausedSessions.includes(currentSid);
			lines.push(locale === "zh" ? `当前对话: ${paused ? "已排除（/auto-resume allow 恢复）" : "已受保护（/auto-resume pause 排除）"}` : `Current chat: ${paused ? "excluded (/auto-resume allow to re-enable)" : "protected (/auto-resume pause to exclude)"}`);
		}
		return {
			kind: "success",
			text: lines.join("\n")
		};
	}
	return {
		kind: "error",
		text: t(locale, "cmdUnknown", { sub })
	};
}
/** Register `/auto-resume` (falling back to `/ar` on name collision) inside `ctx.inject(['commands'])`. */
function registerAutoResumeCommands(ctx, deps) {
	ctx.inject(["commands"], (cmdCtx) => {
		const commands = cmdCtx.commands;
		if (commands === void 0 || typeof commands.register !== "function") return;
		for (const cmdName of ["auto-resume", "ar"]) try {
			const disposer = commands.register({
				definitionId: `dsh-auto-resume:${cmdName}`,
				name: cmdName,
				description: "Manage automatic recovery of interrupted chats & active goals after restarts",
				input: { hint: "[status|on|off|now|pause|allow|reset|history|help]" },
				handler: (invocation) => executeAutoResumeCommand(invocation.rawInput ?? invocation.input ?? "", deps, invocation)
			});
			if (typeof disposer === "function") cmdCtx.effect(() => disposer, `dsh-auto-resume:cmd:${cmdName}`);
			return;
		} catch (error) {
			ctx.logger.warn(`${LOG_PREFIX} could not register /${cmdName}: ${String(error)}`);
		}
	});
}
// src/config.ts
/**
* Plugin configuration schema (Schemastery) and live volatile resolution.
*
* Every field is declared `.volatile()` so edits from DSH Web, DSH Desktop,
* and DSH-Go (`Settings → Plugins → DSH Auto Resume → Settings`) apply
* immediately without reloading the plugin or restarting the engine.
*
* @module dsh-auto-resume/config
*/
const ALL_RESUME_MODES = [
	"all",
	"turns-only",
	"goals-only"
];
const ALL_PANEL_ACCENTS = [
	"green",
	"app",
	"teal",
	"blue",
	"indigo",
	"violet",
	"amber"
];
const DEFAULT_CONFIG = Object.freeze({
	enabled: true,
	resumeMode: "all",
	includeGracefulRestart: true,
	includeColdScan: true,
	skipAwaitingUserInput: true,
	resumeSubagents: true,
	maxSubagentDepth: 3,
	startupDelaySeconds: 4,
	staggerMs: 1500,
	maxConcurrentResumes: 3,
	maxAgeMinutes: 60,
	maxAutoResumesPerSession: 2,
	cooldownWindowMinutes: 15,
	continuePrompt: DEFAULT_CONTINUE_PROMPT,
	subagentContinuePrompt: DEFAULT_SUBAGENT_CONTINUE_PROMPT,
	locale: "auto",
	panelLayout: "tabs",
	panelAccent: "green"
});
/** Unwrap a Cordis `.volatile()` reference or accept a plain value in tests/CLI. */
function unwrapVolatile(value, fallback) {
	if (value === void 0) return fallback;
	if (typeof value === "object" && value !== null && typeof value.get === "function") {
		const inner = value.get();
		return inner === void 0 ? fallback : inner;
	}
	return value;
}
function isResumeMode(value) {
	return value === "all" || value === "turns-only" || value === "goals-only";
}
function isLocalePreference(value) {
	return value === "auto" || isHostLocale(value);
}
function isPanelLayout(value) {
	return value === "tabs" || value === "compact";
}
function isPanelAccent(value) {
	return typeof value === "string" && ALL_PANEL_ACCENTS.includes(value);
}
function clampInt(value, min, max, fallback) {
	if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
	return Math.min(max, Math.max(min, Math.round(value)));
}
/** Resolve live config values with optional local overrides (used when `settings` service is absent). */
function resolveConfigSnapshot(raw, overrides) {
	const pick = (key) => {
		const override = overrides?.[key];
		if (override !== void 0) return override;
		return unwrapVolatile(raw?.[key], DEFAULT_CONFIG[key]);
	};
	const rawMode = pick("resumeMode");
	const rawLocale = pick("locale");
	const rawLayout = pick("panelLayout");
	const rawAccent = pick("panelAccent");
	const rawPrompt = pick("continuePrompt");
	const trimmedPrompt = typeof rawPrompt === "string" && rawPrompt.trim().length > 0 ? rawPrompt.trim() : DEFAULT_CONFIG.continuePrompt;
	const rawSubagentPrompt = pick("subagentContinuePrompt");
	const trimmedSubagentPrompt = typeof rawSubagentPrompt === "string" && rawSubagentPrompt.trim().length > 0 ? rawSubagentPrompt.trim() : DEFAULT_CONFIG.subagentContinuePrompt;
	return {
		enabled: Boolean(pick("enabled")),
		resumeMode: isResumeMode(rawMode) ? rawMode : DEFAULT_CONFIG.resumeMode,
		includeGracefulRestart: Boolean(pick("includeGracefulRestart")),
		includeColdScan: Boolean(pick("includeColdScan")),
		skipAwaitingUserInput: Boolean(pick("skipAwaitingUserInput")),
		resumeSubagents: Boolean(pick("resumeSubagents")),
		maxSubagentDepth: clampInt(pick("maxSubagentDepth"), 1, 10, DEFAULT_CONFIG.maxSubagentDepth),
		startupDelaySeconds: clampInt(pick("startupDelaySeconds"), 0, 120, DEFAULT_CONFIG.startupDelaySeconds),
		staggerMs: clampInt(pick("staggerMs"), 0, 3e4, DEFAULT_CONFIG.staggerMs),
		maxConcurrentResumes: clampInt(pick("maxConcurrentResumes"), 1, 10, DEFAULT_CONFIG.maxConcurrentResumes),
		maxAgeMinutes: clampInt(pick("maxAgeMinutes"), 1, 1440, DEFAULT_CONFIG.maxAgeMinutes),
		maxAutoResumesPerSession: clampInt(pick("maxAutoResumesPerSession"), 1, 10, DEFAULT_CONFIG.maxAutoResumesPerSession),
		cooldownWindowMinutes: clampInt(pick("cooldownWindowMinutes"), 1, 120, DEFAULT_CONFIG.cooldownWindowMinutes),
		continuePrompt: trimmedPrompt,
		subagentContinuePrompt: trimmedSubagentPrompt,
		locale: isLocalePreference(rawLocale) ? rawLocale : DEFAULT_CONFIG.locale,
		panelLayout: isPanelLayout(rawLayout) ? rawLayout : DEFAULT_CONFIG.panelLayout,
		panelAccent: isPanelAccent(rawAccent) ? rawAccent : DEFAULT_CONFIG.panelAccent
	};
}
/** Validate and clamp a partial config update from Web/DSH-Go/CLI controls. */
function sanitizeConfigPatch(input) {
	const out = {};
	if (typeof input["enabled"] === "boolean") out.enabled = input["enabled"];
	if (isResumeMode(input["resumeMode"])) out.resumeMode = input["resumeMode"];
	if (typeof input["includeGracefulRestart"] === "boolean") out.includeGracefulRestart = input["includeGracefulRestart"];
	if (typeof input["includeColdScan"] === "boolean") out.includeColdScan = input["includeColdScan"];
	if (typeof input["skipAwaitingUserInput"] === "boolean") out.skipAwaitingUserInput = input["skipAwaitingUserInput"];
	if (typeof input["resumeSubagents"] === "boolean") out.resumeSubagents = input["resumeSubagents"];
	if (typeof input["maxSubagentDepth"] === "number" && Number.isFinite(input["maxSubagentDepth"])) out.maxSubagentDepth = clampInt(input["maxSubagentDepth"], 1, 10, DEFAULT_CONFIG.maxSubagentDepth);
	if (typeof input["startupDelaySeconds"] === "number" && Number.isFinite(input["startupDelaySeconds"])) out.startupDelaySeconds = clampInt(input["startupDelaySeconds"], 0, 120, DEFAULT_CONFIG.startupDelaySeconds);
	if (typeof input["staggerMs"] === "number" && Number.isFinite(input["staggerMs"])) out.staggerMs = clampInt(input["staggerMs"], 0, 3e4, DEFAULT_CONFIG.staggerMs);
	if (typeof input["maxConcurrentResumes"] === "number" && Number.isFinite(input["maxConcurrentResumes"])) out.maxConcurrentResumes = clampInt(input["maxConcurrentResumes"], 1, 10, DEFAULT_CONFIG.maxConcurrentResumes);
	if (typeof input["maxAgeMinutes"] === "number" && Number.isFinite(input["maxAgeMinutes"])) out.maxAgeMinutes = clampInt(input["maxAgeMinutes"], 1, 1440, DEFAULT_CONFIG.maxAgeMinutes);
	if (typeof input["maxAutoResumesPerSession"] === "number" && Number.isFinite(input["maxAutoResumesPerSession"])) out.maxAutoResumesPerSession = clampInt(input["maxAutoResumesPerSession"], 1, 10, DEFAULT_CONFIG.maxAutoResumesPerSession);
	if (typeof input["cooldownWindowMinutes"] === "number" && Number.isFinite(input["cooldownWindowMinutes"])) out.cooldownWindowMinutes = clampInt(input["cooldownWindowMinutes"], 1, 120, DEFAULT_CONFIG.cooldownWindowMinutes);
	if (typeof input["continuePrompt"] === "string") {
		const trimmed = input["continuePrompt"].trim();
		out.continuePrompt = trimmed.length > 0 ? trimmed.slice(0, 2e3) : DEFAULT_CONFIG.continuePrompt;
	}
	if (typeof input["subagentContinuePrompt"] === "string") {
		const trimmed = input["subagentContinuePrompt"].trim();
		out.subagentContinuePrompt = trimmed.length > 0 ? trimmed.slice(0, 2e3) : DEFAULT_CONFIG.subagentContinuePrompt;
	}
	if (isLocalePreference(input["locale"])) out.locale = input["locale"];
	if (isPanelLayout(input["panelLayout"])) out.panelLayout = input["panelLayout"];
	if (isPanelAccent(input["panelAccent"])) out.panelAccent = input["panelAccent"];
	return out;
}
/**
* Exported Cordis/Schemastery Config schema.
*
* Every field carries `.volatile()` so DSH Web, Desktop, and DSH-Go render
* live-editable controls that apply immediately without restarting the engine.
*/
const Config = z.object({
	enabled: z.boolean().default(DEFAULT_CONFIG.enabled).volatile().description("Automatically resume interrupted conversations and active goals after engine restarts."),
	resumeMode: z.union([
		z.const("all").description("Resume both interrupted turns and disarmed active goals"),
		z.const("turns-only").description("Resume interrupted conversation turns only"),
		z.const("goals-only").description("Re-arm disarmed active /goal sessions only")
	]).default(DEFAULT_CONFIG.resumeMode).volatile().description("Choose which interrupted work should be resumed automatically."),
	includeGracefulRestart: z.boolean().default(DEFAULT_CONFIG.includeGracefulRestart).volatile().description("Also resume turns interrupted by manual engine restarts or plugin reloads (aborted/disposed), not only crashes."),
	includeColdScan: z.boolean().default(DEFAULT_CONFIG.includeColdScan).volatile().description("Scan recent persisted sessions on startup even if the crash happened before live state was saved."),
	skipAwaitingUserInput: z.boolean().default(DEFAULT_CONFIG.skipAwaitingUserInput).volatile().description("Skip auto-resuming turns that were paused waiting for a command approval or user question."),
	resumeSubagents: z.boolean().default(DEFAULT_CONFIG.resumeSubagents).volatile().description("Also auto-resume interrupted continuable subagents and Agent Team teammates after restarts."),
	maxSubagentDepth: z.number().step(1).min(1).max(10).default(DEFAULT_CONFIG.maxSubagentDepth).volatile().description("Maximum subagent delegation depth to auto-resume (1 = direct children/teammates only)."),
	startupDelaySeconds: z.number().step(1).min(0).max(120).default(DEFAULT_CONFIG.startupDelaySeconds).volatile().description("Seconds to wait after engine startup so providers, plugins, and MCP servers finish initializing."),
	staggerMs: z.number().step(100).min(0).max(3e4).default(DEFAULT_CONFIG.staggerMs).volatile().description("Delay in milliseconds between resuming multiple conversations."),
	maxConcurrentResumes: z.number().step(1).min(1).max(10).default(DEFAULT_CONFIG.maxConcurrentResumes).volatile().description("Maximum number of conversations to resume in parallel on startup."),
	maxAgeMinutes: z.number().step(1).min(1).max(1440).default(DEFAULT_CONFIG.maxAgeMinutes).volatile().description("Only resume conversations that were active within the last N minutes."),
	maxAutoResumesPerSession: z.number().step(1).min(1).max(10).default(DEFAULT_CONFIG.maxAutoResumesPerSession).volatile().description("Crash-loop protection: stop auto-resuming a session after this many consecutive restarts within the cooldown window."),
	cooldownWindowMinutes: z.number().step(1).min(1).max(120).default(DEFAULT_CONFIG.cooldownWindowMinutes).volatile().description("Rolling time window in minutes for the consecutive-restart circuit breaker."),
	continuePrompt: z.string().role("textarea").default(DEFAULT_CONFIG.continuePrompt).volatile().description("Prompt sent to resume a normal interrupted conversation (not used when re-arming /goal)."),
	subagentContinuePrompt: z.string().role("textarea").default(DEFAULT_CONFIG.subagentContinuePrompt).volatile().description("Prompt sent to resume an interrupted continuable subagent or teammate."),
	locale: z.union([
		z.const("auto").description("Follow host / app language (defaults to English)"),
		z.const("en").description("English"),
		z.const("zh").description("简体中文"),
		z.const("ja").description("日本語"),
		z.const("ko").description("한국어"),
		z.const("es").description("Español"),
		z.const("fr").description("Français"),
		z.const("de").description("Deutsch"),
		z.const("ru").description("Русский")
	]).default(DEFAULT_CONFIG.locale).volatile().description("Language used by slash commands and the DSH-Go console."),
	panelLayout: z.union([z.const("tabs").description("Organized tabs (Overview / Activity / Customize)"), z.const("compact").description("Compact single-screen summary")]).default(DEFAULT_CONFIG.panelLayout).volatile().description("Layout style for the native DSH-Go console."),
	panelAccent: z.union([
		z.const("green").description("Emerald Green (default)"),
		z.const("app").description("Follow DSH-Go app theme color"),
		z.const("teal").description("Teal"),
		z.const("blue").description("Blue"),
		z.const("indigo").description("Indigo"),
		z.const("violet").description("Violet"),
		z.const("amber").description("Amber")
	]).default(DEFAULT_CONFIG.panelAccent).volatile().description("Accent color for the native DSH-Go console.")
}).i18n({
	en: {
		$description: "Automatically resume interrupted conversations and active goals after engine restarts.",
		enabled: "Automatically resume interrupted conversations and active goals after engine restarts.",
		resumeMode: "What to resume automatically after a restart (all, turns-only, or goals-only).",
		includeGracefulRestart: "Resume turns stopped by manual engine restarts or plugin reloads in addition to crashes.",
		includeColdScan: "Also inspect recent sessions on disk at startup in case a hard kill bypassed the live tracker.",
		skipAwaitingUserInput: "Skip sessions that were waiting on a command approval or ask_user_question prompt.",
		resumeSubagents: "Also auto-resume interrupted continuable subagents and Agent Team teammates.",
		maxSubagentDepth: "Maximum subagent delegation depth to auto-resume (1 = direct children only).",
		startupDelaySeconds: "Grace delay (seconds) after engine boot before resuming conversations.",
		staggerMs: "Spacing (ms) between resuming multiple conversations.",
		maxConcurrentResumes: "Maximum conversations resumed at once.",
		maxAgeMinutes: "Ignore interrupted sessions older than this many minutes.",
		maxAutoResumesPerSession: "Crash-loop guard: max consecutive auto-resumes per session before pausing it.",
		cooldownWindowMinutes: "Rolling window (minutes) for counting consecutive auto-resumes.",
		continuePrompt: "Continuation message sent to resume an interrupted chat turn.",
		subagentContinuePrompt: "Continuation message sent to resume an interrupted subagent or teammate.",
		locale: "Display language for commands and DSH-Go console.",
		panelLayout: "Layout style for the native DSH-Go mobile console (tabs or compact).",
		panelAccent: "Accent color for the native DSH-Go mobile console."
	},
	zh: {
		$description: "引擎重启后自动续跑被打断的对话，并重新激活运行中的长期目标。",
		enabled: "开启后，引擎重启或异常退出恢复时自动续跑被打断的对话与活跃目标。",
		resumeMode: "自动续跑范围：全部（对话+目标）、仅中断对话、或仅长期目标。",
		includeGracefulRestart: "手动点击“重启引擎”或重载插件导致的中断也自动续跑（不仅限于崩溃/OOM）。",
		includeColdScan: "启动时同时扫描磁盘上最近活跃的会话，防止进程被强杀来不及写状态。",
		skipAwaitingUserInput: "跳过重启前正停在“等待审批”或“等待用户回答问题”的对话。",
		resumeSubagents: "引擎重启后同时自动续跑被打断的可续跑子代理与团队成员（Teammate）。",
		maxSubagentDepth: "允许自动续跑的子代理最大嵌套深度（1 表示仅直接子代理/队友）。",
		startupDelaySeconds: "引擎启动后等待多少秒再开始续跑（等待模型、插件和 MCP 就绪）。",
		staggerMs: "同时恢复多个对话时的间隔时间（毫秒），避免并发请求风暴。",
		maxConcurrentResumes: "单次启动最多同时恢复的对话数量。",
		maxAgeMinutes: "仅恢复最近 N 分钟内仍有活动的被打断对话。",
		maxAutoResumesPerSession: "防重启循环保护：单个会话在冷却窗口内最多连续自动续跑几次。",
		cooldownWindowMinutes: "防循环熔断的滚动统计窗口（分钟）。",
		continuePrompt: "恢复普通被打断对话时发送给模型的续跑提示词（/goal 目标直接复用目标续跑）。",
		subagentContinuePrompt: "恢复被打断的子代理或团队成员时发送的续跑提示词。",
		locale: "命令与 DSH-Go 面板显示语言。",
		panelLayout: "DSH-Go 原生面板布局风格（分标签或精简单页）。",
		panelAccent: "DSH-Go 原生面板主题强调色。"
	},
	ja: {
		$description: "エンジン再起動後、中断された会話とアクティブな /goal 目標を自動的に再開します。",
		enabled: "再起動後に中断された会話と目標を自動で再開します。",
		resumeMode: "自動再開の対象（すべて、会話のみ、目標のみ）。",
		includeGracefulRestart: "クラッシュだけでなく手動再起動やプラグイン再読み込みによる中断も再開します。",
		includeColdScan: "強制終了時に備え、起動時にディスク上の最近のセッションもスキャンします。",
		skipAwaitingUserInput: "承認待ちや質問待ちだった会話はスキップします。",
		resumeSubagents: "再起動時に中断された継続可能なサブエージェントやチームメイトも自動再開します。",
		maxSubagentDepth: "自動再開するサブエージェントの最大ネスト深度（1 = 直接の子のみ）。",
		startupDelaySeconds: "起動後、再開を開始するまでの待機秒数。",
		staggerMs: "複数の会話を再開する際の間隔（ミリ秒）。",
		maxConcurrentResumes: "同時に再開する最大会話数。",
		maxAgeMinutes: "この分数より古い中断セッションは無視します。",
		maxAutoResumesPerSession: "ループ防止：連続自動再開の上限回数。",
		cooldownWindowMinutes: "ループ防止カウントの時間枠（分）。",
		continuePrompt: "中断された通常会話の再開時に送信するプロンプト。",
		subagentContinuePrompt: "中断されたサブエージェントやチームメイトの再開時に送信するプロンプト。",
		locale: "コマンドと DSH-Go パネルの表示言語。",
		panelLayout: "DSH-Go ネイティブパネルのレイアウト（タブ / コンパクト）。",
		panelAccent: "DSH-Go ネイティブパネルのアクセントカラー。"
	},
	ko: {
		$description: "엔진 재시작 후 중단된 대화와 활성 /goal 목표를 자동으로 이어갑니다.",
		enabled: "재시작 후 중단된 대화와 목표를 자동으로 재개합니다.",
		resumeMode: "자동 재개 대상(전체, 대화만, 목표만).",
		includeGracefulRestart: "강제 종료뿐 아니라 수동 재시작 및 플러그인 리로드로 중단된 대화도 재개합니다.",
		includeColdScan: "갑작스러운 종료에 대비해 시작 시 최근 저장된 세션도 검사합니다.",
		skipAwaitingUserInput: "승인 또는 사용자 질문 대기 중이던 대화는 건너뜁니다.",
		resumeSubagents: "재시작 시 중단된 지속형 서브에이전트와 팀원도 자동으로 재개합니다.",
		maxSubagentDepth: "자동 재개할 서브에이전트 최대 중첩 깊이(1 = 직속 자식만).",
		startupDelaySeconds: "엔진 시작 후 재개 전 대기 시간(초).",
		staggerMs: "여러 대화를 재개할 때의 간격(밀리초).",
		maxConcurrentResumes: "동시에 재개할 최대 대화 수.",
		maxAgeMinutes: "이 시간(분)보다 오래된 중단 세션은 무시합니다.",
		maxAutoResumesPerSession: "반복 재시작 방지: 세션당 최대 연속 자동 재개 횟수.",
		cooldownWindowMinutes: "회로 차단기 집계 시간 창(분).",
		continuePrompt: "중단된 일반 대화를 재개할 때 전송할 프롬프트.",
		subagentContinuePrompt: "중단된 서브에이전트나 팀원을 재개할 때 전송할 프롬프트.",
		locale: "명령어 및 DSH-Go 콘솔 표시 언어.",
		panelLayout: "DSH-Go 네이티브 패널 레이아웃(탭 또는 컴팩트).",
		panelAccent: "DSH-Go 네이티브 패널 강조 색상."
	},
	es: {
		$description: "Reanuda automáticamente conversaciones interrumpidas y metas /goal activas tras reiniciar el motor.",
		enabled: "Reanuda automáticamente conversaciones y metas tras reinicios del motor.",
		resumeMode: "Qué reanudar automáticamente (todo, solo turnos o solo metas).",
		includeGracefulRestart: "Incluir reinicios manuales o recargas de plugins además de cierres inesperados.",
		includeColdScan: "Analizar sesiones recientes en disco al iniciar por si un cierre brusco omitió el registro.",
		skipAwaitingUserInput: "Omitir turnos que esperaban aprobación o respuesta del usuario.",
		resumeSubagents: "Reanudar también subagentes continuables y compañeros de equipo interrumpidos.",
		maxSubagentDepth: "Profundidad máxima de subagentes a reanudar automáticamente.",
		startupDelaySeconds: "Espera inicial en segundos tras arrancar el motor.",
		staggerMs: "Intervalo en ms entre reanudaciones múltiples.",
		maxConcurrentResumes: "Máximo de conversaciones reanudadas simultáneamente.",
		maxAgeMinutes: "Ignorar sesiones interrumpidas más antiguas que estos minutos.",
		maxAutoResumesPerSession: "Protección anti-bucle: máximo de reanudaciones consecutivas por sesión.",
		cooldownWindowMinutes: "Ventana de tiempo (minutos) del protector anti-bucle.",
		continuePrompt: "Mensaje enviado para reanudar una conversación interrumpida.",
		subagentContinuePrompt: "Mensaje enviado para reanudar un subagente o compañero interrumpido.",
		locale: "Idioma de los comandos y la consola DSH-Go.",
		panelLayout: "Diseño de la consola nativa DSH-Go (pestañas o compacto).",
		panelAccent: "Color de acento de la consola nativa DSH-Go."
	},
	fr: {
		$description: "Reprend automatiquement les conversations interrompues et les objectifs /goal actifs après un redémarrage.",
		enabled: "Reprendre automatiquement les conversations et objectifs après redémarrage.",
		resumeMode: "Portée de reprise automatique (tout, tours seuls ou objectifs seuls).",
		includeGracefulRestart: "Inclure les redémarrages manuels et rechargements de plugins en plus des plantages.",
		includeColdScan: "Analyser les sessions récentes sur disque au démarrage.",
		skipAwaitingUserInput: "Ignorer les tours en attente de validation ou de réponse utilisateur.",
		resumeSubagents: "Reprendre aussi les sous-agents et coéquipiers continuables interrompus.",
		maxSubagentDepth: "Profondeur maximale de délégation des sous-agents à reprendre.",
		startupDelaySeconds: "Délai en secondes après démarrage avant de reprendre.",
		staggerMs: "Espacement en ms entre plusieurs reprises.",
		maxConcurrentResumes: "Nombre maximal de reprises simultanées.",
		maxAgeMinutes: "Ignorer les sessions interrompues plus anciennes que ce délai (minutes).",
		maxAutoResumesPerSession: "Protection anti-boucle : reprises consécutives max par session.",
		cooldownWindowMinutes: "Fenêtre glissante (minutes) du coupe-circuit.",
		continuePrompt: "Message envoyé pour reprendre un tour interrompu.",
		subagentContinuePrompt: "Message envoyé pour reprendre un sous-agent ou coéquipier interrompu.",
		locale: "Langue des commandes et de la console DSH-Go.",
		panelLayout: "Disposition de la console native DSH-Go (onglets ou compact).",
		panelAccent: "Couleur d’accent de la console native DSH-Go."
	},
	de: {
		$description: "Setzt unterbrochene Chats und aktive /goal-Ziele nach Engine-Neustarts automatisch fort.",
		enabled: "Unterbrochene Chats und Ziele nach Neustarts automatisch fortsetzen.",
		resumeMode: "Umfang der automatischen Wiederaufnahme (alle, nur Chats, nur Ziele).",
		includeGracefulRestart: "Auch bei manuellem Neustart oder Plugin-Reload fortsetzen.",
		includeColdScan: "Beim Start auch kürzliche Sitzungen auf der Festplatte prüfen.",
		skipAwaitingUserInput: "Chats überspringen, die auf Freigabe oder Nutzereingabe warteten.",
		resumeSubagents: "Auch unterbrochene fortsetzbare Subagenten und Teammitglieder automatisch fortsetzen.",
		maxSubagentDepth: "Maximale Verschachtelungstiefe für automatisch fortgesetzte Subagenten.",
		startupDelaySeconds: "Startverzögerung in Sekunden vor der Wiederaufnahme.",
		staggerMs: "Abstand in ms zwischen mehreren Wiederaufnahmen.",
		maxConcurrentResumes: "Maximale gleichzeitige Wiederaufnahmen.",
		maxAgeMinutes: "Unterbrochene Sitzungen älter als N Minuten ignorieren.",
		maxAutoResumesPerSession: "Schleifenschutz: max. automatische Neustarts pro Sitzung.",
		cooldownWindowMinutes: "Zeitfenster in Minuten für den Schleifenschutz.",
		continuePrompt: "Nachricht zum Fortsetzen eines unterbrochenen Chats.",
		subagentContinuePrompt: "Nachricht zum Fortsetzen eines unterbrochenen Subagenten oder Teammitglieds.",
		locale: "Anzeigesprache für Befehle und DSH-Go-Konsole.",
		panelLayout: "Layout der nativen DSH-Go-Konsole (Tabs oder Kompakt).",
		panelAccent: "Akzentfarbe der nativen DSH-Go-Konsole."
	},
	ru: {
		$description: "Автоматически продолжает прерванные чаты и активные цели /goal после перезапуска движка.",
		enabled: "Автоматически продолжать прерванные диалоги и цели после перезапуска.",
		resumeMode: "Что восстанавливать автоматически (всё, только чаты или только цели).",
		includeGracefulRestart: "Восстанавливать также после ручного перезапуска движка или плагинов.",
		includeColdScan: "Сканировать недавние сессии на диске при запуске.",
		skipAwaitingUserInput: "Пропускать чаты, ожидавшие подтверждения или ответа пользователя.",
		resumeSubagents: "Также автоматически продолжать прерванных продолжаемых субагентов и участников команды.",
		maxSubagentDepth: "Максимальная глубина вложенности субагентов для автопродолжения.",
		startupDelaySeconds: "Задержка (в секундах) после старта движка перед восстановлением.",
		staggerMs: "Интервал (мс) между запуском нескольких восстановлений.",
		maxConcurrentResumes: "Максимум одновременных восстановлений.",
		maxAgeMinutes: "Игнорировать прерванные сессии старше N минут.",
		maxAutoResumesPerSession: "Защита от цикла: максимум подряд автоперезапусков на сессию.",
		cooldownWindowMinutes: "Окно времени (в минутах) для счётчика защиты от цикла.",
		continuePrompt: "Сообщение для продолжения прерванного диалога.",
		subagentContinuePrompt: "Сообщение для продолжения прерванного субагента или участника команды.",
		locale: "Язык команд и панели DSH-Go.",
		panelLayout: "Стиль панели DSH-Go (вкладки или компактный вид).",
		panelAccent: "Цвет акцента панели DSH-Go."
	}
});
// src/dshgo-panel.ts
const ACCENT_LABELS = {
	en: {
		green: "Emerald (Default)",
		app: "Match App Theme",
		teal: "Teal",
		blue: "Blue",
		indigo: "Indigo",
		violet: "Violet",
		amber: "Amber"
	},
	zh: {
		green: "翡翠绿（默认）",
		app: "跟随 App 主题色",
		teal: "松石青",
		blue: "雾海蓝",
		indigo: "靛青蓝",
		violet: "暮光紫",
		amber: "琥珀金"
	},
	ja: {
		green: "エメラルド（標準）",
		app: "アプリテーマに合わせる",
		teal: "ティール",
		blue: "ブルー",
		indigo: "インディゴ",
		violet: "バイオレット",
		amber: "アンバー"
	},
	ko: {
		green: "에메랄드 (기본)",
		app: "앱 테마 따르기",
		teal: "청록",
		blue: "블루",
		indigo: "인디고",
		violet: "바이올렛",
		amber: "앰버"
	},
	es: {
		green: "Esmeralda (Predeterminado)",
		app: "Tema de la app",
		teal: "Verde azulado",
		blue: "Azul",
		indigo: "Índigo",
		violet: "Violeta",
		amber: "Ámbar"
	},
	fr: {
		green: "Émeraude (Par défaut)",
		app: "Thème de l’app",
		teal: "Sarcelle",
		blue: "Bleu",
		indigo: "Indigo",
		violet: "Violet",
		amber: "Ambre"
	},
	de: {
		green: "Smaragd (Standard)",
		app: "App-Design folgen",
		teal: "Petrol",
		blue: "Blau",
		indigo: "Indigo",
		violet: "Violett",
		amber: "Bernstein"
	},
	ru: {
		green: "Изумрудный (по умолч.)",
		app: "Тема приложения",
		teal: "Бирюзовый",
		blue: "Синий",
		indigo: "Индиго",
		violet: "Фиолетовый",
		amber: "Янтарный"
	}
};
const ACCENT_ORDER = [
	"green",
	"app",
	"teal",
	"blue",
	"indigo",
	"violet",
	"amber"
];
function accentOptions(locale) {
	const labels = ACCENT_LABELS[locale] ?? ACCENT_LABELS.en;
	return ACCENT_ORDER.map((value) => ({
		value,
		label: labels[value]
	}));
}
function panelLocale(deps, caps, scope, event) {
	const pref = deps.engine.getStatus().config.locale;
	if (isHostLocale(pref)) return pref;
	for (const candidate of [
		caps?.locale,
		event?.locale,
		scope?.locale
	]) if (typeof candidate === "string" && candidate.trim().length > 0) return resolveHostLocale(candidate);
	return pickLocale(pref, deps.getLocale());
}
function formatOutcome(locale, outcome) {
	switch (outcome) {
		case "resumed-turn": return {
			label: t(locale, "outcomeResumedTurn"),
			tone: "good",
			icon: "play"
		};
		case "rearmed-goal": return {
			label: t(locale, "outcomeRearmedGoal"),
			tone: "good",
			icon: "goal"
		};
		case "woke-inbox": return {
			label: t(locale, "outcomeWokeInbox"),
			tone: "good",
			icon: "send"
		};
		case "circuit-broken": return {
			label: t(locale, "outcomeCircuitBroken"),
			tone: "warn",
			icon: "warning"
		};
		case "failed": return {
			label: t(locale, "outcomeFailed"),
			tone: "bad",
			icon: "error"
		};
		case "skipped-archived": return {
			label: t(locale, "outcomeSkippedArchived"),
			tone: "muted",
			icon: "archive"
		};
		case "skipped-paused": return {
			label: t(locale, "outcomeSkippedPaused"),
			tone: "muted",
			icon: "pause"
		};
		case "skipped-awaiting-input": return {
			label: t(locale, "outcomeSkippedAwaiting"),
			tone: "info",
			icon: "question"
		};
		case "skipped-stale": return {
			label: t(locale, "outcomeSkippedStale"),
			tone: "muted",
			icon: "clock"
		};
		case "skipped-mode": return {
			label: t(locale, "outcomeSkippedMode"),
			tone: "muted",
			icon: "settings"
		};
		case "skipped-busy": return {
			label: t(locale, "outcomeSkippedBusy"),
			tone: "info",
			icon: "running"
		};
		case "skipped-no-work": return {
			label: t(locale, "outcomeSkippedNoWork"),
			tone: "muted",
			icon: "check"
		};
	}
}
function shortTime(ts, now, locale) {
	const sec = Math.max(0, Math.floor((now - ts) / 1e3));
	const min = Math.floor(sec / 60);
	const hr = Math.floor(min / 60);
	const day = Math.floor(hr / 24);
	switch (locale) {
		case "zh": return sec < 60 ? `${sec}秒前` : min < 60 ? `${min}分钟前` : hr < 24 ? `${hr}小时前` : `${day}天前`;
		case "ja": return sec < 60 ? `${sec}秒前` : min < 60 ? `${min}分前` : hr < 24 ? `${hr}時間前` : `${day}日前`;
		case "ko": return sec < 60 ? `${sec}초 전` : min < 60 ? `${min}분 전` : hr < 24 ? `${hr}시간 전` : `${day}일 전`;
		case "es": return sec < 60 ? `hace ${sec}s` : min < 60 ? `hace ${min}m` : hr < 24 ? `hace ${hr}h` : `hace ${day}d`;
		case "fr": return sec < 60 ? `il y a ${sec}s` : min < 60 ? `il y a ${min}m` : hr < 24 ? `il y a ${hr}h` : `il y a ${day}j`;
		case "de": return sec < 60 ? `vor ${sec}s` : min < 60 ? `vor ${min}m` : hr < 24 ? `vor ${hr}h` : `vor ${day}T`;
		case "ru": return sec < 60 ? `${sec}с назад` : min < 60 ? `${min}м назад` : hr < 24 ? `${hr}ч назад` : `${day}д назад`;
		default: return sec < 60 ? `${sec}s ago` : min < 60 ? `${min}m ago` : hr < 24 ? `${hr}h ago` : `${day}d ago`;
	}
}
function buildPanelData(status, locale, scope, now = Date.now()) {
	const c = status.config;
	const sid = scope?.sessionId;
	const currentPaused = sid !== void 0 && status.pausedSessions.includes(sid);
	const currentBroken = sid !== void 0 && status.circuitBrokenSessions.some((b) => b.sessionId === sid);
	const trackedItems = status.trackedSessions.slice(0, 8).map((rec) => ({
		icon: rec.hadArmedGoal ? "goal" : "running",
		tone: "info",
		title: rec.title ?? rec.sessionId.slice(0, 22),
		subtitle: rec.hadArmedGoal ? t(locale, "modeGoalsOnly") : t(locale, "metricTracked"),
		trailing: shortTime(rec.updatedAt, now, locale)
	}));
	const historyItems = status.history.slice(0, 10).map((entry) => {
		const vis = formatOutcome(locale, entry.outcome);
		return {
			icon: vis.icon,
			tone: vis.tone,
			title: entry.title ?? entry.sessionId.slice(0, 22),
			subtitle: entry.detail !== void 0 ? `${vis.label} · ${entry.detail}` : vis.label,
			trailing: shortTime(entry.at, now, locale)
		};
	});
	const statusLabel = c.enabled ? t(locale, "statusOn") : t(locale, "statusOff");
	const statusPill = c.enabled ? `● ${statusLabel.toUpperCase()}` : `○ ${statusLabel.toUpperCase()}`;
	const statusColor = c.enabled ? "green" : "gray";
	const lastBootText = status.lastBoot !== void 0 ? `${status.lastBoot.resumed} ${t(locale, "metricResumed").toLowerCase()} · ${shortTime(status.lastBoot.completedAt ?? status.lastBoot.startedAt, now, locale)}` : "—";
	const policyItems = [
		{
			label: t(locale, "kvPolicyLabel"),
			value: `${c.startupDelaySeconds}s · max ${c.maxConcurrentResumes}`
		},
		{
			label: t(locale, "kvGuardLabel"),
			value: `${c.maxAutoResumesPerSession} / ${c.cooldownWindowMinutes}m`,
			tone: status.circuitBrokenSessions.length > 0 ? "warn" : "good"
		},
		{
			label: t(locale, "kvLastBootLabel"),
			value: lastBootText
		}
	];
	const webUtilityRows = [{
		icon: "web",
		title: t(locale, "openWebTitle"),
		subtitle: t(locale, "openWebSub"),
		action: "openWeb"
	}];
	return {
		enabled: c.enabled,
		resumeMode: c.resumeMode,
		includeGracefulRestart: c.includeGracefulRestart,
		includeColdScan: c.includeColdScan,
		skipAwaitingUserInput: c.skipAwaitingUserInput,
		resumeSubagents: c.resumeSubagents,
		maxSubagentDepth: c.maxSubagentDepth,
		startupDelaySeconds: c.startupDelaySeconds,
		maxConcurrentResumes: c.maxConcurrentResumes,
		maxAutoResumesPerSession: c.maxAutoResumesPerSession,
		panelLayout: c.panelLayout,
		panelAccent: c.panelAccent,
		heroTitleFallback: `${t(locale, "title")} · ${statusLabel}`,
		statusPill,
		statusColor,
		statusLabel,
		statusTone: c.enabled ? "good" : "muted",
		subtitle: c.enabled ? t(locale, "panelSubtitleOn") : t(locale, "panelSubtitleOff"),
		trackedCount: status.trackedSessions.length,
		resumedCount: status.lastBoot?.resumed ?? 0,
		breakerCount: status.circuitBrokenSessions.length,
		breakerTone: status.circuitBrokenSessions.length > 0 ? "warn" : "info",
		policySummary: `Delay ${c.startupDelaySeconds}s · Max ${c.maxConcurrentResumes} · Guard ${c.maxAutoResumesPerSession}/${c.cooldownWindowMinutes}m`,
		policyItems,
		chatIncluded: !currentPaused,
		chatNote: currentBroken ? t(locale, "chatCircuitBroken") : currentPaused ? t(locale, "chatExcluded") : t(locale, "chatIncluded"),
		chatNoteColor: currentBroken ? "amber" : currentPaused ? "gray" : "green",
		chatNoteTone: currentBroken ? "warn" : currentPaused ? "muted" : "good",
		trackedItems,
		historyItems,
		webUtilityRows
	};
}
function buildPanelView(locale, scope, options) {
	const enabled = options?.enabled ?? true;
	const layout = options?.panelLayout ?? "tabs";
	const accent = options?.panelAccent ?? "green";
	const hasSession = scope?.sessionId !== void 0 && scope.sessionId.length > 0;
	const heroCard = {
		type: "stack",
		style: {
			card: "tinted",
			background: enabled ? "accent" : "gray",
			padding: "M",
			gap: "S"
		},
		children: [
			{
				type: "text",
				text: { $: "data.heroTitleFallback" },
				style: {
					size: "body",
					weight: "bold",
					maxLines: 1
				},
				spans: [
					{
						text: t(locale, "title"),
						weight: "bold"
					},
					{ text: "  " },
					{
						text: { $: "data.statusPill" },
						weight: "semibold",
						mono: true,
						color: { $: "data.statusColor" },
						background: { $: "data.statusColor" }
					}
				]
			},
			{
				type: "text",
				text: { $: "data.subtitle" },
				tone: "muted",
				style: {
					size: "caption",
					maxLines: 2
				}
			},
			{
				type: "row",
				style: {
					columns: [
						1,
						1,
						1
					],
					gap: "S"
				},
				children: [
					{
						type: "metric",
						label: t(locale, "metricTracked"),
						value: { $: "data.trackedCount" },
						tone: "info"
					},
					{
						type: "metric",
						label: t(locale, "metricResumed"),
						value: { $: "data.resumedCount" },
						tone: "good"
					},
					{
						type: "metric",
						label: t(locale, "metricBreakers"),
						value: { $: "data.breakerCount" },
						tone: { $: "data.breakerTone" }
					}
				]
			}
		]
	};
	const modeOptions = [
		{
			value: "all",
			label: t(locale, "modeShortAll")
		},
		{
			value: "turns-only",
			label: t(locale, "modeShortTurns")
		},
		{
			value: "goals-only",
			label: t(locale, "modeShortGoals")
		}
	];
	const quickControlChildren = [{
		type: "toggle",
		label: t(locale, "toggleEnabled"),
		bind: "data.enabled",
		onChange: "setEnabled"
	}, {
		type: "segmented",
		label: t(locale, "labelResumeScope"),
		bind: "data.resumeMode",
		options: modeOptions,
		onChange: "setMode"
	}];
	if (hasSession) quickControlChildren.push({ type: "divider" }, {
		type: "toggle",
		label: t(locale, "toggleThisChat"),
		bind: "data.chatIncluded",
		onChange: "setChatIncluded"
	}, {
		type: "text",
		text: { $: "data.chatNote" },
		style: {
			size: "caption",
			color: { $: "data.chatNoteColor" },
			maxLines: 2
		}
	});
	const quickControlCard = {
		type: "stack",
		style: {
			card: "surface",
			padding: "M",
			gap: "S"
		},
		children: quickControlChildren
	};
	const layoutControl = {
		type: "segmented",
		label: t(locale, "labelLayout"),
		bind: "data.panelLayout",
		options: [{
			value: "tabs",
			label: t(locale, "layoutTabs")
		}, {
			value: "compact",
			label: t(locale, "layoutCompact")
		}],
		onChange: "setPanelLayout"
	};
	const accentControl = {
		type: "select",
		label: t(locale, "labelAccent"),
		bind: "data.panelAccent",
		options: accentOptions(locale),
		onChange: "setPanelAccent"
	};
	if (layout === "compact") return {
		v: 2,
		accent,
		type: "stack",
		title: t(locale, "title"),
		style: { gap: "M" },
		children: [
			heroCard,
			quickControlCard,
			{
				type: "actions",
				items: [{
					label: t(locale, "actionScanNow"),
					action: "scanNow",
					icon: "restart"
				}, {
					label: t(locale, "actionResetBreakers"),
					action: "resetBreakers",
					icon: "refresh"
				}]
			},
			{
				type: "text",
				text: t(locale, "sectionHistory"),
				style: {
					size: "body",
					weight: "semibold"
				}
			},
			{
				type: "list",
				items: { $: "data.historyItems" }
			},
			{
				type: "collapsible",
				label: t(locale, "labelDisplaySection"),
				expanded: false,
				children: [
					layoutControl,
					accentControl,
					{
						type: "toggle",
						label: t(locale, "toggleGraceful"),
						bind: "data.includeGracefulRestart",
						onChange: "setGraceful"
					},
					{
						type: "toggle",
						label: t(locale, "toggleSkipAwaiting"),
						bind: "data.skipAwaitingUserInput",
						onChange: "setSkipAwaiting"
					},
					{
						type: "toggle",
						label: t(locale, "toggleResumeSubagents"),
						bind: "data.resumeSubagents",
						onChange: "setResumeSubagents"
					},
					{
						type: "list",
						items: { $: "data.webUtilityRows" }
					}
				]
			}
		]
	};
	const overviewTabChildren = [
		quickControlCard,
		{
			type: "actions",
			items: [{
				label: t(locale, "actionScanNow"),
				action: "scanNow",
				icon: "restart"
			}, {
				label: t(locale, "actionResetBreakers"),
				action: "resetBreakers",
				icon: "refresh"
			}]
		},
		{
			type: "text",
			text: t(locale, "sectionTracked"),
			style: {
				size: "body",
				weight: "semibold"
			}
		},
		{
			type: "list",
			items: { $: "data.trackedItems" }
		}
	];
	const activityTabChildren = [
		{
			type: "stack",
			style: {
				card: "surface",
				padding: "M",
				gap: "S"
			},
			children: [{
				type: "keyValue",
				items: { $: "data.policyItems" }
			}]
		},
		{
			type: "list",
			items: { $: "data.historyItems" }
		},
		{
			type: "actions",
			items: [{
				label: t(locale, "actionScanNow"),
				action: "scanNow",
				icon: "restart"
			}, {
				label: t(locale, "actionClearHistory"),
				action: "clearHistory",
				icon: "clear"
			}]
		}
	];
	const customizeTabChildren = [
		{
			type: "stack",
			style: {
				card: "surface",
				padding: "M",
				gap: "S"
			},
			children: [
				{
					type: "text",
					text: t(locale, "labelDisplaySection"),
					style: {
						size: "body",
						weight: "semibold"
					}
				},
				layoutControl,
				accentControl
			]
		},
		{
			type: "stack",
			style: {
				card: "surface",
				padding: "M",
				gap: "S"
			},
			children: [
				{
					type: "text",
					text: t(locale, "labelBehaviorSection"),
					style: {
						size: "body",
						weight: "semibold"
					}
				},
				{
					type: "toggle",
					label: t(locale, "toggleGraceful"),
					bind: "data.includeGracefulRestart",
					onChange: "setGraceful"
				},
				{
					type: "toggle",
					label: t(locale, "toggleSkipAwaiting"),
					bind: "data.skipAwaitingUserInput",
					onChange: "setSkipAwaiting"
				},
				{
					type: "toggle",
					label: t(locale, "toggleColdScan"),
					bind: "data.includeColdScan",
					onChange: "setColdScan"
				},
				{
					type: "toggle",
					label: t(locale, "toggleResumeSubagents"),
					bind: "data.resumeSubagents",
					onChange: "setResumeSubagents"
				}
			]
		},
		{
			type: "collapsible",
			label: t(locale, "labelTimingSection"),
			expanded: false,
			children: [
				{
					type: "stepper",
					label: t(locale, "labelStartupDelay"),
					bind: "data.startupDelaySeconds",
					min: 0,
					max: 60,
					step: 1,
					onChange: "setStartupDelay"
				},
				{
					type: "stepper",
					label: t(locale, "labelMaxConcurrent"),
					bind: "data.maxConcurrentResumes",
					min: 1,
					max: 10,
					step: 1,
					onChange: "setMaxConcurrent"
				},
				{
					type: "stepper",
					label: t(locale, "labelMaxGuard"),
					bind: "data.maxAutoResumesPerSession",
					min: 1,
					max: 10,
					step: 1,
					onChange: "setMaxGuard"
				},
				{
					type: "stepper",
					label: t(locale, "labelMaxSubagentDepth"),
					bind: "data.maxSubagentDepth",
					min: 1,
					max: 10,
					step: 1,
					onChange: "setMaxSubagentDepth"
				}
			]
		},
		{
			type: "list",
			items: { $: "data.webUtilityRows" }
		}
	];
	return {
		v: 2,
		accent,
		type: "stack",
		title: t(locale, "title"),
		style: { gap: "M" },
		children: [heroCard, {
			type: "tabs",
			items: [
				{
					label: t(locale, "tabOverview"),
					children: overviewTabChildren
				},
				{
					label: t(locale, "tabActivity"),
					children: activityTabChildren
				},
				{
					label: t(locale, "tabCustomize"),
					children: customizeTabChildren
				}
			]
		}]
	};
}
function readBoolArg(event) {
	const v = event?.value;
	if (v === void 0) return void 0;
	if (typeof v["value"] === "boolean") return v["value"];
	if (typeof v["checked"] === "boolean") return v["checked"];
}
function readNumberArg(event) {
	const raw = event?.value?.["value"];
	return typeof raw === "number" && Number.isFinite(raw) ? raw : void 0;
}
function viewFingerprint(cfg) {
	return `${cfg.enabled ? "1" : "0"}:${cfg.panelLayout}:${cfg.panelAccent}`;
}
/** Register the native DSH-Go View v2 console strictly inside `ctx.inject(['dshGo'])`. */
function registerDshGoPanel(ctx, deps) {
	ctx.inject(["dshGo"], (goCtx) => {
		const dshGo = goCtx.dshGo;
		if (dshGo === void 0 || typeof dshGo.panel !== "function") return;
		const disposer = dshGo.panel(DSHGO_PANEL_ID, {
			view: (scope, caps) => {
				const cfg = deps.engine.getStatus().config;
				return buildPanelView(panelLocale(deps, caps, scope), scope, {
					enabled: cfg.enabled,
					panelLayout: cfg.panelLayout,
					panelAccent: cfg.panelAccent
				});
			},
			data: (scope, emit, caps) => {
				let lastFp = viewFingerprint(deps.engine.getStatus().config);
				const push = () => {
					const status = deps.engine.getStatus();
					emit(buildPanelData(status, panelLocale(deps, caps, scope), scope));
					const nextFp = viewFingerprint(status.config);
					if (nextFp !== lastFp) {
						lastFp = nextFp;
						try {
							dshGo.refresh?.(DSHGO_PANEL_ID, scope);
						} catch {}
					}
				};
				push();
				return deps.engine.subscribe(push);
			},
			actions: {
				setEnabled: async (scope, event) => {
					const locale = panelLocale(deps, void 0, scope, event);
					const next = readBoolArg(event) ?? !deps.engine.getStatus().config.enabled;
					await deps.updateConfig({ enabled: next });
					return {
						refresh: true,
						patch: buildPanelData(deps.engine.getStatus(), locale, scope)
					};
				},
				setMode: async (scope, event) => {
					const raw = event?.value?.["value"];
					if (!isResumeMode(raw)) return {};
					const mode = raw;
					await deps.updateConfig({ resumeMode: mode });
					const locale = panelLocale(deps, void 0, scope, event);
					return { patch: buildPanelData(deps.engine.getStatus(), locale, scope) };
				},
				setGraceful: async (scope, event) => {
					const next = readBoolArg(event) ?? !deps.engine.getStatus().config.includeGracefulRestart;
					await deps.updateConfig({ includeGracefulRestart: next });
					return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, void 0, scope, event), scope) };
				},
				setSkipAwaiting: async (scope, event) => {
					const next = readBoolArg(event) ?? !deps.engine.getStatus().config.skipAwaitingUserInput;
					await deps.updateConfig({ skipAwaitingUserInput: next });
					return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, void 0, scope, event), scope) };
				},
				setColdScan: async (scope, event) => {
					const next = readBoolArg(event) ?? !deps.engine.getStatus().config.includeColdScan;
					await deps.updateConfig({ includeColdScan: next });
					return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, void 0, scope, event), scope) };
				},
				setResumeSubagents: async (scope, event) => {
					const next = readBoolArg(event) ?? !deps.engine.getStatus().config.resumeSubagents;
					await deps.updateConfig({ resumeSubagents: next });
					return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, void 0, scope, event), scope) };
				},
				setMaxSubagentDepth: async (scope, event) => {
					const n = readNumberArg(event);
					if (n === void 0) return {};
					await deps.updateConfig({ maxSubagentDepth: Math.min(10, Math.max(1, Math.round(n))) });
					return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, void 0, scope, event), scope) };
				},
				setStartupDelay: async (scope, event) => {
					const n = readNumberArg(event);
					if (n === void 0) return {};
					await deps.updateConfig({ startupDelaySeconds: Math.min(60, Math.max(0, Math.round(n))) });
					return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, void 0, scope, event), scope) };
				},
				setMaxConcurrent: async (scope, event) => {
					const n = readNumberArg(event);
					if (n === void 0) return {};
					await deps.updateConfig({ maxConcurrentResumes: Math.min(10, Math.max(1, Math.round(n))) });
					return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, void 0, scope, event), scope) };
				},
				setMaxGuard: async (scope, event) => {
					const n = readNumberArg(event);
					if (n === void 0) return {};
					await deps.updateConfig({ maxAutoResumesPerSession: Math.min(10, Math.max(1, Math.round(n))) });
					return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, void 0, scope, event), scope) };
				},
				setPanelLayout: async (scope, event) => {
					const raw = event?.value?.["value"];
					if (!isPanelLayout(raw)) return {};
					await deps.updateConfig({ panelLayout: raw });
					return {
						refresh: true,
						patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, void 0, scope, event), scope)
					};
				},
				setPanelAccent: async (scope, event) => {
					const raw = event?.value?.["value"];
					if (!isPanelAccent(raw)) return {};
					await deps.updateConfig({ panelAccent: raw });
					return {
						refresh: true,
						patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, void 0, scope, event), scope)
					};
				},
				scanNow: async (scope, event) => {
					const locale = panelLocale(deps, void 0, scope, event);
					const summary = await deps.engine.scanAndResume("manual");
					return {
						patch: buildPanelData(deps.engine.getStatus(), locale, scope),
						toast: t(locale, "toastScanned", {
							resumed: summary.resumed,
							skipped: summary.skipped + summary.circuitBroken
						})
					};
				},
				resetBreakers: async (scope, event) => {
					const locale = panelLocale(deps, void 0, scope, event);
					const count = await deps.engine.resetCircuitBreakers();
					return {
						patch: buildPanelData(deps.engine.getStatus(), locale, scope),
						toast: t(locale, "toastBreakersReset", { count })
					};
				},
				clearHistory: async (scope, event) => {
					const locale = panelLocale(deps, void 0, scope, event);
					await deps.engine.clearHistory();
					return {
						patch: buildPanelData(deps.engine.getStatus(), locale, scope),
						toast: t(locale, "toastHistoryCleared")
					};
				},
				setChatIncluded: async (scope, event) => {
					const sid = scope?.sessionId;
					if (sid === void 0 || sid.length === 0) return {};
					const locale = panelLocale(deps, void 0, scope, event);
					const include = readBoolArg(event) ?? deps.engine.getStatus().pausedSessions.includes(sid);
					await deps.engine.setSessionPaused(sid, !include);
					return { patch: buildPanelData(deps.engine.getStatus(), locale, scope) };
				},
				openWeb: (scope, event) => ({
					open: "web",
					toast: t(panelLocale(deps, void 0, scope, event), "toastOpenWeb")
				})
			}
		});
		if (typeof disposer === "function") goCtx.effect(() => disposer, "dsh-auto-resume:dshgo-panel");
	});
}
// src/analyzer.ts
/**
* Pure, deterministic session event-log analyzer.
*
* Examines a DSH session's immutable header and ordered event log to decide:
* - whether it is a top-level user conversation (never a child subagent),
* - whether its latest turn was interrupted by a crash (`unclosed-turn` /
*   `interrupted-turn`) or a graceful engine restart (`disposed-turn`),
* - whether it has a durable active `/goal` that was disarmed by restart,
* - whether the interrupted turn was paused awaiting human approval/questions.
*
* Zero I/O, zero Cordis dependency — trivially unit-testable.
*
* @module dsh-auto-resume/analyzer
*/
function isRecord$2(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function asString(value) {
	return typeof value === "string" && value.length > 0 ? value : void 0;
}
function asNumber(value) {
	return typeof value === "number" && Number.isFinite(value) ? value : void 0;
}
/** Whether a session header represents a delegated subagent rather than a top-level conversation. */
function isSubagentHeader(header) {
	if (header.origin === "subagent") return true;
	if (typeof header.delegationDepth === "number" && header.delegationDepth > 0) return true;
	return false;
}
/** Whether a `turn/end` event's `reason` represents a host shutdown/restart interruption. */
function classifyTurnEndReason(reason) {
	if (!isRecord$2(reason)) return "none";
	const kind = reason["kind"];
	if (kind === "interrupted") return "interrupted-turn";
	if (kind === "aborted") {
		const inner = reason["reason"];
		if (isRecord$2(inner) && inner["kind"] === "disposed") return "disposed-turn";
	}
	return "none";
}
/** Whether a `user/message` payload was authored by this plugin. */
function isAutoResumeMessageData(data) {
	if (!isRecord$2(data)) return false;
	const source = data["source"];
	if (!isRecord$2(source)) return false;
	if (source["autoResume"] === true || source["kind"] === "auto-resume") return true;
	const rpcId = source["rpcId"];
	return typeof rpcId === "string" && rpcId.startsWith("dsh-auto-resume:");
}
/** Whether a `user/message` payload represents genuine human input (clears crash-loop breaker). */
function isHumanUserMessageData(data) {
	if (!isRecord$2(data)) return false;
	const source = data["source"];
	if (!isRecord$2(source)) return false;
	return source["kind"] === "user" && !isAutoResumeMessageData(data);
}
const QUESTION_TOOL_NAMES = /* @__PURE__ */ new Set(["ask_user_question", "ask_user"]);
function extractFirstTextSnippet(data) {
	const content = data["content"];
	let raw = "";
	if (typeof content === "string") raw = content;
	else if (Array.isArray(content)) {
		for (const part of content) if (isRecord$2(part) && part["type"] === "text" && typeof part["text"] === "string") {
			raw = part["text"];
			break;
		}
	}
	const clean = raw.replace(/\s+/g, " ").trim();
	if (clean.length === 0) return void 0;
	return clean.length <= 44 ? clean : `${clean.slice(0, 43)}…`;
}
/** Analyze a session's header and ordered event log to determine recovery eligibility. */
function analyzeSessionLog(header, events, options) {
	const sessionId = header.id;
	let lastActivityAt = asNumber(header.createdAt) ?? 0;
	let lastSeq = -1;
	let title;
	let fallbackTitle;
	let descriptorLabel;
	let subagentMode;
	const subagent = isSubagentHeader(header);
	const parentSession = asString(header.parentSession);
	const delegationDepth = subagent ? typeof header.delegationDepth === "number" && header.delegationDepth > 0 ? header.delegationDepth : 1 : void 0;
	const subagentMeta = subagent ? {
		isSubagent: true,
		...parentSession !== void 0 ? { parentSession } : {},
		...delegationDepth !== void 0 ? { delegationDepth } : {}
	} : {};
	if (subagent) {
		if (options?.resumeSubagents !== true) return {
			sessionId,
			eligible: false,
			ineligibleReason: "subagent",
			...subagentMeta,
			interruption: "none",
			hasInterruptedTurn: false,
			hasResumableGoal: false,
			awaitingUserInput: false,
			lastActivityAt,
			lastSeq,
			lastUserMessageWasAutoResume: false,
			lastTurn: 0
		};
		const maxDepth = options.maxSubagentDepth ?? 3;
		if (delegationDepth !== void 0 && delegationDepth > maxDepth) return {
			sessionId,
			eligible: false,
			ineligibleReason: "subagent-depth",
			...subagentMeta,
			interruption: "none",
			hasInterruptedTurn: false,
			hasResumableGoal: false,
			awaitingUserInput: false,
			lastActivityAt,
			lastSeq,
			lastUserMessageWasAutoResume: false,
			lastTurn: 0
		};
	}
	let sawAnyTurn = false;
	let openTurn = false;
	let lastTurn = 0;
	let lastTurnEndKind = "none";
	const openApprovals = /* @__PURE__ */ new Set();
	const openQuestions = /* @__PURE__ */ new Set();
	let lastInterruptedAwaitingUser = false;
	let goal;
	let lastUserMessageWasAutoResume = false;
	let lastHumanMessageAt;
	for (let i = 0; i < events.length; i++) {
		const event = events[i];
		if (event === void 0) continue;
		const seq = asNumber(event.seq) ?? i;
		if (seq > lastSeq) lastSeq = seq;
		const time = asNumber(event.time);
		if (time !== void 0 && time > lastActivityAt) lastActivityAt = time;
		const data = isRecord$2(event.data) ? event.data : void 0;
		switch (event.type) {
			case "subagent/descriptor":
				if (subagentMode === void 0 && data !== void 0) {
					const mode = data["mode"];
					if (mode === "continuable" || mode === "one-shot" || mode === "external" || mode === "unknown") subagentMode = mode;
					const lbl = asString(data["label"])?.trim();
					if (lbl !== void 0 && lbl.length > 0 && descriptorLabel === void 0) descriptorLabel = lbl.length <= 44 ? lbl : `${lbl.slice(0, 43)}…`;
				}
				break;
			case "session/title": {
				const nextTitle = asString(data?.["title"])?.trim();
				if (nextTitle !== void 0 && nextTitle.length > 0) title = nextTitle;
				break;
			}
			case "turn/start": {
				sawAnyTurn = true;
				openTurn = true;
				const turnNum = asNumber(data?.["turn"]);
				if (turnNum !== void 0) lastTurn = turnNum;
				else lastTurn += 1;
				lastTurnEndKind = "none";
				openApprovals.clear();
				openQuestions.clear();
				lastInterruptedAwaitingUser = false;
				break;
			}
			case "turn/end": {
				const reasonKind = classifyTurnEndReason(data?.["reason"]);
				const wasAwaiting = openApprovals.size > 0 || openQuestions.size > 0;
				openTurn = false;
				lastTurnEndKind = reasonKind;
				lastInterruptedAwaitingUser = reasonKind !== "none" && wasAwaiting;
				openApprovals.clear();
				openQuestions.clear();
				break;
			}
			case "approval/asked": {
				const callId = asString(data?.["callId"]) ?? asString(data?.["id"]) ?? `seq:${seq}`;
				openApprovals.add(callId);
				break;
			}
			case "approval/decided": {
				const callId = asString(data?.["callId"]) ?? asString(data?.["id"]);
				if (callId !== void 0) openApprovals.delete(callId);
				else openApprovals.clear();
				break;
			}
			case "tool/call": {
				const name = asString(data?.["name"]);
				const callId = asString(data?.["callId"]) ?? asString(data?.["id"]);
				if (name !== void 0 && QUESTION_TOOL_NAMES.has(name) && callId !== void 0) openQuestions.add(callId);
				break;
			}
			case "tool/result": {
				const callId = asString(data?.["callId"]) ?? asString(data?.["toolCallId"]);
				if (callId !== void 0) {
					openQuestions.delete(callId);
					openApprovals.delete(callId);
				}
				break;
			}
			case "goal/change":
				if (data === void 0) break;
				if (data["operation"] === "clear") goal = void 0;
				else if (isRecord$2(data["goal"])) {
					const g = data["goal"];
					const id = asString(g["id"]);
					const revision = asNumber(g["revision"]);
					const objective = asString(g["objective"]);
					const phase = g["phase"];
					const maxGoalRounds = asNumber(g["maxGoalRounds"]) ?? 256;
					const roundsStarted = asNumber(data["roundsStarted"]) ?? 0;
					if (id !== void 0 && revision !== void 0 && objective !== void 0 && (phase === "active" || phase === "paused" || phase === "blocked" || phase === "complete")) goal = {
						id,
						revision,
						objective,
						phase,
						roundsStarted,
						maxGoalRounds
					};
				}
				break;
			case "user/message": {
				if (data === void 0) break;
				if (isAutoResumeMessageData(data)) lastUserMessageWasAutoResume = true;
				else if (isHumanUserMessageData(data)) {
					lastUserMessageWasAutoResume = false;
					if (time !== void 0) lastHumanMessageAt = time;
					if (fallbackTitle === void 0) fallbackTitle = extractFirstTextSnippet(data);
				}
				const source = isRecord$2(data["source"]) ? data["source"] : void 0;
				if (goal !== void 0 && source?.["kind"] === "goal" && source["goalId"] === goal.id && typeof source["round"] === "number" && source["round"] > goal.roundsStarted) goal = {
					...goal,
					roundsStarted: source["round"]
				};
				break;
			}
		}
	}
	const resolvedTitle = title ?? descriptorLabel ?? fallbackTitle;
	const subagentMetaWithMode = subagent ? {
		...subagentMeta,
		...subagentMode !== void 0 ? { subagentMode } : {}
	} : {};
	if (subagent && (subagentMode === "one-shot" || subagentMode === "external")) return {
		sessionId,
		eligible: false,
		ineligibleReason: "subagent-one-shot",
		...subagentMetaWithMode,
		interruption: "none",
		hasInterruptedTurn: false,
		hasResumableGoal: false,
		awaitingUserInput: false,
		...resolvedTitle !== void 0 ? { title: resolvedTitle } : {},
		lastActivityAt,
		lastSeq,
		lastUserMessageWasAutoResume,
		...lastHumanMessageAt !== void 0 ? { lastHumanMessageAt } : {},
		lastTurn
	};
	if (!sawAnyTurn) return {
		sessionId,
		eligible: false,
		ineligibleReason: "blank",
		...subagentMetaWithMode,
		interruption: "none",
		hasInterruptedTurn: false,
		hasResumableGoal: false,
		awaitingUserInput: false,
		...resolvedTitle !== void 0 ? { title: resolvedTitle } : {},
		...goal !== void 0 ? { goal } : {},
		lastActivityAt,
		lastSeq,
		lastUserMessageWasAutoResume,
		...lastHumanMessageAt !== void 0 ? { lastHumanMessageAt } : {},
		lastTurn
	};
	const hasResumableGoal = !subagent && goal !== void 0 && goal.phase === "active" && goal.roundsStarted < goal.maxGoalRounds;
	let interruption = "none";
	let awaitingUserInput = false;
	if (openTurn) {
		interruption = "unclosed-turn";
		awaitingUserInput = openApprovals.size > 0 || openQuestions.size > 0;
	} else if (lastTurnEndKind !== "none") {
		interruption = lastTurnEndKind;
		awaitingUserInput = lastInterruptedAwaitingUser;
	} else if (hasResumableGoal) interruption = "disarmed-goal";
	const hasInterruptedTurn = interruption === "unclosed-turn" || interruption === "interrupted-turn" || interruption === "disposed-turn";
	return {
		sessionId,
		eligible: true,
		...subagentMetaWithMode,
		interruption,
		hasInterruptedTurn,
		hasResumableGoal,
		awaitingUserInput,
		...resolvedTitle !== void 0 ? { title: resolvedTitle } : {},
		...goal !== void 0 ? { goal } : {},
		lastActivityAt,
		lastSeq,
		lastUserMessageWasAutoResume,
		...lastHumanMessageAt !== void 0 ? { lastHumanMessageAt } : {},
		lastTurn
	};
}
/**
* Batch-analyze multiple session logs (parallel Rust N-API accelerated when built,
* with 100% parity pure-TS fallback).
*/
function analyzeSessionsBatch(items, options) {
	if (items.length === 0) return [];
	const native = loadNativeEngine();
	if (native !== null && items.length >= 4) {
		const raw = native.analyzeSessionsBatchJson(JSON.stringify(items), options !== void 0 ? JSON.stringify(options) : null);
		return JSON.parse(raw);
	}
	return items.map((item) => analyzeSessionLog(item.header, item.events, options));
}
/**
* Batch-analyze persisted DSH JSONL transcript files directly from disk
* (parallel multi-threaded Rust streaming I/O when built, pure-TS fallback otherwise).
*/
function analyzeJsonlTranscriptsBatch(paths, options) {
	if (paths.length === 0) return [];
	const native = loadNativeEngine();
	if (native !== null) {
		const raw = native.analyzeJsonlFilesBatchJson(JSON.stringify(paths), options !== void 0 ? JSON.stringify(options) : null);
		return JSON.parse(raw);
	}
	return paths.map((filePath) => {
		try {
			const lines = readFileSync(filePath, "utf8").split("\n");
			let header;
			const events = [];
			for (let i = 0; i < lines.length; i++) {
				const trimmed = lines[i].trim();
				if (trimmed.length === 0) continue;
				if (header === void 0) header = JSON.parse(trimmed);
				else try {
					events.push(JSON.parse(trimmed));
				} catch {}
			}
			if (header === void 0 || typeof header.id !== "string") return null;
			return analyzeSessionLog(header, events, options);
		} catch {
			return null;
		}
	});
}
// src/recovery.ts
/**
* Core Auto Resume engine: live session tracking, startup & manual recovery,
* goal re-arming, queued-inbox wakeup, and consecutive-restart circuit breaking.
*
* Designed strictly over minimal duck-typed host interfaces so it runs cleanly
* on every DSH profile (Web, Desktop, CLI/headless, DSH-Go) and can be
* thoroughly tested without booting a full network server.
*
* @module dsh-auto-resume/recovery
*/
function sleep(ms, signal) {
	if (ms <= 0) return Promise.resolve();
	return new Promise((resolve) => {
		if (signal?.aborted) {
			resolve();
			return;
		}
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		timer.unref?.();
		const onAbort = () => {
			clearTimeout(timer);
			resolve();
		};
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}
function isRecord$1(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function extractTitle(session) {
	const events = session.snapshotEvents?.(0);
	if (events === void 0) return void 0;
	let title;
	for (const ev of events) if (ev.type === "session/title" && isRecord$1(ev.data) && typeof ev.data["title"] === "string") {
		const trimmed = ev.data["title"].trim();
		if (trimmed.length > 0) title = trimmed;
	}
	return title;
}
const MAX_LIVE_TITLES = 500;
var AutoResumeEngine = class {
	bootId = randomUUID().slice(0, 8);
	store;
	host;
	now;
	listeners = /* @__PURE__ */ new Set();
	stopController = new AbortController();
	disposed = false;
	scanning = false;
	bootDelayPending = false;
	bootScheduled = false;
	activeScan;
	/** Per-session deduplication map preventing concurrent double-resumes. */
	inFlightResumes = /* @__PURE__ */ new Map();
	/** Snapshot of sessions that were recorded active in the PREVIOUS engine process. */
	previousActiveSessions = {};
	/** In-memory title cache for live sessions. */
	liveTitles = /* @__PURE__ */ new Map();
	/** Tracks pending approval/question state per live session during this process. */
	liveAwaitingInput = /* @__PURE__ */ new Map();
	constructor(store, host, now = Date.now) {
		this.store = store;
		this.host = host;
		this.now = now;
	}
	subscribe(listener) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
	emitChange() {
		for (const listener of this.listeners) try {
			listener();
		} catch {}
	}
	/** Load durable ledger from disk and capture the previous run's active session set. */
	async initialize() {
		const doc = await this.store.load();
		this.previousActiveSessions = structuredClone(doc.activeSessions);
		for (const agent of this.host.listLiveAgents()) this.syncLiveAgent(agent);
		this.emitChange();
	}
	/** Stop timers, abort in-flight startup waits, and flush pending ledger writes. */
	async dispose() {
		if (this.disposed) return;
		this.disposed = true;
		this.bootDelayPending = false;
		this.stopController.abort();
		await this.store.flush();
		this.listeners.clear();
		this.liveTitles.clear();
		this.liveAwaitingInput.clear();
		this.inFlightResumes.clear();
	}
	getStatus() {
		const doc = this.store.snapshot();
		const config = this.host.getConfig();
		const now = this.now();
		const windowMs = config.cooldownWindowMinutes * 6e4;
		const circuitBrokenSessions = [];
		for (const [sessionId, record] of Object.entries(doc.circuitBreakers)) {
			const recent = record.attempts.filter((ts) => now - ts <= windowMs);
			if (record.trippedAt !== void 0 && now - record.trippedAt <= windowMs) circuitBrokenSessions.push({
				sessionId,
				attempts: recent.length,
				trippedAt: record.trippedAt,
				...record.reason !== void 0 ? { reason: record.reason } : {}
			});
		}
		return {
			bootId: this.bootId,
			config,
			scanning: this.scanning,
			bootDelayPending: this.bootDelayPending,
			trackedSessions: Object.values(doc.activeSessions).sort((a, b) => b.updatedAt - a.updatedAt),
			pausedSessions: [...doc.pausedSessions],
			circuitBrokenSessions,
			history: [...doc.history].reverse(),
			...doc.lastBoot !== void 0 ? { lastBoot: doc.lastBoot } : {}
		};
	}
	isTrackableHeader(header) {
		if (!isSubagentHeader(header)) return true;
		const config = this.host.getConfig();
		if (!config.resumeSubagents) return false;
		return (typeof header.delegationDepth === "number" && header.delegationDepth > 0 ? header.delegationDepth : 1) <= config.maxSubagentDepth;
	}
	headerSubagentFields(header) {
		if (!isSubagentHeader(header)) return {};
		const depth = typeof header.delegationDepth === "number" && header.delegationDepth > 0 ? header.delegationDepth : 1;
		return {
			isSubagent: true,
			...typeof header.parentSession === "string" && header.parentSession.length > 0 ? { parentSession: header.parentSession } : {},
			delegationDepth: depth
		};
	}
	onAgentCreated(agent) {
		if (this.disposed || !this.isTrackableHeader(agent.session.header)) return;
		const title = extractTitle(agent.session);
		if (title !== void 0) this.rememberTitle(agent.id, title);
		this.syncLiveAgent(agent);
	}
	onAgentStatus(agent, status) {
		if (this.disposed || !this.isTrackableHeader(agent.session.header)) return;
		if (status === "running") this.markSessionActive(agent, { hadRunningTurn: true });
		else if (status === "idle") this.syncIdleAgent(agent);
	}
	rememberTitle(sessionId, title) {
		if (this.liveTitles.has(sessionId)) this.liveTitles.delete(sessionId);
		else if (this.liveTitles.size >= MAX_LIVE_TITLES) {
			const oldest = this.liveTitles.keys().next().value;
			if (oldest !== void 0) this.liveTitles.delete(oldest);
		}
		this.liveTitles.set(sessionId, title);
	}
	onAgentDisposed(agent) {
		this.liveAwaitingInput.delete(agent.id);
		this.liveTitles.delete(agent.id);
	}
	onGoalChanged(agent) {
		if (this.disposed || isSubagentHeader(agent.session.header)) return;
		this.syncLiveAgent(agent);
	}
	onSessionEvent(session, event) {
		if (this.disposed || !this.isTrackableHeader(session.header)) return;
		const sessionId = session.id;
		const data = isRecord$1(event.data) ? event.data : void 0;
		switch (event.type) {
			case "session/title":
				if (typeof data?.["title"] === "string" && data["title"].trim().length > 0) {
					const title = data["title"].trim();
					this.rememberTitle(sessionId, title);
					this.store.mutate((doc) => {
						const existing = doc.activeSessions[sessionId];
						if (existing === void 0) return false;
						existing.title = title;
						existing.updatedAt = this.now();
						return true;
					});
				}
				break;
			case "user/message":
				if (isHumanUserMessageData(data)) this.store.mutate((doc) => {
					if (doc.circuitBreakers[sessionId] === void 0) return false;
					delete doc.circuitBreakers[sessionId];
					return true;
				}).then(() => this.emitChange());
				break;
			case "turn/start": {
				this.liveAwaitingInput.delete(sessionId);
				const agent = this.host.getLiveAgent(sessionId);
				if (agent !== void 0) this.markSessionActive(agent, { hadRunningTurn: true });
				else {
					const ts = this.now();
					const title = this.liveTitles.get(sessionId);
					this.store.mutate((doc) => {
						const prev = doc.activeSessions[sessionId];
						doc.activeSessions[sessionId] = {
							sessionId,
							...title !== void 0 ? { title } : prev?.title !== void 0 ? { title: prev.title } : {},
							startedAt: prev?.startedAt ?? ts,
							updatedAt: ts,
							hadRunningTurn: true,
							hadArmedGoal: prev?.hadArmedGoal ?? false,
							awaitingUserInput: false,
							...this.headerSubagentFields(session.header)
						};
					}).then(() => this.emitChange());
				}
				break;
			}
			case "approval/asked": {
				const callId = typeof data?.["callId"] === "string" ? data["callId"] : `seq:${event.seq ?? 0}`;
				const set = this.liveAwaitingInput.get(sessionId) ?? /* @__PURE__ */ new Set();
				set.add(`approval:${callId}`);
				this.liveAwaitingInput.set(sessionId, set);
				this.updateAwaitingFlag(sessionId, true);
				break;
			}
			case "approval/decided": {
				const set = this.liveAwaitingInput.get(sessionId);
				if (set !== void 0) {
					const callId = typeof data?.["callId"] === "string" ? data["callId"] : void 0;
					if (callId !== void 0) set.delete(`approval:${callId}`);
					else for (const k of [...set]) if (k.startsWith("approval:")) set.delete(k);
					this.updateAwaitingFlag(sessionId, set.size > 0);
				}
				break;
			}
			case "tool/call": {
				const toolName = typeof data?.["name"] === "string" ? data["name"] : void 0;
				const callId = typeof data?.["callId"] === "string" ? data["callId"] : void 0;
				if ((toolName === "ask_user_question" || toolName === "ask_user") && callId !== void 0) {
					const set = this.liveAwaitingInput.get(sessionId) ?? /* @__PURE__ */ new Set();
					set.add(`question:${callId}`);
					this.liveAwaitingInput.set(sessionId, set);
					this.updateAwaitingFlag(sessionId, true);
				}
				break;
			}
			case "tool/result": {
				const callId = typeof data?.["callId"] === "string" ? data["callId"] : void 0;
				const set = this.liveAwaitingInput.get(sessionId);
				if (set !== void 0 && callId !== void 0) {
					set.delete(`question:${callId}`);
					set.delete(`approval:${callId}`);
					this.updateAwaitingFlag(sessionId, set.size > 0);
				}
				break;
			}
			case "turn/end": {
				const reasonKind = classifyTurnEndReason(data?.["reason"]);
				const awaiting = (this.liveAwaitingInput.get(sessionId)?.size ?? 0) > 0;
				this.liveAwaitingInput.delete(sessionId);
				if (reasonKind !== "none") {
					const ts = this.now();
					const title = this.liveTitles.get(sessionId);
					this.store.mutate((doc) => {
						const prev = doc.activeSessions[sessionId];
						doc.activeSessions[sessionId] = {
							sessionId,
							...title !== void 0 ? { title } : prev?.title !== void 0 ? { title: prev.title } : {},
							startedAt: prev?.startedAt ?? ts,
							updatedAt: ts,
							hadRunningTurn: true,
							hadArmedGoal: prev?.hadArmedGoal ?? false,
							awaitingUserInput: awaiting,
							interruptedReason: reasonKind === "disposed-turn" ? "disposed" : "interrupted",
							...this.headerSubagentFields(session.header)
						};
					}).then(() => this.emitChange());
					break;
				}
				const completedNormally = isRecord$1(data?.["reason"]) && data["reason"]["kind"] === "completed";
				const agent = this.host.getLiveAgent(sessionId);
				const armedGoal = agent !== void 0 ? this.hasArmedGoal(agent) : false;
				this.store.mutate((doc) => {
					let changed = false;
					if (completedNormally && doc.circuitBreakers[sessionId] !== void 0) {
						delete doc.circuitBreakers[sessionId];
						changed = true;
					}
					if (armedGoal) {
						const prev = doc.activeSessions[sessionId];
						doc.activeSessions[sessionId] = {
							sessionId,
							...prev?.title !== void 0 ? { title: prev.title } : {},
							startedAt: prev?.startedAt ?? this.now(),
							updatedAt: this.now(),
							hadRunningTurn: false,
							hadArmedGoal: true,
							awaitingUserInput: false
						};
						changed = true;
					} else if (doc.activeSessions[sessionId] !== void 0) {
						delete doc.activeSessions[sessionId];
						changed = true;
					}
					return changed;
				}).then(() => this.emitChange());
				break;
			}
		}
	}
	hasArmedGoal(agent) {
		try {
			const goal = this.host.getGoal?.(agent);
			return goal !== void 0 && goal.phase === "active" && goal.activation === "armed" && goal.roundsStarted < goal.maxGoalRounds;
		} catch {
			return false;
		}
	}
	syncLiveAgent(agent) {
		const running = agent.status === "running";
		const armedGoal = this.hasArmedGoal(agent);
		if (running || armedGoal) this.markSessionActive(agent, {
			hadRunningTurn: running,
			hadArmedGoal: armedGoal
		});
	}
	syncIdleAgent(agent) {
		const armedGoal = this.hasArmedGoal(agent);
		this.store.mutate((doc) => {
			const prev = doc.activeSessions[agent.id];
			if (prev === void 0) return false;
			if (prev.interruptedReason !== void 0) return false;
			if (armedGoal) {
				prev.hadRunningTurn = false;
				prev.hadArmedGoal = true;
				prev.updatedAt = this.now();
				return true;
			}
			delete doc.activeSessions[agent.id];
			return true;
		}).then(() => this.emitChange());
	}
	markSessionActive(agent, flags) {
		const ts = this.now();
		const title = this.liveTitles.get(agent.id) ?? extractTitle(agent.session);
		if (title !== void 0) this.rememberTitle(agent.id, title);
		const awaiting = (this.liveAwaitingInput.get(agent.id)?.size ?? 0) > 0;
		this.store.mutate((doc) => {
			const prev = doc.activeSessions[agent.id];
			doc.activeSessions[agent.id] = {
				sessionId: agent.id,
				...title !== void 0 ? { title } : prev?.title !== void 0 ? { title: prev.title } : {},
				startedAt: prev?.startedAt ?? ts,
				updatedAt: ts,
				hadRunningTurn: flags.hadRunningTurn ?? prev?.hadRunningTurn ?? false,
				hadArmedGoal: isSubagentHeader(agent.session.header) ? false : flags.hadArmedGoal ?? prev?.hadArmedGoal ?? this.hasArmedGoal(agent),
				awaitingUserInput: awaiting,
				...this.headerSubagentFields(agent.session.header)
			};
		}).then(() => this.emitChange());
	}
	updateAwaitingFlag(sessionId, awaiting) {
		this.store.mutate((doc) => {
			const prev = doc.activeSessions[sessionId];
			if (prev === void 0 || prev.awaitingUserInput === awaiting) return false;
			prev.awaitingUserInput = awaiting;
			prev.updatedAt = this.now();
			return true;
		});
	}
	async setSessionPaused(sessionId, paused) {
		await this.store.mutate((doc) => {
			const set = new Set(doc.pausedSessions);
			if (paused) set.add(sessionId);
			else set.delete(sessionId);
			doc.pausedSessions = [...set];
		});
		this.emitChange();
	}
	async resetCircuitBreakers(sessionId) {
		let cleared = 0;
		await this.store.mutate((doc) => {
			if (sessionId !== void 0) {
				if (doc.circuitBreakers[sessionId] !== void 0) {
					delete doc.circuitBreakers[sessionId];
					cleared = 1;
					return true;
				}
				return false;
			}
			cleared = Object.keys(doc.circuitBreakers).length;
			if (cleared === 0) return false;
			doc.circuitBreakers = {};
			return true;
		});
		this.emitChange();
		return cleared;
	}
	async clearHistory() {
		let count = 0;
		await this.store.mutate((doc) => {
			count = doc.history.length;
			if (count === 0) return false;
			doc.history = [];
			return true;
		});
		this.emitChange();
		return count;
	}
	/** Manually inspect and attempt recovery on a single specific session ID (deduplicated). */
	async resumeSession(sessionId) {
		const existing = this.inFlightResumes.get(sessionId);
		if (existing !== void 0) return existing;
		const config = this.host.getConfig();
		const summary = {
			bootId: this.bootId,
			trigger: "manual",
			startedAt: this.now(),
			scanned: 1,
			resumed: 0,
			skipped: 0,
			circuitBroken: 0,
			failed: 0
		};
		const triaged = await this.triageOneSession(sessionId, config, "manual", summary);
		if (triaged.kind === "skipped") return triaged.outcome;
		return this.executePreparedResume(triaged.plan, config, "manual", summary);
	}
	/** Schedule the one-shot startup recovery pass after `startupDelaySeconds` (idempotent). */
	scheduleBootRecovery() {
		if (this.disposed || this.bootScheduled) return;
		const config = this.host.getConfig();
		if (!config.enabled) return;
		this.bootScheduled = true;
		const delayMs = config.startupDelaySeconds * 1e3;
		this.bootDelayPending = delayMs > 0;
		this.emitChange();
		(async () => {
			await sleep(delayMs, this.stopController.signal);
			this.bootDelayPending = false;
			if (this.disposed || this.stopController.signal.aborted) return;
			if (!this.host.getConfig().enabled) {
				this.emitChange();
				return;
			}
			await this.scanAndResume("boot");
		})().catch((error) => {
			this.bootDelayPending = false;
			this.host.log?.warn(`boot recovery failed: ${String(error)}`);
			this.emitChange();
		});
	}
	/** Run a serialized scan & recovery pass across ledger + (optional) persisted sessions. */
	scanAndResume(trigger) {
		if (this.activeScan !== void 0) return this.activeScan;
		const run = this.executeScan(trigger).finally(() => {
			if (this.activeScan === run) this.activeScan = void 0;
			this.scanning = false;
			this.emitChange();
		});
		this.activeScan = run;
		return run;
	}
	async executeScan(trigger) {
		const config = this.host.getConfig();
		const startedAt = this.now();
		const summary = {
			bootId: this.bootId,
			trigger,
			startedAt,
			scanned: 0,
			resumed: 0,
			skipped: 0,
			circuitBroken: 0,
			failed: 0
		};
		if (this.disposed || this.stopController.signal.aborted) {
			summary.completedAt = this.now();
			return summary;
		}
		if (trigger === "boot" && !config.enabled) {
			summary.completedAt = this.now();
			return summary;
		}
		this.scanning = true;
		this.emitChange();
		const candidates = await this.collectCandidateIds(config, trigger);
		summary.scanned = candidates.length;
		const previousSnapshot = { ...this.previousActiveSessions };
		const liveIds = new Set(this.host.listLiveAgents().filter((a) => a.status === "running").map((a) => a.id));
		if (trigger === "boot") {
			await this.store.mutate((doc) => {
				let changed = false;
				for (const id of Object.keys(this.previousActiveSessions)) if (!liveIds.has(id) && doc.activeSessions[id] !== void 0) {
					delete doc.activeSessions[id];
					changed = true;
				}
				return changed;
			});
			this.previousActiveSessions = {};
		}
		const prepared = [];
		const triageConcurrency = 8;
		for (let i = 0; i < candidates.length; i += triageConcurrency) {
			if (this.disposed || this.stopController.signal.aborted) break;
			const batch = candidates.slice(i, i + triageConcurrency);
			const results = await Promise.all(batch.map((sessionId) => this.triageOneSession(sessionId, config, trigger, summary, previousSnapshot)));
			for (const item of results) if (item.kind === "ready") prepared.push(item.plan);
		}
		const subagentByDepth = /* @__PURE__ */ new Map();
		const topLevelItems = [];
		for (const item of prepared) if (item.assessment.isSubagent === true) {
			const depth = item.assessment.delegationDepth ?? 1;
			const bucket = subagentByDepth.get(depth) ?? [];
			bucket.push(item);
			subagentByDepth.set(depth, bucket);
		} else topLevelItems.push(item);
		const resumedChildrenByParent = /* @__PURE__ */ new Map();
		const launchedRef = { count: 0 };
		const depths = [...subagentByDepth.keys()].sort((a, b) => a - b);
		for (const depth of depths) {
			const bucket = subagentByDepth.get(depth);
			bucket.sort((a, b) => b.assessment.lastActivityAt - a.assessment.lastActivityAt);
			await this.runRecoveryWave(bucket, resumedChildrenByParent, config, trigger, summary, launchedRef);
			if (this.disposed || this.stopController.signal.aborted) break;
		}
		topLevelItems.sort((a, b) => b.assessment.lastActivityAt - a.assessment.lastActivityAt);
		await this.runRecoveryWave(topLevelItems, resumedChildrenByParent, config, trigger, summary, launchedRef);
		summary.completedAt = this.now();
		await this.store.mutate((doc) => {
			doc.lastBoot = summary;
		});
		this.emitChange();
		return summary;
	}
	async runRecoveryWave(items, resumedChildrenByParent, config, trigger, summary, launchedRef) {
		if (items.length === 0) return;
		const activeWorkers = /* @__PURE__ */ new Set();
		for (const item of items) {
			if (this.disposed || this.stopController.signal.aborted) break;
			while (activeWorkers.size >= config.maxConcurrentResumes) {
				await Promise.race(activeWorkers);
				if (this.disposed || this.stopController.signal.aborted) break;
			}
			if (this.disposed || this.stopController.signal.aborted) break;
			if (config.staggerMs > 0) {
				const delayMs = computeBackoffDelayMs(launchedRef.count, item.attempt, config.staggerMs, Math.min(3e4, config.staggerMs * 4), `${this.bootId}:${item.sessionId}`);
				if (delayMs > 0) {
					await sleep(delayMs, this.stopController.signal);
					if (this.disposed || this.stopController.signal.aborted) break;
				}
			}
			launchedRef.count += 1;
			const resumedChildren = item.assessment.isSubagent === true ? void 0 : resumedChildrenByParent.get(item.sessionId);
			const task = this.executePreparedResume(item, config, trigger, summary, resumedChildren).then((outcome) => {
				if (outcome === "resumed-turn" && item.assessment.isSubagent === true && item.assessment.parentSession !== void 0) {
					const list = resumedChildrenByParent.get(item.assessment.parentSession) ?? [];
					list.push({
						sessionId: item.sessionId,
						...item.assessment.title !== void 0 ? { title: item.assessment.title } : {}
					});
					resumedChildrenByParent.set(item.assessment.parentSession, list);
				}
			}).catch((error) => {
				summary.failed += 1;
				this.host.log?.warn(`session "${item.sessionId}" recovery threw: ${String(error)}`);
			});
			activeWorkers.add(task);
			task.finally(() => activeWorkers.delete(task));
		}
		await Promise.allSettled(activeWorkers);
	}
	async collectCandidateIds(config, trigger) {
		const ordered = [];
		const seen = /* @__PURE__ */ new Set();
		const add = (id) => {
			if (id.length === 0 || seen.has(id)) return;
			seen.add(id);
			ordered.push(id);
		};
		const prevRecords = Object.values(this.previousActiveSessions).sort((a, b) => b.updatedAt - a.updatedAt);
		for (const record of prevRecords) add(record.sessionId);
		const doc = this.store.snapshot();
		for (const record of Object.values(doc.activeSessions).sort((a, b) => b.updatedAt - a.updatedAt)) add(record.sessionId);
		if ((config.includeColdScan || trigger === "manual") && this.host.listPersistedSessions !== void 0) try {
			const persisted = await this.host.listPersistedSessions(this.stopController.signal);
			const maxColdInspect = 120;
			let count = 0;
			for (const header of persisted) {
				if (count >= maxColdInspect) break;
				if (!this.isTrackableHeader(header)) continue;
				if (this.host.isArchived(header.id)) continue;
				if (typeof header.parentSession === "string" && header.parentSession.length > 0 && this.host.isArchived(header.parentSession)) continue;
				add(header.id);
				count += 1;
			}
		} catch (error) {
			this.host.log?.warn(`cold scan listing failed: ${String(error)}`);
		}
		return ordered;
	}
	/** Phase 1: Pure read-only inspection & guardrail checks with O(1) store lookups. */
	async triageOneSession(sessionId, config, trigger, summary, previousSnapshot = this.previousActiveSessions) {
		if (this.disposed || this.stopController.signal.aborted) return {
			kind: "skipped",
			outcome: "skipped-no-work"
		};
		const fromLedger = previousSnapshot[sessionId] ?? this.store.getActiveSession(sessionId);
		if (this.host.isArchived(sessionId)) {
			if (fromLedger !== void 0) {
				summary.skipped += 1;
				await this.recordHistory(sessionId, fromLedger.title, trigger, "archived", "skipped-archived");
			}
			return {
				kind: "skipped",
				outcome: "skipped-archived"
			};
		}
		if (this.store.isPaused(sessionId)) {
			if (fromLedger !== void 0) {
				summary.skipped += 1;
				await this.recordHistory(sessionId, fromLedger.title, trigger, "paused", "skipped-paused");
			}
			return {
				kind: "skipped",
				outcome: "skipped-paused"
			};
		}
		const alreadyLive = this.host.getLiveAgent(sessionId);
		if (alreadyLive !== void 0 && alreadyLive.status !== "idle") {
			summary.skipped += 1;
			return {
				kind: "skipped",
				outcome: "skipped-busy"
			};
		}
		let loaded;
		try {
			loaded = await this.host.loadSessionLog(sessionId, this.stopController.signal);
		} catch (error) {
			if (fromLedger !== void 0) {
				summary.failed += 1;
				await this.recordHistory(sessionId, fromLedger.title, trigger, "load-error", "failed", String(error));
			}
			return {
				kind: "skipped",
				outcome: "failed"
			};
		}
		if (loaded === void 0) return {
			kind: "skipped",
			outcome: "skipped-no-work"
		};
		const assessment = analyzeSessionLog(loaded.header, loaded.events, {
			resumeSubagents: config.resumeSubagents,
			maxSubagentDepth: config.maxSubagentDepth
		});
		if (!assessment.eligible || assessment.interruption === "none") return {
			kind: "skipped",
			outcome: "skipped-no-work"
		};
		if (assessment.isSubagent === true) {
			if (assessment.parentSession === void 0) return {
				kind: "skipped",
				outcome: "skipped-no-work"
			};
			if (this.host.isArchived(assessment.parentSession)) {
				if (fromLedger !== void 0) {
					summary.skipped += 1;
					await this.recordHistory(sessionId, assessment.title, trigger, "archived", "skipped-archived", void 0, true);
				}
				return {
					kind: "skipped",
					outcome: "skipped-archived"
				};
			}
			if (this.store.isPaused(assessment.parentSession)) {
				if (fromLedger !== void 0) {
					summary.skipped += 1;
					await this.recordHistory(sessionId, assessment.title, trigger, "paused", "skipped-paused", void 0, true);
				}
				return {
					kind: "skipped",
					outcome: "skipped-paused"
				};
			}
		}
		if (assessment.interruption === "disposed-turn" && !config.includeGracefulRestart) {
			if (!assessment.hasResumableGoal || config.resumeMode === "turns-only") {
				summary.skipped += 1;
				await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, "skipped-mode", "Graceful restart resume disabled");
				return {
					kind: "skipped",
					outcome: "skipped-mode"
				};
			}
		}
		const canResumeGoal = assessment.hasResumableGoal && config.resumeMode !== "turns-only" && this.host.resumeGoal !== void 0;
		const canResumeTurn = assessment.hasInterruptedTurn && config.resumeMode !== "goals-only" && (assessment.interruption !== "disposed-turn" || config.includeGracefulRestart);
		if (!canResumeGoal && !canResumeTurn) {
			summary.skipped += 1;
			await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, "skipped-mode", `Mode=${config.resumeMode}`);
			return {
				kind: "skipped",
				outcome: "skipped-mode"
			};
		}
		const now = this.now();
		const ageMs = now - assessment.lastActivityAt;
		const maxAgeMs = config.maxAgeMinutes * 6e4;
		if (assessment.lastActivityAt > 0 && ageMs > maxAgeMs) {
			if (fromLedger !== void 0) {
				summary.skipped += 1;
				await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, "skipped-stale", `Last active ${Math.round(ageMs / 6e4)}m ago (limit ${config.maxAgeMinutes}m)`);
			}
			return {
				kind: "skipped",
				outcome: "skipped-stale"
			};
		}
		const awaitingInput = assessment.awaitingUserInput || fromLedger?.awaitingUserInput === true;
		if (config.skipAwaitingUserInput && awaitingInput) {
			summary.skipped += 1;
			await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, "skipped-awaiting-input", "Interrupted while waiting for user approval or question response");
			return {
				kind: "skipped",
				outcome: "skipped-awaiting-input"
			};
		}
		const breakerCheck = this.evaluateBreaker(sessionId, config, now);
		if (breakerCheck.tripped) {
			summary.circuitBroken += 1;
			await this.tripBreaker(sessionId, breakerCheck.reason);
			await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, "circuit-broken", breakerCheck.reason);
			return {
				kind: "skipped",
				outcome: "circuit-broken"
			};
		}
		return {
			kind: "ready",
			plan: {
				sessionId,
				assessment,
				canResumeGoal,
				canResumeTurn,
				attempt: breakerCheck.recentAttempts + 1
			}
		};
	}
	/** Phase 2: Activate one triaged session and deliver its continuation / goal re-arm. */
	executePreparedResume(item, config, trigger, summary, resumedChildren) {
		const existing = this.inFlightResumes.get(item.sessionId);
		if (existing !== void 0) return existing;
		const run = this.executePreparedResumeInner(item, config, trigger, summary, resumedChildren).finally(() => {
			if (this.inFlightResumes.get(item.sessionId) === run) this.inFlightResumes.delete(item.sessionId);
		});
		this.inFlightResumes.set(item.sessionId, run);
		return run;
	}
	async executePreparedResumeInner(item, config, trigger, summary, resumedChildren) {
		const { sessionId, assessment } = item;
		const now = this.now();
		try {
			const outcome = await this.host.withoutInitiator(() => this.activateAndResume(sessionId, assessment, config, {
				canResumeGoal: item.canResumeGoal,
				canResumeTurn: item.canResumeTurn,
				attempt: item.attempt
			}, resumedChildren));
			if (outcome === "skipped-busy" || outcome === "skipped-no-work") {
				summary.skipped += 1;
				await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, outcome, void 0, assessment.isSubagent);
				return outcome;
			}
			await this.recordBreakerAttempt(sessionId, config, now);
			summary.resumed += 1;
			await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, outcome, void 0, assessment.isSubagent);
			this.host.log?.info(`recovered ${assessment.isSubagent ? "subagent " : ""}session "${sessionId}" (${outcome})`);
			return outcome;
		} catch (error) {
			summary.failed += 1;
			const detail = error instanceof Error ? error.message : String(error);
			await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, "failed", detail, assessment.isSubagent);
			this.host.log?.warn(`failed to recover session "${sessionId}": ${detail}`);
			return "failed";
		}
	}
	async activateAndResume(sessionId, assessment, config, plan, resumedChildren) {
		if (assessment.isSubagent === true) {
			if (!plan.canResumeTurn || assessment.parentSession === void 0 || this.host.resumeSubagent === void 0) return "skipped-no-work";
			return this.host.resumeSubagent({
				parentSessionId: assessment.parentSession,
				childSessionId: sessionId,
				text: config.subagentContinuePrompt,
				reason: assessment.interruption,
				attempt: plan.attempt,
				signal: this.stopController.signal
			});
		}
		const agent = await this.host.resolveAgent(sessionId);
		if (this.disposed || this.stopController.signal.aborted) return "skipped-no-work";
		if (agent.status !== "idle") return "skipped-busy";
		if (plan.canResumeGoal && this.host.getGoal !== void 0 && this.host.resumeGoal !== void 0) {
			const liveGoal = this.host.getGoal(agent);
			if (liveGoal !== void 0 && liveGoal.phase === "active" && liveGoal.roundsStarted < liveGoal.maxGoalRounds) {
				if (liveGoal.activation === "armed") return "skipped-busy";
				this.host.resumeGoal(agent, {
					id: liveGoal.id,
					revision: liveGoal.revision
				});
				await this.host.flushSession(agent.session);
				return "rearmed-goal";
			}
		}
		if (agent.inbox?.hasPending === true) {
			const queued = agent.inbox.nextTurn?.[0] ?? agent.inbox.nextStep?.[0];
			if (queued !== void 0 && typeof agent.inbox.remove === "function") {
				agent.inbox.remove(queued.id);
				agent.followup(queued);
				await this.host.flushSession(agent.session);
				return "woke-inbox";
			}
		}
		if (plan.canResumeTurn) {
			const promptText = resumedChildren !== void 0 && resumedChildren.length > 0 ? `${config.continuePrompt}${formatParentResumedChildrenNote(resumedChildren)}` : config.continuePrompt;
			const message = createUserMessage({
				content: [{
					type: "text",
					text: promptText
				}],
				source: {
					kind: "user",
					autoResume: true,
					reason: assessment.interruption,
					attempt: plan.attempt
				}
			});
			agent.followup(message);
			await this.host.flushSession(agent.session);
			return "resumed-turn";
		}
		return "skipped-no-work";
	}
	evaluateBreaker(sessionId, config, now) {
		const windowMs = config.cooldownWindowMinutes * 6e4;
		const record = this.store.getCircuitBreaker(sessionId);
		if (record === void 0) return {
			tripped: false,
			recentAttempts: 0,
			reason: ""
		};
		const evalRes = evaluateBreakerBudget(record.attempts, now, windowMs, config.maxAutoResumesPerSession);
		if (evalRes.tripped) return {
			tripped: true,
			recentAttempts: evalRes.recentAttempts,
			reason: `Reached ${evalRes.recentAttempts}/${config.maxAutoResumesPerSession} auto-resumes within ${config.cooldownWindowMinutes}m`
		};
		return {
			tripped: false,
			recentAttempts: evalRes.recentAttempts,
			reason: ""
		};
	}
	async recordBreakerAttempt(sessionId, config, now) {
		const windowMs = config.cooldownWindowMinutes * 6e4;
		await this.store.mutate((doc) => {
			const recent = (doc.circuitBreakers[sessionId]?.attempts ?? []).filter((ts) => now - ts <= windowMs);
			recent.push(now);
			doc.circuitBreakers[sessionId] = { attempts: recent };
		});
	}
	async tripBreaker(sessionId, reason) {
		const now = this.now();
		await this.store.mutate((doc) => {
			const existing = doc.circuitBreakers[sessionId] ?? { attempts: [] };
			doc.circuitBreakers[sessionId] = {
				attempts: existing.attempts,
				trippedAt: now,
				reason
			};
		});
	}
	async recordHistory(sessionId, title, trigger, interruption, outcome, detail, isSubagent) {
		const entry = {
			id: randomUUID().slice(0, 8),
			at: this.now(),
			sessionId,
			...title !== void 0 ? { title } : {},
			trigger,
			interruption,
			outcome,
			...detail !== void 0 ? { detail } : {},
			...isSubagent === true ? { isSubagent: true } : {}
		};
		await this.store.mutate((doc) => {
			doc.history.push(entry);
		});
		this.emitChange();
	}
};
function emptyStateDocument() {
	return {
		version: 1,
		activeSessions: {},
		pausedSessions: [],
		circuitBreakers: {},
		history: []
	};
}
/** Resolve the default state file path inside `$DSH_HOME/plugins/dsh-auto-resume/state.json`. */
function defaultStatePath(env = process.env) {
	const rawHome = env["DSH_HOME"]?.trim();
	const dshHome = rawHome !== void 0 && rawHome.length > 0 ? rawHome : join(homedir(), ".dsh");
	return join(dshHome, "plugins", "dsh-auto-resume", "state.json");
}
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isSafeKey(key) {
	return key.length > 0 && key !== "__proto__" && key !== "constructor" && key !== "prototype";
}
function parseActiveSession(key, value) {
	if (!isSafeKey(key) || !isRecord(value)) return void 0;
	const rawId = typeof value["sessionId"] === "string" && isSafeKey(value["sessionId"]) ? value["sessionId"] : key;
	const startedAt = typeof value["startedAt"] === "number" && Number.isFinite(value["startedAt"]) ? value["startedAt"] : 0;
	const updatedAt = typeof value["updatedAt"] === "number" && Number.isFinite(value["updatedAt"]) ? value["updatedAt"] : startedAt;
	const title = typeof value["title"] === "string" && value["title"].length > 0 ? value["title"] : void 0;
	const interruptedReason = value["interruptedReason"] === "disposed" || value["interruptedReason"] === "interrupted" ? value["interruptedReason"] : void 0;
	const isSubagent = value["isSubagent"] === true ? true : void 0;
	const parentSession = typeof value["parentSession"] === "string" && value["parentSession"].length > 0 ? value["parentSession"] : void 0;
	const delegationDepth = typeof value["delegationDepth"] === "number" && Number.isFinite(value["delegationDepth"]) && value["delegationDepth"] > 0 ? Math.round(value["delegationDepth"]) : void 0;
	return {
		sessionId: rawId,
		...title !== void 0 ? { title } : {},
		startedAt,
		updatedAt,
		hadRunningTurn: Boolean(value["hadRunningTurn"]),
		hadArmedGoal: Boolean(value["hadArmedGoal"]),
		awaitingUserInput: Boolean(value["awaitingUserInput"]),
		...interruptedReason !== void 0 ? { interruptedReason } : {},
		...isSubagent !== void 0 ? { isSubagent } : {},
		...parentSession !== void 0 ? { parentSession } : {},
		...delegationDepth !== void 0 ? { delegationDepth } : {}
	};
}
function parseBreaker(value) {
	if (!isRecord(value) || !Array.isArray(value["attempts"])) return void 0;
	const attempts = value["attempts"].filter((n) => typeof n === "number" && Number.isFinite(n));
	const trippedAt = typeof value["trippedAt"] === "number" && Number.isFinite(value["trippedAt"]) ? value["trippedAt"] : void 0;
	const reason = typeof value["reason"] === "string" && value["reason"].length > 0 ? value["reason"] : void 0;
	return {
		attempts,
		...trippedAt !== void 0 ? { trippedAt } : {},
		...reason !== void 0 ? { reason } : {}
	};
}
function parseHistoryEntry(value) {
	if (!isRecord(value)) return void 0;
	const id = typeof value["id"] === "string" ? value["id"] : void 0;
	const at = typeof value["at"] === "number" && Number.isFinite(value["at"]) ? value["at"] : void 0;
	const sessionId = typeof value["sessionId"] === "string" ? value["sessionId"] : void 0;
	const outcome = typeof value["outcome"] === "string" ? value["outcome"] : void 0;
	if (id === void 0 || at === void 0 || sessionId === void 0 || outcome === void 0) return void 0;
	const title = typeof value["title"] === "string" && value["title"].length > 0 ? value["title"] : void 0;
	const detail = typeof value["detail"] === "string" && value["detail"].length > 0 ? value["detail"] : void 0;
	const trigger = value["trigger"] === "manual" ? "manual" : "boot";
	const interruption = typeof value["interruption"] === "string" ? value["interruption"] : "unknown";
	return {
		id,
		at,
		sessionId,
		...title !== void 0 ? { title } : {},
		trigger,
		interruption,
		outcome,
		...detail !== void 0 ? { detail } : {},
		...value["isSubagent"] === true ? { isSubagent: true } : {}
	};
}
function parseBootSummary(value) {
	if (!isRecord(value)) return void 0;
	const bootId = typeof value["bootId"] === "string" ? value["bootId"] : void 0;
	const startedAt = typeof value["startedAt"] === "number" && Number.isFinite(value["startedAt"]) ? value["startedAt"] : void 0;
	if (bootId === void 0 || startedAt === void 0) return void 0;
	const completedAt = typeof value["completedAt"] === "number" && Number.isFinite(value["completedAt"]) ? value["completedAt"] : void 0;
	return {
		bootId,
		trigger: value["trigger"] === "manual" ? "manual" : "boot",
		startedAt,
		...completedAt !== void 0 ? { completedAt } : {},
		scanned: typeof value["scanned"] === "number" ? value["scanned"] : 0,
		resumed: typeof value["resumed"] === "number" ? value["resumed"] : 0,
		skipped: typeof value["skipped"] === "number" ? value["skipped"] : 0,
		circuitBroken: typeof value["circuitBroken"] === "number" ? value["circuitBroken"] : 0,
		failed: typeof value["failed"] === "number" ? value["failed"] : 0
	};
}
function decodeStateDocument(raw) {
	if (!isRecord(raw)) return emptyStateDocument();
	const activeSessions = {};
	if (isRecord(raw["activeSessions"])) for (const [k, v] of Object.entries(raw["activeSessions"])) {
		const parsed = parseActiveSession(k, v);
		if (parsed !== void 0) activeSessions[parsed.sessionId] = parsed;
	}
	const pausedSessions = Array.isArray(raw["pausedSessions"]) ? [...new Set(raw["pausedSessions"].filter((s) => typeof s === "string" && s.length > 0))].slice(-1e3) : [];
	const circuitBreakers = {};
	if (isRecord(raw["circuitBreakers"])) for (const [k, v] of Object.entries(raw["circuitBreakers"])) {
		if (!isSafeKey(k)) continue;
		const parsed = parseBreaker(v);
		if (parsed !== void 0) circuitBreakers[k] = parsed;
	}
	const history = [];
	if (Array.isArray(raw["history"])) for (const item of raw["history"]) {
		const parsed = parseHistoryEntry(item);
		if (parsed !== void 0) history.push(parsed);
	}
	const lastBoot = parseBootSummary(raw["lastBoot"]);
	const localOverrides = isRecord(raw["localOverrides"]) ? sanitizeConfigPatch(raw["localOverrides"]) : void 0;
	return {
		version: 1,
		activeSessions,
		pausedSessions,
		circuitBreakers,
		history: history.slice(-50),
		...lastBoot !== void 0 ? { lastBoot } : {},
		...localOverrides !== void 0 && Object.keys(localOverrides).length > 0 ? { localOverrides } : {}
	};
}
async function atomicWriteJson(filePath, payload) {
	const dir = dirname(filePath);
	await mkdir(dir, {
		recursive: true,
		mode: 448
	});
	const tmpPath = `${filePath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
	const content = `${JSON.stringify(payload, null, 2)}\n`;
	let fh;
	try {
		fh = await open(tmpPath, "wx", 384);
		await fh.writeFile(content, "utf8");
		await fh.sync();
		await fh.close();
		fh = void 0;
		await rename(tmpPath, filePath);
	} catch (error) {
		if (fh !== void 0) await fh.close().catch(() => {});
		await unlink(tmpPath).catch(() => {});
		throw error;
	}
}
/** In-memory state backed by coalesced, fsync-durable atomic persistence and O(1) lookup sets. */
var AutoResumeStore = class {
	filePath;
	doc = emptyStateDocument();
	pausedSet = /* @__PURE__ */ new Set();
	loaded = false;
	dirty = false;
	activeWrite;
	constructor(filePath = defaultStatePath()) {
		this.filePath = filePath;
	}
	async load() {
		if (this.loaded) return this.snapshot();
		try {
			const raw = await readFile(this.filePath, "utf8");
			this.doc = decodeStateDocument(JSON.parse(raw));
		} catch (error) {
			if ((typeof error === "object" && error !== null ? error.code : void 0) !== "ENOENT") {
				const backup = `${this.filePath}.corrupt-${Date.now()}`;
				await rename(this.filePath, backup).catch(() => {});
			}
			this.doc = emptyStateDocument();
		}
		this.rebuildIndexes();
		this.loaded = true;
		return this.snapshot();
	}
	/** O(1) paused-session check (avoids structuredClone + O(N) array scan). */
	isPaused(sessionId) {
		return this.pausedSet.has(sessionId);
	}
	/** O(1) read of a single active session record without cloning the entire store. */
	getActiveSession(sessionId) {
		return this.doc.activeSessions[sessionId];
	}
	/** O(1) read of a single circuit breaker record without cloning the entire store. */
	getCircuitBreaker(sessionId) {
		return this.doc.circuitBreakers[sessionId];
	}
	snapshot() {
		return structuredClone(this.doc);
	}
	/** Synchronously mutate in-memory state and schedule a coalesced atomic flush. */
	mutate(updater) {
		if (updater(this.doc) === false) return this.flush();
		this.pruneBoundedCollections();
		this.rebuildIndexes();
		return this.schedulePersist();
	}
	/** Wait for every queued write (including coalesced mutations) to settle on disk. */
	async flush() {
		while (this.activeWrite !== void 0) await this.activeWrite.catch(() => {});
	}
	schedulePersist() {
		this.dirty = true;
		if (this.activeWrite === void 0) this.activeWrite = this.drainWrites().finally(() => {
			this.activeWrite = void 0;
		});
		return this.activeWrite;
	}
	async drainWrites() {
		while (this.dirty) {
			this.dirty = false;
			const copy = structuredClone(this.doc);
			await atomicWriteJson(this.filePath, copy);
		}
	}
	rebuildIndexes() {
		this.pausedSet = new Set(this.doc.pausedSessions);
	}
	pruneBoundedCollections() {
		if (this.doc.history.length > 50) this.doc.history = this.doc.history.slice(-50);
		if (this.doc.pausedSessions.length > 1e3) this.doc.pausedSessions = this.doc.pausedSessions.slice(-1e3);
		const activeKeys = Object.keys(this.doc.activeSessions);
		if (activeKeys.length > 200) {
			const sorted = activeKeys.map((k) => [k, this.doc.activeSessions[k]?.updatedAt ?? 0]).sort((a, b) => b[1] - a[1]);
			const keep = new Set(sorted.slice(0, 200).map(([k]) => k));
			for (const k of activeKeys) if (!keep.has(k)) delete this.doc.activeSessions[k];
		}
		const breakerKeys = Object.keys(this.doc.circuitBreakers);
		if (breakerKeys.length > 200) {
			const sorted = breakerKeys.map((k) => {
				const b = this.doc.circuitBreakers[k];
				return [k, Math.max(b?.trippedAt ?? 0, ...b?.attempts ?? [0])];
			}).sort((a, b) => b[1] - a[1]);
			const keep = new Set(sorted.slice(0, 200).map(([k]) => k));
			for (const k of breakerKeys) if (!keep.has(k)) delete this.doc.circuitBreakers[k];
		}
	}
};
// src/version.ts
/** Package version injected at build time by tsdown (falls back cleanly in Vitest/tsx). */
const PLUGIN_VERSION = "0.2.5";
// src/web-routes.ts
/**
* Loopback-only HTTP status & control routes for the Web/Desktop Settings card.
*
* Dual-guard security model:
* 1. Host + Origin must be loopback (`localhost` / `127.0.0.1` / `[::1]`) to
*    defeat DNS rebinding from untrusted browser tabs.
* 2. Mutating POST requests must carry the per-process random control key
*    returned on the same-origin GET status document (`x-dsh-auto-resume-key`).
*
* @module dsh-auto-resume/web-routes
*/
const MAX_BODY_BYTES = 16384;
/** Mint a fresh 32-byte hex control key unique to this host process. */
function createControlKey() {
	return randomBytes(32).toString("hex");
}
function isLoopbackHostname(raw) {
	if (raw === void 0 || raw.length === 0) return false;
	const stripped = raw.trim().toLowerCase();
	let host = "";
	if (stripped.startsWith("[")) {
		const closeIdx = stripped.indexOf("]");
		if (closeIdx <= 1) return false;
		const trailing = stripped.slice(closeIdx + 1);
		if (trailing.length > 0 && !/^:\d{1,5}$/.test(trailing)) return false;
		host = stripped.slice(1, closeIdx);
	} else {
		const colonIdx = stripped.lastIndexOf(":");
		if (colonIdx !== -1 && !stripped.slice(0, colonIdx).includes(":")) {
			const port = stripped.slice(colonIdx + 1);
			if (!/^\d{1,5}$/.test(port)) return false;
			host = stripped.slice(0, colonIdx);
		} else host = stripped;
	}
	return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost");
}
function hostIsLoopback(req) {
	return isLoopbackHostname(req.headers.host);
}
function originIsLoopback(req) {
	const origin = req.headers.origin;
	if (origin === void 0 || origin.length === 0) return true;
	try {
		return isLoopbackHostname(new URL(origin).hostname);
	} catch {
		return false;
	}
}
function keysEqual(expected, actual) {
	if (actual === void 0 || actual.length !== expected.length) return false;
	try {
		return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(actual, "utf8"));
	} catch {
		return false;
	}
}
function sendJson(res, statusCode, body) {
	const payload = JSON.stringify(body);
	res.statusCode = statusCode;
	res.setHeader("Content-Type", "application/json; charset=utf-8");
	res.setHeader("Cache-Control", "no-store");
	res.setHeader("X-Content-Type-Options", "nosniff");
	res.end(payload);
}
var PayloadTooLargeError = class extends Error {
	constructor() {
		super("Request body too large");
		this.name = "PayloadTooLargeError";
	}
};
async function readJsonBody(req) {
	const chunks = [];
	let total = 0;
	for await (const chunk of req) {
		const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		total += buf.length;
		if (total > MAX_BODY_BYTES) throw new PayloadTooLargeError();
		chunks.push(buf);
	}
	const text = Buffer.concat(chunks).toString("utf8").trim();
	if (text.length === 0) return {};
	return JSON.parse(text);
}
function buildWebStatus(engine, controlKey) {
	return {
		...engine.getStatus(),
		plugin: PLUGIN_PACKAGE_NAME,
		version: PLUGIN_VERSION,
		controlKey,
		now: Date.now()
	};
}
/** Pure handler factory (tested directly without starting an HTTP server). */
function createWebRouteHandlers(deps, controlKey = createControlKey()) {
	const handleStatus = (req, res) => {
		if (!hostIsLoopback(req) || !originIsLoopback(req)) {
			sendJson(res, 403, {
				ok: false,
				error: "Forbidden origin"
			});
			return;
		}
		if (req.method !== "GET") {
			sendJson(res, 405, {
				ok: false,
				error: "Method not allowed"
			});
			return;
		}
		sendJson(res, 200, buildWebStatus(deps.engine, controlKey));
	};
	const handleControl = async (req, res) => {
		if (!hostIsLoopback(req) || !originIsLoopback(req)) {
			sendJson(res, 403, {
				ok: false,
				error: "Forbidden origin"
			});
			return;
		}
		if (req.method !== "POST") {
			sendJson(res, 405, {
				ok: false,
				error: "Method not allowed"
			});
			return;
		}
		const headerVal = req.headers[CONTROL_KEY_HEADER];
		if (!keysEqual(controlKey, Array.isArray(headerVal) ? headerVal[0] : headerVal)) {
			sendJson(res, 403, {
				ok: false,
				error: "Invalid control key"
			});
			return;
		}
		let body;
		try {
			body = await readJsonBody(req);
		} catch (error) {
			sendJson(res, error instanceof PayloadTooLargeError ? 413 : 400, {
				ok: false,
				error: error instanceof Error ? error.message : "Invalid JSON"
			});
			return;
		}
		if (typeof body !== "object" || body === null || Array.isArray(body)) {
			sendJson(res, 400, {
				ok: false,
				error: "Expected JSON object"
			});
			return;
		}
		const payload = body;
		const action = payload["action"];
		try {
			if (action === "update-config") {
				const rawPatch = payload["patch"];
				if (typeof rawPatch !== "object" || rawPatch === null || Array.isArray(rawPatch)) {
					sendJson(res, 400, {
						ok: false,
						error: "Missing patch object"
					});
					return;
				}
				const patch = sanitizeConfigPatch(rawPatch);
				await deps.updateConfig(patch);
				sendJson(res, 200, {
					ok: true,
					status: buildWebStatus(deps.engine, controlKey)
				});
				return;
			}
			if (action === "scan-now") {
				sendJson(res, 200, {
					ok: true,
					summary: await deps.engine.scanAndResume("manual"),
					status: buildWebStatus(deps.engine, controlKey)
				});
				return;
			}
			if (action === "resume-session") {
				const sessionId = typeof payload["sessionId"] === "string" ? payload["sessionId"] : "";
				if (sessionId.length === 0) {
					sendJson(res, 400, {
						ok: false,
						error: "Missing sessionId"
					});
					return;
				}
				sendJson(res, 200, {
					ok: true,
					outcome: await deps.engine.resumeSession(sessionId),
					status: buildWebStatus(deps.engine, controlKey)
				});
				return;
			}
			if (action === "clear-history") {
				sendJson(res, 200, {
					ok: true,
					cleared: await deps.engine.clearHistory(),
					status: buildWebStatus(deps.engine, controlKey)
				});
				return;
			}
			if (action === "reset-breakers") {
				const sessionId = typeof payload["sessionId"] === "string" && payload["sessionId"].length > 0 ? payload["sessionId"] : void 0;
				sendJson(res, 200, {
					ok: true,
					cleared: await deps.engine.resetCircuitBreakers(sessionId),
					status: buildWebStatus(deps.engine, controlKey)
				});
				return;
			}
			if (action === "set-session-paused") {
				const sessionId = typeof payload["sessionId"] === "string" ? payload["sessionId"] : "";
				const paused = typeof payload["paused"] === "boolean" ? payload["paused"] : void 0;
				if (sessionId.length === 0 || paused === void 0) {
					sendJson(res, 400, {
						ok: false,
						error: "Missing sessionId or paused boolean"
					});
					return;
				}
				await deps.engine.setSessionPaused(sessionId, paused);
				sendJson(res, 200, {
					ok: true,
					status: buildWebStatus(deps.engine, controlKey)
				});
				return;
			}
			sendJson(res, 400, {
				ok: false,
				error: `Unknown action: ${String(action)}`
			});
		} catch (error) {
			sendJson(res, 500, {
				ok: false,
				error: error instanceof Error ? error.message : String(error)
			});
		}
	};
	return {
		controlKey,
		handleStatus,
		handleControl
	};
}
/** Register loopback status & control routes whenever `webServer` is present. */
function registerWebRoutes(ctx, deps) {
	ctx.inject(["webServer"], (webCtx) => {
		const server = webCtx.webServer;
		if (server === void 0 || typeof server.register !== "function") {
			ctx.logger.warn(`${LOG_PREFIX} webServer service unavailable`);
			return;
		}
		const { handleStatus, handleControl } = createWebRouteHandlers(deps);
		webCtx.effect(() => {
			const disposeStatus = server.register({
				kind: "exact",
				path: STATUS_ROUTE_PATH,
				handler: handleStatus
			});
			const disposeControl = server.register({
				kind: "exact",
				path: CONTROL_ROUTE_PATH,
				handler: handleControl
			});
			return () => {
				disposeStatus();
				disposeControl();
			};
		}, "dsh-auto-resume:web-routes");
	});
}
// src/index.ts
/**
* DSH Auto Resume — Cordis Host plugin entrypoint.
*
* Automatically resumes interrupted conversations and re-arms active `/goal`
* sessions after DeepSeek Harness engine restarts, across Desktop, `dsh web`,
* CLI/headless, and DSH-Go mobile.
*
* @module dsh-auto-resume
*/
const name = CORDIS_PLUGIN_NAME;
const inject = ["agents", "sessions"];
const DELIVER_SUBAGENT_PROMPT = Symbol.for("dsh.subagent.deliverPrompt");
function isNonResumableSubagentError(error) {
	if (typeof error !== "object" || error === null) return false;
	const rec = error;
	const code = typeof rec.code === "string" ? rec.code : "";
	if (code === "NOT_RESUMABLE" || code === "UNAUTHORIZED" || code === "subagent/not-resumable" || code === "subagent/unauthorized" || code === "session/agent-busy") return true;
	const msg = typeof rec.message === "string" ? rec.message : "";
	return msg.includes("cannot be resumed") || msg.includes("owned by subagent routing");
}
/** Resolve our Cordis entry namespace in `settings`, defaulting to `CORDIS_PLUGIN_NAME`. */
function resolveSettingsNamespace(settings) {
	try {
		const entries = settings.describe?.() ?? [];
		const exact = entries.find((e) => e.ns === CORDIS_PLUGIN_NAME);
		if (exact !== void 0) return exact.ns;
		const fuzzy = entries.find((e) => e.ns.includes("auto-resume"));
		if (fuzzy !== void 0) return fuzzy.ns;
	} catch {}
	return CORDIS_PLUGIN_NAME;
}
/** Cordis plugin entry point. */
function apply(ctx, rawConfig = {}) {
	const store = new AutoResumeStore(defaultStatePath());
	let activeSessionController;
	let activeSettings;
	let localOverrides = {};
	const getService = (key) => {
		try {
			return ctx.get?.(key);
		} catch {
			return;
		}
	};
	const getAgents = () => ctx.agents;
	const getSessions = () => ctx.sessions;
	const getConfig = () => resolveConfigSnapshot(rawConfig, localOverrides);
	const getLocale = () => pickLocale(getConfig().locale, resolveHostLocale());
	const bridge = {
		getConfig,
		getLiveAgent: (sessionId) => getAgents().get(sessionId),
		listLiveAgents: () => getAgents().list(),
		listPersistedSessions: async (signal) => {
			const controller = activeSessionController ?? getService("sessionController");
			if (controller?.list !== void 0) try {
				const listed = await controller.list({}, signal);
				if (Array.isArray(listed?.items) && listed.items.length > 0) return listed.items.map((item) => ({
					id: item.sessionId,
					...item.createdAt !== void 0 ? { createdAt: item.createdAt } : {},
					...item.origin !== void 0 ? { origin: item.origin } : {},
					...item.parentSessionId !== void 0 ? { parentSession: item.parentSessionId } : item.parentSession !== void 0 ? { parentSession: item.parentSession } : {},
					...item.delegationDepth !== void 0 ? { delegationDepth: item.delegationDepth } : {}
				}));
			} catch {}
			const query = getService("sessionQuery");
			if (query !== void 0 && typeof query.listSessions === "function") return (await query.listSessions(signal)).map((r) => r.header);
			const persistence = getService("sessionPersistence");
			if (persistence?.list !== void 0) return (await persistence.list(signal !== void 0 ? { signal } : void 0)).map((r) => r.header);
			return [];
		},
		loadSessionLog: async (sessionId, signal) => {
			const liveSession = getSessions().get(sessionId);
			if (liveSession !== void 0 && typeof liveSession.snapshotEvents === "function") return {
				header: liveSession.header,
				events: liveSession.snapshotEvents(0)
			};
			const query = getService("sessionQuery");
			if (query !== void 0 && typeof query.load === "function") try {
				const loaded = await query.load(sessionId, signal);
				return {
					header: loaded.header,
					events: loaded.events
				};
			} catch {
				return;
			}
			const persistence = getService("sessionPersistence");
			if (persistence?.open !== void 0) {
				let handle;
				try {
					handle = await persistence.open(sessionId, "read", signal !== void 0 ? { signal } : void 0);
					const read = await handle.read(0, void 0, signal !== void 0 ? { signal } : void 0);
					return {
						header: handle.header,
						events: read.events
					};
				} catch {
					return;
				} finally {
					await handle?.close().catch(() => {});
				}
			}
		},
		resolveAgent: async (sessionId) => {
			const live = getAgents().get(sessionId);
			if (live !== void 0) return live;
			const controller = activeSessionController ?? getService("sessionController");
			if (controller !== void 0 && typeof controller.resolveAgent === "function") {
				const resolved = await controller.resolveAgent(sessionId);
				if ("error" in resolved) throw resolved.error;
				return resolved.agent;
			}
			return (await getAgents().resume({ resumeSessionId: sessionId })).agent;
		},
		resumeSubagent: async ({ parentSessionId, childSessionId, text, reason, attempt, signal }) => {
			const liveChild = getAgents().get(childSessionId);
			if (liveChild !== void 0 && liveChild.status !== "idle") return "skipped-busy";
			const subagents = getService("subagents");
			if (subagents === void 0) return "skipped-no-work";
			let parent = getAgents().get(parentSessionId);
			if (parent === void 0) try {
				parent = await bridge.resolveAgent(parentSessionId);
			} catch (error) {
				if (isNonResumableSubagentError(error)) return "skipped-no-work";
				throw error;
			}
			const activeSignal = signal ?? new AbortController().signal;
			try {
				const deliver = subagents[DELIVER_SUBAGENT_PROMPT];
				if (typeof deliver === "function") await deliver.call(subagents, parent, childSessionId, [{
					type: "text",
					text
				}], {
					kind: "user",
					autoResume: true,
					reason,
					attempt
				}, activeSignal, "queue");
				else if (typeof subagents.prompt === "function") await subagents.prompt({
					parentSessionId,
					childSessionId,
					mode: "continuable",
					delivery: "queue",
					requestId: `${AUTO_RESUME_RPC_PREFIX}${randomUUID()}`,
					content: [{
						type: "text",
						text
					}]
				}, activeSignal);
				else return "skipped-no-work";
			} catch (error) {
				if (isNonResumableSubagentError(error)) return "skipped-no-work";
				throw error;
			}
			const childSession = getSessions().get(childSessionId);
			if (childSession !== void 0) await bridge.flushSession(childSession);
			return "resumed-turn";
		},
		flushSession: async (session) => {
			try {
				await getSessions().flush(session);
			} catch (error) {
				ctx.logger.warn(`${LOG_PREFIX} session flush failed for "${session.id}": ${String(error)}`);
			}
		},
		withoutInitiator: (fn) => getAgents().withoutInitiator(fn),
		isArchived: (sessionId) => {
			return getService("workspaceRegistry")?.archivedSessionIds?.includes(sessionId) ?? false;
		},
		getGoal: (agent) => {
			const goals = getService("goals");
			if (goals === void 0 || typeof goals.get !== "function") return void 0;
			return goals.get(agent);
		},
		resumeGoal: (agent, ref) => {
			const goals = getService("goals");
			if (goals === void 0 || typeof goals.resume !== "function") return void 0;
			return goals.resume(agent, ref);
		},
		log: {
			info: (msg) => ctx.logger.info(`${LOG_PREFIX} ${msg}`),
			warn: (msg) => ctx.logger.warn(`${LOG_PREFIX} ${msg}`)
		}
	};
	const engine = new AutoResumeEngine(store, bridge);
	const updateConfig = async (patch) => {
		if (Object.keys(patch).length === 0) return;
		const settings = activeSettings ?? getService("settings");
		if (settings?.update !== void 0) try {
			const ns = resolveSettingsNamespace(settings);
			await settings.update(ns, patch);
			let clearedAny = false;
			for (const key of Object.keys(patch)) if (localOverrides[key] !== void 0) {
				delete localOverrides[key];
				clearedAny = true;
			}
			if (clearedAny) await store.mutate((doc) => {
				if (Object.keys(localOverrides).length > 0) doc.localOverrides = { ...localOverrides };
				else delete doc.localOverrides;
			});
			engine.emitChange();
			return;
		} catch (error) {
			ctx.logger.warn(`${LOG_PREFIX} settings.update fallback to local store: ${String(error)}`);
		}
		localOverrides = {
			...localOverrides,
			...patch
		};
		await store.mutate((doc) => {
			doc.localOverrides = { ...localOverrides };
		});
		engine.emitChange();
	};
	ctx.inject(["sessionController"], (webCtx) => {
		const controller = webCtx.sessionController;
		if (controller === void 0) return;
		webCtx.effect(() => {
			activeSessionController = controller;
			return () => {
				if (activeSessionController === controller) activeSessionController = void 0;
			};
		}, "dsh-auto-resume:session-controller");
	});
	ctx.inject(["settings"], (settingsCtx) => {
		const settings = settingsCtx.settings;
		if (settings === void 0) return;
		settingsCtx.effect(() => {
			activeSettings = settings;
			let disposePolicy;
			try {
				disposePolicy = settings.configure?.({ auto: false }, ctx.fiber);
			} catch {}
			return () => {
				disposePolicy?.();
				if (activeSettings === settings) activeSettings = void 0;
			};
		}, "dsh-auto-resume:settings");
		settingsCtx.on("settings/updated", () => engine.emitChange());
	});
	const bus = ctx;
	bus.on("agent/created", (payload) => {
		const agent = payload?.agent;
		if (agent !== void 0) engine.onAgentCreated(agent);
	});
	bus.on("agent/status", (payload) => {
		const p = payload;
		if (p?.agent !== void 0 && typeof p.status === "string") engine.onAgentStatus(p.agent, p.status);
	});
	bus.on("agent/disposed", (payload) => {
		const agent = payload?.agent;
		if (agent !== void 0) engine.onAgentDisposed(agent);
	});
	bus.on("goal/changed", (payload) => {
		const agent = payload?.agent;
		if (agent !== void 0) engine.onGoalChanged(agent);
	});
	bus.on("session/event", (session, event) => {
		if (session !== void 0 && event !== void 0) engine.onSessionEvent(session, event);
	});
	registerAutoResumeCommands(ctx, {
		engine,
		updateConfig,
		getLocale
	});
	registerWebRoutes(ctx, {
		engine,
		updateConfig
	});
	registerDshGoPanel(ctx, {
		engine,
		updateConfig,
		getLocale
	});
	ctx.effect(() => {
		engine.initialize().then(() => {
			const savedOverrides = store.snapshot().localOverrides;
			if (savedOverrides !== void 0) localOverrides = { ...savedOverrides };
			engine.scheduleBootRecovery();
		}).catch((error) => {
			ctx.logger.warn(`${LOG_PREFIX} initialization failed: ${String(error)}`);
		});
		return () => engine.dispose();
	}, "dsh-auto-resume:lifecycle");
}
export { ALL_RESUME_MODES, AUTO_RESUME_RPC_PREFIX, AutoResumeEngine, AutoResumeStore, CORDIS_PLUGIN_NAME, Config, DEFAULT_CONFIG, DEFAULT_CONTINUE_PROMPT, DEFAULT_SUBAGENT_CONTINUE_PROMPT, PLUGIN_DISPLAY_NAME, PLUGIN_PACKAGE_NAME, PLUGIN_VERSION, activeEngineName, analyzeJsonlTranscriptsBatch, analyzeSessionLog, analyzeSessionsBatch, apply, buildPanelData, buildPanelView, buildWebStatus, classifyCommandInput, classifyCommandOpcodes, classifyCommandsBatch, classifyTurnEndReason, computeBackoffDelayMs, createControlKey, createWebRouteHandlers, decodeStateDocument, defaultStatePath, emptyStateDocument, evaluateBreakerBudget, executeAutoResumeCommand, formatParentResumedChildrenNote, hostIsLoopback, inject, isAutoResumeMessageData, isHumanUserMessageData, isResumeMode, isSubagentHeader, name, originIsLoopback, registerAutoResumeCommands, registerDshGoPanel, registerWebRoutes, resolveConfigSnapshot, sanitizeConfigPatch, unwrapVolatile };
