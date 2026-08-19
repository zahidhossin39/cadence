import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { StripChart, Sample } from "../components/StripChart";
import { LiveSnapshot, Settings } from "../types";
import "./Panel.css";

type ProgressRingProps = {
  value: number;
  max: number;
  color: string;
  label: string;
  readout: string | number;
};

function ProgressRing({ value, max, color, label, readout }: ProgressRingProps) {
  const radius = 28;
  const stroke = 6;
  const normalizedRadius = radius - stroke * 0.5;
  const circumference = normalizedRadius * 2 * Math.PI;
  const clampedValue = Math.min(Math.max(value, 0), max);
  const strokeDashoffset = circumference - (clampedValue / max) * circumference;

  return (
    <div className="progress-ring-container">
      <div className="progress-ring">
        <svg height="64" width="64">
          <circle
            stroke="var(--rule)"
            fill="transparent"
            strokeWidth={stroke}
            r={normalizedRadius}
            cx="32"
            cy="32"
          />
          <circle
            stroke={color}
            fill="transparent"
            strokeWidth={stroke}
            strokeDasharray={`${circumference} ${circumference}`}
            style={{ strokeDashoffset, transition: "stroke-dashoffset var(--dur-slow) var(--ease)" }}
            strokeLinecap="round"
            r={normalizedRadius}
            cx="32"
            cy="32"
            transform="rotate(-90 32 32)"
          />
        </svg>
        <div className="progress-ring__value readout">{readout}</div>
      </div>
      <div className="progress-ring__label legend">{label}</div>
    </div>
  );
}

type PanelViewProps = {
  snapshot: LiveSnapshot | null;
  settings: Settings | null;
  samples: Sample[];
  nowMinute: number;
};

function formatSeconds(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function getPhaseExplanation(phase: string): string {
  switch (phase) {
    case "counting":
      return "Counting while you work. The clock pauses on its own when you step away.";
    case "due":
      return "This one's due. Looking for a good moment to say so.";
    case "waiting_for_seam":
      return "Holding off until you pause. Interrupting mid-thought costs more than the break saves.";
    case "glow":
      return "The screen edge is lit as a heads-up. Nothing is taking over yet.";
    case "banner":
      return "Showing a banner. Finish your line — there's still time.";
    case "dim":
      return "The screen is dimming. The break starts in a few seconds.";
    case "active":
      return "Break running. Credit only counts if you actually stop typing.";
    case "verifying":
      return "Checking whether you really took it.";
    default:
      return "Watching your input to work out when a break will land well.";
  }
}

function getPhaseTitle(phase: string, channelName: string): string {
  if (phase === "active") return `${channelName} break running`;
  if (phase === "due" || phase === "waiting_for_seam") return `${channelName} break due`;
  if (phase === "glow" || phase === "banner" || phase === "dim") return `${channelName} break imminent`;
  return `Next ${channelName.toLowerCase()} break`;
}

export function PanelView({
  snapshot,
  settings,
  samples,
  nowMinute,
}: PanelViewProps) {
  const eyesRem = snapshot?.eyes_channel.seconds_remaining ?? 1200;
  const moveRem = snapshot?.move_channel.seconds_remaining ?? 1800;

  // Eyes vs Move channel priority (whichever has fewer seconds remaining)
  const isEyeNext = eyesRem <= moveRem;
  const dueChannelName = isEyeNext ? "EYES" : "MOVE";
  const dueChannelKey = isEyeNext ? "eyes" : "move";
  const dueRem = isEyeNext ? eyesRem : moveRem;
  const duePhase = isEyeNext
    ? snapshot?.eyes_channel.phase ?? "counting"
    : snapshot?.move_channel.phase ?? "counting";

  const focusSession = snapshot?.focus_session ?? null;
  const dayState = snapshot?.day_state;

  const totalBreaksTaken = (dayState?.eye_breaks_taken ?? 0) + (dayState?.move_breaks_taken ?? 0);
  const totalBreaksSkipped = (dayState?.eye_breaks_skipped ?? 0) + (dayState?.move_breaks_skipped ?? 0);
  const budget = settings?.skip_budget_per_day ?? 3;
  const skipsLeft = Math.max(0, budget - (dayState?.skips_used ?? 0));
  const longestSit = dayState?.longest_sit_secs ?? 0;

  const [lastSession, setLastSession] = useState<{
    ran: number;
    suggested: number;
  } | null>(null);

  const handleTakeSuggested = () => {
    invoke("take_break_now", { channel: "move" }).catch(() => {});
    setLastSession(null);
  };

  const handleTakeNow = () => {
    invoke("take_break_now", { channel: dueChannelKey }).catch(() => {});
  };

  const handlePushPause = () => {
    invoke("postpone_break", { channel: dueChannelKey }).catch(() => {});
  };

  const handleToggleFocus = () => {
    if (focusSession) {
      const ran = focusSession.duration_secs;
      invoke<number>("stop_focus")
        .then((mins) => setLastSession({ ran, suggested: mins }))
        .catch(() => {});
    } else {
      setLastSession(null);
      invoke("start_focus").catch(() => {});
    }
  };

  return (
    <div className="panel-view">
      <section className="panel-view__chart">
        <StripChart samples={samples} nowMinute={nowMinute} />
      </section>

      <section className="panel-view__grid">
        {/* Left Column: NEXT BREAK */}
        <div className="panel panel-card panel-card--main">
          <div className="panel-card__head">
            <span className="legend">NEXT BREAK · {dueChannelName} CHANNEL</span>
          </div>

          <div className="panel-card__body">
            <div className="next-break__readout readout">
              {formatSeconds(dueRem)}
            </div>
            <div className="next-break__phase legend">
              {getPhaseTitle(duePhase, dueChannelName)}
            </div>

            <div className="next-break__actions">
              <button
                type="button"
                className="btn btn--primary"
                onClick={handleTakeNow}
              >
                Take it now
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={handlePushPause}
              >
                Push to next pause
              </button>
            </div>

            <p className="next-break__explanation">
              {getPhaseExplanation(duePhase)}
            </p>
          </div>
        </div>

        {/* Right Column: SESSION */}
        <div className="panel panel-card panel-card--side">
          <div className="panel-card__head">
            <span className="legend">SESSION CONTROL</span>
          </div>

          <div className="panel-card__body">
            <button
              type="button"
              className={`btn btn--focus ${focusSession ? "is-active" : ""}`}
              onClick={handleToggleFocus}
            >
              {focusSession ? "STOP FOCUS SESSION" : "START FOCUS SESSION"}
            </button>

            <div className="session-duration">
              <span className="legend">RUNNING FOCUS DURATION</span>
              <div className="session-duration__val readout">
                {focusSession ? formatSeconds(focusSession.duration_secs) : "--:--"}
              </div>
            </div>

            {lastSession && (
              <div className="session-suggest">
                <span className="legend session-suggest__head">Session ended</span>
                <p className="session-suggest__text">
                  You ran <strong className="readout">
                    {formatSeconds(lastSession.ran)}
                  </strong>. That earns about{" "}
                  <strong className="readout">{lastSession.suggested}</strong> min
                  away from the screen.
                </p>
                <div className="session-suggest__actions">
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={handleTakeSuggested}
                  >
                    Take it
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => setLastSession(null)}
                  >
                    Not now
                  </button>
                </div>
              </div>
            )}

            <div className="session-rings">
              <ProgressRing
                value={totalBreaksTaken}
                max={settings?.daily_break_goal ?? 12}
                color="var(--nominal)"
                label="BREAKS"
                readout={totalBreaksTaken}
              />
              <ProgressRing
                value={dayState?.focus_secs ?? 0}
                max={14400}
                color="var(--accent-focus)"
                label="FOCUS"
                readout={`${Math.round((dayState?.focus_secs ?? 0) / 3600 * 10) / 10}h`}
              />
              <ProgressRing
                value={snapshot?.battery ?? 0}
                max={100}
                color="var(--advisory)"
                label="BATTERY"
                readout={`${Math.round(snapshot?.battery ?? 0)}%`}
              />
            </div>

            <dl className="session-dl">
              <div className="session-dl__row">
                <dt className="legend">BREAKS TAKEN TODAY</dt>
                <dd className="readout">{totalBreaksTaken}</dd>
              </div>
              <div className="session-dl__row">
                <dt className="legend">BREAKS SKIPPED TODAY</dt>
                <dd className="readout">{totalBreaksSkipped}</dd>
              </div>
              <div className="session-dl__row">
                <dt className="legend">SKIPS REMAINING</dt>
                <dd className="readout">{skipsLeft}</dd>
              </div>
              <div className="session-dl__row">
                <dt className="legend">LONGEST UNBROKEN SIT</dt>
                <dd className="readout">{formatSeconds(longestSit)}</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>
    </div>
  );
}
