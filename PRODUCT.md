# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

<!-- Tauri v2 desktop app on Windows. The UI layer is web (React + TS in a WebView2 webview), so web design language applies; there is no iOS/Android target. -->

## Users

A solo developer who works long uninterrupted sessions at a desk on a Windows laptop/desktop. Primary user is the builder himself: a coder who is learning as he builds, works across mixed stacks, and loses hours to a screen without looking away or standing up. He already runs Obsidian as his notes system.

The job: stay on task without wrecking his eyes, neck, and circulation — and without an app that nags him out of flow.

## Product Purpose

A single local desktop app that owns three things a person at a desk needs at once:

1. **Body** — eye-rest and movement breaks that fire at the right moment and confirm he actually took them.
2. **Focus** — session tracking that respects flow rather than chopping it into fixed 25-minute blocks.
3. **Work** — a task list deliberately constrained so it never becomes a guilt backlog.

Success: he keeps it installed past day three. Every comparable app is uninstalled within days — that is the bar, and it is a UX bar, not a feature bar.

## Positioning

Existing break apps (Stretchly, Workrave, EyeLeo, Time Out, LookAway) fire on a blind clock and then trust the user to comply. This app does neither:

- It **waits for a natural seam** in the work — a typing pause, an app switch — before interrupting, with a hard cap so a break cannot be deferred forever.
- It **verifies the break happened** via input silence and return detection, instead of counting a dismissed notification as success.
- It **reads motor fatigue** from keystroke rhythm jitter and backspace rate, and adapts intervals to real fatigue rather than a fixed number.

Obsidian plugins structurally cannot do any of this: renderer timers throttle when minimized, `Notice`/`Modal` cannot paint outside the Obsidian window, and system-wide idle detection needs native Win32 calls that community plugins cannot ship. The standalone app is the mechanism, not a packaging preference.

## Operating Context

- Runs from boot, lives in the system tray, is invisible until it needs to not be.
- The user is in VS Code, a browser, or a terminal — **not** in this app — when a break fires. The overlay must reach him there, on every monitor.
- Multi-monitor is the normal case, not an edge case.
- Long sessions: 4–10 hours. The app is on screen at hour eight, in a dim room, next to a dark IDE.
- Obsidian vault present on disk; daily health/focus logs are written there as Markdown so Dataview/Bases can chart them with no plugin installed.

## Capabilities and Constraints

**Confirmed scope for v1:**
- Eye-break and movement-break timers on independent schedules
- System-wide idle detection (Win32 `GetLastInputInfo`) — timers pause when away, resume on return
- Active-window tracking (Win32 `GetForegroundWindow`) for seam detection and focus attribution
- Smart break timing: defer to a natural seam, with a maximum deferral cap
- Progressive escalation: ambient edge glow → banner → dim → full overlay
- Full-screen overlay per monitor; Esc dismisses and spends a skip
- Skip budget (default 3/day); when spent, breaks firm up
- Opt-in **hard lock** mode: overlay genuinely cannot be dismissed until the timer ends
- Verified breaks: credit requires input silence for the break duration plus a detected return
- Battery/recharge score rather than a breakable streak
- Motor fatigue detection from keystroke inter-key interval jitter and backspace rate → adaptive intervals
- Flowtime-style focus sessions: run as long as focus holds, break scales to session length
- Task list with a hard WIP limit and task decay (untouched tasks fade, then archive)
- Stats dashboard: break compliance, longest unbroken sit, focus minutes, fatigue curve
- Markdown logging into the user's Obsidian vault
- Settings: all intervals, durations, escalation behavior, theme, autostart

**Constraints:**
- Tauri v2, Rust backend + React/TypeScript frontend. Non-negotiable, user-specified.
- Windows first. Nothing may be architected in a way that blocks macOS/Linux later, but Win32 calls are expected and fine behind a platform module.
- 100% local. No account, no server, no telemetry, no network calls at all.
- Must be light enough to run all day: idle RAM in the tens of MB, near-zero idle CPU.
- Requires WebView2 (present on Windows 11 by default).
- Global keyboard hook is used for **timing statistics only** — inter-key intervals and backspace frequency. It must never record which keys were pressed. This is a hard product constraint, not an implementation detail.

**Explicitly undecided:**
- Distribution (Microsoft Store MSIX vs winget vs raw installer) — deferred until the app works.
- Whether a companion Obsidian sidebar plugin is ever built.

## Brand Commitments

- Aesthetic direction, user-specified and binding: **minimal and sleek, but not bland** — deliberate color used with restraint, never a flat grey box. Must not look like generic AI-generated UI.
- **Dark-first**, user-specified. The app lives next to a dark IDE at hour eight of a session.
- No name chosen yet.

## Evidence on Hand

- `RESEARCH.md` in the project root: the full research record, with cited sources for every health claim.
- Verified evidence the product rests on:
  - 2025 systematic review + meta-analysis (IJBNPA): computer-prompt software measurably reduces office sitting time; interventions used 1–10 min breaks every 30–60 min.
  - Uninterrupted sitting >30 min is the risk unit; sitting-heavy work carries ~16% higher all-cause mortality (2024 cohort).
  - The 20-20-20 rule is **contested** — supported for subjective relief, unsupported on objective measures. Intervals must therefore be configurable and must not be presented as settled medicine.
  - Blink rate falls from ~15–20/min to ~5–7/min on screens, with incomplete blinks rising sharply.
  - Flow recovery after interruption costs 15–25 min (Iqbal & Horvitz).
- No users, no testimonials, no benchmarks, no pricing. None may be fabricated anywhere in the UI.

## Product Principles

1. **Interrupt at the seam, never mid-thought.** A break that lands badly costs more than the break saves. Timing is the product.
2. **Verify, don't assume.** A dismissed notification is not a break taken. Credit is earned by evidence.
3. **Forgive lapses, don't punish them.** A recharging battery, never a breakable streak. Nothing in this app is allowed to make the user feel behind.
4. **Silent by default, unmistakable when it matters.** Invisible in the tray for 29 minutes; impossible to miss in the 30th.
5. **The user's machine is the whole world.** No account, no cloud, no telemetry. Keystroke timing is measured; keystroke content never is.

## Accessibility & Inclusion

- The overlay is the highest-stakes surface: it appears without warning, at full screen, possibly at hour eight in a dim room. It must never flash, strobe, or slam to full brightness.
- Full `prefers-reduced-motion` support — escalation must degrade to opacity and color changes only.
- Keyboard-operable throughout; the overlay's dismiss action must be reachable without a mouse.
- Text contrast must hold at WCAG AA against the dark ground, including on the overlay.
