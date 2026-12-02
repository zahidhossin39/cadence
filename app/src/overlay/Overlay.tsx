import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Settings, Task } from "../types";
import { chime } from "../sound";
import { Ring } from "../components/Ring";
import { Icon } from "../components/Icon";
import "./Overlay.css";
import { IS_MOBILE } from "../platform";

export type Stage = "idle" | "glow" | "banner" | "dim" | "active";
export type Channel = "eyes" | "move";

type StagePayload = {
  channel: Channel;
  stage: Stage;
  break_secs: number;
  skips_left: number;
  hard_lock: boolean;
};

/*
  Specific instructions, not "take a break". A named micro-action gets acted
  on; a generic prompt gets dismissed. They rotate so the surface never reads
  like the same notification twice.
*/
const EYE_ACTIONS = [
  "Look at the furthest thing you can see. Let your eyes go soft.",
  "Blink slowly, ten times. Let each one close all the way.",
  "Find a window. Rest on something past the glass.",
  "Focus far, then near, then far again. Three times, unhurried.",
];

const MOVE_ACTIONS = [
  "Stand up. Walk to the far side of the room and back.",
  "Stand and roll your shoulders backward. Five slow circles.",
  "Three chin tucks — draw your head straight back, hold two seconds.",
  "Stand, reach overhead, and lean gently to each side.",
  "Walk somewhere and get a glass of water.",
];

const isPreview =
  import.meta.env.DEV && new URLSearchParams(window.location.search).has("preview");

function pick(list: string[], seed: number) {
  return list[Math.abs(seed) % list.length];
}

function clock(total: number) {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const NUDGE_WHEN: { key: string; label: string; said: string }[] = [
  { key: "soon", label: "Right after", said: "right after this break" },
  { key: "tonight", label: "Tonight", said: "tonight at 8" },
  { key: "tomorrow", label: "Tomorrow", said: "tomorrow at 9" },
];

/*
  Break-time nudge: the break already has the user's attention, so it asks
  one question about one task. A task with a first step shows the step
  instead, since that's the thing to actually do next.
*/
function Nudge() {
  const [task, setTask] = useState<Task | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);

  useEffect(() => {
    if (isPreview) {
      setTask({ id: "preview", title: "Pay internet bill", first_step: null } as Task);
      return;
    }
    invoke<Task | null>("get_nudge_task").then(setTask).catch(() => {});
  }, []);

  if (!task) return null;

  const choose = (key: string, said: string) => {
    setAnswer(`Got it. I'll remind you ${said}.`);
    if (!isPreview) invoke("set_task_when", { id: task.id, when: key }).catch(() => {});
  };
  const doneAlready = () => {
    setAnswer("Nice. Marked done.");
    if (!isPreview) invoke("complete_task", { id: task.id }).catch(() => {});
  };

  return (
    <div className="ov__nudge" role="group" aria-label="Task check-in">
      <span className="ov__nudge-label">While you rest</span>
      {answer ? (
        <p className="ov__nudge-q">{answer}</p>
      ) : (
        <>
          <p className="ov__nudge-q">
            {task.first_step ? (
              <>
                Next step for “{task.title}”: <strong>{task.first_step}</strong>. When will you do it?
              </>
            ) : (
              <>When will you do “{task.title}”?</>
            )}
          </p>
          <div className="ov__nudge-chips">
            {NUDGE_WHEN.map((w) => (
              <button key={w.key} type="button" className="ov__nudge-chip" onClick={() => choose(w.key, w.said)}>
                {w.label}
              </button>
            ))}
            <button type="button" className="ov__nudge-chip ov__nudge-chip--done" onClick={doneAlready}>
              Already done
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// embedded: drawn inside the main window (Android) instead of in its own
// overlay window, so it must never touch the window it lives in.
export function Overlay({ embedded = false }: { embedded?: boolean } = {}) {
  const [stage, setStage] = useState<Stage>("idle");
  const [channel, setChannel] = useState<Channel>("eyes");
  const [total, setTotal] = useState(30);
  const [left, setLeft] = useState(30);
  const [skipsLeft, setSkipsLeft] = useState(3);
  const [hardLock, setHardLock] = useState(false);
  const [holding, setHolding] = useState(false);
  const [seed] = useState(() => Math.floor(Math.random() * 1000));
  const holdTimer = useRef<number | null>(null);

  const [breatheText, setBreatheText] = useState("Breathe in");
  const soundEnabled = useRef(true);
  const prevStage = useRef<Stage>("idle");
  const prevLeft = useRef(30);

  useEffect(() => {
    invoke<Settings>("get_settings")
      .then((s) => {
        soundEnabled.current = s.sound_enabled;
        document.documentElement.setAttribute("data-accent", s.theme_accent || "instrument");
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (stage !== "active" || channel !== "eyes") return;
    setBreatheText("Breathe in");
    let isMounted = true;
    let timeoutId: number;

    function scheduleBreathe() {
      if (!isMounted) return;
      setBreatheText("Breathe in");
      timeoutId = window.setTimeout(() => {
        if (!isMounted) return;
        setBreatheText("Breathe out");
        timeoutId = window.setTimeout(scheduleBreathe, 6000);
      }, 4000);
    }

    scheduleBreathe();
    return () => {
      isMounted = false;
      window.clearTimeout(timeoutId);
    };
  }, [stage, channel]);

  useEffect(() => {
    if (stage === "active" && prevStage.current !== "active" && soundEnabled.current) {
      chime("start");
    }
    prevStage.current = stage;
  }, [stage]);

  useEffect(() => {
    if (stage === "active" && left === 0 && prevLeft.current > 0 && soundEnabled.current) {
      chime("end");
    }
    prevLeft.current = left;
  }, [stage, left]);

  useEffect(() => {
    if (embedded) return;
    document.body.classList.add("is-overlay");
    return () => document.body.classList.remove("is-overlay");
  }, []);

  useEffect(() => {
    function apply(p: StagePayload) {
      setStage(p.stage);
      setChannel(p.channel);
      setSkipsLeft(p.skips_left);
      setHardLock(p.hard_lock);
      if (p.stage === "active") {
        setTotal(p.break_secs);
        setLeft(p.break_secs);
      }
    }

    // Dev-only: ?overlay=1&preview=active&channel=eyes renders a stage in a
    // plain browser, so the overlay can be styled without triggering a break.
    const params = new URLSearchParams(window.location.search);
    const preview = params.get("preview") as Stage | null;
    if (import.meta.env.DEV && preview) {
      apply({
        stage: preview,
        channel: (params.get("channel") as Channel) ?? "eyes",
        break_secs: 30,
        skips_left: Number(params.get("skips") ?? 3),
        hard_lock: params.get("lock") === "1",
      });
      return;
    }

    // This window is spawned partway through the escalation, so the event that
    // created it has already fired by the time React mounts. Ask for the
    // current stage once on mount, otherwise the glow and banner stages render
    // as nothing at all.
    invoke<StagePayload | null>("get_break_stage")
      .then((p) => {
        if (p) apply(p);
      })
      .catch(() => {});

    const stop = listen<StagePayload>("break-stage", (e) => apply(e.payload));
    return () => {
      stop.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (stage !== "active") return;
    const id = window.setInterval(() => {
      setLeft((v) => Math.max(0, v - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [stage]);

  // Safety net: every 2s ask the backend whether a break is still running.
  // If not, this window should not exist, so it closes itself. The backend
  // also sweeps stray overlays each tick; this covers the window's side.
  useEffect(() => {
    if (stage === "idle" || isPreview || embedded) return;
    const id = window.setInterval(() => {
      invoke<StagePayload | null>("get_break_stage")
        .then((p) => {
          if (!p) getCurrentWindow().destroy().catch(() => {});
        })
        .catch(() => {});
    }, 2000);
    return () => window.clearInterval(id);
  }, [stage]);

  const canSkipOutright = skipsLeft > 0 && !hardLock;

  function dismiss(force = false) {
    invoke("skip_break", { channel, force }).catch(() => {});
  }

  function beginHold() {
    if (canSkipOutright) return;
    setHolding(true);
    holdTimer.current = window.setTimeout(() => dismiss(true), 3000);
  }

  function cancelHold() {
    setHolding(false);
    if (holdTimer.current) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  }

  useEffect(() => {
    if (stage !== "active") return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (hardLock) return;
      if (canSkipOutright) dismiss(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stage, hardLock, canSkipOutright, channel]);

  if (stage === "idle") return null;

  const isMove = channel === "move";
  const lamp = stage === "active" || stage === "dim" ? "warning" : "caution";
  const action = isMove
    ? pick(MOVE_ACTIONS, seed)
    : pick(EYE_ACTIONS, seed);
  const progress = total > 0 ? (total - left) / total : 0;

  return (
    <div className={`ov is-${stage} ${embedded ? "ov--embedded" : ""}`} data-state={lamp} data-channel={channel}>
      <div className="ov__glow" />
      <div className="ov__veil" />

      <div className="ov__banner" role="status">
        <span className="ov__banner-icon">
          <Icon name={isMove ? "move" : "eye"} size={18} />
        </span>
        <span className="ov__banner-text">
          {isMove ? "Movement break" : "Eye rest"} coming up
        </span>
        <span className="ov__banner-note">at your next pause</span>
      </div>

      <div className="ov__card">
        <div className="ov__head">
          <span className="ov__legend">
            <Icon name={isMove ? "move" : "eye"} size={16} />
            {isMove ? "Movement break" : "Eye rest"}
          </span>
          <p className="ov__action">{action}</p>
        </div>

        <div className="ov__center">
          {stage === "active" && channel === "eyes" && (
            <span className={`ov__orb ${breatheText === "Breathe in" ? "is-in" : "is-out"}`} aria-hidden="true" />
          )}
          <Ring
            value={progress}
            size={260}
            stroke={10}
            color={isMove ? "var(--md-tertiary)" : "var(--md-primary)"}
            track="rgba(255,255,255,0.08)"
            label="Break progress"
          >
            <div className="ov__center-inner">
              <span className="ov__count">{clock(left)}</span>
              {stage === "active" && channel === "eyes" && (
                <span key={breatheText} className="ov__pacer-text">{breatheText}</span>
              )}
            </div>
          </Ring>
        </div>

        {stage === "active" && <Nudge />}

        <div className="ov__foot">
          <button
            className="ov__dismiss"
            onClick={canSkipOutright ? () => dismiss(false) : undefined}
            onMouseDown={beginHold}
            onMouseUp={cancelHold}
            onMouseLeave={cancelHold}
            onTouchStart={beginHold}
            onTouchEnd={cancelHold}
          >
            <span className={`ov__hold ${holding ? "is-holding" : ""}`} />
            {canSkipOutright && !IS_MOBILE && <span className="ov__key">Esc</span>}
            <span className="ov__dismiss-label">
              {canSkipOutright ? "Skip this break" : hardLock ? "Hold to end" : "Hold to override"}
            </span>
          </button>
          <p className="ov__budget">
            {hardLock ? (
              <span className="ov__locked">
                <Icon name="lock" size={14} />
                Hard lock is on. Hold for three seconds if you really need to go.
              </span>
            ) : canSkipOutright ? (
              <>
                <strong>{skipsLeft}</strong> skip{skipsLeft === 1 ? "" : "s"} left today
              </>
            ) : (
              <>Skips are used up for today. Hold for three seconds to override.</>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
