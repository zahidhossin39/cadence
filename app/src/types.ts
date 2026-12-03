export type Fatigue = {
  score: number;
  jitter: number;
  backspace_ratio: number;
  confident: boolean;
};

export type DayState = {
  date: string;
  eye_breaks_taken: number;
  eye_breaks_skipped: number;
  move_breaks_taken: number;
  move_breaks_skipped: number;
  skips_used: number;
  focus_secs: number;
  active_secs: number;
  longest_sit_secs: number;
  battery: number;
  water?: number;
  water_last?: string | null;
};

export type ChannelSnapshot = {
  phase:
    | "counting"
    | "due"
    | "waiting_for_seam"
    | "glow"
    | "banner"
    | "dim"
    | "active"
    | "verifying"
    | string;
  seconds_remaining: number;
};

export type FocusSession = {
  id: string;
  start: string;
  end: string | null;
  duration_secs: number;
  dominant_process: string | null;
  task_title: string | null;
};

export type LiveSnapshot = {
  eyes_channel: ChannelSnapshot;
  move_channel: ChannelSnapshot;
  idle_secs: number;
  active_process: string | null;
  fatigue: Fatigue;
  battery: number;
  day_state: DayState;
  focus_session: FocusSession | null;
  /** Phone: the break service is timing breaks and sending reminders. */
  service?: boolean;
};

export type Task = {
  id: string;
  title: string;
  created: string;
  touched: string;
  active: boolean;
  done: boolean;
  done_at: string | null;
  archived: boolean;
  tag: string | null;
  remind_at: string | null;
  remind_on_break: boolean;
  reminded: boolean;
  first_step: string | null;
  steps_done: number;
  fade_asked: boolean;
  last_nudged: string | null;
};

export type Settings = {
  eye_interval_secs: number;
  eye_break_secs: number;
  move_interval_secs: number;
  move_break_secs: number;
  idle_reset_secs: number;
  seam_max_defer_secs: number;
  seam_typing_pause_secs: number;
  skip_budget_per_day: number;
  hard_lock: boolean;
  adaptive_fatigue: boolean;
  escalation_glow_secs: number;
  escalation_banner_secs: number;
  escalation_dim_secs: number;
  autostart: boolean;
  check_updates: boolean;
  last_pick_date: string;
  vault_path: string | null;
  wip_limit: number;
  task_decay_days: number;
  last_view: string;
  sound_enabled: boolean;
  dnd_when_fullscreen: boolean;
  hotkeys_enabled: boolean;
  theme_accent: string;
  onboarded: boolean;
  daily_break_goal: number;
  /** Phone: "gentle" (notification) or "firm" (edge glow, then a rest screen). */
  break_style: string;
  water_goal: number;
  water_reminders: boolean;
};
