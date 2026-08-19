use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FocusSession {
    pub id: String,
    pub start: String,
    pub end: Option<String>,
    pub duration_secs: u64,
    pub dominant_process: Option<String>,
    #[serde(default)]
    pub task_title: Option<String>,
}

pub struct FocusTracker {
    current: Option<FocusSession>,
    process_times: HashMap<String, u64>,
}

impl FocusTracker {
    pub fn new() -> Self {
        Self {
            current: None,
            process_times: HashMap::new(),
        }
    }

    pub fn start(&mut self, task_title: Option<String>) -> FocusSession {
        let session = FocusSession {
            id: Uuid::new_v4().to_string(),
            start: Utc::now().to_rfc3339(),
            end: None,
            duration_secs: 0,
            dominant_process: None,
            task_title,
        };
        self.process_times.clear();
        self.current = Some(session.clone());
        session
    }

    pub fn tick(&mut self, active_process: Option<&str>) {
        if let Some(ref mut session) = self.current {
            session.duration_secs += 1;
            if let Some(proc) = active_process {
                *self.process_times.entry(proc.to_string()).or_insert(0) += 1;
            }
        }
    }

    pub fn stop(&mut self) -> Option<(FocusSession, u64)> {
        if let Some(mut session) = self.current.take() {
            session.end = Some(Utc::now().to_rfc3339());
            let dominant = self
                .process_times
                .iter()
                .max_by_key(|&(_, count)| count)
                .map(|(proc, _)| proc.clone());
            session.dominant_process = dominant;

            let session_minutes = session.duration_secs / 60;
            let suggested_break_mins = (session_minutes / 5).clamp(5, 20);

            self.process_times.clear();
            Some((session, suggested_break_mins))
        } else {
            None
        }
    }

    pub fn current(&self) -> Option<&FocusSession> {
        self.current.as_ref()
    }

    pub fn is_active(&self) -> bool {
        self.current.is_some()
    }
}
