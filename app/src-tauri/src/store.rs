use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use crate::focus::FocusSession;
use crate::tasks::Task;

/// The user's calendar day (YYYY-MM-DD). Days roll over at local midnight,
/// not UTC midnight: in UTC+6 a UTC key flips at 6 AM.
pub fn local_today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Settings {
    pub eye_interval_secs: u64,
    pub eye_break_secs: u64,
    pub move_interval_secs: u64,
    pub move_break_secs: u64,
    pub idle_reset_secs: u64,
    pub seam_max_defer_secs: u64,
    pub seam_typing_pause_secs: u64,
    pub skip_budget_per_day: u32,
    pub hard_lock: bool,
    pub adaptive_fatigue: bool,
    pub escalation_glow_secs: u64,
    pub escalation_banner_secs: u64,
    pub escalation_dim_secs: u64,
    pub autostart: bool,
    pub vault_path: Option<String>,
    pub wip_limit: u32,
    pub task_decay_days: u32,
    #[serde(default = "default_view")]
    pub last_view: String,
    #[serde(default = "yes")]
    pub sound_enabled: bool,
    #[serde(default = "yes")]
    pub dnd_when_fullscreen: bool,
    #[serde(default = "yes")]
    pub hotkeys_enabled: bool,
    #[serde(default = "default_accent")]
    pub theme_accent: String,
    #[serde(default)]
    pub onboarded: bool,
    #[serde(default = "default_goal")]
    pub daily_break_goal: u32,
    #[serde(default = "yes")]
    pub check_updates: bool,
    /// Local date (YYYY-MM-DD) of the last "pick today's 3", so it's asked once a day.
    #[serde(default)]
    pub last_pick_date: String,
    /// Phone only. "gentle": a notification when a break is due. "firm": the
    /// screen glows at the edges, then a rest screen covers it for the eye rest.
    #[serde(default = "default_break_style")]
    pub break_style: String,
    /// Glasses of water a day; 0 turns water tracking off.
    #[serde(default = "default_water_goal")]
    pub water_goal: u32,
    /// Nudge when behind on water (daytime only).
    #[serde(default = "yes")]
    pub water_reminders: bool,
}

fn default_break_style() -> String {
    "gentle".to_string()
}

fn default_water_goal() -> u32 {
    8
}

fn default_view() -> String {
    "panel".to_string()
}

fn default_accent() -> String {
    "instrument".to_string()
}

fn default_goal() -> u32 {
    12
}

fn yes() -> bool {
    true
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            eye_interval_secs: 1200,
            eye_break_secs: 30,
            move_interval_secs: 1800,
            move_break_secs: 300,
            idle_reset_secs: 300,
            seam_max_defer_secs: 300,
            seam_typing_pause_secs: 10,
            skip_budget_per_day: 3,
            hard_lock: false,
            adaptive_fatigue: true,
            escalation_glow_secs: 120,
            escalation_banner_secs: 45,
            escalation_dim_secs: 15,
            autostart: false,
            vault_path: None,
            wip_limit: 3,
            task_decay_days: 14,
            last_view: default_view(),
            sound_enabled: true,
            dnd_when_fullscreen: true,
            hotkeys_enabled: true,
            theme_accent: default_accent(),
            onboarded: false,
            daily_break_goal: default_goal(),
            check_updates: true,
            last_pick_date: String::new(),
            break_style: default_break_style(),
            water_goal: default_water_goal(),
            water_reminders: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct DayState {
    pub date: String,
    pub eye_breaks_taken: u32,
    pub eye_breaks_skipped: u32,
    pub move_breaks_taken: u32,
    pub move_breaks_skipped: u32,
    pub skips_used: u32,
    pub focus_secs: u64,
    pub active_secs: u64,
    pub longest_sit_secs: u64,
    pub battery: f32,
    #[serde(default)]
    pub fatigue_avg: f32,
    #[serde(default)]
    pub fatigue_samples: u32,
    /// Glasses of water logged today.
    #[serde(default)]
    pub water: u32,
    /// When the last glass was logged (RFC 3339), for the water nudge.
    #[serde(default)]
    pub water_last: Option<String>,
}

impl DayState {
    pub fn new(date: String) -> Self {
        Self {
            date,
            eye_breaks_taken: 0,
            eye_breaks_skipped: 0,
            move_breaks_taken: 0,
            move_breaks_skipped: 0,
            skips_used: 0,
            focus_secs: 0,
            active_secs: 0,
            longest_sit_secs: 0,
            battery: 100.0,
            fatigue_avg: 0.0,
            fatigue_samples: 0,
            water: 0,
            water_last: None,
        }
    }

    /// Running mean, so the day log can honestly call the field an average
    /// rather than reporting whatever the score happened to be at write time.
    pub fn record_fatigue(&mut self, score: f32) {
        self.fatigue_samples += 1;
        let n = self.fatigue_samples as f32;
        self.fatigue_avg += (score - self.fatigue_avg) / n;
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct AppStateData {
    pub days: HashMap<String, DayState>,
    pub focus_sessions: Vec<FocusSession>,
}

pub struct Storage {
    dir: PathBuf,
}

impl Storage {
    pub fn new(dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&dir);
        Self { dir }
    }

    fn settings_path(&self) -> PathBuf {
        self.dir.join("settings.json")
    }

    fn state_path(&self) -> PathBuf {
        self.dir.join("state.json")
    }

    fn tasks_path(&self) -> PathBuf {
        self.dir.join("tasks.json")
    }

    pub fn load_settings(&self) -> Settings {
        let path = self.settings_path();
        if path.exists() {
            if let Ok(content) = fs::read_to_string(&path) {
                if let Ok(s) = serde_json::from_str(&content) {
                    return s;
                }
            }
        }
        let default_settings = Settings::default();
        self.save_settings(&default_settings);
        default_settings
    }

    pub fn save_settings(&self, settings: &Settings) {
        let content = serde_json::to_string_pretty(settings).unwrap();
        let _ = fs::write(self.settings_path(), content);
    }

    pub fn load_state(&self) -> AppStateData {
        let path = self.state_path();
        if path.exists() {
            if let Ok(content) = fs::read_to_string(&path) {
                if let Ok(s) = serde_json::from_str(&content) {
                    return s;
                }
            }
        }
        let default_state = AppStateData::default();
        self.save_state(&default_state);
        default_state
    }

    pub fn save_state(&self, state: &AppStateData) {
        let content = serde_json::to_string_pretty(state).unwrap();
        let _ = fs::write(self.state_path(), content);
    }

    pub fn load_tasks(&self) -> Vec<Task> {
        let path = self.tasks_path();
        if path.exists() {
            if let Ok(content) = fs::read_to_string(&path) {
                if let Ok(t) = serde_json::from_str(&content) {
                    return t;
                }
            }
        }
        let default_tasks = Vec::new();
        self.save_tasks(&default_tasks);
        default_tasks
    }

    pub fn save_tasks(&self, tasks: &[Task]) {
        let content = serde_json::to_string_pretty(tasks).unwrap();
        let _ = fs::write(self.tasks_path(), content);
    }
}
