import {
  cancel,
  isPermissionGranted,
  requestPermission,
  Schedule,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { invoke } from "@tauri-apps/api/core";
import { LiveSnapshot, Task } from "../types";

/*
  Android break reminders.

  Android pauses an app soon after it leaves the screen, so the Rust timer
  can't be trusted to fire a notification on its own. Instead, each break's
  due time is handed to the OS as a scheduled notification, which fires
  whether or not Breather is still running. It's rescheduled only when the due
  time moves by more than a minute, so a ticking clock doesn't churn alarms.
*/

const CHANNELS = {
  eyes: { id: 101, title: "Time for an eye rest", body: "Look at something far away for a moment. Open Breather to start." },
  move: { id: 102, title: "Time to move", body: "Stand up and stretch for a few minutes. Open Breather to start." },
} as const;

type Key = keyof typeof CHANNELS;

let allowed = false;
let handedOver = false;
const scheduledAt: Partial<Record<Key, number>> = {};

export async function initReminders() {
  try {
    allowed = await isPermissionGranted();
    if (!allowed) allowed = (await requestPermission()) === "granted";
  } catch {
    allowed = false;
  }
}

function clear(key: Key) {
  if (scheduledAt[key] === undefined) return;
  delete scheduledAt[key];
  cancel([CHANNELS[key].id]).catch(() => {});
}

/* ---- Task reminders ----------------------------------------------- */

// Notification ids for tasks live above the break ids (101, 102).
function taskNotifId(taskId: string): number {
  let h = 0;
  for (let i = 0; i < taskId.length; i++) h = (h * 31 + taskId.charCodeAt(i)) | 0;
  return 1000 + (Math.abs(h) % 900_000);
}

const taskScheduled = new Map<number, number>(); // notification id -> fire time

/** Hand every future task reminder to Android; cancel ones that went away. */
export async function syncTaskReminders() {
  if (!allowed) return;
  let tasks: Task[];
  try {
    tasks = await invoke<Task[]>("list_tasks");
  } catch {
    return;
  }
  const now = Date.now();
  const want = new Map<number, { at: number; task: Task }>();
  for (const t of tasks) {
    if (t.done || t.archived || t.reminded || !t.remind_at) continue;
    const at = new Date(t.remind_at).getTime();
    if (Number.isNaN(at) || at <= now) continue;
    want.set(taskNotifId(t.id), { at, task: t });
  }
  for (const [id] of taskScheduled) {
    if (!want.has(id)) {
      taskScheduled.delete(id);
      cancel([id]).catch(() => {});
    }
  }
  for (const [id, { at, task }] of want) {
    if (taskScheduled.get(id) === at) continue;
    if (taskScheduled.has(id)) cancel([id]).catch(() => {});
    taskScheduled.set(id, at);
    try {
      sendNotification({
        id,
        title: task.title,
        body: task.first_step ? `First step: ${task.first_step}` : "You asked to be reminded now.",
        schedule: Schedule.at(new Date(at), false, true),
      });
    } catch {
      taskScheduled.delete(id);
    }
  }
}

export function syncReminders(snap: LiveSnapshot) {
  if (!allowed) return;
  // The break service counts real screen time and sends these itself.
  if (snap.service) {
    clear("eyes");
    clear("move");
    // Alarms scheduled by an earlier run, before the service took over.
    if (!handedOver) {
      handedOver = true;
      cancel([CHANNELS.eyes.id, CHANNELS.move.id]).catch(() => {});
    }
    return;
  }
  const now = Date.now();
  const pairs: [Key, LiveSnapshot["eyes_channel"]][] = [
    ["eyes", snap.eyes_channel],
    ["move", snap.move_channel],
  ];
  for (const [key, ch] of pairs) {
    const prev = scheduledAt[key];

    if (ch.phase === "active") {
      // Started early: the pending reminder would now arrive mid-break or
      // after it, so drop it. If its time has already come, leave it alone.
      if (prev !== undefined && prev > now + 5_000) clear(key);
      continue;
    }
    if (ch.phase !== "counting" || ch.seconds_remaining <= 0) {
      // "due": never cancel here. The engine reaches due at the same moment
      // the alarm fires, and cancelling then swallowed the notification.
      continue;
    }

    const due = now + ch.seconds_remaining * 1000;
    if (prev !== undefined && Math.abs(prev - due) < 60_000) continue;
    if (prev !== undefined) cancel([CHANNELS[key].id]).catch(() => {});
    scheduledAt[key] = due;
    const c = CHANNELS[key];
    try {
      sendNotification({
        id: c.id,
        title: c.title,
        body: c.body,
        schedule: Schedule.at(new Date(due), false, true),
      });
    } catch {
      delete scheduledAt[key];
    }
  }
}
