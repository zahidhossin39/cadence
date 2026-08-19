use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::store::Settings;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Task {
    pub id: String,
    pub title: String,
    pub created: String,
    pub touched: String,
    pub active: bool,
    pub done: bool,
    pub done_at: Option<String>,
    pub archived: bool,
}

impl Task {
    pub fn new(title: String) -> Self {
        let now = Utc::now().to_rfc3339();
        Self {
            id: Uuid::new_v4().to_string(),
            title,
            created: now.clone(),
            touched: now,
            active: false,
            done: false,
            done_at: None,
            archived: false,
        }
    }
}

pub fn decay_ratio(task: &Task, decay_days: u32) -> f32 {
    if decay_days == 0 {
        return 1.0;
    }
    if let Ok(touched_dt) = DateTime::parse_from_rfc3339(&task.touched) {
        let elapsed_secs = (Utc::now() - touched_dt.with_timezone(&Utc)).num_seconds().max(0) as f32;
        let total_secs = (decay_days as u64 * 86400) as f32;
        (elapsed_secs / total_secs).clamp(0.0, 1.0)
    } else {
        0.0
    }
}

pub fn check_and_apply_decay(tasks: &mut [Task], decay_days: u32) {
    for task in tasks.iter_mut() {
        // Decay is for things quietly abandoned. A finished task has already
        // earned its place in the history and must not be swept in with them.
        if task.done || task.archived {
            continue;
        }
        if decay_ratio(task, decay_days) >= 1.0 {
            task.archived = true;
            task.active = false;
        }
    }
}

pub fn activate_task(tasks: &mut [Task], id: &str, settings: &Settings) -> Result<Task, String> {
    let target_idx = tasks
        .iter()
        .position(|t| t.id == id)
        .ok_or_else(|| "Task not found".to_string())?;

    if !tasks[target_idx].active {
        let active_count = tasks.iter().filter(|t| t.active && !t.done && !t.archived).count() as u32;
        if active_count >= settings.wip_limit {
            return Err("WIP limit reached — finish or park something first".to_string());
        }
    }

    let task = &mut tasks[target_idx];
    task.active = !task.active;
    // Touching a faded task brings it back: the decay clock runs from `touched`,
    // so clearing the flag here is what makes reviving one actually stick.
    task.archived = false;
    task.touched = Utc::now().to_rfc3339();
    Ok(task.clone())
}
