#[cfg(desktop)]
use chrono::Local;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri_plugin_notification::NotificationExt;
#[cfg(desktop)]
use tauri::menu::{MenuBuilder, MenuItemBuilder};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::Manager;

pub mod commands;
#[cfg(debug_assertions)]
mod devhooks;
pub mod engine;
pub mod fatigue;
pub mod focus;
pub mod overlay;
pub mod phone;
pub mod store;
pub mod tasks;
pub mod update;
pub mod vault;
#[cfg(target_os = "android")]
pub mod widget;
pub mod win;

/// Pausing has to reset the stage, not just push the clock out. Adding seconds
/// to a channel already mid-escalation leaves the overlay on screen and the
/// lamp lit, which is the opposite of what "pause" means.
#[cfg(desktop)]
fn pause_for(app: &tauri::AppHandle, secs: u64) {
    if let Some(state) = app.try_state::<engine::SharedEngineState>() {
        let mut s = state.lock().unwrap();
        s.eyes_state = engine::ChannelState::new(secs);
        s.move_state = engine::ChannelState::new(secs);
    }
    overlay::hide_overlays(app);
}

#[cfg(desktop)]
fn secs_until_local_midnight() -> u64 {
    let now = Local::now();
    let tomorrow = (now + chrono::Duration::days(1))
        .date_naive()
        .and_hms_opt(0, 0, 0)
        .unwrap();
    (tomorrow - now.naive_local()).num_seconds().max(60) as u64
}

static TRAY_HINT_SHOWN: AtomicBool = AtomicBool::new(false);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init());

    // Login items and global hotkeys only exist on desktop.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build());

    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(update::android_plugin())
        .plugin(widget::plugin())
        .plugin(phone::plugin());

    builder
        .setup(|app| {
            #[allow(unused_mut)]
            let mut app_data_dir = app.path().app_data_dir().unwrap();
            // Dev builds only: tests point this at a scratch folder so they
            // never touch the user's real stats.
            #[cfg(debug_assertions)]
            if let Ok(dir) = std::env::var("CADENCE_DATA_DIR") {
                app_data_dir = std::path::PathBuf::from(dir);
            }
            let storage = store::Storage::new(app_data_dir);
            let settings = storage.load_settings();
            let state_data = storage.load_state();
            let tasks = storage.load_tasks();
            let today = crate::store::local_today();
            let day_state = state_data
                .days
                .get(&today)
                .cloned()
                .unwrap_or_else(|| store::DayState::new(today));

            let eyes_interval = settings.eye_interval_secs;
            let move_interval = settings.move_interval_secs;

            let engine_state: engine::SharedEngineState = Arc::new(Mutex::new(engine::EngineState {
                storage,
                settings: settings.clone(),
                day_state,
                days_history: state_data.days,
                tasks,
                focus_tracker: focus::FocusTracker::new(),
                fatigue_tracker: fatigue::FatigueTracker::new(),
                eyes_state: engine::ChannelState::new(eyes_interval),
                move_state: engine::ChannelState::new(move_interval),
                current_sit_secs: 0,
                is_away: false,
                away_secs: 0,
                last_fatigue: fatigue::Fatigue {
                    score: 0.0,
                    jitter: 0.0,
                    backspace_ratio: 0.0,
                    confident: false,
                },
                water_nudged_at: None,
            }));

            #[cfg(desktop)]
            {
                use tauri_plugin_autostart::ManagerExt;
                let launcher = app.autolaunch();
                let want = engine_state.lock().unwrap().settings.autostart;
                let _ = if want { launcher.enable() } else { launcher.disable() };
            }

            app.manage(engine_state.clone());

            #[cfg(desktop)]
            if settings.hotkeys_enabled {
                use std::str::FromStr;
                use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

                let break_shortcut = Shortcut::from_str("CmdOrCtrl+Alt+B").unwrap();
                let focus_shortcut = Shortcut::from_str("CmdOrCtrl+Alt+F").unwrap();
                let toggle_shortcut = Shortcut::from_str("CmdOrCtrl+Alt+C").unwrap();

                let _ = app.handle().global_shortcut().on_shortcut(break_shortcut, move |app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        // Off the main thread for the same WebView2 reason as the command.
                        let app = app.clone();
                        std::thread::spawn(move || {
                            let state = app.state::<engine::SharedEngineState>();
                            commands::take_break_now_impl(&app, &state, "eyes");
                        });
                    }
                });

                let _ = app.handle().global_shortcut().on_shortcut(focus_shortcut, move |app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        let state = app.state::<engine::SharedEngineState>();
                        commands::toggle_focus_impl(&state);
                    }
                });

                let _ = app.handle().global_shortcut().on_shortcut(toggle_shortcut, move |app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        if let Some(win) = app.get_webview_window("main") {
                            if win.is_visible().unwrap_or(false) {
                                let _ = win.hide();
                            } else {
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                    }
                });
            }

            let (tx, rx) = std::sync::mpsc::channel();
            win::start_key_monitor(tx);
            engine::start_engine(app.handle().clone(), engine_state, rx);

            #[cfg(debug_assertions)]
            devhooks::install(app.handle());

            // Tray menu: desktop only.
            #[cfg(desktop)]
            {
                let show = MenuItemBuilder::with_id("show", "Show").build(app)?;
                // Always-available way out of a break, hard lock or not.
                let end_break = MenuItemBuilder::with_id("end_break", "End break now").build(app)?;
                let pause_30 = MenuItemBuilder::with_id("pause_30", "Pause 30 min").build(app)?;
                let pause_tomorrow =
                    MenuItemBuilder::with_id("pause_tomorrow", "Pause until tomorrow").build(app)?;
                let quit = MenuItemBuilder::with_id("quit", "Quit").build(app)?;
                let menu = MenuBuilder::new(app)
                    .items(&[&show, &end_break, &pause_30, &pause_tomorrow, &quit])
                    .build()?;

                let icon = app
                    .default_window_icon()
                    .cloned()
                    .expect("Default window icon missing");

                let _tray = TrayIconBuilder::new()
                    .icon(icon)
                    .menu(&menu)
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "show" => {
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                        "end_break" => {
                            let state = app.state::<engine::SharedEngineState>();
                            commands::end_break_now_impl(app, &state);
                        }
                        "pause_30" => pause_for(app, 1800),
                        "pause_tomorrow" => pause_for(app, secs_until_local_midnight()),
                        "quit" => {
                            app.exit(0);
                        }
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            let app = tray.app_handle();
                            if let Some(win) = app.get_webview_window("main") {
                                if win.is_visible().unwrap_or(false) {
                                    let _ = win.hide();
                                } else {
                                    let _ = win.show();
                                    let _ = win.set_focus();
                                }
                            }
                        }
                    })
                    .build(app)?;
            }

            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                    // Closing to the tray instead of quitting is surprising the
                    // first time, and a break app that looks shut but is still
                    // watching you is exactly the wrong thing to be silent about.
                    if !TRAY_HINT_SHOWN.swap(true, Ordering::Relaxed) {
                        let _ = window
                            .app_handle()
                            .notification()
                            .builder()
                            .title("Breather is still running")
                            .body("It's in the tray, still tracking breaks. Quit from there to stop it.")
                            .show();
                    }
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_snapshot,
            commands::get_break_stage,
            commands::get_focus_sessions,
            commands::get_settings,
            commands::set_settings,
            commands::set_last_view,
            commands::skip_break,
            commands::take_break_now,
            commands::postpone_break,
            commands::start_focus,
            commands::stop_focus,
            commands::list_tasks,
            commands::add_task,
            commands::toggle_task_active,
            commands::complete_task,
            commands::delete_task,
            commands::set_task_when,
            commands::set_task_tag,
            commands::set_task_step,
            commands::rename_task,
            commands::move_task,
            commands::complete_step,
            commands::archive_task,
            commands::get_nudge_task,
            commands::pick_today,
            commands::widget_take_action,
            commands::add_water,
            commands::phone_permissions,
            commands::phone_open,
            commands::set_vault_path,
            commands::pick_vault_folder,
            commands::get_day_history,
            update::check_update,
            update::install_update,
            update::cancel_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
