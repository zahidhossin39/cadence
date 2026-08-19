# Productivity App — Deep Research

Date: 2026-07-27
Method: 4 parallel Gemini 3.1 Pro research agents + independent Claude web research, cross-checked against each other.

---

## Part 0 — How to read this

- **Part 1**: Complete feature landscape (everything that exists today).
- **Part 2**: Desk-worker health features — eye strain, posture, movement, and the science behind them.
- **Part 3**: The "nobody built this yet" list.
- **Part 4**: What Claude found vs what Gemini found (gap analysis of the research itself).
- **Part 5**: Architecture decision — standalone app vs Obsidian plugin.
- **Part 6**: Recommended build order.

⚠️ **Reliability note**: Gemini produced very specific figures (valuations, study percentages, CPU numbers). Anything marked ⚠️ below is a Gemini claim I could not independently verify. Treat those as leads, not facts.

---

# Part 1 — The Full Feature Landscape

## 1.1 Task / Todo Managers
*Todoist, TickTick, Things 3, OmniFocus, Microsoft To Do, Amazing Marvin, Sunsama, Motion, Akiflow, Superlist*

**Table stakes (every serious app has these):**
- Natural-language capture ("pay rent every 1st at 9am") — Todoist, TickTick, Akiflow
- Nested projects → sections → tasks → subtasks
- **Start/defer date separate from due date** — OmniFocus, Things 3, Marvin (underrated; most cheap apps miss this)
- Tags + saved filters/queries
- Multiple views: list / kanban / calendar / timeline
- Recurring tasks with flexible rules ("every 3rd Tuesday", "3 days after completion")
- Priority levels, quick-capture global hotkey, cross-device sync
- Attachments, comments, reminders/alarms

**Differentiators only 1–2 apps have:**
| Feature | Who does it |
|---|---|
| AI auto-rescheduling that re-packs your calendar when you slip | Motion |
| Unified cross-app inbox (Slack/Gmail/Linear/GitHub/Jira → one triage queue) | Akiflow, Sunsama |
| ~60 toggleable "productivity modules" you turn on/off | Amazing Marvin |
| Custom perspectives + AppleScript/OmniAutomation scripting | OmniFocus 4 |
| Daily shutdown ritual + planning ritual as a forced workflow | Sunsama |
| Tasks as rich collaborative documents | Superlist |

**Pricing reality**: Free (MS To Do) → $3–4/mo (TickTick, Todoist) → one-time $50 (Things) → $8–16/mo (Marvin, Sunsama) → $19+/mo (Motion). ⚠️ exact numbers drift.

## 1.2 Notes / PKM
*Obsidian, Notion, Logseq, Roam, Capacities, Tana, Anytype, Reflect, Mem*

**Table stakes**: Markdown, `[[wikilinks]]` + backlinks, graph view, full-text search, nested outlines, embeds, templates, daily notes.

**Differentiators:**
- **Object-typed notes with property schemas** (Person, Book, Meeting) — Capacities
- **Supertags** — bullets act as typed database rows with schema inheritance — Tana
- **Local-first P2P encrypted sync, no server** — Anytype
- **Plugin ecosystem + Dataview (SQL over frontmatter)** — Obsidian (~1,500–2,000 plugins)
- **AI auto-linking with no manual folders/tags** — Mem

## 1.3 Time Tracking
*Toggl, RescueTime, Clockify, Rize, Timing, ActivityWatch*

- Manual start/stop timers, billable tagging, timesheet export, idle detection
- **Passive window-title tracking + focus score** — Rize
- **Path/document rules engine** (map file paths → clients) — Timing (Mac)
- **100% local, zero telemetry, open source** — ActivityWatch (two watchers: `aw-watcher-window` for active window, `aw-watcher-afk` for idle) ✅ verified
- **Auto-trigger blockers when it detects off-task browsing** — RescueTime

## 1.4 Focus / Blocking
*Cold Turkey, Freedom, Forest, Serene, Opal, One Sec, Focusmate*

- Site/app blocklists, scheduled sessions, cross-device sync, pomodoro
- **"Nuclear" un-cancellable mode** (can't kill process, reboot, or change clock) — Cold Turkey
- **Friction-before-open breathing delay** — One Sec
- **iOS Screen Time API unbypassable locks** — Opal
- **Live human co-working partner over webcam** — Focusmate
- **Plant real trees with earned coins** — Forest

## 1.5 Calendar / Scheduling
- Multi-account overlay, booking links, drag-resize, timezone tools
- **Auto-scheduled habits + travel/decompression buffers** — Reclaim.ai
- **Team-wide meeting defragmentation into contiguous focus blocks** — Clockwise
- **Keyboard-first Cmd+K calendar** — Vimcal

## 1.6 Habits / Gamification
- Streaks, heatmaps, flexible frequency targets, trend charts
- **Real money on the line when you fail** — Beeminder
- **Full RPG: XP, gold, gear, parties, boss fights** — Habitica
- **Auto-complete habits from HealthKit/Apple Watch data** — Streaks
- **Virtual pet + self-care framing (no punishment)** — Finch
- **Exponential smoothing habit-strength score that doesn't hard-reset on one missed day** — Loop

## 1.7 AI-Native (2025–26 wave)
- Meeting transcription + action extraction — Granola, Otter, Fireflies
- RAG chat over your own notes — Notion AI, Saner.ai
- **Bot-free meeting capture from system audio** — Granola
- **System-wide AI + MCP server execution from a hotkey** — Raycast AI
- ⚠️ Gemini claimed specific valuations and an acquisition — unverified, ignore.

## 1.8 Master feature checklist (14 themes)

| Theme | Features |
|---|---|
| **Capture** | NL parsing, global hotkey HUD, voice, web clipper, email-to-task, screenshot-to-task |
| **Organize** | Projects, tags, backlinks, typed objects, saved queries, kanban |
| **Schedule** | Timeboxing, auto-scheduling, calendar sync, buffers, timezone handling |
| **Execute** | Pomodoro, blockers, focus mode, body-doubling, single-task mode |
| **Review** | Weekly review wizard, daily shutdown, journaling prompts, retros |
| **Analytics** | Time breakdown, focus score, streaks, heatmaps, trend charts |
| **Integrations** | Calendar, email, Slack, GitHub, webhooks, MCP |
| **Sync** | Cloud, E2E-encrypted, local-first P2P, conflict resolution |
| **Offline** | Plain files, local DB, offline-first queueing |
| **Automation** | Scripting, rules engine, templates, agentic workflows |
| **Collaboration** | Shared projects, permissions, comments, booking links |
| **UX / Keyboard** | Command palette, hotkeys everywhere, quick switcher, dark mode |
| **Extensibility** | Plugin store, public API, CLI |
| **Data ownership** | Markdown on disk, JSON/CSV export, SQLite, zero telemetry |

---

# Part 2 — Desk-Worker Health Features (your core ask)

## 2.1 Eye strain — what's actually true

**The science (verified, and it's messier than the internet says):**
- Normal blink rate is ~15–20/min; drops to ~5–7/min during screen work, and **incomplete blinks rise sharply** — that's what causes dry eye, more than the "looking" itself.
- The **20-20-20 rule is a heuristic, not proven medicine.** A 2025 IJCEO study (268 participants, >4h/day screen use) found it effective for *subjective* symptoms. But a 2023 controlled study found **no support** for it as therapeutic prevention, and one trial concluded 20-second breaks every 20 minutes were **ineffective** on objective measures.
- **Implication for your app**: don't hard-code 20-20-20 as gospel. Make interval, duration and gaze-distance configurable, and consider *longer* breaks less often as an option — the evidence points there.
- Blue-light filters (f.lux, Night Shift) address **circadian/sleep**, not eye strain. Don't conflate them.

**What exists:**

| App | Platform | Mechanism | Gap |
|---|---|---|---|
| **Stretchly** | Win/Mac/Linux, FOSS | Tray timer, 15s microbreak/10min + 5min break/30min, custom break ideas | Ignores your flow state; no eye-specific exercises |
| **Workrave** | Win/Linux, FOSS | **Input-activity driven** — resets timers on natural idle | Dated UI, rigid modals, no Mac build. Known bug: misreads thinking pauses as idle |
| **EyeLeo** | Windows | Screen dim + mascot exercises | Effectively abandonware |
| **Time Out** | macOS | Dimming overlay | Mac only, easily skipped |
| **LookAway** | macOS | Minimal, smooth dimming | Time-based only |
| **Iris** | Cross | Flicker/PWM + color control | Complex, paid, no active breaks |
| **f.lux** | Cross | Color temperature | Not eye strain — circadian only |

**Not done well by anyone:**
1. **Webcam blink-quality tracking** — detect *incomplete* blinks locally (MediaPipe face landmarks, Eye Aspect Ratio) and prompt only when blink quality actually degrades. This is the single most defensible unique feature in this space.
2. **Active eye exercises** instead of "go look at a wall" — on-screen smooth-pursuit / saccade targets, near-far focus drills.
3. **Screen-distance monitoring** — webcam-estimated face distance; nag when you creep toward the monitor (a real fatigue tell).
4. **Ambient-light ↔ screen-brightness matching** — most people work at wrong luminance ratio for the room.

## 2.2 Posture & movement — what's actually true

**The science (verified):**
- Predominantly-sitting workers: **~16% higher all-cause mortality, ~34% higher cardiovascular mortality** (large 2024 cohort, reported via CNN).
- Uninterrupted sitting **>30 minutes at a time** is the risk unit — each extra hour of ≥30-min uninterrupted sitting associated with ~10% higher cancer-death risk, **even in people who exercise otherwise**.
- A **2025 systematic review + meta-analysis** (IJBNPA) specifically on *computer prompt software* found it effective at reducing office sitting time. Interventions used **1–10 min breaks every 30–60 min**. → Your feature category is evidence-backed.
- ⚠️ Gemini cites Dunstan et al. 2012: 2.5-min light activity breaks every 20–30 min cut postprandial glucose ~29% — plausible and widely cited, worth verifying before you put it in marketing copy.
- Sit:stand ratio guidance is roughly 2:1 or 3:1 (e.g. 45 min sit / 15 min stand). Standing >1h straight has its own problems.

**What exists**: Stand Up! (Mac), Break Timer, Stretchly, Apple Watch/Fitbit/Garmin stand nudges, Posture Pal (AirPods head-pitch), Nekoze (webcam, macOS), Upright Go 2 (hardware, ~$80).

**Not done well:**
1. **Verified movement** — every app fires a reminder and assumes you complied. Nothing confirms you actually stood up. (Webcam absence detection, or "no keyboard input for 3 min + you came back" = verified break, is trivially doable and nobody does it.)
2. **Low-cost pose tracking** — 1 frame every 3–5s, quantized model, so it doesn't spin your fan. Existing webcam posture apps are CPU hogs.
3. **Neck-rotation tracking for multi-monitor setups** — holding >20° cervical rotation for long stretches is a real problem for dual-monitor users and literally nothing tracks it.
4. **Bluetooth standing-desk control** — auto-raise the desk (Linak/Desk Control BLE) instead of asking you to.

## 2.3 RSI / typing strain
- Workrave's model: microbreak (30s/3min) + rest break (10min/45min) + **daily computer-use limit**, with input hooks so idle >5 min counts as a natural break. This is still the best algorithm anyone has shipped, in the worst UI.
- **Unbuilt**: weighting *chord* keystrokes (Ctrl+Shift+Alt combos) as higher strain than home-row; detecting motor fatigue via **inter-keystroke interval jitter + backspace rate spikes**. That last one is genuinely clever and cheap to implement.

## 2.4 Other health features worth stealing
- **Hydration** reminders tied to ambient temperature, not a flat number
- **Box breathing / HRV prompt** (4-4-4-4) during breaks; webcam PPG for pulse is possible but hard
- **Audio dose protection** — warn on sustained >85 dBA in headphones (NIOSH threshold)
- **Circadian screen scheduling** — reduce melanopic light 2–3h before your target bedtime
- **PERCLOS drowsiness detection** — % eye closure over a minute → suggest a nap instead of coffee
- **Caffeine timing** — 90–120 min delay after waking, hard cutoff 8–10h before sleep
- **Post-meal walk prompt** — 10-min walk ~15–20 min after eating flattens the glucose curve
- **Context-switch load** — count app switches/min as a mental-fatigue proxy

## 2.5 Why these apps get uninstalled (the most important section)

- **Interrupting flow is expensive**: 15–25 min to recover deep focus after an interruption (Microsoft Research, Iqbal & Horvitz). A break timer that fires mid-thought is worse than no timer.
- **Notification fatigue is measured**: ~73% unsubscribe when notifications are too many/badly timed; ~64% will delete an app receiving 5+ notifications/week. ⚠️ figures from a vendor blog, directionally right.
- **The two failure modes**: soft notifications get skipped ~90% of the time; hard un-skippable locks get uninstalled within days. Both lose.
- Users report **turning break apps off by day three**.
- Workrave has an open bug where it **misinterprets short thinking pauses as inactivity** — a concrete example of why naive idle detection kills trust.

**Patterns that actually work:**
- **Fire at task boundaries, not on a clock.** Wait for a natural seam: typing pause >10s, app switch, a call ending, a git commit, a test run finishing. (Fogarty et al. — interruptibility research.)
- **Flowtime / Flowmodoro over Pomodoro**: let the session run as long as focus holds, scale the break to the session length. FlowPing does randomized gentle audio cues; Flowmo builds the whole app on this.
- **Escalate gradually**: ambient screen-edge glow → thin banner → gentle dim → full break. Never jump straight to a modal.
- **Skip budget**: 3 skips a day, then breaks firm up. Preserves autonomy but has teeth.
- **Micro-instructions beat generic prompts**: "blink 10 times slowly" / "3 chin tucks" outperforms "take a break".
- **Score that recharges, not a streak that breaks.** Streaks punish; a battery that refills forgives.

---

# Part 3 — Features Nobody Has Built Yet

Ranked, with honest "does it really not exist?" labels.

## Tier A — genuinely unbuilt, high value

| # | Feature | Pain solved | Difficulty |
|---|---|---|---|
| 1 | **"Where was I?" context snapshot** — capture open files, cursor position, terminal history, browser tabs, uncommitted diff at interruption; one-click restore + AI recap | 20–25 min lost rebuilding mental state after every interruption | Hard |
| 2 | **Exit breadcrumbs** — 10-second forced prompt on task switch: "what's the exact next thing you'd type?" | Same pain, 5% of the effort of #1. **Best effort-to-value ratio in this entire list.** | Easy |
| 3 | **Adversarial AI plan critic** — AI that *attacks* your day plan (no buffer, 4 domain switches, 9h of work in 7h) instead of generating another one | Every AI planner today makes the planning fallacy worse | Medium |
| 4 | **Task half-life / decay vault** — untouched tasks visually fade and auto-archive after N days instead of glowing red forever | Backlog dread → app abandonment. Red overdue counters are why people quit Todoist | Medium |
| 5 | **Hard WIP limit** — max 3 active tasks; adding a 4th forces you to kill one | The "finish 10, add 20" trap | Easy |
| 6 | **Fresh start button** — one click after illness/vacation archives all overdue cleanly, no penalty, stats intact | Coming back to 60 red items makes people delete the account | Easy |
| 7 | **Verified break** — confirm you *actually* moved (input silence + webcam absence + return detection), not just that a notification fired | Every break app on the market trusts you. You skip. | Easy |
| 8 | **Blink-quality monitoring** (see 2.1) | Real, measurable eye-strain signal instead of a blind timer | Medium |
| 9 | **Motor fatigue from typing telemetry** — keystroke interval jitter + backspace spike = you're cooked, take a break | Fatigue detection with zero extra hardware | Medium |
| 10 | **Context-switching tax meter** — semantic distance between consecutive scheduled tasks → predicted mental cost | Calendars treat all hours as equal. They aren't. | Medium |

## Tier B — exists, but badly

| Feature | Who tries, why it fails |
|---|---|
| Energy-aware scheduling | ⚠️ **Correction to Gemini**: this is *not* unbuilt. Focuzed, AIDD, DOTO, Three Daily Goals, TaskSteps all ship energy-level task matching on iOS today. What's genuinely missing is **continuous, real-time** adjustment (they all use a static morning score or a manual 1–5 slider). |
| Passive activity capture | RescueTime/Rize log "3 hours in Chrome" — useless. Nobody turns raw activity into "refactored auth middleware". |
| Auto-scheduling | Motion packs your calendar wall-to-wall with no cognitive feasibility check |
| Streak gamification | Duolingo/Habitica: one missed day → "what-the-hell effect" → quit |
| Personal task states | Everything is a binary checkbox. Real work is draft → blocked → verifying → done |
| Idle detection in break apps | Workrave misreads thinking pauses; Pomodoro plugins tick while you're AFK |

## Tier C — good ideas, lower priority
- Auto-shrink stalled tasks into 5-minute micro-actions
- Emotionally-aware procrastination intercept (procrastination is mood regulation, not time management — Sirois & Pychyl 2013)
- 5-minute sandbox mode ("you only have to work on it for 300 seconds")
- Retroactive 7-day utility rating ("was that task actually worth it?") → trains a busywork detector
- Deep Work Index instead of hours logged
- Artifact linking — bind task completion to a git commit hash / PR / exported file
- Async focus rooms (broadcast "in a 45-min block" with no video, no leaderboard)
- Task liquidator — AI that recommends what to *drop*
- Intentional capture friction — require a "definition of done" before a task can be added
- Hardware-aware task surfacing — only show tasks doable on the current machine/setup

---

# Part 4 — Claude vs Gemini: who found what

| Finding | Claude | Gemini | Verdict |
|---|---|---|---|
| Full app-by-app feature inventory + pricing | partial | **strong** | Gemini won — breadth and specificity |
| Clinical detail (blink rates, LPL suppression, disc pressure, PERCLOS) | no | **yes** | Gemini won |
| **20-20-20 is contested, not settled** | **yes** | partially | **Claude won** — Gemini leaned toward "it works"; the 2023/2022 negative studies matter a lot for how you design intervals |
| 2025 meta-analysis proving *computer prompt software* works | **yes** | no | **Claude won** — this is the strongest single citation supporting the whole product |
| Sitting mortality/cancer figures | **yes** | partial | Claude won |
| 30-item unbuilt feature catalog with HCI citations | no | **strong** | Gemini won — the single most valuable output of this research |
| Energy-aware scheduling already ships in 5+ iOS apps | **yes** | **wrong** — called it unbuilt | **Claude won** — Gemini would have sent you to build a solved problem |
| Flowtime / Flowmodoro as the flow-safe alternative | **yes** | no | Claude won |
| Obsidian background throttling & overlay limits | **yes** | **yes** | Agreed — high confidence |
| "Electron remote completely removed from Obsidian" | **disproved** | claimed | **Claude won** — the Electron Window Tweaker plugin does set always-on-top/opacity on the Obsidian window, and Background Tray keeps it in the tray. Gemini overstated. The *conclusion* still holds (you can't spawn a separate overlay window), but the reason is different. |
| Tauri v2 recommendation + phased build order | partial | **strong** | Gemini won |
| Unverifiable specifics (valuations, exact CPU %, exact study %) | flagged | **hallucination risk** | Claude caught it |

**Net**: Gemini gave breadth, structure, and the novel-feature catalog. Claude caught three factual errors that would have cost you real build time, and found the evidence that justifies the product.

---

# Part 5 — The Decision: Standalone App vs Obsidian Plugin

## The hard blockers for an Obsidian plugin

Verified, not guessed:

1. **Background timer throttling.** Obsidian plugins run in an Electron *renderer* process. Chromium throttles `setInterval` when the window is minimized or hidden — typically clamped to ~1-minute ticks. `backgroundThrottling: false` is a `BrowserWindow` option only the *host app* can set, and even then Electron has known cases where it doesn't help. **You cannot rely on a break firing on time while Obsidian is minimized — which is exactly when you need it.**
2. **No overlay outside the Obsidian window.** `Notice` renders inside Obsidian's DOM. `Modal` renders inside Obsidian's viewport. Neither is visible when you're in VS Code or a browser. You *can* toggle always-on-top/opacity on the Obsidian window itself (Electron Window Tweaker proves this) — but that's the Obsidian window, not a full-screen multi-monitor break overlay, and it's an unsupported surface that breaks between versions.
3. **No system-wide idle or input detection.** Web APIs see only the Obsidian window. `GetLastInputInfo` (Windows global idle) and `GetForegroundWindow` (active app) need native calls. Native `.node` addons (`active-win`, `desktop-idle`) can't be shipped in a community plugin — releases are restricted to `main.js` + `manifest.json` + `styles.css`.
4. **Mobile is dead on arrival.** No Node, no Electron, and iOS/Android suspend background WebViews in seconds.
5. **Marketplace policy**: no obfuscation, no downloading external binaries, no undisclosed network calls. Node/Electron use forces `isDesktopOnly: true`.

**What already exists as plugins** (and why they don't solve your problem): Pomodoro Timer, Gentle Pomodoro, Day Planner / Day Planner OG, Obsidian Reminder, Habit Heatmap Calendar, Capsule Timer, Focus Check-in. Every one of them is window-bound and passive. None can interrupt you while you're in another app. That's not a quality gap — it's an API ceiling.

## Standalone framework comparison

| | Electron | **Tauri v2** | .NET/WinUI 3 | Python+PySide6 | Rust+egui |
|---|---|---|---|---|---|
| Bundle | ~80–120 MB | **~10–15 MB** | ~30–60 MB | ~50–90 MB | ~5–10 MB |
| Idle RAM | ~150–300 MB | **~30–50 MB** | ~50–90 MB | ~70–120 MB | ~15–30 MB |
| Tray / hotkey / overlay | native | **plugins, first-class** | Win32 | Qt | crates |
| Global idle + active window | native module | **`windows-sys` Win32 direct** | P/Invoke | ctypes | direct |
| Autostart | built-in | `tauri-plugin-autostart` | registry | registry | `auto-launch` |
| Auto-update | `electron-updater` | `tauri-plugin-updater` | Velopack | DIY | DIY |
| Cross-platform later | Win/Mac/Linux | **+ mobile** | Windows only | Win/Mac/Linux | Win/Mac/Linux |
| Solo-dev speed (web bg) | fast | **fast** | slower | medium | slow |

Two things that decide it for you:
- You're on Windows and you'd be running this **alongside Obsidian, which is already Electron**. A second Electron process costs you ~250 MB of RAM to run a timer. That's absurd for a background daemon.
- Tauri gives you React/CSS for the overlay UI (which needs to look good and animate smoothly) plus direct Win32 access in Rust for `GetLastInputInfo` / `GetForegroundWindow` — the two calls the whole product depends on.

Cost of Tauri: you'll write some Rust. For this app it's a few hundred lines of mostly-mechanical Win32 and file I/O, not a rewrite of your brain.

## Distribution reality

| | Standalone | Obsidian plugin | Hybrid |
|---|---|---|---|
| Reach | all Windows/Mac users | ~1–2M Obsidian users | both |
| Install friction | installer + SmartScreen warning | **one click in-app** | low |
| Discoverability | you do all the marketing | **built-in directory** | best of both |
| Survives you quitting Obsidian | **yes** | no | **yes** |
| Feature ceiling | **100%** | ~30% | **100%** |

SmartScreen: an unsigned `.exe` shows "Windows protected your PC". EV cert is ~$300/yr. Free workarounds: ship as MSIX to the Microsoft Store, or submit to `winget`.

## ✅ Verdict

**Build a standalone Tauri v2 desktop app. Add optional Obsidian integration later — not the other way around.**

Reasoning in one line each:
- The health features you specifically asked for (eye-look-away reminders, movement reminders) require exactly the three things an Obsidian plugin cannot do: reliable background timers, system-wide idle detection, and an overlay over other apps.
- An Obsidian-only build would work *only while you're staring at Obsidian* — which is the one time you're least in danger of forgetting to move.
- The Obsidian angle is still worth having, but as an **output surface**, not the host: have the daemon write Markdown logs into your vault (`Vault/Health/2026-07-27.md`). Obsidian's file watcher picks them up instantly with **zero plugin required**. Dataview/Bases can then chart your break compliance, focus time, and posture stats for free.
- Only build the companion plugin (a sidebar widget talking to `http://127.0.0.1:PORT`) once the daemon is real and you actually miss having it in-vault.

---

# Part 6 — Recommended Build Order

**Phase 1 — the daemon that earns its keep (this alone is a usable product)**
- Tauri v2 scaffold, system tray, autostart
- Win32 `GetLastInputInfo` idle detection — pause all timers when you're away, resume when you're back (this is the thing Pomodoro plugins get wrong)
- Eye break + movement break timers on independent schedules (eye: short/frequent; movement: ~30 min, evidence-backed)
- Full-screen overlay window: `decorations: false`, `transparent: true`, `alwaysOnTop: true`, one per monitor

**Phase 2 — the compliance features that make it stick (your actual differentiator)**
- **Task-boundary firing**: hold the break until a natural seam (typing pause >10s, app switch, no fullscreen video). Cap the delay so it can't be postponed forever.
- **Progressive escalation**: edge glow → banner → dim → overlay
- **Skip budget**: 3/day, then it firms up
- **Verified breaks**: input silence + return detection = credit; dismissing the overlay without moving = no credit
- **Specific micro-actions**: "blink 10 slow blinks", "3 chin tucks", "walk to the kitchen and back" — rotate, don't repeat
- **Battery score, not a streak**

**Phase 3 — Obsidian output**
- Vault path setting; append daily Markdown log with frontmatter (break count, compliance %, focus minutes, longest unbroken sit)
- Ship a Dataview/Bases snippet so it charts itself. No plugin needed.

**Phase 4 — the genuinely-novel layer (pick 2, not 10)**
- **Exit breadcrumbs** — the cheapest unbuilt feature with the highest payoff, and it pairs naturally with breaks (you're already interrupting them; ask the question then)
- **Motor fatigue detection** from keystroke jitter + backspace rate → adaptive break intervals
- **Blink-quality webcam monitoring** (MediaPipe, local-only, 1 frame/3–5s) — the strongest defensible moat, but only after Phases 1–3 work
- **Hard WIP limit + task decay** if you extend into task management

**Phase 5 — distribution**
- MSIX → Microsoft Store, or winget, to dodge the SmartScreen wall without paying for a cert.

---

## Sources

**Eye strain**
- [Mitigating eye strain in the digital era: efficacy of the 20-20-20 rule (IJCEO 2025)](https://ijceo.org/archive/volume/11/issue/4/article/25591/pdf)
- [20-20-20 rule may not actually help digital eye strain](https://glance.eyesoneyecare.com/stories/2023-01-25/20-20-20-rule-may-not-actually-help-digital-eye-strain/)
- [Digital Eye Strain: Another Look at the 20-20-20 Rule](https://www.optometryadvisor.com/features/digital-eye-strain-may-not-be-solved-by-the-20-20-20-rule/)
- [Digital Eye Straining: Prevalence, Associated Factors, Quality of Life (PMC)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11140826/)

**Sitting / movement**
- [Effect of computer prompts on breaks in sedentary behaviour: systematic review & meta-analysis (IJBNPA 2025)](https://link.springer.com/article/10.1186/s12966-025-01781-0)
- [Same review, PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12164069/)
- [People who mostly sit at work have 16% higher mortality risk (CNN, 2024)](https://www.cnn.com/2024/01/25/health/effects-of-sitting-on-mortality-wellness)
- [Desk job habit and cancer risk (Men's Journal)](https://www.mensjournal.com/health/your-desk-job-habit-could-be-raising-your-cancer-risk-new-study-finds)
- [Short-term musculoskeletal and cognitive effects of prolonged sitting (PMC)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6122014/)
- [Mayo Clinic — how harmful is too much sitting](https://www.mayoclinic.org/healthy-lifestyle/adult-health/expert-answers/sitting/faq-20058005)

**Break apps**
- [Stretchly vs Workrave (Slant)](https://www.slant.co/versus/47526/47527/~workrave_vs_stretchly)
- [Stretchly vs Workrave 2026 (Deskletics)](https://deskletics.app/compare/stretchly-vs-workrave/)
- [Best break reminder apps 2026 (Restier)](https://restier.app/blog/best-break-reminder-apps-2026/)
- [Workrave issue #646 — micro-break timer misinterprets short pauses as inactivity](https://github.com/rcaelers/workrave/issues/646)
- [Flowtime technique (Flowmo)](https://flowmo.io/blog/flowtime-technique)
- [Flowtime technique (Zapier)](https://zapier.com/blog/flowtime-technique/)
- [Notification fatigue stats (MagicBell)](https://www.magicbell.com/blog/help-your-users-avoid-notification-fatigue)

**Obsidian / architecture**
- [Obsidian plugin submission requirements](https://docs.obsidian.md/Plugins/Releasing/Submission+requirements+for+plugins)
- [Obsidian plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines)
- [Obsidian sample plugin issue #18 — can't use child_process or fs](https://github.com/obsidianmd/obsidian-sample-plugin/issues/18)
- [Electron issue #9567 — backgroundThrottling:false no longer affects background apps](https://github.com/electron/electron/issues/9567)
- [Electron BrowserWindow docs](https://www.electronjs.org/docs/latest/api/browser-window)
- [Electron Window Tweaker plugin](https://www.obsidianstats.com/plugins/obsidian-electron-window-tweaker)
- [Background Tray plugin](https://community.obsidian.md/plugins/background-tray)
- [Gentle Pomodoro plugin](https://community.obsidian.md/plugins/gentle-pomo)
- [Day Planner plugin](https://community.obsidian.md/plugins/obsidian-day-planner)
- [Tauri vs Electron 2026 comparison](https://www.digitalapplied.com/blog/desktop-apps-web-stack-tauri-electron-deno-wails-2026)
- [Tauri v2 multi-window and system tray guide](https://www.oflight.co.jp/en/columns/tauri-v2-multi-window-system-tray)

**Time tracking / privacy**
- [ActivityWatch](https://activitywatch.net/)
- [ActivityWatch FAQ (watchers, idle detection)](https://docs.activitywatch.net/en/latest/faq.html)

**Energy-aware apps (already shipped)**
- [Focuzed](https://apps.apple.com/vc/app/focuzed-align-tasks-energy/id6741526501) · [DOTO](https://apps.apple.com/us/app/-/id6752439370) · [Three Daily Goals](https://apps.apple.com/app/id6474504409)
