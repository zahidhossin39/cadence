//! In-app updates, read from the newest GitHub release's `latest.json`.
//!
//! Desktop: Tauri's updater. It downloads the signed installer, checks the
//! signature against the public key in tauri.conf.json, installs, restarts.
//!
//! Android: Tauri's updater can't install APKs, so `latest.json` also carries
//! an `android.url`. The Kotlin side (UpdaterPlugin.kt) downloads that APK and
//! hands it to Android's package installer, which refuses it unless it's
//! signed with the same key as the installed app.
//!
//! Progress goes to the UI as `update-progress` events. Every install is a
//! numbered run; cancel bumps the number, so a cancelled run never installs.

use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Emitter};

#[cfg(target_os = "android")]
pub use platform::plugin as android_plugin;

static RUN: AtomicU64 = AtomicU64::new(0);

fn live(run: u64) -> bool {
    RUN.load(Ordering::SeqCst) == run
}

#[derive(Serialize, Clone)]
pub struct UpdateInfo {
    pub version: String,
    pub notes: Option<String>,
}

#[derive(Serialize, Clone)]
struct Progress {
    got: u64,
    total: Option<u64>,
}

fn emit_progress(app: &AppHandle, got: u64, total: Option<u64>) {
    let _ = app.emit("update-progress", Progress { got, total });
}

/// Is a newer version out? `None` when this is the newest.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    platform::check(&app).await
}

/// Download and install the newest version. Returns "none" (nothing newer),
/// "cancelled", "needs-permission" (Android: allow installs, then retry) or
/// "installing" (Android installer is open). On desktop a successful install
/// restarts the app, so this doesn't return.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<String, String> {
    let run = RUN.fetch_add(1, Ordering::SeqCst) + 1;
    platform::install(&app, run).await
}

#[tauri::command]
pub fn cancel_update(app: AppHandle) {
    RUN.fetch_add(1, Ordering::SeqCst);
    #[cfg(target_os = "android")]
    platform::cancel_download(&app);
    #[cfg(not(target_os = "android"))]
    let _ = app;
}

#[cfg(desktop)]
mod platform {
    use super::*;
    use tauri_plugin_updater::UpdaterExt;

    pub async fn check(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
        let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
        Ok(update.map(|u| UpdateInfo { version: u.version.clone(), notes: u.body.clone() }))
    }

    pub async fn install(app: &AppHandle, run: u64) -> Result<String, String> {
        let Some(update) = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?
        else {
            return Ok("none".into());
        };
        let handle = app.clone();
        let mut got = 0u64;
        // The download itself can't be aborted mid-stream, so cancel takes
        // effect at the install boundary: the bytes are simply never used.
        let bytes = update
            .download(
                move |chunk, total| {
                    got += chunk as u64;
                    if live(run) {
                        emit_progress(&handle, got, total);
                    }
                },
                || {},
            )
            .await
            .map_err(|e| e.to_string())?;
        if !live(run) {
            return Ok("cancelled".into());
        }
        update.install(bytes).map_err(|e| e.to_string())?;
        app.restart();
    }
}

#[cfg(target_os = "android")]
mod platform {
    use super::*;
    use serde::Deserialize;
    use serde_json::json;
    use tauri::plugin::PluginHandle;
    use tauri::{Manager, Wry};

    const MANIFEST_URL: &str = "https://github.com/zahidhossin39/cadence/releases/latest/download/latest.json";

    pub struct Native(PluginHandle<Wry>);

    /// Registers the Kotlin half (com.cadence.desk.UpdaterPlugin).
    pub fn plugin() -> tauri::plugin::TauriPlugin<Wry> {
        tauri::plugin::Builder::new("apk-updater")
            .setup(|app, api| {
                let handle = api.register_android_plugin("com.cadence.desk", "UpdaterPlugin")?;
                app.manage(Native(handle));
                Ok(())
            })
            .build()
    }

    #[derive(Deserialize)]
    struct Manifest {
        version: String,
        notes: Option<String>,
        android: Option<Apk>,
    }
    #[derive(Deserialize)]
    struct Apk {
        url: String,
    }
    #[derive(Deserialize)]
    struct Text {
        text: String,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct DownloadState {
        got: u64,
        total: i64,
        done: bool,
        error: Option<String>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct InstallResult {
        needs_permission: bool,
    }

    fn native(app: &AppHandle) -> &PluginHandle<Wry> {
        &app.state::<Native>().inner().0
    }

    fn call<T: serde::de::DeserializeOwned>(app: &AppHandle, cmd: &str, args: serde_json::Value) -> Result<T, String> {
        native(app).run_mobile_plugin::<T>(cmd, args).map_err(|e| e.to_string())
    }

    /// The newest release, if it's newer than this build and has an APK.
    fn newer(app: &AppHandle) -> Result<Option<(Manifest, String)>, String> {
        let text: Text = call(app, "fetchText", json!({ "url": MANIFEST_URL }))?;
        let m: Manifest = serde_json::from_str(&text.text).map_err(|e| format!("bad latest.json: {e}"))?;
        let remote = semver::Version::parse(m.version.trim_start_matches('v')).map_err(|e| e.to_string())?;
        if remote <= app.package_info().version {
            return Ok(None);
        }
        let Some(apk) = m.android.as_ref().map(|a| a.url.clone()) else {
            return Ok(None);
        };
        Ok(Some((m, apk)))
    }

    pub async fn check(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            Ok(newer(&app)?.map(|(m, _)| UpdateInfo { version: m.version, notes: m.notes }))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    pub async fn install(app: &AppHandle, run: u64) -> Result<String, String> {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || install_blocking(&app, run))
            .await
            .map_err(|e| e.to_string())?
    }

    fn install_blocking(app: &AppHandle, run: u64) -> Result<String, String> {
        let Some((m, url)) = newer(app)? else {
            return Ok("none".into());
        };
        let name = format!("cadence-{}.apk", m.version.trim_start_matches('v'));
        // Starts a background download, or finishes at once if this version
        // was already downloaded (e.g. the user had to allow installs first).
        call::<serde_json::Value>(app, "download", json!({ "url": url, "name": name }))?;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(250));
            if !live(run) {
                return Ok("cancelled".into());
            }
            let s: DownloadState = call(app, "progress", json!({}))?;
            emit_progress(app, s.got, (s.total > 0).then_some(s.total as u64));
            if let Some(err) = s.error {
                return Err(err);
            }
            if s.done {
                break;
            }
        }
        let r: InstallResult = call(app, "install", json!({ "name": name }))?;
        Ok(if r.needs_permission { "needs-permission" } else { "installing" }.into())
    }

    pub fn cancel_download(app: &AppHandle) {
        let _ = call::<serde_json::Value>(app, "cancel", json!({}));
    }
}
