pub mod core;

#[cfg(not(test))]
mod napi_bindings {
    use crate::core;
    use napi_derive::napi;

    #[napi]
    pub fn resume_fast_version() -> String {
        env!("CARGO_PKG_VERSION").to_string()
    }

    #[napi]
    pub fn analyze_sessions_batch_json(
        items_json: String,
        options_json: Option<String>,
    ) -> napi::Result<String> {
        let items: Vec<core::BatchSessionItem> = serde_json::from_str(&items_json)
            .map_err(|e| napi::Error::from_reason(format!("invalid items json: {e}")))?;
        let opts: core::AnalyzeOptions = match options_json {
            Some(ref s) if !s.is_empty() => serde_json::from_str(s)
                .map_err(|e| napi::Error::from_reason(format!("invalid options json: {e}")))?,
            _ => core::AnalyzeOptions::default(),
        };
        let res = core::analyze_sessions_batch(&items, &opts);
        serde_json::to_string(&res)
            .map_err(|e| napi::Error::from_reason(format!("serialize error: {e}")))
    }

    #[napi]
    pub fn analyze_jsonl_files_batch_json(
        paths_json: String,
        options_json: Option<String>,
    ) -> napi::Result<String> {
        let paths: Vec<String> = serde_json::from_str(&paths_json)
            .map_err(|e| napi::Error::from_reason(format!("invalid paths json: {e}")))?;
        let opts: core::AnalyzeOptions = match options_json {
            Some(ref s) if !s.is_empty() => serde_json::from_str(s)
                .map_err(|e| napi::Error::from_reason(format!("invalid options json: {e}")))?,
            _ => core::AnalyzeOptions::default(),
        };
        let res = core::analyze_jsonl_files_batch(&paths, &opts);
        serde_json::to_string(&res)
            .map_err(|e| napi::Error::from_reason(format!("serialize error: {e}")))
    }

    #[napi]
    pub fn compute_backoff_delay_ms(
        slot_index: u32,
        attempt: u32,
        stagger_ms: u32,
        max_backoff_ms: u32,
        seed: String,
    ) -> u32 {
        core::compute_backoff_delay_ms(slot_index, attempt, stagger_ms, max_backoff_ms, &seed)
    }

    #[napi]
    pub fn evaluate_breaker_budget_json(
        attempts: Vec<f64>,
        now_ms: f64,
        window_ms: f64,
        max_resumes: u32,
    ) -> napi::Result<String> {
        let res = core::evaluate_breaker_budget(&attempts, now_ms, window_ms, max_resumes);
        serde_json::to_string(&res)
            .map_err(|e| napi::Error::from_reason(format!("serialize error: {e}")))
    }

    #[napi]
    pub fn plan_recovery_schedule_json(
        items_json: String,
        stagger_ms: u32,
        max_backoff_ms: u32,
        boot_id: String,
    ) -> napi::Result<String> {
        let items: Vec<core::ScheduleInputItem> = serde_json::from_str(&items_json)
            .map_err(|e| napi::Error::from_reason(format!("invalid schedule json: {e}")))?;
        let res = core::plan_recovery_schedule(&items, stagger_ms, max_backoff_ms, &boot_id);
        serde_json::to_string(&res)
            .map_err(|e| napi::Error::from_reason(format!("serialize error: {e}")))
    }

    #[napi]
    pub fn resolve_locale_fast(raw: String) -> Option<String> {
        core::resolve_locale_fast(&raw).map(str::to_string)
    }

    #[napi]
    pub fn classify_command_json(raw_input: String) -> napi::Result<String> {
        let res = core::classify_command_input(&raw_input);
        serde_json::to_string(&res)
            .map_err(|e| napi::Error::from_reason(format!("serialize error: {e}")))
    }

    #[napi]
    pub fn classify_commands_batch_json(inputs_json: String) -> napi::Result<String> {
        let inputs: Vec<String> = serde_json::from_str(&inputs_json)
            .map_err(|e| napi::Error::from_reason(format!("invalid inputs json: {e}")))?;
        let res: Vec<core::ClassifiedCommand> = inputs
            .iter()
            .map(|s| core::classify_command_input(s))
            .collect();
        serde_json::to_string(&res)
            .map_err(|e| napi::Error::from_reason(format!("serialize error: {e}")))
    }

    #[napi]
    pub fn classify_commands_opcodes(lines_blob: String) -> napi::bindgen_prelude::Buffer {
        core::classify_commands_opcodes(&lines_blob).into()
    }
}
