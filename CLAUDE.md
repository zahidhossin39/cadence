# Breather (formerly Cadence) — project notes

## Name
- Shown name is "Breather" (renamed from Cadence in 0.1.1). The identifier
  `com.cadence.desk`, Kotlin package, repo name and data folder stay "cadence":
  changing the identifier would stop installed copies from updating.
- Windows: the installer is keyed on the product name, so `src-tauri/windows/hooks.nsh`
  silently uninstalls an old "Cadence" copy before installing (data is kept).

## Git
- Commit messages: no `Co-Authored-By: Claude` line (decided 2026-11-30).
- Remote: GitHub `zahidhossin39/cadence` (public). Ask before every push.

## Releases and updates
- Release: `app\scripts\release.ps1 -Version X.Y.Z -Notes "..."` (bumps version,
  builds Windows + Android, signs, writes latest.json, tags, publishes). Takes
  ~40 min. `-Build` builds only; `-UseBuilt` publishes what -Build made.
- Installed apps update from `latest.json` on the newest release (`src-tauri/src/update.rs`).
  Windows: Tauri updater. Android: `gen/android/.../UpdaterPlugin.kt` downloads the APK.
- Signing keys live outside the repo and must never be lost or changed, or
  installed copies can't update: `~/.tauri/cadence.key` (+ `.password`) and
  `~/.android/debug.keystore`.
