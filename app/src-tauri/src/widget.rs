//! Android home-screen widget ("Today glance"). The widget itself is Kotlin
//! (TodayWidget.kt, TodayWidgetService.kt); this side feeds it.
//!
//! Every few seconds while Breather runs, `sync`:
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
    #[serde(default)]
    water: u32,
}

static LAST: Mutex<String> = Mutex::new(String::new());

pub fn sync(app: &AppHandle, state: &SharedEngineState) {
    let Some(native) = app.try_state::<Native>() else { return };

    // 1. Ticks from the widget.
    let (ids, water) = native
        .0
        .run_mobile_plugin::<Done>("takeDone", json!({}))
        .map(|d| (d.ids, d.water))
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

        if water > 0 {
            s.day_state.water += water;
            s.day_state.water_last = Some(chrono::Utc::now().to_rfc3339());
            let mut data = s.storage.load_state();
            data.days = s.days_history.clone();
            data.days.insert(s.day_state.date.clone(), s.day_state.clone());
            s.storage.save_state(&data);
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
        // Every open task, Now first, then Later. The widget scrolls.
        let open = s.tasks.iter().filter(|t| t.is_open());
        let (now, later): (Vec<_>, Vec<_>) = open.partition(|t| t.active);
        let tasks: Vec<_> = now
            .iter()
            .chain(later.iter())
            .take(40)
            .map(|t| {
                // Reminder as epoch ms; the widget formats it in local time.
                let remind_at = t
                    .remind_at
                    .as_deref()
                    .and_then(|r| chrono::DateTime::parse_from_rfc3339(r).ok())
                    .map(|d| d.timestamp_millis())
                    .unwrap_or(0);
                json!({
                    "id": t.id,
                    "title": t.title,
                    "step": t.first_step.clone().unwrap_or_default(),
                    "tag": t.tag.as_ref().map(|g| format!("#{g}")).unwrap_or_default(),
                    "remindAt": remind_at,
                    "onBreak": t.remind_on_break,
                    "later": !t.active,
                })
            })
            .collect();
        json!({
            "breaks": breaks,
            "goal": s.settings.daily_break_goal,
            "streak": streak,
            "focusMins": s.day_state.focus_secs / 60,
            "water": s.day_state.water,
            "waterGoal": s.settings.water_goal,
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

#[derive(Deserialize)]
struct Action {
    action: String,
}

/// What the widget opened the app for ("add" from its + button), once.
pub fn take_action(app: &AppHandle) -> String {
    let Some(native) = app.try_state::<Native>() else { return String::new() };
    native
        .0
        .run_mobile_plugin::<Action>("takeAction", json!({}))
        .map(|a| a.action)
        .unwrap_or_default()
}
