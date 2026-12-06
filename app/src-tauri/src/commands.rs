use chrono::Utc;
use tauri::{AppHandle, Emitter, State};
#[cfg(desktop)]
use tauri_plugin_autostart::ManagerExt;
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;

use crate::engine::{
    BreakEndedPayload, BreakStage, BreakStagePayload, ChannelSnapshot, ChannelState, LiveSnapshot,
    SharedEngineState,
};
use crate::focus::FocusSession;
use crate::overlay;
use crate::store::{DayState, Settings};
use crate::tasks::{self, activate_task, Task};

#[tauri::command]
pub fn get_snapshot(state: State<'_, SharedEngineState>) -> Result<LiveSnapshot, String> {
    let s = state.lock().unwrap();
    let idle = crate::win::idle_secs();
    let active_win = crate::win::active_window();
    let active_process = active_win.map(|w| w.process);

    Ok(LiveSnapshot {
        eyes_channel: ChannelSnapshot {
            phase: s.eyes_state.stage.as_str(),
            seconds_remaining: s.eyes_state.seconds_remaining,
        },
        move_channel: ChannelSnapshot {
            phase: s.move_state.stage.as_str(),
            seconds_remaining: s.move_state.seconds_remaining,
        },
        idle_secs: idle,
        active_process,
        fatigue: s.last_fatigue,
        battery: s.day_state.battery,
        day_state: s.day_state.clone(),
        focus_session: s.focus_tracker.current().cloned(),
        service: crate::phone::service_running(),
    })
}

/// The overlay window is created mid-escalation, so it mounts after the
/// break-stage event that spawned it has already been emitted. Without this it
/// would sit blank until the next transition, which is why the glow and banner
/// stages never appeared on screen.
#[tauri::command(async)]
pub fn get_break_stage(
    state: State<'_, SharedEngineState>,
) -> Result<Option<BreakStagePayload>, String> {
    let s = state.lock().unwrap();
    let skips_left = s
        .settings
        .skip_budget_per_day
        .saturating_sub(s.day_state.skips_used);

    for (name, ch) in [("eyes", &s.eyes_state), ("move", &s.move_state)] {
        if matches!(
            ch.stage,
            BreakStage::Glow | BreakStage::Banner | BreakStage::Dim | BreakStage::Active
        ) {
            let break_secs = if ch.stage == BreakStage::Active {
                ch.seconds_remaining
            } else if name == "eyes" {
                s.settings.eye_break_secs
            } else {
                s.settings.move_break_secs
            };
            return Ok(Some(BreakStagePayload {
                channel: name,
                stage: ch.stage.as_str(),
                break_secs,
                skips_left,
                hard_lock: s.settings.hard_lock,
            }));
        }
    }
    Ok(None)
}

#[tauri::command]
pub fn get_settings(state: State<'_, SharedEngineState>) -> Result<Settings, String> {
    let s = state.lock().unwrap();
    Ok(s.settings.clone())
}

#[tauri::command]
pub fn set_settings(
    settings: Settings,
    app: AppHandle,
    state: State<'_, SharedEngineState>,
) -> Result<(), String> {
    // The autostart entry is OS state, not app state, so it has to be pushed
    // every time the setting is saved — otherwise the toggle is a control that
    // looks like it works and does nothing.
    #[cfg(desktop)]
    {
        let launcher = app.autolaunch();
        let _ = if settings.autostart {
            launcher.enable()
        } else {
            launcher.disable()
        };
    }
    #[cfg(mobile)]
    let _ = &app;

    let mut s = state.lock().unwrap();
    s.storage.save_settings(&settings);
    s.settings = settings;
    Ok(())
}

/// Kept separate from set_settings so switching tabs does not drag the whole
/// settings write (and the autostart syscall) along with it.
#[tauri::command]
pub fn set_last_view(view: String, state: State<'_, SharedEngineState>) -> Result<(), String> {
    let mut s = state.lock().unwrap();
    s.settings.last_view = view;
    let settings = s.settings.clone();
    s.storage.save_settings(&settings);
    Ok(())
}

// async so a busy main thread can never stand between the user and the exit.
#[tauri::command(async)]
pub fn skip_break(
    channel: String,
    force: Option<bool>,
    app: AppHandle,
    state: State<'_, SharedEngineState>,
) -> Result<bool, String> {
    let mut s = state.lock().unwrap();
    let settings = s.settings.clone();
    let force = force.unwrap_or(false);

    // Hard lock removes Esc and the one-click skip, but the three-second hold
    // (force) always works: a break must never trap someone at their desk.
    if settings.hard_lock && !force {
        return Ok(false);
    }

    // Once the day's budget is spent the break stops being one keystroke away:
    // the overlay makes the user hold the control for three seconds and sends
    // force, which is deliberate friction rather than a hard refusal.
    let over_budget = s.day_state.skips_used >= settings.skip_budget_per_day;
    if over_budget && !force {
        return Ok(false);
    }

    s.day_state.skips_used += 1;

    let (channel_name, is_eyes) = if channel.to_lowercase() == "eyes" {
        ("eyes", true)
    } else {
        ("move", false)
    };

    if is_eyes {
        s.day_state.eye_breaks_skipped += 1;
        s.eyes_state = ChannelState::new(settings.eye_interval_secs);
    } else {
        s.day_state.move_breaks_skipped += 1;
        s.move_state = ChannelState::new(settings.move_interval_secs);
    }
    drop(s);
    crate::phone::restart_timer(channel_name);

    overlay::hide_overlays(&app);

    let _ = app.emit(
        "break-ended",
        BreakEndedPayload {
            channel: channel_name,
            verified: false,
            skipped: true,
        },
    );

    Ok(true)
}

/// Emergency exit from the tray. Ends every running break whatever the
/// settings say (hard lock included) and never spends the skip budget.
pub fn end_break_now_impl(app: &AppHandle, state: &SharedEngineState) {
    let mut ended: Vec<&'static str> = Vec::new();
    {
        let mut s = state.lock().unwrap();
        let settings = s.settings.clone();
        if s.eyes_state.stage.shows_overlay() {
            s.day_state.eye_breaks_skipped += 1;
            s.eyes_state = ChannelState::new(settings.eye_interval_secs);
            ended.push("eyes");
        }
        if s.move_state.stage.shows_overlay() {
            s.day_state.move_breaks_skipped += 1;
            s.move_state = ChannelState::new(settings.move_interval_secs);
            ended.push("move");
        }
    }
    overlay::hide_overlays(app);
    for channel in ended {
        let _ = app.emit(
            "break-ended",
            BreakEndedPayload {
                channel,
                verified: false,
                skipped: true,
            },
        );
    }
}

pub fn take_break_now_impl(app: &AppHandle, state: &SharedEngineState, channel: &str) {
    let payload = {
        let mut s = state.lock().unwrap();
        let settings = s.settings.clone();
        let skips_left = settings
            .skip_budget_per_day
            .saturating_sub(s.day_state.skips_used);
        let is_eyes = channel == "eyes";
        let secs = if is_eyes {
            settings.eye_break_secs
        } else {
            settings.move_break_secs
        };

        let ch = if is_eyes {
            &mut s.eyes_state
        } else {
            &mut s.move_state
        };
        ch.stage = BreakStage::Active;
        ch.seconds_remaining = secs;
        ch.total_stage_secs = secs;
        ch.active_idle_secs_above_3 = 0;
        ch.active_total_secs = 0;
        crate::phone::restart_timer(if is_eyes { "eyes" } else { "move" });

        BreakStagePayload {
            channel: if is_eyes { "eyes" } else { "move" },
            stage: "active",
            break_secs: secs,
            skips_left,
            hard_lock: settings.hard_lock,
        }
    };

    overlay::show_overlays(app, "active");
    let _ = app.emit("break-stage", payload);
}

// async: runs off the main thread. Building the overlay window inside a
// blocking command on the main thread deadlocks WebView2 on Windows, which
// froze the app and left the overlay covering the screen.
#[tauri::command(async)]
pub fn take_break_now(
    channel: String,
    app: AppHandle,
    state: State<'_, SharedEngineState>,
) -> Result<(), String> {
    take_break_now_impl(&app, &state, &channel.to_lowercase());
    Ok(())
}

#[tauri::command]
pub fn postpone_break(channel: String, state: State<'_, SharedEngineState>) -> Result<(), String> {
    let mut s = state.lock().unwrap();
    let is_eyes = channel.to_lowercase() == "eyes";
    let defer_secs = s.settings.seam_max_defer_secs;

    if is_eyes {
        s.eyes_state.stage = BreakStage::Counting;
        s.eyes_state.seconds_remaining = defer_secs;
    } else {
        s.move_state.stage = BreakStage::Counting;
        s.move_state.seconds_remaining = defer_secs;
    }
    crate::phone::postpone(if is_eyes { "eyes" } else { "move" }, defer_secs);
    Ok(())
}

pub fn start_focus_impl(state: &SharedEngineState) -> FocusSession {
    let mut s = state.lock().unwrap();
    let task = s
        .tasks
        .iter()
        .find(|t| t.active && !t.done && !t.archived)
        .map(|t| t.title.clone());
    s.focus_tracker.start(task)
}

pub fn stop_focus_impl(state: &SharedEngineState) -> Option<u64> {
    let mut s = state.lock().unwrap();
    if let Some((session, suggested_break_mins)) = s.focus_tracker.stop() {
        let mut state_data = s.storage.load_state();
        state_data.focus_sessions.push(session);
        s.storage.save_state(&state_data);
        Some(suggested_break_mins)
    } else {
        None
    }
}

pub fn toggle_focus_impl(state: &SharedEngineState) {
    let is_active = state.lock().unwrap().focus_tracker.is_active();
    if is_active {
        let _ = stop_focus_impl(state);
    } else {
        start_focus_impl(state);
    }
}

#[tauri::command]
pub fn start_focus(state: State<'_, SharedEngineState>) -> Result<FocusSession, String> {
    Ok(start_focus_impl(&state))
}

#[tauri::command]
pub fn stop_focus(state: State<'_, SharedEngineState>) -> Result<u64, String> {
    stop_focus_impl(&state).ok_or_else(|| "No active focus session".to_string())
}

#[tauri::command]
pub fn get_focus_sessions(
    limit: u32,
    state: State<'_, SharedEngineState>,
) -> Result<Vec<FocusSession>, String> {
    let s = state.lock().unwrap();
    let mut sessions = s.storage.load_state().focus_sessions;
    sessions.reverse();
    sessions.truncate(limit as usize);
    Ok(sessions)
}

#[tauri::command]
pub fn list_tasks(state: State<'_, SharedEngineState>) -> Result<Vec<Task>, String> {
    let s = state.lock().unwrap();
    Ok(s.tasks.clone())
}

fn clean_tag(tag: Option<String>) -> Option<String> {
    tag.map(|t| t.trim().trim_start_matches('#').to_lowercase())
        .filter(|t| !t.is_empty())
        .map(|t| t.chars().take(16).collect())
}

/// `when` is a choice like "lunch" or "tomorrow" (see tasks::resolve_when).
#[tauri::command]
pub fn add_task(
    title: String,
    tag: Option<String>,
    when: Option<String>,
    state: State<'_, SharedEngineState>,
) -> Result<Task, String> {
    let mut s = state.lock().unwrap();
    let mut task = Task::new(title);
    task.tag = clean_tag(tag);
    if let Some(w) = when {
        tasks::set_when(&mut task, &w)?;
    }
    s.tasks.push(task.clone());
    s.storage.save_tasks(&s.tasks);
    Ok(task)
}

/// Runs `f` on one task, saves, and returns the updated task.
fn edit_task(
    state: &State<'_, SharedEngineState>,
    id: &str,
    f: impl FnOnce(&mut Task) -> Result<(), String>,
) -> Result<Task, String> {
    let mut s = state.lock().unwrap();
    let task = s.tasks.iter_mut().find(|t| t.id == id).ok_or_else(|| "Task not found".to_string())?;
    f(task)?;
    let res = task.clone();
    s.storage.save_tasks(&s.tasks);
    Ok(res)
}

#[tauri::command]
pub fn set_task_when(id: String, when: String, state: State<'_, SharedEngineState>) -> Result<Task, String> {
    edit_task(&state, &id, |t| tasks::set_when(t, &when))
}

#[tauri::command]
pub fn set_task_tag(id: String, tag: Option<String>, state: State<'_, SharedEngineState>) -> Result<Task, String> {
    edit_task(&state, &id, |t| {
        t.tag = clean_tag(tag);
        t.touch();
        Ok(())
    })
}

#[tauri::command]
pub fn rename_task(id: String, title: String, state: State<'_, SharedEngineState>) -> Result<Task, String> {
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("A task needs a name.".to_string());
    }
    edit_task(&state, &id, |t| {
        t.title = title;
        t.touch();
        Ok(())
    })
}

/// Drag and drop: into Now or Later, just before `before` (or at the end).
#[tauri::command]
pub fn move_task(
    id: String,
    active: bool,
    before: Option<String>,
    state: State<'_, SharedEngineState>,
) -> Result<Task, String> {
    let mut s = state.lock().unwrap();
    let settings = s.settings.clone();
    let moved = tasks::move_task(&mut s.tasks, &id, active, before.as_deref(), &settings)?;
    s.storage.save_tasks(&s.tasks);
    Ok(moved)
}

#[tauri::command]
pub fn set_task_step(id: String, step: Option<String>, state: State<'_, SharedEngineState>) -> Result<Task, String> {
    edit_task(&state, &id, |t| {
        t.first_step = step.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        t.touch();
        Ok(())
    })
}

/// Finish the current tiny step and (optionally) set the next one.
#[tauri::command]
pub fn complete_step(id: String, next: Option<String>, state: State<'_, SharedEngineState>) -> Result<Task, String> {
    edit_task(&state, &id, |t| {
        t.steps_done += 1;
        t.first_step = next.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        t.touch();
        Ok(())
    })
}

#[tauri::command]
pub fn archive_task(id: String, state: State<'_, SharedEngineState>) -> Result<Task, String> {
    edit_task(&state, &id, |t| {
        t.archived = true;
        t.active = false;
        Ok(())
    })
}

/// The task the break screen asks "when will you do this?" about.
#[tauri::command]
pub fn get_nudge_task(state: State<'_, SharedEngineState>) -> Result<Option<Task>, String> {
    let mut s = state.lock().unwrap();
    let picked = tasks::pick_nudge(&mut s.tasks);
    if picked.is_some() {
        s.storage.save_tasks(&s.tasks);
    }
    Ok(picked)
}

/// Morning pick: these become today's active tasks (up to the cap) and the
/// rest step back to Later. Passing the current active ones just records
/// that today's pick is done.
#[tauri::command]
pub fn pick_today(ids: Vec<String>, state: State<'_, SharedEngineState>) -> Result<Settings, String> {
    let mut s = state.lock().unwrap();
    let cap = s.settings.wip_limit as usize;
    let chosen: Vec<String> = ids.into_iter().take(cap).collect();
    for t in s.tasks.iter_mut().filter(|t| t.is_open()) {
        let pick = chosen.contains(&t.id);
        if pick && !t.active {
            t.touch();
        }
        t.active = pick;
    }
    s.settings.last_pick_date = crate::store::local_today();
    s.storage.save_tasks(&s.tasks);
    let settings = s.settings.clone();
    s.storage.save_settings(&settings);
    Ok(settings)
}

#[tauri::command]
pub fn toggle_task_active(id: String, state: State<'_, SharedEngineState>) -> Result<Task, String> {
    let mut s = state.lock().unwrap();
    let settings = s.settings.clone();
    let updated = activate_task(&mut s.tasks, &id, &settings)?;
    s.storage.save_tasks(&s.tasks);
    Ok(updated)
}

#[tauri::command]
pub fn complete_task(id: String, state: State<'_, SharedEngineState>) -> Result<Task, String> {
    let mut s = state.lock().unwrap();
    let target = s
        .tasks
        .iter_mut()
        .find(|t| t.id == id)
        .ok_or_else(|| "Task not found".to_string())?;

    target.done = true;
    target.done_at = Some(Utc::now().to_rfc3339());
    target.active = false;
    target.touch();
    let res = target.clone();
    s.storage.save_tasks(&s.tasks);
    Ok(res)
}

#[tauri::command]
pub fn delete_task(id: String, state: State<'_, SharedEngineState>) -> Result<(), String> {
    let mut s = state.lock().unwrap();
    s.tasks.retain(|t| t.id != id);
    s.storage.save_tasks(&s.tasks);
    Ok(())
}

#[tauri::command]
pub fn set_vault_path(path: Option<String>, state: State<'_, SharedEngineState>) -> Result<(), String> {
    let mut s = state.lock().unwrap();
    s.settings.vault_path = path;
    s.storage.save_settings(&s.settings);
    Ok(())
}

// async: a blocking dialog on the main thread would freeze the app, the same
// trap that froze the break overlay. Android has no folder picker or vault.
#[tauri::command(async)]
pub fn pick_vault_folder(app: AppHandle) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        let folder = app.dialog().file().blocking_pick_folder();
        Ok(folder.map(|p| p.to_string()))
    }
    #[cfg(mobile)]
    {
        let _ = app;
        Ok(None)
    }
}

#[tauri::command]
pub fn get_day_history(days: u32, state: State<'_, SharedEngineState>) -> Result<Vec<DayState>, String> {
    let s = state.lock().unwrap();
    // Today lives in both places once it has been persisted, so the stored copy
    // is dropped in favour of the live one rather than listed twice.
    let mut history: Vec<DayState> = s
        .days_history
        .values()
        .filter(|d| d.date != s.day_state.date)
        .cloned()
        .collect();
    history.push(s.day_state.clone());
    history.sort_by(|a, b| b.date.cmp(&a.date));
    history.truncate(days as usize);
    Ok(history)
}

/// The phone widget's pending request ("add"), or "". Async so the plugin
/// call never blocks Android's main thread while waiting on it.
#[tauri::command]
pub async fn widget_take_action(app: tauri::AppHandle) -> String {
    #[cfg(target_os = "android")]
    {
        crate::widget::take_action(&app)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        String::new()
    }
}

/// Log a glass of water (+1) or take one back (-1). Returns today's count.
#[tauri::command]
pub fn add_water(delta: i32, state: State<'_, SharedEngineState>) -> Result<u32, String> {
    let mut s = state.lock().unwrap();
    let st = &mut *s;
    st.day_state.water = (st.day_state.water as i32 + delta).clamp(0, 40) as u32;
    if delta > 0 {
        st.day_state.water_last = Some(chrono::Utc::now().to_rfc3339());
    }
    let mut data = st.storage.load_state();
    data.days = st.days_history.clone();
    data.days.insert(st.day_state.date.clone(), st.day_state.clone());
    st.storage.save_state(&data);
    Ok(st.day_state.water)
}

#[derive(serde::Serialize, Default)]
pub struct PhonePermissions {
    pub overlay: bool,
    pub usage: bool,
}

/// Phone: whether firm breaks can draw over other apps, and whether games
/// can be detected. Desktop: both false (not used). Async: plugin calls must
/// not block Android's main thread.
#[tauri::command]
pub async fn phone_permissions(app: tauri::AppHandle) -> PhonePermissions {
    #[cfg(target_os = "android")]
    {
        let p = crate::phone::permissions(&app);
        PhonePermissions { overlay: p.overlay, usage: p.usage }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        PhonePermissions::default()
    }
}

/// Phone: "overlay" or "usage" opens that Android permission screen;
/// "preview" shows a firm break right away so it can be tried out.
#[tauri::command]
pub async fn phone_open(what: String, app: tauri::AppHandle) {
    #[cfg(target_os = "android")]
    crate::phone::call(&app, "open", serde_json::json!({ "what": what }));
    #[cfg(not(target_os = "android"))]
    let _ = (what, app);
}
