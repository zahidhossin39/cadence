#[cfg(desktop)]
use tauri::{Manager, PhysicalPosition, PhysicalSize, Position, Size, WebviewUrl, WebviewWindowBuilder};

#[cfg(desktop)]
pub fn show_overlays(app: &tauri::AppHandle, stage: &str) {
    let monitors = match app.available_monitors() {
        Ok(m) => m,
        Err(_) => return,
    };

    let is_focused = stage == "active";
    let ignore_cursor = stage == "glow" || stage == "banner";

    for (i, monitor) in monitors.iter().enumerate() {
        let label = format!("overlay-{}", i);
        let url = WebviewUrl::App(format!("index.html?overlay=1&monitor={}", i).into());
        let pos: PhysicalPosition<i32> = *monitor.position();
        let size: PhysicalSize<u32> = *monitor.size();

        let window = if let Some(win) = app.get_webview_window(&label) {
            win
        } else {
            match WebviewWindowBuilder::new(app, &label, url)
                .title("Breather break")
                .decorations(false)
                .transparent(true)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .focused(is_focused)
                // Sized at build time as well as after, otherwise the window is
                // briefly painted at the default 800x600 before the explicit
                // call lands, which reads as a flash in the corner of the screen.
                .position(pos.x as f64, pos.y as f64)
                .inner_size(size.width as f64, size.height as f64)
                .build()
            {
                Ok(w) => w,
                Err(_) => continue,
            }
        };

        // The builder's own position and size are logical and drift on mixed-DPI
        // multi-monitor setups, so they are re-applied here in physical pixels.
        let _ = window.set_position(Position::Physical(pos));
        let _ = window.set_size(Size::Physical(size));
        let _ = window.set_ignore_cursor_events(ignore_cursor);
        let _ = window.show();
        // Keyboard focus, so Esc reaches the break screen even when the window
        // already existed from the click-through glow stage.
        if is_focused {
            let _ = window.set_focus();
        }
    }
}

/// Called every engine tick as a safety net, so it must be cheap when there is
/// nothing to close. destroy() rather than close(): close() can be vetoed by a
/// close-requested handler, and an overlay must always go.
#[cfg(desktop)]
pub fn hide_overlays(app: &tauri::AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with("overlay-") {
            let _ = window.destroy();
        }
    }
}

// Android draws the break screen inside the app window (driven by the tick
// snapshot), so there are no overlay windows to open or close.
#[cfg(mobile)]
pub fn show_overlays(_app: &tauri::AppHandle, _stage: &str) {}

#[cfg(mobile)]
pub fn hide_overlays(_app: &tauri::AppHandle) {}
