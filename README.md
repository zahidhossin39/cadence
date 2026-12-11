# Cadence

**Break reminders that follow your rhythm** — built with Tauri 2, Rust, React, and TypeScript.

Unlike rigid timer apps that interrupt you mid-thought, Cadence waits for natural seams in your work, tracks focus sessions using Flowtime pacing, and verifies that you actually stepped away for your breaks.

## Core Ideas

- **Seam-Aware Breaks:** Defers eye-rest and movement reminders until a natural typing pause or window switch (with a hard cap so breaks aren't skipped forever).
- **Verified Breaks:** Tracks real system idle silence and return so breaks are genuinely taken, not just dismissed.
- **Flowtime Focus Sessions:** Runs as long as focus holds and scales your break to your session length.
- **WIP-Limited Task List:** Keeps daily tasks intentional instead of turning into a guilt backlog.
- **Local-First & Multi-Monitor:** Runs quietly in the tray and shows break overlays cleanly across multiple displays.

## Tech Stack

- **Desktop & Mobile Shell:** Tauri v2 + Rust (`app/src-tauri/`)
- **Frontend:** React + TypeScript (`app/src/`)

## Downloads & Development

- Check the [Releases](https://github.com/zahidhossin39/cadence/releases) page for prebuilt binaries.
- The Tauri application source lives inside [`app/`](app/).

## License

[MIT](LICENSE) — Copyright (c) 2026 Zaid Hossain ([zaidhossain.com](https://zaidhossain.com))