use chrono::Utc;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

use crate::fatigue::{interval_scale, Fatigue, FatigueTracker};
use crate::focus::{FocusSession, FocusTracker};
use crate::overlay;
use crate::store::{DayState, Settings, Storage};
use crate::tasks::{check_and_apply_decay, Task};
use crate::vault;
use crate::win::{self, KeyEvent};

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BreakStage {
    Counting,
    Due,
    WaitingForSeam,
    Glow,
    Banner,
    Dim,
    Active,
    Verifying,
    Complete,
    Skipped,
}

impl BreakStage {
    /// The stages that put an overlay window on screen.
    pub fn shows_overlay(&self) -> bool {
        matches!(
            self,
            BreakStage::Glow | BreakStage::Banner | BreakStage::Dim | BreakStage::Active
        )
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            BreakStage::Counting => "counting",
            BreakStage::Due => "due",
            BreakStage::WaitingForSeam => "waiting_for_seam",
            BreakStage::Glow => "glow",
            BreakStage::Banner => "banner",
            BreakStage::Dim => "dim",
            BreakStage::Active => "active",
            BreakStage::Verifying => "verifying",
            BreakStage::Complete => "complete",
            BreakStage::Skipped => "skipped",
        }
    }
}

#[derive(Clone, Debug)]
pub struct ChannelState {
    pub stage: BreakStage,
    pub seconds_remaining: u64,
    pub total_stage_secs: u64,
    pub waiting_seam_elapsed: u64,
    pub active_idle_secs_above_3: u64,
    pub active_total_secs: u64,
    pub last_process_when_due: Option<String>,
}

impl ChannelState {
    pub fn new(interval_secs: u64) -> Self {
        Self {
            stage: BreakStage::Counting,
            seconds_remaining: interval_secs,
            total_stage_secs: interval_secs,
            waiting_seam_elapsed: 0,
            active_idle_secs_above_3: 0,
            active_total_secs: 0,
            last_process_when_due: None,
        }
    }
}

pub struct EngineState {
    pub storage: Storage,
    pub settings: Settings,
    pub day_state: DayState,
    pub days_history: HashMap<String, DayState>,
    pub tasks: Vec<Task>,
    pub focus_tracker: FocusTracker,
    pub fatigue_tracker: FatigueTracker,
    pub eyes_state: ChannelState,
    pub move_state: ChannelState,
    pub current_sit_secs: u64,
    pub is_away: bool,
    pub away_secs: u64,
    pub last_fatigue: Fatigue,
    /// Last water nudge (desktop; the phone's service keeps its own).
    pub water_nudged_at: Option<chrono::DateTime<Utc>>,
}

pub type SharedEngineState = Arc<Mutex<EngineState>>;

#[derive(Serialize, Clone)]
pub struct ChannelSnapshot {
    pub phase: &'static str,
    pub seconds_remaining: u64,
}

#[derive(Serialize, Clone)]
pub struct LiveSnapshot {
    pub eyes_channel: ChannelSnapshot,
    pub move_channel: ChannelSnapshot,
    pub idle_secs: u64,
    pub active_process: Option<String>,
    pub fatigue: Fatigue,
    pub battery: f32,
    pub day_state: DayState,
    pub focus_session: Option<FocusSession>,
    /// Phone: the break service is timing breaks (and sending the reminders).
    pub service: bool,
}

#[derive(Serialize, Clone)]
pub struct BreakStagePayload {
    pub channel: &'static str,
    pub stage: &'static str,
    pub break_secs: u64,
    pub skips_left: u32,
    pub hard_lock: bool,
}

#[derive(Serialize, Clone)]
pub struct BreakEndedPayload {
    pub channel: &'static str,
    pub verified: bool,
    pub skipped: bool,
}

/// Reads what is already on disk before writing so that focus sessions, which
/// are appended by a different code path, survive the write — and folds today's
/// live counters in, so a restart or reboot mid-day does not lose them.
fn notify(app: &AppHandle, title: &str, body: &str) {
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(title).body(body).show();
}

/// Task reminders that came due, and tasks about to fade. Returns true when
/// a task changed and needs saving.
fn task_checks(app: &AppHandle, st: &mut EngineState) -> bool {
    let mut changed = false;
    #[cfg(desktop)]
    let now = Utc::now();

    // Phones get task reminders scheduled with the OS (mobile/reminders.ts),
    // which fire even when Breather is closed; sending here too would double them.
    #[cfg(desktop)]
    for t in st.tasks.iter_mut().filter(|t| t.is_open() && !t.reminded) {
        let due = t
            .remind_at
            .as_deref()
            .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            .map(|d| d.with_timezone(&Utc) <= now)
            .unwrap_or(false);
        if due {
            let body = match &t.first_step {
                Some(step) => format!("First step: {step}"),
                None => "You asked to be reminded now.".to_string(),
            };
            notify(app, &t.title, &body);
            t.reminded = true;
            changed = true;
        }
    }

    #[cfg(desktop)]
    if water_due(&st.settings, &st.day_state, &mut st.water_nudged_at) {
        notify(
            app,
            "Time for some water?",
            &format!("{} of {} glasses so far today.", st.day_state.water, st.settings.water_goal),
        );
    }

    let decay = st.settings.task_decay_days;
    let fading: Vec<usize> = st
        .tasks
        .iter()
        .enumerate()
        .filter(|(_, t)| !t.fade_asked && crate::tasks::is_fading(t, decay))
        .map(|(i, _)| i)
        .collect();
    if !fading.is_empty() {
        let (title, body) = if fading.len() == 1 {
            (
                format!("“{}” is about to fade", st.tasks[fading[0]].title),
                "Still want to do it? Open Breather to keep it or let it go.".to_string(),
            )
        } else {
            (
                format!("{} tasks are about to fade", fading.len()),
                "Open Breather to decide which ones to keep.".to_string(),
            )
        };
        notify(app, &title, &body);
        for i in fading {
            st.tasks[i].fade_asked = true;
        }
        changed = true;
    }
    changed
}

/// Behind on water and nothing logged for a while, during the day. The phone
/// has the same rule in BreakService.kt (waterDue).
#[cfg(desktop)]
fn water_due(settings: &Settings, day: &DayState, nudged: &mut Option<chrono::DateTime<Utc>>) -> bool {
    use chrono::Timelike;
    if settings.water_goal == 0 || !settings.water_reminders || day.water >= settings.water_goal {
        return false;
    }
    let now = chrono::Local::now();
    let mins = now.hour() as i64 * 60 + now.minute() as i64;
    // 9:00 to 21:00 only; the day's goal is paced from 8:00 to 22:00.
    if !(9 * 60..21 * 60).contains(&mins) {
        return false;
    }
    let expected = settings.water_goal as f64 * (mins - 8 * 60) as f64 / (14.0 * 60.0);
    if (day.water as f64) >= expected.floor() {
        return false;
    }
    let ninety = chrono::Duration::minutes(90);
    let last = day
        .water_last
        .as_deref()
        .and_then(|d| chrono::DateTime::parse_from_rfc3339(d).ok())
        .map(|d| d.with_timezone(&Utc));
    let utc = Utc::now();
    if last.map(|l| utc - l < ninety).unwrap_or(false) {
        return false;
    }
    if nudged.map(|n| utc - n < ninety).unwrap_or(false) {
        return false;
    }
    *nudged = Some(utc);
    true
}

fn persist(st: &mut EngineState) {
    let mut data = st.storage.load_state();
    data.days = st.days_history.clone();
    data.days
        .insert(st.day_state.date.clone(), st.day_state.clone());
    st.storage.save_state(&data);
}

pub fn start_engine(
    app: AppHandle,
    state: SharedEngineState,
    key_rx: Receiver<KeyEvent>,
) {
    thread::spawn(move || {
        let mut ticks: u64 = 0;
        loop {
            thread::sleep(Duration::from_secs(1));
            ticks += 1;

            while let Ok(key_event) = key_rx.try_recv() {
                if let Ok(mut s) = state.lock() {
                    s.fatigue_tracker.push(key_event);
                }
            }

            let idle = win::idle_secs();
            let active_win = win::active_window();
            let active_process = active_win.as_ref().map(|w| w.process.clone());

            let mut state_guard = state.lock().unwrap();
            let st = &mut *state_guard;
            let today = crate::store::local_today();

            if st.day_state.date != today {
                let prev_date = st.day_state.date.clone();
                let prev_day = st.day_state.clone();
                st.days_history.insert(prev_date, prev_day);
                st.day_state = DayState::new(today.clone());
                persist(st);
            }

            let fatigue = st.fatigue_tracker.compute();
            st.last_fatigue = fatigue;
            if fatigue.confident {
                st.day_state.record_fatigue(fatigue.score);
            }

            let settings = st.settings.clone();
            let skips_left = settings
                .skip_budget_per_day
                .saturating_sub(st.day_state.skips_used);

            // Resetting break timers on user departure prevents redundant break prompts when returning.
            if idle >= settings.idle_reset_secs {
                if !st.is_away {
                    st.is_away = true;
                    st.away_secs = 0;
                }
                st.away_secs += 1;

                st.current_sit_secs = 0;
                st.eyes_state = ChannelState::new(settings.eye_interval_secs);
                st.move_state = ChannelState::new(settings.move_interval_secs);

                // Equality, not >=: away_secs climbs one per tick, so this credits
                // the absence exactly once as it crosses the threshold rather than
                // once every second for as long as the user stays away.
                if st.away_secs == settings.move_break_secs {
                    st.day_state.move_breaks_taken += 1;
                    st.day_state.battery = (st.day_state.battery + 25.0).clamp(0.0, 100.0);
                }

                overlay::hide_overlays(&app);
            } else {
                if st.is_away {
                    st.is_away = false;
                    st.away_secs = 0;
                }

                st.current_sit_secs += 1;
                st.day_state.active_secs += 1;
                if st.current_sit_secs > st.day_state.longest_sit_secs {
                    st.day_state.longest_sit_secs = st.current_sit_secs;
                }

                if st.focus_tracker.is_active() {
                    st.focus_tracker.tick(active_process.as_deref());
                    st.day_state.focus_secs += 1;
                }

                let sit_mins = (st.current_sit_secs / 60) as f32;
                let drain_rate = 0.01 * (1.0 + sit_mins / 30.0);
                st.day_state.battery = (st.day_state.battery - drain_rate).clamp(0.0, 100.0);

                let eyes_due = tick_channel(
                    &app,
                    "eyes",
                    &mut st.eyes_state,
                    settings.eye_interval_secs,
                    settings.eye_break_secs,
                    &settings,
                    idle,
                    active_process.as_deref(),
                    fatigue.score,
                    &mut st.day_state.eye_breaks_taken,
                    &mut st.day_state.eye_breaks_skipped,
                    &mut st.day_state.battery,
                    skips_left,
                );

                let move_due = tick_channel(
                    &app,
                    "move",
                    &mut st.move_state,
                    settings.move_interval_secs,
                    settings.move_break_secs,
                    &settings,
                    idle,
                    active_process.as_deref(),
                    fatigue.score,
                    &mut st.day_state.move_breaks_taken,
                    &mut st.day_state.move_breaks_skipped,
                    &mut st.day_state.battery,
                    skips_left,
                );

                if eyes_due || move_due {
                    st.current_sit_secs = 0;
                }

                check_and_apply_decay(&mut st.tasks, settings.task_decay_days);
            }

            // Safety net: an overlay window must never outlive its break. If no
            // channel is mid-break, close any overlay still on screen, so a
            // missed close can't leave a click-blocking window over the desktop.
            if !st.eyes_state.stage.shows_overlay() && !st.move_state.stage.shows_overlay() {
                overlay::hide_overlays(&app);
            }

            // Both of these touch the disk, and the vault write lands inside the
            // user's Obsidian folder where it would otherwise wake the file
            // watcher once a second all day. Half-minute cadence is plenty for a
            // day summary and keeps at most 30s of counters at risk on a crash.
            if ticks % 30 == 0 {
                if task_checks(&app, st) {
                    st.storage.save_tasks(&st.tasks);
                }
                persist(st);
                let avg = st.day_state.fatigue_avg;
                vault::write_day_summary(settings.vault_path.as_deref(), &st.day_state, avg);
            }

            let snapshot = LiveSnapshot {
                eyes_channel: ChannelSnapshot {
                    phase: st.eyes_state.stage.as_str(),
                    seconds_remaining: st.eyes_state.seconds_remaining,
                },
                move_channel: ChannelSnapshot {
                    phase: st.move_state.stage.as_str(),
                    seconds_remaining: st.move_state.seconds_remaining,
                },
                idle_secs: idle,
                active_process,
                fatigue,
                battery: st.day_state.battery,
                day_state: st.day_state.clone(),
                focus_session: st.focus_tracker.current().cloned(),
                service: crate::phone::service_running(),
            };

            let _ = app.emit("tick", snapshot);

            // Break service and home-screen widget. Both call into Android, so
            // the lock must be released first (see widget.rs).
            #[cfg(target_os = "android")]
            {
                drop(state_guard);
                crate::phone::sync(&app, &state);
                if ticks % 3 == 0 {
                    crate::widget::sync(&app, &state);
                }
            }
        }
    });
}

fn tick_channel(
    app: &AppHandle,
    channel_name: &'static str,
    channel: &mut ChannelState,
    base_interval: u64,
    break_secs: u64,
    settings: &Settings,
    idle: u64,
    current_process: Option<&str>,
    fatigue_score: f32,
    breaks_taken: &mut u32,
    breaks_skipped: &mut u32,
    battery: &mut f32,
    skips_left: u32,
) -> bool {
    let mut verified_break_completed = false;

    match channel.stage {
        BreakStage::Counting => {
            let interval = if settings.adaptive_fatigue {
                (base_interval as f64 * interval_scale(fatigue_score)) as u64
            } else {
                base_interval
            };
            channel.total_stage_secs = interval;
            if channel.seconds_remaining > interval {
                channel.seconds_remaining = interval;
            }
            if channel.seconds_remaining > 0 {
                channel.seconds_remaining -= 1;
            }
            if channel.seconds_remaining == 0 {
                // Phones have no idle or active-window signal and no overlay
                // windows, so a due break waits in "due" until the user starts
                // it or pushes it back. The reminder itself is a notification
                // the frontend schedules with the OS (src/mobile/reminders.ts).
                #[cfg(mobile)]
                {
                    let _ = current_process;
                    // The phone's break service owns the countdown and the
                    // reminder; this channel only shows its numbers.
                    if crate::phone::service_running() {
                        channel.seconds_remaining = 1;
                        return false;
                    }
                    transition_stage(app, channel_name, channel, BreakStage::Due, 0, skips_left, settings.hard_lock);
                }
                #[cfg(desktop)]
                {
                    channel.stage = BreakStage::WaitingForSeam;
                    channel.waiting_seam_elapsed = 0;
                    channel.last_process_when_due = current_process.map(|s| s.to_string());
                }
            }
        }
        BreakStage::WaitingForSeam => {
            if settings.dnd_when_fullscreen && crate::win::is_presenting() {
                return false;
            }

            channel.waiting_seam_elapsed += 1;
            let process_changed = match (&channel.last_process_when_due, current_process) {
                (Some(old_p), Some(cur_p)) => old_p != cur_p,
                _ => false,
            };
            let seam_found = idle >= settings.seam_typing_pause_secs || process_changed;

            if seam_found || channel.waiting_seam_elapsed >= settings.seam_max_defer_secs {
                transition_stage(app, channel_name, channel, BreakStage::Glow, settings.escalation_glow_secs, skips_left, settings.hard_lock);
            }
        }
        BreakStage::Glow => {
            if channel.seconds_remaining > 0 {
                channel.seconds_remaining -= 1;
            } else {
                transition_stage(app, channel_name, channel, BreakStage::Banner, settings.escalation_banner_secs, skips_left, settings.hard_lock);
            }
        }
        BreakStage::Banner => {
            if channel.seconds_remaining > 0 {
                channel.seconds_remaining -= 1;
            } else {
                transition_stage(app, channel_name, channel, BreakStage::Dim, settings.escalation_dim_secs, skips_left, settings.hard_lock);
            }
        }
        BreakStage::Dim => {
            if channel.seconds_remaining > 0 {
                channel.seconds_remaining -= 1;
            } else {
                transition_stage(app, channel_name, channel, BreakStage::Active, break_secs, skips_left, settings.hard_lock);
                channel.active_idle_secs_above_3 = 0;
                channel.active_total_secs = break_secs;
            }
        }
        BreakStage::Active => {
            if idle > 3 {
                channel.active_idle_secs_above_3 += 1;
            }
            if channel.seconds_remaining > 0 {
                channel.seconds_remaining -= 1;
            } else {
                // Desktop checks the user actually stepped away (input idle).
                // A phone gives no such signal: finishing the timer on the
                // break screen counts.
                #[cfg(desktop)]
                let is_verified = channel.active_idle_secs_above_3 >= (channel.active_total_secs * 8 / 10);
                #[cfg(mobile)]
                let is_verified = true;
                if is_verified {
                    *breaks_taken += 1;
                    *battery = (*battery + (break_secs as f32 * 0.5)).min(100.0);
                    verified_break_completed = true;
                } else {
                    *breaks_skipped += 1;
                }
                let _ = app.emit(
                    "break-ended",
                    BreakEndedPayload {
                        channel: channel_name,
                        verified: is_verified,
                        skipped: !is_verified,
                    },
                );
                overlay::hide_overlays(app);
                *channel = ChannelState::new(base_interval);
                crate::phone::restart_timer(channel_name);
            }
        }
        _ => {}
    }

    verified_break_completed
}

fn transition_stage(
    app: &AppHandle,
    channel_name: &'static str,
    channel: &mut ChannelState,
    next_stage: BreakStage,
    duration: u64,
    skips_left: u32,
    hard_lock: bool,
) {
    channel.stage = next_stage;
    channel.seconds_remaining = duration;
    channel.total_stage_secs = duration;

    let _ = app.emit(
        "break-stage",
        BreakStagePayload {
            channel: channel_name,
            stage: next_stage.as_str(),
            break_secs: duration,
            skips_left,
            hard_lock,
        },
    );

    overlay::show_overlays(app, next_stage.as_str());
}
