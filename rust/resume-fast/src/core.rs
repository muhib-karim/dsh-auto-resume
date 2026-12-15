use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::thread;

const AUTO_RESUME_RPC_PREFIX: &str = "dsh-auto-resume:";
const CLOCK_SKEW_TOLERANCE_MS: i64 = 60_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionHeader {
    pub id: String,
    #[serde(default)]
    pub created_at: Option<f64>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub origin: Option<String>,
    #[serde(default)]
    pub parent_session: Option<String>,
    #[serde(default)]
    pub delegation_depth: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionEvent {
    #[serde(default)]
    pub seq: Option<f64>,
    #[serde(default)]
    pub r#type: String,
    #[serde(default)]
    pub time: Option<f64>,
    #[serde(default)]
    pub data: Option<Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeOptions {
    #[serde(default)]
    pub resume_subagents: bool,
    #[serde(default)]
    pub max_subagent_depth: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DurableGoalSummary {
    pub id: String,
    pub revision: f64,
    pub objective: String,
    pub phase: String,
    pub rounds_started: f64,
    pub max_goal_rounds: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionRecoveryAssessment {
    pub session_id: String,
    pub eligible: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ineligible_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_subagent: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_session: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delegation_depth: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subagent_mode: Option<String>,
    pub interruption: String,
    pub has_interrupted_turn: bool,
    pub has_resumable_goal: bool,
    pub awaiting_user_input: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub goal: Option<DurableGoalSummary>,
    pub last_activity_at: f64,
    pub last_seq: f64,
    pub last_user_message_was_auto_resume: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_human_message_at: Option<f64>,
    pub last_turn: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchSessionItem {
    pub header: SessionHeader,
    pub events: Vec<SessionEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BreakerBudgetResult {
    pub tripped: bool,
    pub recent_attempts: u32,
    pub remaining_budget: u32,
    pub next_eligible_at: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ClassifiedCommand {
    pub canonical: String,
    pub sub_arg: Option<String>,
    pub detected_locale: Option<String>,
    pub known: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleInputItem {
    pub session_id: String,
    pub is_subagent: bool,
    pub delegation_depth: u32,
    pub last_activity_at: f64,
    pub attempt: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledItem {
    pub session_id: String,
    pub wave: u32,
    pub delay_ms: u32,
}

fn is_subagent_header(header: &SessionHeader) -> bool {
    if header.origin.as_deref() == Some("subagent") {
        return true;
    }
    matches!(header.delegation_depth, Some(d) if d.is_finite() && d > 0.0)
}

fn as_non_empty_str(v: Option<&Value>) -> Option<&str> {
    v.and_then(|x| x.as_str()).filter(|s| !s.is_empty())
}

fn as_finite_f64(v: Option<&Value>) -> Option<f64> {
    v.and_then(|x| x.as_f64()).filter(|n| n.is_finite())
}

fn classify_turn_end_reason(reason: Option<&Value>) -> &'static str {
    let Some(obj) = reason.and_then(|v| v.as_object()) else {
        return "none";
    };
    match obj.get("kind").and_then(|v| v.as_str()) {
        Some("interrupted") => "interrupted-turn",
        Some("aborted")
            if obj
                .get("reason")
                .and_then(|v| v.as_object())
                .and_then(|r| r.get("kind"))
                .and_then(|v| v.as_str())
                == Some("disposed") =>
        {
            "disposed-turn"
        }
        _ => "none",
    }
}

fn is_auto_resume_message_data(data: &serde_json::Map<String, Value>) -> bool {
    let Some(source) = data.get("source").and_then(|v| v.as_object()) else {
        return false;
    };
    if source.get("autoResume").and_then(|v| v.as_bool()) == Some(true)
        || source.get("kind").and_then(|v| v.as_str()) == Some("auto-resume")
    {
        return true;
    }
    source
        .get("rpcId")
        .and_then(|v| v.as_str())
        .is_some_and(|s| s.starts_with(AUTO_RESUME_RPC_PREFIX))
}

fn is_human_user_message_data(data: &serde_json::Map<String, Value>) -> bool {
    let Some(source) = data.get("source").and_then(|v| v.as_object()) else {
        return false;
    };
    source.get("kind").and_then(|v| v.as_str()) == Some("user")
        && !is_auto_resume_message_data(data)
}

fn truncate_chars_with_ellipsis(s: &str, max_chars: usize) -> String {
    let count = s.chars().count();
    if count <= max_chars {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max_chars.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}

fn extract_first_text_snippet(data: &serde_json::Map<String, Value>) -> Option<String> {
    let raw = match data.get("content") {
        Some(Value::String(s)) => s.as_str(),
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(|part| part.as_object())
            .find(|obj| obj.get("type").and_then(|v| v.as_str()) == Some("text"))
            .and_then(|obj| obj.get("text").and_then(|v| v.as_str()))
            .unwrap_or(""),
        _ => "",
    };
    let collapsed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        return None;
    }
    Some(truncate_chars_with_ellipsis(&collapsed, 44))
}

/// Deterministic session transcript analyzer matching `src/analyzer.ts` 1:1.
pub fn analyze_session_log(
    header: &SessionHeader,
    events: &[SessionEvent],
    options: &AnalyzeOptions,
) -> SessionRecoveryAssessment {
    let session_id = header.id.clone();
    let mut last_activity_at = header
        .created_at
        .filter(|n| n.is_finite())
        .unwrap_or(0.0);
    let mut last_seq = -1.0_f64;
    let mut title: Option<String> = None;
    let mut fallback_title: Option<String> = None;
    let mut descriptor_label: Option<String> = None;
    let mut subagent_mode: Option<String> = None;

    let subagent = is_subagent_header(header);
    let parent_session = header
        .parent_session
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let delegation_depth = if subagent {
        Some(
            header
                .delegation_depth
                .filter(|d| d.is_finite() && *d > 0.0)
                .unwrap_or(1.0),
        )
    } else {
        None
    };

    if subagent {
        if !options.resume_subagents {
            return SessionRecoveryAssessment {
                session_id,
                eligible: false,
                ineligible_reason: Some("subagent".into()),
                is_subagent: Some(true),
                parent_session,
                delegation_depth,
                subagent_mode: None,
                interruption: "none".into(),
                has_interrupted_turn: false,
                has_resumable_goal: false,
                awaiting_user_input: false,
                title: None,
                goal: None,
                last_activity_at,
                last_seq,
                last_user_message_was_auto_resume: false,
                last_human_message_at: None,
                last_turn: 0.0,
            };
        }
        let max_depth = options.max_subagent_depth.unwrap_or(3) as f64;
        if delegation_depth.is_some_and(|d| d > max_depth) {
            return SessionRecoveryAssessment {
                session_id,
                eligible: false,
                ineligible_reason: Some("subagent-depth".into()),
                is_subagent: Some(true),
                parent_session,
                delegation_depth,
                subagent_mode: None,
                interruption: "none".into(),
                has_interrupted_turn: false,
                has_resumable_goal: false,
                awaiting_user_input: false,
                title: None,
                goal: None,
                last_activity_at,
                last_seq,
                last_user_message_was_auto_resume: false,
                last_human_message_at: None,
                last_turn: 0.0,
            };
        }
    }

    let mut saw_any_turn = false;
    let mut open_turn = false;
    let mut last_turn = 0.0_f64;
    let mut last_turn_end_kind: &'static str = "none";
    let mut open_approvals: HashSet<String> = HashSet::new();
    let mut open_questions: HashSet<String> = HashSet::new();
    let mut last_interrupted_awaiting_user = false;
    let mut goal: Option<DurableGoalSummary> = None;
    let mut last_user_message_was_auto_resume = false;
    let mut last_human_message_at: Option<f64> = None;

    for (idx, event) in events.iter().enumerate() {
        let seq = event.seq.filter(|n| n.is_finite()).unwrap_or(idx as f64);
        if seq > last_seq {
            last_seq = seq;
        }
        if let Some(time) = event.time.filter(|n| n.is_finite()) {
            if time > last_activity_at {
                last_activity_at = time;
            }
        }
        let data = event.data.as_ref().and_then(|v| v.as_object());

        match event.r#type.as_str() {
            "subagent/descriptor" => {
                if subagent_mode.is_none() {
                    if let Some(d) = data {
                        if let Some(m) = d.get("mode").and_then(|v| v.as_str()) {
                            if matches!(m, "continuable" | "one-shot" | "external" | "unknown") {
                                subagent_mode = Some(m.to_string());
                            }
                        }
                        if descriptor_label.is_none() {
                            if let Some(lbl) = as_non_empty_str(d.get("label")).map(str::trim) {
                                if !lbl.is_empty() {
                                    descriptor_label = Some(truncate_chars_with_ellipsis(lbl, 44));
                                }
                            }
                        }
                    }
                }
            }
            "session/title" => {
                if let Some(t) = data
                    .and_then(|d| as_non_empty_str(d.get("title")))
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    title = Some(t.to_string());
                }
            }
            "turn/start" => {
                saw_any_turn = true;
                open_turn = true;
                if let Some(tn) = data.and_then(|d| as_finite_f64(d.get("turn"))) {
                    last_turn = tn;
                } else {
                    last_turn += 1.0;
                }
                last_turn_end_kind = "none";
                open_approvals.clear();
                open_questions.clear();
                last_interrupted_awaiting_user = false;
            }
            "turn/end" => {
                let reason_kind = classify_turn_end_reason(data.and_then(|d| d.get("reason")));
                let was_awaiting = !open_approvals.is_empty() || !open_questions.is_empty();
                open_turn = false;
                last_turn_end_kind = reason_kind;
                last_interrupted_awaiting_user = reason_kind != "none" && was_awaiting;
                open_approvals.clear();
                open_questions.clear();
            }
            "approval/asked" => {
                let call_id = data
                    .and_then(|d| {
                        as_non_empty_str(d.get("callId")).or_else(|| as_non_empty_str(d.get("id")))
                    })
                    .map(str::to_string)
                    .unwrap_or_else(|| format!("seq:{}", seq as i64));
                open_approvals.insert(call_id);
            }
            "approval/decided" => {
                let call_id = data.and_then(|d| {
                    as_non_empty_str(d.get("callId")).or_else(|| as_non_empty_str(d.get("id")))
                });
                if let Some(cid) = call_id {
                    open_approvals.remove(cid);
                } else {
                    open_approvals.clear();
                }
            }
            "tool/call" => {
                if let Some(d) = data {
                    let name = as_non_empty_str(d.get("name"));
                    let call_id = as_non_empty_str(d.get("callId"))
                        .or_else(|| as_non_empty_str(d.get("id")));
                    if matches!(name, Some("ask_user_question" | "ask_user")) {
                        if let Some(cid) = call_id {
                            open_questions.insert(cid.to_string());
                        }
                    }
                }
            }
            "tool/result" => {
                if let Some(d) = data {
                    let call_id = as_non_empty_str(d.get("callId"))
                        .or_else(|| as_non_empty_str(d.get("toolCallId")));
                    if let Some(cid) = call_id {
                        open_questions.remove(cid);
                        open_approvals.remove(cid);
                    }
                }
            }
            "goal/change" => {
                if let Some(d) = data {
                    if d.get("operation").and_then(|v| v.as_str()) == Some("clear") {
                        goal = None;
                    } else if let Some(g) = d.get("goal").and_then(|v| v.as_object()) {
                        let id = as_non_empty_str(g.get("id"));
                        let revision = as_finite_f64(g.get("revision"));
                        let objective = as_non_empty_str(g.get("objective"));
                        let phase = g.get("phase").and_then(|v| v.as_str());
                        let max_goal_rounds = as_finite_f64(g.get("maxGoalRounds")).unwrap_or(256.0);
                        let rounds_started = as_finite_f64(d.get("roundsStarted")).unwrap_or(0.0);
                        if let (Some(id), Some(revision), Some(objective), Some(phase)) =
                            (id, revision, objective, phase)
                        {
                            if matches!(phase, "active" | "paused" | "blocked" | "complete") {
                                goal = Some(DurableGoalSummary {
                                    id: id.to_string(),
                                    revision,
                                    objective: objective.to_string(),
                                    phase: phase.to_string(),
                                    rounds_started,
                                    max_goal_rounds,
                                });
                            }
                        }
                    }
                }
            }
            "user/message" => {
                if let Some(d) = data {
                    if is_auto_resume_message_data(d) {
                        last_user_message_was_auto_resume = true;
                    } else if is_human_user_message_data(d) {
                        last_user_message_was_auto_resume = false;
                        if let Some(time) = event.time.filter(|n| n.is_finite()) {
                            last_human_message_at = Some(time);
                        }
                        if fallback_title.is_none() {
                            fallback_title = extract_first_text_snippet(d);
                        }
                    }
                    if let Some(ref mut cur_goal) = goal {
                        if let Some(src) = d.get("source").and_then(|v| v.as_object()) {
                            if src.get("kind").and_then(|v| v.as_str()) == Some("goal")
                                && src.get("goalId").and_then(|v| v.as_str())
                                    == Some(cur_goal.id.as_str())
                            {
                                if let Some(round) = as_finite_f64(src.get("round")) {
                                    if round > cur_goal.rounds_started {
                                        cur_goal.rounds_started = round;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    let resolved_title = title.or(descriptor_label).or(fallback_title);
    let is_subagent_opt = if subagent { Some(true) } else { None };
    let parent_opt = if subagent { parent_session } else { None };
    let depth_opt = if subagent { delegation_depth } else { None };
    let mode_opt = if subagent { subagent_mode.clone() } else { None };

    if subagent && matches!(subagent_mode.as_deref(), Some("one-shot" | "external")) {
        return SessionRecoveryAssessment {
            session_id,
            eligible: false,
            ineligible_reason: Some("subagent-one-shot".into()),
            is_subagent: is_subagent_opt,
            parent_session: parent_opt,
            delegation_depth: depth_opt,
            subagent_mode: mode_opt,
            interruption: "none".into(),
            has_interrupted_turn: false,
            has_resumable_goal: false,
            awaiting_user_input: false,
            title: resolved_title,
            goal: None,
            last_activity_at,
            last_seq,
            last_user_message_was_auto_resume,
            last_human_message_at,
            last_turn,
        };
    }

    if !saw_any_turn {
        return SessionRecoveryAssessment {
            session_id,
            eligible: false,
            ineligible_reason: Some("blank".into()),
            is_subagent: is_subagent_opt,
            parent_session: parent_opt,
            delegation_depth: depth_opt,
            subagent_mode: mode_opt,
            interruption: "none".into(),
            has_interrupted_turn: false,
            has_resumable_goal: false,
            awaiting_user_input: false,
            title: resolved_title,
            goal,
            last_activity_at,
            last_seq,
            last_user_message_was_auto_resume,
            last_human_message_at,
            last_turn,
        };
    }

    let has_resumable_goal = !subagent
        && goal
            .as_ref()
            .is_some_and(|g| g.phase == "active" && g.rounds_started < g.max_goal_rounds);

    let (interruption, awaiting_user_input) = if open_turn {
        (
            "unclosed-turn",
            !open_approvals.is_empty() || !open_questions.is_empty(),
        )
    } else if last_turn_end_kind != "none" {
        (last_turn_end_kind, last_interrupted_awaiting_user)
    } else if has_resumable_goal {
        ("disarmed-goal", false)
    } else {
        ("none", false)
    };

    let has_interrupted_turn = matches!(
        interruption,
        "unclosed-turn" | "interrupted-turn" | "disposed-turn"
    );

    SessionRecoveryAssessment {
        session_id,
        eligible: true,
        ineligible_reason: None,
        is_subagent: is_subagent_opt,
        parent_session: parent_opt,
        delegation_depth: depth_opt,
        subagent_mode: mode_opt,
        interruption: interruption.into(),
        has_interrupted_turn,
        has_resumable_goal,
        awaiting_user_input,
        title: resolved_title,
        goal,
        last_activity_at,
        last_seq,
        last_user_message_was_auto_resume,
        last_human_message_at,
        last_turn,
    }
}

pub fn analyze_sessions_batch(
    items: &[BatchSessionItem],
    options: &AnalyzeOptions,
) -> Vec<SessionRecoveryAssessment> {
    if items.len() < 16 {
        return items
            .iter()
            .map(|it| analyze_session_log(&it.header, &it.events, options))
            .collect();
    }
    let workers = thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .clamp(2, 8);
    let chunk_size = items.len().div_ceil(workers);
    let mut out = Vec::with_capacity(items.len());
    thread::scope(|s| {
        let mut handles = Vec::with_capacity(workers);
        for chunk in items.chunks(chunk_size) {
            handles.push(s.spawn(move || {
                chunk
                    .iter()
                    .map(|it| analyze_session_log(&it.header, &it.events, options))
                    .collect::<Vec<_>>()
            }));
        }
        for h in handles {
            if let Ok(mut part) = h.join() {
                out.append(&mut part);
            }
        }
    });
    out
}

/// Streams a DSH JSONL transcript file with single-buffer reuse and early subagent bailout.
pub fn analyze_jsonl_file(path: &str, options: &AnalyzeOptions) -> Option<SessionRecoveryAssessment> {
    let file = File::open(path).ok()?;
    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut line = String::with_capacity(1024);

    let header: SessionHeader = loop {
        line.clear();
        let n = reader.read_line(&mut line).ok()?;
        if n == 0 {
            return None;
        }
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            break serde_json::from_str(trimmed).ok()?;
        }
    };

    // Fast path: ineligible subagents need zero event parsing!
    if is_subagent_header(&header) {
        if !options.resume_subagents {
            return Some(analyze_session_log(&header, &[], options));
        }
        let depth = header
            .delegation_depth
            .filter(|d| d.is_finite() && *d > 0.0)
            .unwrap_or(1.0);
        if depth > options.max_subagent_depth.unwrap_or(3) as f64 {
            return Some(analyze_session_log(&header, &[], options));
        }
    }

    let mut events = Vec::with_capacity(64);
    loop {
        line.clear();
        let n = match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(n) => n,
            Err(_) => break,
        };
        if n == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(ev) = serde_json::from_str::<SessionEvent>(trimmed) {
            events.push(ev);
        }
    }
    Some(analyze_session_log(&header, &events, options))
}

pub fn analyze_jsonl_files_batch(
    paths: &[String],
    options: &AnalyzeOptions,
) -> Vec<Option<SessionRecoveryAssessment>> {
    if paths.len() < 8 {
        return paths
            .iter()
            .map(|p| analyze_jsonl_file(p, options))
            .collect();
    }
    let workers = thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .clamp(2, 8);
    let chunk_size = paths.len().div_ceil(workers);
    let mut out = Vec::with_capacity(paths.len());
    thread::scope(|s| {
        let mut handles = Vec::with_capacity(workers);
        for chunk in paths.chunks(chunk_size) {
            handles.push(s.spawn(move || {
                chunk
                    .iter()
                    .map(|p| analyze_jsonl_file(p, options))
                    .collect::<Vec<_>>()
            }));
        }
        for h in handles {
            if let Ok(mut part) = h.join() {
                out.append(&mut part);
            }
        }
    });
    out
}

/// Deterministic FNV-1a 64-bit hash + SplitMix64 mixing for reproducible ±15% decorrelated jitter.
fn deterministic_jitter_unit(seed: &str, slot: u32, attempt: u32) -> f64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in seed.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h ^= (slot as u64) | ((attempt as u64) << 32);
    h = h.wrapping_add(0x9e3779b97f4a7c15);
    h = (h ^ (h >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    h = (h ^ (h >> 27)).wrapping_mul(0x94d049bb133111eb);
    h ^= h >> 31;
    // Map to [-1.0, +1.0]
    let norm = ((h >> 11) as f64) * (1.0 / ((1u64 << 53) as f64));
    norm * 2.0 - 1.0
}

/// Exponential attempt backoff with bounded ±15% decorrelated jitter.
/// Returns 0 immediately when `stagger_ms == 0` or (`slot_index == 0 && attempt <= 1`).
pub fn compute_backoff_delay_ms(
    slot_index: u32,
    attempt: u32,
    stagger_ms: u32,
    max_backoff_ms: u32,
    seed: &str,
) -> u32 {
    if stagger_ms == 0 {
        return 0;
    }
    if slot_index == 0 && attempt <= 1 {
        return 0;
    }
    let cap = max_backoff_ms.max(stagger_ms).min(30_000);
    let shift = attempt.saturating_sub(1).min(4);
    let exp_base = (stagger_ms as u64).saturating_mul(1u64 << shift).min(cap as u64);
    let jitter_ratio = deterministic_jitter_unit(seed, slot_index, attempt) * 0.15;
    let adjusted = ((exp_base as f64) * (1.0 + jitter_ratio)).round();
    adjusted.clamp(0.0, cap as f64) as u32
}

/// Clock-skew-safe sliding-window circuit breaker budget evaluation.
pub fn evaluate_breaker_budget(
    attempts: &[f64],
    now_ms: f64,
    window_ms: f64,
    max_resumes: u32,
) -> BreakerBudgetResult {
    let win = if window_ms.is_finite() && window_ms > 0.0 {
        window_ms
    } else {
        900_000.0
    };
    let mut recent: Vec<f64> = attempts
        .iter()
        .copied()
        .filter(|&ts| {
            ts.is_finite()
                && ts <= now_ms + (CLOCK_SKEW_TOLERANCE_MS as f64)
                && (now_ms - ts) <= win
        })
        .collect();
    recent.sort_by(|a, b| a.total_cmp(b));
    let count = recent.len() as u32;
    let tripped = count >= max_resumes;
    let remaining_budget = max_resumes.saturating_sub(count);
    let next_eligible_at = if tripped && !recent.is_empty() {
        recent[0] + win
    } else {
        now_ms
    };
    BreakerBudgetResult {
        tripped,
        recent_attempts: count,
        remaining_budget,
        next_eligible_at,
    }
}

pub fn plan_recovery_schedule(
    items: &[ScheduleInputItem],
    stagger_ms: u32,
    max_backoff_ms: u32,
    boot_id: &str,
) -> Vec<ScheduledItem> {
    let mut subagents: Vec<&ScheduleInputItem> = items.iter().filter(|i| i.is_subagent).collect();
    let mut top_level: Vec<&ScheduleInputItem> = items.iter().filter(|i| !i.is_subagent).collect();

    subagents.sort_by(|a, b| {
        a.delegation_depth
            .cmp(&b.delegation_depth)
            .then_with(|| b.last_activity_at.total_cmp(&a.last_activity_at))
            .then_with(|| a.session_id.cmp(&b.session_id))
    });
    top_level.sort_by(|a, b| {
        b.last_activity_at
            .total_cmp(&a.last_activity_at)
            .then_with(|| a.session_id.cmp(&b.session_id))
    });

    let mut out = Vec::with_capacity(items.len());
    let mut slot = 0u32;
    for item in subagents {
        let seed = format!("{boot_id}:{}", item.session_id);
        let delay = compute_backoff_delay_ms(slot, item.attempt, stagger_ms, max_backoff_ms, &seed);
        out.push(ScheduledItem {
            session_id: item.session_id.clone(),
            wave: item.delegation_depth.max(1),
            delay_ms: delay,
        });
        slot += 1;
    }
    let top_wave = out.iter().map(|s| s.wave).max().unwrap_or(0) + 1;
    for item in top_level {
        let seed = format!("{boot_id}:{}", item.session_id);
        let delay = compute_backoff_delay_ms(slot, item.attempt, stagger_ms, max_backoff_ms, &seed);
        out.push(ScheduledItem {
            session_id: item.session_id.clone(),
            wave: top_wave,
            delay_ms: delay,
        });
        slot += 1;
    }
    out
}

/// O(1) BCP-47 / POSIX locale normalizer across all 8 supported languages.
pub fn resolve_locale_fast(raw: &str) -> Option<&'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let primary = trimmed
        .split(['-', '_', '.', '@'])
        .next()
        .unwrap_or("");
    if primary.len() == 2 {
        let b = primary.as_bytes();
        let pair = [b[0].to_ascii_lowercase(), b[1].to_ascii_lowercase()];
        return match &pair {
            b"en" => Some("en"),
            b"zh" => Some("zh"),
            b"ja" => Some("ja"),
            b"ko" => Some("ko"),
            b"es" => Some("es"),
            b"fr" => Some("fr"),
            b"de" => Some("de"),
            b"ru" => Some("ru"),
            _ => None,
        };
    }
    None
}

/// Multi-locale (8-language) slash-command trigger classifier.
pub fn classify_command_input(raw_input: &str) -> ClassifiedCommand {
    let mut iter = raw_input.split_whitespace();
    let Some(first) = iter.next() else {
        return ClassifiedCommand {
            canonical: "status".into(),
            sub_arg: None,
            detected_locale: None,
            known: true,
        };
    };
    let sub_arg = iter.next().map(str::to_string);
    let lower = first.to_lowercase();

    let matched: Option<(&'static str, Option<&'static str>)> = match lower.as_str() {
        // English
        "status" => Some(("status", Some("en"))),
        "help" | "-h" | "--help" => Some(("help", Some("en"))),
        "on" | "enable" => Some(("on", Some("en"))),
        "off" | "disable" => Some(("off", Some("en"))),
        "subagents" | "teammates" => Some(("subagents", Some("en"))),
        "now" | "scan" | "run" => Some(("now", Some("en"))),
        "resume" => Some(("resume", Some("en"))),
        "pause" | "exclude" => Some(("pause", Some("en"))),
        "allow" | "include" | "unpause" => Some(("allow", Some("en"))),
        "reset" | "unblock" => Some(("reset", Some("en"))),
        "history" | "log" => Some(("history", Some("en"))),
        "clear-history" | "clear" => Some(("clear-history", Some("en"))),
        // Chinese (zh)
        "状态" => Some(("status", Some("zh"))),
        "帮助" => Some(("help", Some("zh"))),
        "开启" | "启用" => Some(("on", Some("zh"))),
        "关闭" | "禁用" => Some(("off", Some("zh"))),
        "子代理" | "团队" => Some(("subagents", Some("zh"))),
        "立即" | "扫描" => Some(("now", Some("zh"))),
        "恢复" | "续跑" => Some(("resume", Some("zh"))),
        "暂停" | "排除" => Some(("pause", Some("zh"))),
        "允许" | "取消暂停" => Some(("allow", Some("zh"))),
        "重置" | "解封" => Some(("reset", Some("zh"))),
        "历史" | "记录" => Some(("history", Some("zh"))),
        "清空" | "清空历史" => Some(("clear-history", Some("zh"))),
        // Japanese (ja)
        "ステータス" => Some(("status", Some("ja"))),
        "ヘルプ" => Some(("help", Some("ja"))),
        "オン" | "有効" => Some(("on", Some("ja"))),
        "オフ" | "無効" => Some(("off", Some("ja"))),
        "サブエージェント" => Some(("subagents", Some("ja"))),
        "今すぐ" | "スキャン" => Some(("now", Some("ja"))),
        "再開" => Some(("resume", Some("ja"))),
        "一時停止" | "除外" => Some(("pause", Some("ja"))),
        "許可" => Some(("allow", Some("ja"))),
        "リセット" => Some(("reset", Some("ja"))),
        "履歴" => Some(("history", Some("ja"))),
        "履歴クリア" => Some(("clear-history", Some("ja"))),
        // Korean (ko)
        "상태" => Some(("status", Some("ko"))),
        "도움말" => Some(("help", Some("ko"))),
        "켜기" | "활성화" => Some(("on", Some("ko"))),
        "끄기" | "비활성화" => Some(("off", Some("ko"))),
        "서브에이전트" => Some(("subagents", Some("ko"))),
        "지금" | "스캔" => Some(("now", Some("ko"))),
        "재개" => Some(("resume", Some("ko"))),
        "일시정지" | "제외" => Some(("pause", Some("ko"))),
        "허용" => Some(("allow", Some("ko"))),
        "초기화" => Some(("reset", Some("ko"))),
        "기록" => Some(("history", Some("ko"))),
        "기록삭제" => Some(("clear-history", Some("ko"))),
        // Spanish (es)
        "estado" => Some(("status", Some("es"))),
        "ayuda" => Some(("help", Some("es"))),
        "activar" => Some(("on", Some("es"))),
        "desactivar" => Some(("off", Some("es"))),
        "subagentes" => Some(("subagents", Some("es"))),
        "ahora" | "escanear" => Some(("now", Some("es"))),
        "reanudar" => Some(("resume", Some("es"))),
        "pausar" | "excluir" => Some(("pause", Some("es"))),
        "permitir" => Some(("allow", Some("es"))),
        "reiniciar" => Some(("reset", Some("es"))),
        "historial" => Some(("history", Some("es"))),
        "limpiar" => Some(("clear-history", Some("es"))),
        // French (fr)
        "statut" => Some(("status", Some("fr"))),
        "aide" => Some(("help", Some("fr"))),
        "activer-fr" | "allumer" => Some(("on", Some("fr"))),
        "desactiver" | "désactiver" => Some(("off", Some("fr"))),
        "maintenant" => Some(("now", Some("fr"))),
        "reprendre" => Some(("resume", Some("fr"))),
        "exclure" => Some(("pause", Some("fr"))),
        "autoriser" => Some(("allow", Some("fr"))),
        "reinitialiser" | "réinitialiser" => Some(("reset", Some("fr"))),
        "historique" => Some(("history", Some("fr"))),
        "effacer" => Some(("clear-history", Some("fr"))),
        // German (de)
        "hilfe" => Some(("help", Some("de"))),
        "ein" => Some(("on", Some("de"))),
        "aus" => Some(("off", Some("de"))),
        "jetzt" => Some(("now", Some("de"))),
        "fortsetzen" => Some(("resume", Some("de"))),
        "pausieren" | "ausschliessen" | "ausschließen" => Some(("pause", Some("de"))),
        "erlauben" => Some(("allow", Some("de"))),
        "zuruecksetzen" | "zurücksetzen" => Some(("reset", Some("de"))),
        "verlauf" => Some(("history", Some("de"))),
        "leeren" => Some(("clear-history", Some("de"))),
        // Russian (ru)
        "статус" => Some(("status", Some("ru"))),
        "помощь" | "справка" => Some(("help", Some("ru"))),
        "вкл" | "включить" => Some(("on", Some("ru"))),
        "выкл" | "выключить" => Some(("off", Some("ru"))),
        "субагенты" => Some(("subagents", Some("ru"))),
        "сейчас" | "сканировать" => Some(("now", Some("ru"))),
        "продолжить" => Some(("resume", Some("ru"))),
        "пауза" | "исключить" => Some(("pause", Some("ru"))),
        "разрешить" => Some(("allow", Some("ru"))),
        "сброс" | "сбросить" => Some(("reset", Some("ru"))),
        "история" | "журнал" => Some(("history", Some("ru"))),
        "очистить" => Some(("clear-history", Some("ru"))),
        _ => None,
    };

    match matched {
        Some((canonical, loc)) => ClassifiedCommand {
            canonical: canonical.into(),
            sub_arg,
            detected_locale: loc.map(str::to_string),
            known: true,
        },
        None => ClassifiedCommand {
            canonical: lower,
            sub_arg,
            detected_locale: None,
            known: false,
        },
    }
}


/// Compact opcode mapping for zero-JSON batch command classification:
/// 0=unknown, 1=status, 2=help, 3=on, 4=off, 5=subagents, 6=now, 7=resume,
/// 8=pause, 9=allow, 10=reset, 11=history, 12=clear-history.
pub fn command_opcode(canonical: &str, known: bool) -> u8 {
    if !known {
        return 0;
    }
    match canonical {
        "status" => 1,
        "help" => 2,
        "on" => 3,
        "off" => 4,
        "subagents" => 5,
        "now" => 6,
        "resume" => 7,
        "pause" => 8,
        "allow" => 9,
        "reset" => 10,
        "history" => 11,
        "clear-history" => 12,
        _ => 0,
    }
}

/// Classifies a newline-delimited batch of 8-language commands directly into 1-byte opcodes
/// with zero intermediate JSON allocations.
pub fn classify_commands_opcodes(lines_blob: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(lines_blob.len() / 8 + 1);
    for line in lines_blob.split('\n') {
        let first = match line.split_whitespace().next() {
            Some(tok) => tok,
            None => {
                out.push(1); // empty -> status
                continue;
            }
        };
        // Fast ASCII lowercase into stack buffer when pure ASCII (avoids heap String alloc!)
        let code = if first.is_ascii() && first.len() <= 32 {
            let mut buf = [0u8; 32];
            for (i, &b) in first.as_bytes().iter().enumerate() {
                buf[i] = b.to_ascii_lowercase();
            }
            let s = std::str::from_utf8(&buf[..first.len()]).unwrap_or("");
            match s {
                "status" | "estado" | "statut" => 1,
                "help" | "-h" | "--help" | "ayuda" | "aide" | "hilfe" => 2,
                "on" | "enable" | "activar" | "activer-fr" | "allumer" | "ein" => 3,
                "off" | "disable" | "desactivar" | "desactiver" | "aus" => 4,
                "subagents" | "teammates" | "subagentes" => 5,
                "now" | "scan" | "run" | "ahora" | "escanear" | "maintenant" | "jetzt" => 6,
                "resume" | "reanudar" | "reprendre" | "fortsetzen" => 7,
                "pause" | "exclude" | "pausar" | "excluir" | "exclure" | "pausieren" | "ausschliessen" => 8,
                "allow" | "include" | "unpause" | "permitir" | "autoriser" | "erlauben" => 9,
                "reset" | "unblock" | "reiniciar" | "reinitialiser" | "zuruecksetzen" => 10,
                "history" | "log" | "historial" | "historique" | "verlauf" => 11,
                "clear-history" | "clear" | "limpiar" | "effacer" | "leeren" => 12,
                _ => 0,
            }
        } else {
            let c = classify_command_input(first);
            command_opcode(&c.canonical, c.known)
        };
        out.push(code);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn analyzes_unclosed_turn_and_goal_accurately() {
        let header = SessionHeader {
            id: "sess-1".into(),
            created_at: Some(1000.0),
            cwd: None,
            origin: Some("web".into()),
            parent_session: None,
            delegation_depth: None,
        };
        let events = vec![
            SessionEvent {
                seq: Some(0.0),
                r#type: "turn/start".into(),
                time: Some(2000.0),
                data: Some(serde_json::json!({"turn": 1})),
            },
            SessionEvent {
                seq: Some(1.0),
                r#type: "goal/change".into(),
                time: Some(2100.0),
                data: Some(serde_json::json!({
                    "operation": "set",
                    "roundsStarted": 2,
                    "goal": {"id": "g1", "revision": 1, "objective": "ship", "phase": "active", "maxGoalRounds": 10}
                })),
            },
        ];
        let res = analyze_session_log(&header, &events, &AnalyzeOptions::default());
        assert!(res.eligible);
        assert_eq!(res.interruption, "unclosed-turn");
        assert!(res.has_interrupted_turn);
        assert!(res.has_resumable_goal);
        assert_eq!(res.last_turn, 1.0);
    }

    #[test]
    fn backoff_jitter_and_breaker_budget_handle_edge_cases() {
        assert_eq!(compute_backoff_delay_ms(0, 1, 1500, 30_000, "seed"), 0);
        assert_eq!(compute_backoff_delay_ms(3, 2, 0, 30_000, "seed"), 0);
        let d1 = compute_backoff_delay_ms(1, 1, 1000, 30_000, "boot:s1");
        assert!((850..=1150).contains(&d1));
        let d2 = compute_backoff_delay_ms(1, 2, 1000, 30_000, "boot:s1");
        assert!((1700..=2300).contains(&d2));

        // Clock skew: future timestamp >60s ahead is ignored
        let b = evaluate_breaker_budget(&[10_000.0, 999_999_999.0], 12_000.0, 60_000.0, 2);
        assert!(!b.tripped);
        assert_eq!(b.recent_attempts, 1);
        assert_eq!(b.remaining_budget, 1);
    }

    #[test]
    fn classifies_commands_across_all_8_locales() {
        assert_eq!(classify_command_input("").canonical, "status");
        assert_eq!(classify_command_input("状态").canonical, "status");
        assert_eq!(classify_command_input("再開 sess-1").canonical, "resume");
        assert_eq!(classify_command_input("再開 sess-1").sub_arg.as_deref(), Some("sess-1"));
        assert_eq!(classify_command_input("일시정지").canonical, "pause");
        assert_eq!(classify_command_input("ayuda").canonical, "help");
        assert_eq!(classify_command_input("historique").canonical, "history");
        assert_eq!(classify_command_input("zurücksetzen").canonical, "reset");
        assert_eq!(classify_command_input("продолжить s2").canonical, "resume");
        assert_eq!(resolve_locale_fast("zh_CN.UTF-8"), Some("zh"));
        assert_eq!(resolve_locale_fast("ja-JP"), Some("ja"));
        assert_eq!(resolve_locale_fast("xx-YY"), None);
    }

    #[test]
    fn scans_jsonl_transcript_file() {
        let ts = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("resume-fast-{ts}.jsonl"));
        let mut f = File::create(&path).unwrap();
        writeln!(f, r#"{{"id":"s-jsonl","createdAt":100}}"#).unwrap();
        writeln!(f, r#"{{"seq":0,"type":"turn/start","time":200,"data":{{"turn":1}}}}"#).unwrap();
        let out = analyze_jsonl_file(path.to_str().unwrap(), &AnalyzeOptions::default()).unwrap();
        assert_eq!(out.session_id, "s-jsonl");
        assert_eq!(out.interruption, "unclosed-turn");
        let _ = std::fs::remove_file(&path);
    }
}
