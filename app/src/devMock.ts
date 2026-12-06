/* Dev-only fake backend, so the UI can be laid out in a plain browser
   (open http://localhost:1440/?mock). Never bundled into a release: main.tsx
   only imports it behind import.meta.env.DEV. */
import { mockIPC } from "@tauri-apps/api/mocks";
import type { DayState, LiveSnapshot, Settings, Task } from "./types";
import { localDate } from "./taskTime";

const now = Date.now();
const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
const DAY = 86_400_000;

function day(offset: number, taken: number): DayState {
  const d = new Date(now - offset * DAY);
  return {
    date: localDate(d),
    eye_breaks_taken: taken,
    eye_breaks_skipped: 1,
    move_breaks_taken: Math.floor(taken / 2),
    move_breaks_skipped: 0,
    skips_used: 1,
    focus_secs: taken * 900,
    active_secs: taken * 3000,
    longest_sit_secs: 2400,
    battery: 70,
    water: offset === 0 ? 3 : 5,
  };
}

const history = [day(0, 3), day(1, 6), day(2, 4), day(4, 2), day(5, 7)];

const settings: Settings = {
  eye_interval_secs: 1200,
  eye_break_secs: 20,
  move_interval_secs: 1800,
  move_break_secs: 120,
  idle_reset_secs: 300,
  seam_max_defer_secs: 60,
  seam_typing_pause_secs: 3,
  skip_budget_per_day: 3,
  hard_lock: false,
  adaptive_fatigue: true,
  escalation_glow_secs: 30,
  escalation_banner_secs: 30,
  escalation_dim_secs: 30,
  autostart: true,
  check_updates: true,
  last_pick_date: localDate(),
  vault_path: null,
  wip_limit: 3,
  task_decay_days: 7,
  last_view: "panel",
  sound_enabled: true,
  dnd_when_fullscreen: true,
  hotkeys_enabled: true,
  theme_accent: "instrument",
  onboarded: true,
  daily_break_goal: 8,
  break_style: "gentle",
  water_goal: 8,
  water_reminders: true,
};

function task(id: string, title: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title,
    created: iso(DAY),
    touched: iso(3_600_000),
    active: true,
    done: false,
    done_at: null,
    archived: false,
    tag: null,
    remind_at: null,
    remind_on_break: false,
    reminded: false,
    first_step: null,
    steps_done: 0,
    fade_asked: false,
    last_nudged: null,
    ...extra,
  };
}

let tasks: Task[] = [
  task("1", "Buy shoes", { tag: "errand", remind_at: new Date(now + 5 * 3_600_000).toISOString() }),
  task("2", "Finish the physics assignment", { tag: "study", first_step: "Open chapter 4 notes", steps_done: 1 }),
  task("3", "Reply to the landlord", { remind_on_break: true }),
  task("4", "Book a dentist appointment", { active: false, tag: "health" }),
  task("5", "Clean the desk", { active: false }),
  // Untouched for 6 of 7 days: shows in "About to fade".
  task("6", "Return the library book", { active: false, touched: iso(6 * DAY) }),
  // Just as old, but a reminder is still ahead: must NOT show there.
  task("7", "Renew passport", {
    active: false,
    touched: iso(6 * DAY),
    remind_at: new Date(now + 2 * DAY).toISOString(),
  }),
];

const snapshot = (): LiveSnapshot => ({
  eyes_channel: { phase: "counting", seconds_remaining: 734 },
  move_channel: { phase: "counting", seconds_remaining: 1561 },
  idle_secs: 2,
  active_process: null,
  fatigue: { score: 0.2, jitter: 0, backspace_ratio: 0, confident: false },
  battery: 72,
  day_state: history[0],
  focus_session: null,
});

export function installDevMock() {
  mockIPC((cmd, args) => {
    const a = (args ?? {}) as Record<string, unknown>;
    switch (cmd) {
      case "get_snapshot":
        return snapshot();
      case "get_settings":
        return settings;
      case "set_settings":
        return Object.assign(settings, a.settings);
      case "get_day_history":
        return history;
      case "get_focus_sessions":
        return [];
      case "list_tasks":
        return tasks;
      case "add_task": {
        const w = (a.when as string | null) ?? null;
        const t = task(String(Date.now()), String(a.title), {
          active: false,
          tag: (a.tag as string) ?? null,
          remind_at: w?.startsWith("at:") ? w.slice(3) : null,
        });
        tasks = [...tasks, t];
        return t;
      }
      case "complete_task":
        tasks = tasks.map((t) => (t.id === a.id ? { ...t, done: true, active: false } : t));
        return tasks.find((t) => t.id === a.id);
      case "toggle_task_active":
        tasks = tasks.map((t) => (t.id === a.id ? { ...t, active: !t.active, touched: iso(0) } : t));
        return tasks.find((t) => t.id === a.id);
      case "set_task_when": {
        const w = String(a.when);
        const brk = w === "next_break";
        const at = w === "none" || brk ? null : w.startsWith("at:") ? w.slice(3) : new Date(now + DAY).toISOString();
        tasks = tasks.map((t) =>
          t.id === a.id ? { ...t, remind_at: at, remind_on_break: brk, reminded: false, touched: iso(0) } : t
        );
        return tasks.find((t) => t.id === a.id);
      }
      case "set_task_tag":
        tasks = tasks.map((t) => (t.id === a.id ? { ...t, tag: (a.tag as string) || null } : t));
        return tasks.find((t) => t.id === a.id);
      case "rename_task":
        tasks = tasks.map((t) => (t.id === a.id ? { ...t, title: String(a.title).trim() } : t));
        return tasks.find((t) => t.id === a.id);
      case "move_task": {
        const me = tasks.find((t) => t.id === a.id)!;
        const open = (t: (typeof tasks)[number]) => !t.done && !t.archived;
        if (a.active && !me.active && tasks.filter((t) => t.active && open(t)).length >= settings.wip_limit)
          throw `Now holds ${settings.wip_limit} at a time. Move one to Later first.`;
        const rest = tasks.filter((t) => t.id !== a.id);
        const moved = { ...me, active: Boolean(a.active) };
        let at = a.before ? rest.findIndex((t) => t.id === a.before) : -1;
        if (at < 0) {
          const last = rest.map((t) => open(t) && t.active === moved.active).lastIndexOf(true);
          at = last < 0 ? rest.length : last + 1;
        }
        rest.splice(at, 0, moved);
        tasks = rest;
        return moved;
      }
      case "archive_task":
        tasks = tasks.map((t) => (t.id === a.id ? { ...t, archived: true, active: false } : t));
        return tasks.find((t) => t.id === a.id);
      case "add_water":
        history[0] = { ...history[0], water: Math.max(0, (history[0].water ?? 0) + Number(a.delta)) };
        return history[0].water;
      case "phone_permissions":
        return { overlay: false, usage: false };
      case "check_update":
        return null;
      default:
        return null;
    }
  });
}
