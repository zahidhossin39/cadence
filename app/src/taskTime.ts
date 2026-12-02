import { Task } from "./types";

/* "When" choices for a task. Keys match tasks::resolve_when in Rust. */
export const WHEN_CHOICES: { key: string; label: string }[] = [
  { key: "next_break", label: "Next break" },
  { key: "lunch", label: "After lunch" },
  { key: "evening", label: "6 pm" },
  { key: "tonight", label: "Tonight" },
  { key: "tomorrow", label: "Tomorrow" },
];

export const DEFAULT_TAGS = ["study", "work", "home"];

/** Tags in use, most used first, padded with the defaults. */
export function allTags(tasks: Task[]): string[] {
  const counts = new Map<string, number>();
  for (const t of tasks) if (t.tag) counts.set(t.tag, (counts.get(t.tag) ?? 0) + 1);
  const used = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return [...used, ...DEFAULT_TAGS.filter((d) => !counts.has(d))].slice(0, 8);
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "6:00 pm", "Tomorrow 9:00 am", "Mon 9:00 am", "Next break", or null. */
export function reminderLabel(t: Task): string | null {
  if (t.remind_on_break) return "Next break";
  if (!t.remind_at || t.reminded) return null;
  const at = new Date(t.remind_at);
  if (Number.isNaN(at.getTime())) return null;
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase();
  const now = new Date();
  if (sameDay(at, now)) return time;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (sameDay(at, tomorrow)) return `Tomorrow ${time}`;
  return `${at.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

/** Same rule as tasks::is_fading: the last 2 days before it fades (1 for short decays). */
export function isFading(t: Task, decayDays: number): boolean {
  if (t.done || t.archived || decayDays <= 0) return false;
  // A reminder still ahead means it's scheduled, not abandoned (same as decay).
  if (t.remind_at && !t.reminded) return false;
  const touched = new Date(t.touched).getTime();
  if (Number.isNaN(touched)) return false;
  const ratio = (Date.now() - touched) / (decayDays * 86_400_000);
  const warn = decayDays > 3 ? 2 : 1;
  return ratio >= 1 - warn / decayDays && ratio < 1;
}

export function localDate(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}
