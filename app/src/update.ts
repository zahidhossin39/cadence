import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/*
  In-app updates (Rust side: src-tauri/src/update.rs).

  A tiny store shared by the update banner and Settings. The check runs
  quietly on launch and every few hours; installing is always the user's tap.
*/

export type UpdateStatus =
  | "idle"
  | "checking"
  | "none" // checked: already the newest
  | "available"
  | "downloading"
  | "needs-permission" // Android: allow installs from Breather, then tap again
  | "installing" // Android: system installer is open
  | "error";

export type UpdateState = {
  status: UpdateStatus;
  version: string | null;
  /** 0..1 while downloading, -1 when the size isn't known yet. */
  progress: number;
  error: string | null;
  /** The banner was closed for this run of the app. */
  dismissed: boolean;
};

let state: UpdateState = { status: "idle", version: null, progress: -1, error: null, dismissed: false };
const subs = new Set<() => void>();

function set(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  subs.forEach((fn) => fn());
}

export function useUpdate(): UpdateState {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    () => state
  );
}

listen<{ got: number; total: number | null }>("update-progress", ({ payload }) => {
  if (state.status !== "downloading") return;
  set({ progress: payload.total ? Math.min(payload.got / payload.total, 1) : -1 });
}).catch(() => {});

type Info = { version: string; notes: string | null } | null;

/** Quiet background check: only ever surfaces a found update. */
export async function checkSilently() {
  if (state.status === "downloading" || state.status === "installing") return;
  try {
    const info = await invoke<Info>("check_update");
    if (info && info.version !== state.version) set({ status: "available", version: info.version, dismissed: false });
  } catch {
    /* offline or GitHub unreachable: try again next time */
  }
}

/** The Settings button: reports every outcome. */
export async function checkNow(): Promise<UpdateStatus> {
  set({ status: "checking", error: null });
  try {
    const info = await invoke<Info>("check_update");
    set(info ? { status: "available", version: info.version, dismissed: false } : { status: "none" });
  } catch (e) {
    set({ status: "error", error: String(e) });
  }
  return state.status;
}

export async function installUpdate() {
  set({ status: "downloading", progress: -1, error: null });
  try {
    // On desktop a successful install restarts the app, so this only
    // returns for "none", "cancelled", or Android's next steps.
    const result = await invoke<string>("install_update");
    if (result === "cancelled") return;
    if (result === "none") set({ status: "none" });
    else if (result === "needs-permission") set({ status: "needs-permission" });
    else if (result === "installing") set({ status: "installing" });
  } catch (e) {
    set({ status: "error", error: String(e) });
  }
}

export function cancelUpdate() {
  invoke("cancel_update").catch(() => {});
  set({ status: "available", progress: -1 });
}

export function dismissUpdate() {
  set({ dismissed: true });
}

const SIX_HOURS = 6 * 60 * 60 * 1000;

/** Check shortly after launch, then every six hours (Breather runs all day). */
export function startUpdateChecks(): () => void {
  const first = window.setTimeout(checkSilently, 8000);
  const every = window.setInterval(checkSilently, SIX_HOURS);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(every);
  };
}
