//! Phone break timing. On Android the break clock lives in a foreground
//! service (BreakService.kt), not in this engine: Android freezes an app soon
//! after it leaves the screen, and the whole point is to time screen use in
//! *other* apps. The service counts screen-on time, posts the reminders, and in
//! "firm" mode glows the screen edges and covers it for the eye rest.
//!
//! While the app is open, `sync` (every engine tick, lock released):
//!   1. sends the service any settings that changed,
//!   2. sends queued actions (a break taken in the app restarts that timer),
//!   3. reads the service's countdowns into the engine, so Today shows them,
//!   4. credits breaks the service ran while the app was closed.
//!
//! Desktop: `push` is a no-op and `service_running` is always false.

use serde_json::Value;
#[cfg(target_os = "android")]
use serde_json::json;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

static RUNNING: AtomicBool = AtomicBool::new(false);
static QUEUE: Mutex<Vec<Value>> = Mutex::new(Vec::new());

/// True while the phone's break service is timing breaks (Android only).
pub fn service_running() -> bool {
    RUNNING.load(Ordering::Relaxed)
}

/// Queue an action for the service, sent on the next sync. Safe to call with
/// the engine lock held.
pub fn push(op: Value) {
    if cfg!(target_os = "android") {
        QUEUE.lock().unwrap().push(op);
    }
}

/// A break for this channel just started or ended in the app: restart the
/// service's timer for it so the two don't double up.
pub fn restart_timer(channel: &str) {
    push(serde_json::json!({ "op": "reset", "channel": channel }));
}

pub fn postpone(channel: &str, secs: u64) {
    push(serde_json::json!({ "op": "postpone", "channel": channel, "secs": secs }));
}

#[cfg(target_os = "android")]
pub use android::*;

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use crate::engine::{BreakStage, SharedEngineState};
    use crate::store::DayState;
    use serde::Deserialize;
    use tauri::plugin::PluginHandle;
    use tauri::{AppHandle, Manager, Wry};

    pub struct Native(PluginHandle<Wry>);

    pub fn plugin() -> tauri::plugin::TauriPlugin<Wry> {
        tauri::plugin::Builder::new("break-service")
            .setup(|app, api| {
                let handle = api.register_android_plugin("com.cadence.desk", "BreakPlugin")?;
                app.manage(Native(handle));
                Ok(())
            })
            .build()
    }

    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase")]
    struct Event {
        date: String,
        #[serde(default)]
        eye_taken: u32,
        #[serde(default)]
        eye_skipped: u32,
        #[serde(default)]
        skips: u32,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Status {
        running: bool,
        eyes_left: u64,
        move_left: u64,
        #[serde(default)]
        events: Vec<Event>,
    }

    static LAST_CONFIG: Mutex<String> = Mutex::new(String::new());

    pub fn sync(app: &AppHandle, state: &SharedEngineState) {
        let Some(native) = app.try_state::<Native>() else { return };

        // 1. Settings, only when something the service uses changed.
        let config = {
            let s = state.lock().unwrap();
            let st = &s.settings;
            let water_last = s
                .day_state
                .water_last
                .as_deref()
                .and_then(|d| chrono::DateTime::parse_from_rfc3339(d).ok())
                .map(|d| d.timestamp_millis())
                .unwrap_or(0);
            json!({
                "enabled": st.onboarded,
                "style": st.break_style,
                "eyeInterval": st.eye_interval_secs,
                "eyeBreak": st.eye_break_secs,
                "moveInterval": st.move_interval_secs,
                "idleReset": st.idle_reset_secs,
                "skipBudget": st.skip_budget_per_day,
                "skipsUsed": s.day_state.skips_used,
                "date": s.day_state.date,
                "waterGoal": st.water_goal,
                "waterReminders": st.water_reminders,
                "water": s.day_state.water,
                "waterLast": water_last,
            })
            .to_string()
        };
        {
            let mut last = LAST_CONFIG.lock().unwrap();
            if *last != config
                && native
                    .0
                    .run_mobile_plugin::<Value>("configure", json!({ "json": config }))
                    .is_ok()
            {
                *last = config.clone();
            }
        }

        // 2 + 3. Actions out, countdowns and finished breaks back.
        let ops: Vec<Value> = std::mem::take(&mut *QUEUE.lock().unwrap());
        let status = match native
            .0
            .run_mobile_plugin::<Status>("status", json!({ "ops": ops }))
        {
            Ok(s) => s,
            Err(_) => return,
        };
        RUNNING.store(status.running, Ordering::Relaxed);
        if !status.running && config.contains("\"enabled\":true") {
            // Android stopped the service (battery saver, swipe from recents):
            // forget the sent settings so the next tick sends them again,
            // which starts it back up.
            LAST_CONFIG.lock().unwrap().clear();
        }

        let mut s = state.lock().unwrap();
        let st = &mut *s;
        if status.running {
            if st.eyes_state.stage == BreakStage::Counting {
                st.eyes_state.seconds_remaining = status.eyes_left;
            }
            if st.move_state.stage == BreakStage::Counting {
                st.move_state.seconds_remaining = status.move_left;
            }
        }

        // 4. Breaks the service ran on its own, credited to the day they happened.
        if status.events.is_empty() {
            return;
        }
        for e in &status.events {
            let apply = |d: &mut DayState| {
                d.eye_breaks_taken += e.eye_taken;
                d.eye_breaks_skipped += e.eye_skipped;
                d.skips_used += e.skips;
                d.battery = (d.battery + e.eye_taken as f32 * 10.0).min(100.0);
            };
            if e.date == st.day_state.date {
                apply(&mut st.day_state);
            } else if !e.date.is_empty() {
                let day = st
                    .days_history
                    .entry(e.date.clone())
                    .or_insert_with(|| DayState::new(e.date.clone()));
                apply(day);
            }
        }
        let mut data = st.storage.load_state();
        data.days = st.days_history.clone();
        data.days.insert(st.day_state.date.clone(), st.day_state.clone());
        st.storage.save_state(&data);
    }

    #[derive(serde::Serialize, Deserialize, Default)]
    pub struct Permissions {
        pub overlay: bool,
        pub usage: bool,
    }

    pub fn permissions(app: &AppHandle) -> Permissions {
        app.try_state::<Native>()
            .and_then(|n| n.0.run_mobile_plugin::<Permissions>("permissions", json!({})).ok())
            .unwrap_or_default()
    }

    pub fn call(app: &AppHandle, command: &str, args: Value) {
        if let Some(n) = app.try_state::<Native>() {
            let _ = n.0.run_mobile_plugin::<Value>(command, args);
        }
    }
}
