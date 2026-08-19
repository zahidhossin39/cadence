use std::fs;
use std::path::Path;

use crate::store::DayState;

pub fn write_day_summary(vault_path: Option<&str>, day_state: &DayState, fatigue_avg: f32) {
    let path_str = match vault_path {
        Some(p) if !p.trim().is_empty() => p,
        _ => return,
    };

    let vault_dir = Path::new(path_str).join("Health");
    if fs::create_dir_all(&vault_dir).is_err() {
        return;
    }

    let file_path = vault_dir.join(format!("{}.md", day_state.date));
    let focus_minutes = day_state.focus_secs / 60;
    let longest_sit_minutes = day_state.longest_sit_secs / 60;

    let content = format!(
        "---
date: {}
eye_breaks_taken: {}
eye_breaks_skipped: {}
move_breaks_taken: {}
move_breaks_skipped: {}
focus_minutes: {}
longest_sit_minutes: {}
battery: {:.1}
fatigue_avg: {:.1}
---

# Daily Health & Focus Summary - {}

- **Eye Breaks**: {} taken, {} skipped
- **Move Breaks**: {} taken, {} skipped
- **Total Focus Time**: {} minutes
- **Longest Sit**: {} minutes
- **Energy Level**: {:.1}%
- **Average Fatigue**: {:.1}%
",
        day_state.date,
        day_state.eye_breaks_taken,
        day_state.eye_breaks_skipped,
        day_state.move_breaks_taken,
        day_state.move_breaks_skipped,
        focus_minutes,
        longest_sit_minutes,
        day_state.battery,
        fatigue_avg,
        day_state.date,
        day_state.eye_breaks_taken,
        day_state.eye_breaks_skipped,
        day_state.move_breaks_taken,
        day_state.move_breaks_skipped,
        focus_minutes,
        longest_sit_minutes,
        day_state.battery,
        fatigue_avg
    );

    let _ = fs::write(file_path, content);
}
