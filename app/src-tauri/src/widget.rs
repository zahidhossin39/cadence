//! Android home-screen widget ("Today glance"). The widget itself is Kotlin
//! (TodayWidget.kt); this side feeds it.
//!
//! Every few seconds while Cadence runs, `sync`:
//!   1. collects tasks ticked on the widget (WidgetPlugin.takeDone) and marks
//!      them done, so a tick works even while the app was closed;
//!   2. sends a fresh snapshot when anything on it changed.
//!
//! Plugin calls go to Android's main thread, so they never run while the
//! engine state is locked: a sync command waiting on that lock from the main
//! thread would otherwise deadlock.

use serde::Deserialize;
use serde_json::json;
use std::sync::Mutex;
use tauri::plugin::PluginHandle;
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::engine::{BreakStage, SharedEngineState};

pub struct Native(PluginHandle<Wry>);

pub fn plugin() -> tauri::plugin::TauriPlugin<Wry> {
    tauri::plugin::Builder::new("today-widget")
        .setup(|app, api| {
            let handle = api.register_android_plugin("com.cadence.desk", "WidgetPlugin")?;
            app.manage(Native(handle));
            Ok(())
        })
        .build()
}

#[derive(Deserialize)]
struct Done {
    ids: Vec<String>,
}

static LAST: Mutex<String> = Mutex::new(String::new());

pub fn sync(app: &AppHandle, state: &SharedEngineState) {
    let Some(native) = app.try_state::<Native>() else { return };

    // 1. Ticks from the widget.
    let ids = native
        .0
        .run_mobile_plugin::<Done>("takeDone", json!({}))
        .map(|d| d.ids)
        .unwrap_or_default();

    // 2. Apply them and build the snapshot under the lock; call out after.
    let snapshot = {
        let mut s = state.lock().unwrap();
        if !ids.is_empty() {
            let now = chrono::Utc::now().to_rfc3339();
            for t in s.tasks.iter_mut().filter(|t| ids.contains(&t.id) && t.is_open()) {
                t.done = true;
                t.done_at = Some(now.clone());
                t.active = false;
                t.touch();
            }
            s.storage.save_tasks(&s.tasks);
            let _ = app.emit("tasks-changed", ());
        }

        let breaks = s.day_state.eye_breaks_taken + s.day_state.move_breaks_taken;
        let streak = crate::tasks::streak(&s.days_history, &s.day_state);
        // The sooner of the two breaks.
        let (label, ch) = if s.eyes_state.seconds_remaining <= s.move_state.seconds_remaining {
            ("Eye rest", &s.eyes_state)
        } else {
            ("Move break", &s.move_state)
        };
        let next_state = match ch.stage {
            BreakStage::Active => "active",
            BreakStage::Counting => "counting",
            _ => "due",
        };
        // Rounded to the minute so the snapshot only changes when the
        // displayed time would.
        let next_at = (chrono::Utc::now().timestamp() + ch.seconds_remaining as i64) / 60 * 60_000;
        let tasks: Vec<_> = s
            .tasks
            .iter()
            .filter(|t| t.is_open() && t.active)
            .take(3)
            .map(|t| {
                json!({
                    "id": t.id,
                    "title": t.title,
                    "step": t.first_step.clone().unwrap_or_default(),
                    "tag": t.tag.as_ref().map(|g| format!("#{g}")).unwrap_or_default(),
                })
            })
            .collect();
        json!({
            "breaks": breaks,
            "goal": s.settings.daily_break_goal,
            "streak": streak,
            "focusMins": s.day_state.focus_secs / 60,
            "nextLabel": label,
            "nextState": next_state,
            "nextAt": next_at,
            "tasks": tasks,
        })
        .to_string()
    };

    // 3. Only redraw when something visible changed.
    let mut last = LAST.lock().unwrap();
    if *last != snapshot {
        if native.0.run_mobile_plugin::<serde_json::Value>("update", json!({ "json": snapshot })).is_ok() {
            *last = snapshot;
        }
    }
}
