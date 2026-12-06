use chrono::{DateTime, Datelike, Duration, Local, NaiveTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::store::Settings;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Task {
    pub id: String,
    pub title: String,
    pub created: String,
    pub touched: String,
    pub active: bool,
    pub done: bool,
    pub done_at: Option<String>,
    pub archived: bool,
    // Everything below arrived in 0.1.1; `default` keeps older tasks.json loading.
    /// One short label ("study", "work", "home"…), shown as a chip.
    #[serde(default)]
    pub tag: Option<String>,
    /// When to remind about it (RFC 3339, UTC).
    #[serde(default)]
    pub remind_at: Option<String>,
    /// Bring it up at the next break instead of at a clock time.
    #[serde(default)]
    pub remind_on_break: bool,
    /// The reminder for the current `remind_at` has been shown.
    #[serde(default)]
    pub reminded: bool,
    /// The next tiny step. Shown instead of the title where space is short.
    #[serde(default)]
    pub first_step: Option<String>,
    #[serde(default)]
    pub steps_done: u32,
    /// The "about to fade" check-in has been sent for the current `touched`.
    #[serde(default)]
    pub fade_asked: bool,
    /// Last time the break screen asked about this task.
    #[serde(default)]
    pub last_nudged: Option<String>,
}

impl Task {
    pub fn new(title: String) -> Self {
        let now = Utc::now().to_rfc3339();
        Self {
            id: Uuid::new_v4().to_string(),
            title,
            created: now.clone(),
            touched: now,
            active: false,
            done: false,
            done_at: None,
            archived: false,
            tag: None,
            remind_at: None,
            remind_on_break: false,
            reminded: false,
            first_step: None,
            steps_done: 0,
            fade_asked: false,
            last_nudged: None,
        }
    }

    pub fn is_open(&self) -> bool {
        !self.done && !self.archived
    }

    /// Any change the user makes counts as touching it: the decay clock and
    /// the fade check-in both restart.
    pub fn touch(&mut self) {
        self.touched = Utc::now().to_rfc3339();
        self.fade_asked = false;
    }
}

/// Today's (or the next) occurrence of a local wall-clock time.
fn next_local(h: u32, m: u32, days_ahead: i64) -> DateTime<Utc> {
    let now = Local::now();
    let day = now.date_naive() + Duration::days(days_ahead);
    let at = day.and_time(NaiveTime::from_hms_opt(h, m, 0).unwrap());
    let mut local = Local.from_local_datetime(&at).earliest().unwrap_or(now);
    if days_ahead == 0 && local <= now {
        local += Duration::days(1);
    }
    local.with_timezone(&Utc)
}

/// Turns a "when" choice from the UI into a reminder.
/// Returns (clock time, at next break). "none" clears both.
/// "at:<RFC 3339>" is an exact time picked in the time picker.
pub fn resolve_when(key: &str) -> Result<(Option<DateTime<Utc>>, bool), String> {
    if let Some(raw) = key.strip_prefix("at:") {
        let at = DateTime::parse_from_rfc3339(raw)
            .map_err(|_| "That time didn't make sense. Try picking it again.".to_string())?
            .with_timezone(&Utc);
        // A few seconds of grace: the picker's "in 1 minute" shouldn't fail
        // just because the click took a moment to arrive.
        if at <= Utc::now() - Duration::seconds(30) {
            return Err("That time has already passed. Pick a later one.".to_string());
        }
        if at > Utc::now() + Duration::days(366) {
            return Err("Reminders can be set up to a year ahead.".to_string());
        }
        return Ok((Some(at), false));
    }
    Ok(match key {
        "none" => (None, false),
        "next_break" => (None, true),
        "soon" => (Some(Utc::now() + Duration::minutes(2)), false),
        "lunch" => (Some(next_local(13, 30, 0)), false),
        "evening" => (Some(next_local(18, 0, 0)), false),
        "tonight" => (Some(next_local(20, 0, 0)), false),
        "tomorrow" => (Some(next_local(9, 0, 1)), false),
        "next_week" => {
            let today = Local::now().weekday().num_days_from_monday() as i64;
            let ahead = 7 - today; // next Monday, never today
            (Some(next_local(9, 0, ahead)), false)
        }
        other => return Err(format!("Unknown time: {other}")),
    })
}

pub fn set_when(task: &mut Task, key: &str) -> Result<(), String> {
    let (at, on_break) = resolve_when(key)?;
    task.remind_at = at.map(|t| t.to_rfc3339());
    task.remind_on_break = on_break;
    task.reminded = false;
    task.touch();
    Ok(())
}

pub fn decay_ratio(task: &Task, decay_days: u32) -> f32 {
    if decay_days == 0 {
        return 1.0;
    }
    if let Ok(touched_dt) = DateTime::parse_from_rfc3339(&task.touched) {
        let elapsed_secs = (Utc::now() - touched_dt.with_timezone(&Utc)).num_seconds().max(0) as f32;
        let total_secs = (decay_days as u64 * 86400) as f32;
        (elapsed_secs / total_secs).clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Within the last two days before it fades (or the last day for short decays).
pub fn is_fading(task: &Task, decay_days: u32) -> bool {
    if !task.is_open() || decay_days == 0 {
        return false;
    }
    // Same rule as decay: a task with a reminder still ahead is scheduled,
    // not abandoned, so it never fades and isn't asked about.
    if task.remind_at.is_some() && !task.reminded {
        return false;
    }
    let warn_days = if decay_days > 3 { 2.0 } else { 1.0 };
    let threshold = 1.0 - warn_days / decay_days as f32;
    let r = decay_ratio(task, decay_days);
    r >= threshold && r < 1.0
}

pub fn check_and_apply_decay(tasks: &mut [Task], decay_days: u32) {
    for task in tasks.iter_mut() {
        // Decay is for things quietly abandoned. A finished task has already
        // earned its place in the history and must not be swept in with them.
        if task.done || task.archived {
            continue;
        }
        // A task with a reminder still ahead isn't abandoned, it's scheduled.
        if task.remind_at.is_some() && !task.reminded {
            continue;
        }
        if decay_ratio(task, decay_days) >= 1.0 {
            task.archived = true;
            task.active = false;
        }
    }
}

pub fn activate_task(tasks: &mut [Task], id: &str, settings: &Settings) -> Result<Task, String> {
    let target_idx = tasks
        .iter()
        .position(|t| t.id == id)
        .ok_or_else(|| "Task not found".to_string())?;

    if !tasks[target_idx].active {
        let active_count = tasks.iter().filter(|t| t.active && t.is_open()).count() as u32;
        if active_count >= settings.wip_limit {
            return Err("WIP limit reached — finish or park something first".to_string());
        }
    }

    let task = &mut tasks[target_idx];
    task.active = !task.active;
    // Touching a faded task brings it back: the decay clock runs from `touched`,
    // so clearing the flag here is what makes reviving one actually stick.
    task.archived = false;
    task.touch();
    Ok(task.clone())
}

/// Drag and drop: puts a task in Now (`active`) or Later, just before `before`
/// (or at the end of that list). The lists show tasks in saved order, so the
/// order is simply the position in `tasks`. Now still holds at most the cap.
pub fn move_task(
    tasks: &mut Vec<Task>,
    id: &str,
    active: bool,
    before: Option<&str>,
    settings: &Settings,
) -> Result<Task, String> {
    let from = tasks.iter().position(|t| t.id == id).ok_or_else(|| "Task not found".to_string())?;
    if active && !tasks[from].active {
        let in_now = tasks.iter().filter(|t| t.active && t.is_open()).count() as u32;
        if in_now >= settings.wip_limit {
            return Err(format!("Now holds {} at a time. Move one to Later first.", settings.wip_limit));
        }
    }
    if before == Some(id) && tasks[from].active == active {
        return Ok(tasks[from].clone()); // dropped onto itself: stays put
    }
    let mut task = tasks.remove(from);
    if task.active != active {
        task.active = active;
        task.archived = false;
        task.touch();
    }
    let at = before
        .and_then(|b| tasks.iter().position(|t| t.id == b))
        // No anchor: right after the last task of the same list.
        .or_else(|| tasks.iter().rposition(|t| t.is_open() && t.active == active).map(|i| i + 1))
        .unwrap_or(tasks.len());
    tasks.insert(at, task.clone());
    Ok(task)
}

/// The task the break screen asks about. Tasks waiting for "next break" come
/// first; otherwise the active task asked about least recently, preferring
/// ones with no reminder yet. The same answer holds for a few minutes, so
/// several overlay windows (one per monitor) agree.
pub fn pick_nudge(tasks: &mut [Task]) -> Option<Task> {
    let now = Utc::now();
    let recent = |t: &Task| {
        t.last_nudged
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|d| now - d.with_timezone(&Utc) < Duration::minutes(3))
            .unwrap_or(false)
    };
    if let Some(t) = tasks.iter().find(|t| t.is_open() && recent(t)) {
        return Some(t.clone());
    }
    let last = |t: &Task| t.last_nudged.clone().unwrap_or_default();
    let idx = tasks
        .iter()
        .enumerate()
        .filter(|(_, t)| t.is_open() && t.remind_on_break)
        .map(|(i, _)| i)
        .next()
        .or_else(|| {
            tasks
                .iter()
                .enumerate()
                .filter(|(_, t)| t.is_open() && t.active)
                .min_by_key(|(_, t)| (t.remind_at.is_some() && !t.reminded, last(t)))
                .map(|(i, _)| i)
        })
        .or_else(|| {
            tasks
                .iter()
                .enumerate()
                .filter(|(_, t)| t.is_open())
                .min_by_key(|(_, t)| last(t))
                .map(|(i, _)| i)
        })?;
    let t = &mut tasks[idx];
    t.last_nudged = Some(now.to_rfc3339());
    if t.remind_on_break {
        // It has now been brought up at a break, which is what was asked for.
        t.remind_on_break = false;
        t.reminded = true;
    }
    Some(t.clone())
}

/// Consecutive days with at least one break, ending today (or yesterday if
/// today has none yet). Same rule as the Today screen.
pub fn streak(days: &std::collections::HashMap<String, crate::store::DayState>, today: &crate::store::DayState) -> u32 {
    let taken = |d: &crate::store::DayState| d.eye_breaks_taken + d.move_breaks_taken;
    let mut day = Local::now().date_naive();
    let today_count = taken(today);
    if today_count == 0 {
        day -= Duration::days(1);
    }
    let mut count = 0;
    for _ in 0..365 {
        let key = day.format("%Y-%m-%d").to_string();
        let n = if key == today.date { today_count } else { days.get(&key).map(taken).unwrap_or(0) };
        if n == 0 {
            break;
        }
        count += 1;
        day -= Duration::days(1);
    }
    count
}

#[cfg(test)]
mod tests {
    use super::*;

    fn aged(days: i64) -> Task {
        let mut t = Task::new("x".into());
        t.touched = (Utc::now() - Duration::days(days)).to_rfc3339();
        t
    }

    #[test]
    fn old_tasks_json_still_loads() {
        let json = r#"[{"id":"a","title":"Old","created":"2026-11-01T00:00:00Z","touched":"2026-11-01T00:00:00Z","active":true,"done":false,"done_at":null,"archived":false}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert_eq!(tasks[0].tag, None);
        assert!(!tasks[0].remind_on_break);
        assert_eq!(tasks[0].steps_done, 0);
    }

    #[test]
    fn when_choices_land_in_the_future() {
        for key in ["soon", "lunch", "evening", "tonight", "tomorrow", "next_week"] {
            let (at, on_break) = resolve_when(key).unwrap();
            assert!(at.unwrap() > Utc::now(), "{key} should be in the future");
            assert!(!on_break);
        }
        assert_eq!(resolve_when("next_break").unwrap(), (None, true));
        assert_eq!(resolve_when("none").unwrap(), (None, false));
        assert!(resolve_when("someday").is_err());
    }

    #[test]
    fn picked_times_must_be_ahead() {
        let later = Utc::now() + Duration::days(3);
        let (at, on_break) = resolve_when(&format!("at:{}", later.to_rfc3339())).unwrap();
        assert_eq!(at.unwrap().timestamp(), later.timestamp());
        assert!(!on_break);
        let past = Utc::now() - Duration::hours(1);
        assert!(resolve_when(&format!("at:{}", past.to_rfc3339())).is_err());
        let far = Utc::now() + Duration::days(400);
        assert!(resolve_when(&format!("at:{}", far.to_rfc3339())).is_err());
        assert!(resolve_when("at:soon").is_err());
        // The exact shape JavaScript's toISOString() sends.
        assert!(resolve_when("at:2099-01-01T09:15:00.000Z").is_err()); // too far
        let js = (Utc::now() + Duration::days(2)).format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string();
        assert!(resolve_when(&format!("at:{js}")).unwrap().0.is_some());
    }

    #[test]
    fn dragging_reorders_and_moves_between_lists() {
        let s = Settings::default(); // Now holds 3
        let mut v: Vec<Task> = ["a", "b", "c", "d"].iter().map(|n| Task::new(n.to_string())).collect();
        let id = |v: &Vec<Task>, n: &str| v.iter().find(|t| t.title == n).unwrap().id.clone();
        let titles = |v: &Vec<Task>, active: bool| -> String {
            v.iter().filter(|t| t.active == active).map(|t| t.title.as_str()).collect()
        };
        // Reorder inside Later: d before b.
        let (d, b) = (id(&v, "d"), id(&v, "b"));
        move_task(&mut v, &d, false, Some(&b), &s).unwrap();
        assert_eq!(titles(&v, false), "adbc");
        // Into Now, no anchor: goes to the end of Now.
        for n in ["c", "a", "b"] {
            let i = id(&v, n);
            move_task(&mut v, &i, true, None, &s).unwrap();
        }
        assert_eq!(titles(&v, true), "cab");
        assert_eq!(titles(&v, false), "d");
        // Now is full: refused, nothing moves.
        let d = id(&v, "d");
        assert!(move_task(&mut v, &d, true, None, &s).is_err());
        assert_eq!(titles(&v, true), "cab");
        // Back to Later, in front of d.
        let (a, d) = (id(&v, "a"), id(&v, "d"));
        move_task(&mut v, &a, false, Some(&d), &s).unwrap();
        assert_eq!(titles(&v, true), "cb");
        assert_eq!(titles(&v, false), "ad");
        // Dropping onto itself changes nothing.
        let c = id(&v, "c");
        move_task(&mut v, &c, true, Some(&c), &s).unwrap();
        assert_eq!(titles(&v, true), "cb");
    }

    #[test]
    fn next_week_is_a_monday_morning() {
        let (at, _) = resolve_when("next_week").unwrap();
        let local = at.unwrap().with_timezone(&Local);
        assert_eq!(local.weekday(), chrono::Weekday::Mon);
        assert_eq!(local.format("%H:%M").to_string(), "09:00");
        assert!(at.unwrap() - Utc::now() <= Duration::days(7));
    }

    #[test]
    fn fading_window_is_the_last_two_days() {
        assert!(!is_fading(&aged(5), 14));
        assert!(is_fading(&aged(13), 14));
        assert!(!is_fading(&aged(15), 14)); // already faded
        let mut done = aged(13);
        done.done = true;
        assert!(!is_fading(&done, 14));
        let mut scheduled = aged(13);
        scheduled.remind_at = Some((Utc::now() + Duration::days(1)).to_rfc3339());
        assert!(!is_fading(&scheduled, 14));
    }

    #[test]
    fn scheduled_tasks_do_not_decay() {
        let mut t = aged(30);
        t.remind_at = Some((Utc::now() + Duration::days(1)).to_rfc3339());
        let mut list = vec![t, aged(30)];
        check_and_apply_decay(&mut list, 14);
        assert!(!list[0].archived);
        assert!(list[1].archived);
    }

    #[test]
    fn nudge_prefers_next_break_tasks_and_clears_the_flag() {
        let mut a = Task::new("active".into());
        a.active = true;
        let mut b = Task::new("at break".into());
        b.remind_on_break = true;
        let mut list = vec![a, b];
        let picked = pick_nudge(&mut list).unwrap();
        assert_eq!(picked.title, "at break");
        assert!(!list[1].remind_on_break);
        // Asked again within a few minutes: same answer.
        assert_eq!(pick_nudge(&mut list).unwrap().title, "at break");
    }

    #[test]
    fn touching_resets_the_fade_check_in() {
        let mut t = aged(13);
        t.fade_asked = true;
        t.touch();
        assert!(!t.fade_asked);
        assert!(!is_fading(&t, 14));
    }
}
