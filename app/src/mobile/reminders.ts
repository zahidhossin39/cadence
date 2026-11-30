import {
  cancel,
  isPermissionGranted,
  requestPermission,
  Schedule,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { LiveSnapshot } from "../types";

/*
  Android break reminders.

  Android pauses an app soon after it leaves the screen, so the Rust timer
  can't be trusted to fire a notification on its own. Instead, each break's
  due time is handed to the OS as a scheduled notification, which fires
  whether or not Cadence is still running. It's rescheduled only when the due
  time moves by more than a minute, so a ticking clock doesn't churn alarms.
*/

const CHANNELS = {
  eyes: { id: 101, title: "Time for an eye rest", body: "Look at something far away for a moment. Open Cadence to start." },
  move: { id: 102, title: "Time to move", body: "Stand up and stretch for a few minutes. Open Cadence to start." },
} as const;

type Key = keyof typeof CHANNELS;

let allowed = false;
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

export function syncReminders(snap: LiveSnapshot) {
  if (!allowed) return;
  const now = Date.now();
  const pairs: [Key, LiveSnapshot["eyes_channel"]][] = [
    ["eyes", snap.eyes_channel],
    ["move", snap.move_channel],
  ];
  for (const [key, ch] of pairs) {
    if (ch.phase !== "counting" || ch.seconds_remaining <= 0) {
      // Due or running: the app is open and showing it, nothing to schedule.
      clear(key);
      continue;
    }
    const due = now + ch.seconds_remaining * 1000;
    const prev = scheduledAt[key];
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
