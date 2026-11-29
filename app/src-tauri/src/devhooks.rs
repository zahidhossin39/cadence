//! Dev-build-only test hooks, driven by env vars, used by
//! `app/scripts/overlay-check.ps1` to prove a break overlay can never be left
//! covering the screen. Compiled out of release builds.

use crate::{engine, overlay};
use tauri::{AppHandle, Manager};

pub fn install(app: &AppHandle) {
    // CADENCE_DEBUG_ORPHAN: show an overlay with no break behind it, the exact
    // leftover the old deadlock produced. The engine's sweep must remove it.
    if std::env::var("CADENCE_DEBUG_ORPHAN").is_ok() {
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(4));
            overlay::show_overlays(&handle, "active");
        });
    }

    // CADENCE_DEBUG_BREAK=<secs>: press "Take a break now" through the same IPC
    // path a click uses, then shorten the break to <secs>.
    if let Some(secs) = std::env::var("CADENCE_DEBUG_BREAK")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
    {
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(4));
            if let Some(w) = handle.get_webview_window("main") {
                let _ = w.eval(
                    "window.__TAURI_INTERNALS__.invoke('take_break_now', { channel: 'eyes' })",
                );
            }
            if secs == 0 {
                return;
            }
            // Wait for the IPC call to land before shortening the break.
            let state = handle.state::<engine::SharedEngineState>();
            for _ in 0..100 {
                std::thread::sleep(std::time::Duration::from_millis(50));
                let mut s = state.lock().unwrap();
                if s.eyes_state.stage == engine::BreakStage::Active {
                    s.eyes_state.seconds_remaining = secs;
                    break;
                }
            }
        });
    }
}
