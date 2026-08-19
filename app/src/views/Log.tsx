import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { DayState, FocusSession } from "../types";
import "./Log.css";

function formatHMM(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}`;
}

function shortWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function LogView() {
  const [history, setHistory] = useState<DayState[]>([]);
  const [sessions, setSessions] = useState<FocusSession[]>([]);

  useEffect(() => {
    invoke<DayState[]>("get_day_history", { days: 30 })
      .then((data) => {
        if (Array.isArray(data)) setHistory(data);
      })
      .catch(() => {});
    invoke<FocusSession[]>("get_focus_sessions", { limit: 20 })
      .then((data) => {
        if (Array.isArray(data)) setSessions(data);
      })
      .catch(() => {});
  }, []);

  const totalEyeTaken = history.reduce((acc, d) => acc + d.eye_breaks_taken, 0);
  const totalMoveTaken = history.reduce((acc, d) => acc + d.move_breaks_taken, 0);
  const totalFocusSecs = history.reduce((acc, d) => acc + d.focus_secs, 0);
  const totalFocusHours = (totalFocusSecs / 3600).toFixed(1);

  // Day keys are minted UTC-side by the engine, so the grid has to be built in
  // UTC too — local date parts would slide the cells off by one for most of the
  // day anywhere east of Greenwich.
  const last28Days = Array.from({ length: 28 }, (_, i) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - (27 - i));
    return d.toISOString().slice(0, 10);
  });

  return (
    <div className="log-view">
      <div className="log-summary">
        <p className="log-summary__text">
          {history.length === 0 ? (
            <>One row lands here per day. Nothing to show yet.</>
          ) : (
            <>
              Across {history.length} day{history.length === 1 ? "" : "s"}, you took{" "}
              <strong>{totalEyeTaken}</strong> eye rest
              {totalEyeTaken === 1 ? "" : "s"} and <strong>{totalMoveTaken}</strong>{" "}
              movement break{totalMoveTaken === 1 ? "" : "s"}, over{" "}
              <strong>{totalFocusHours}</strong> hours of focus.
            </>
          )}
        </p>
      </div>

      <div className="heatmap-wrapper">
        <div className="heatmap-grid">
          {last28Days.map((date) => {
            const data = history.find((h) => h.date === date);
            const taken = data ? data.eye_breaks_taken + data.move_breaks_taken : 0;
            const skipped = data ? data.eye_breaks_skipped + data.move_breaks_skipped : 0;
            const hasData = !!data;
            const ratio = taken + skipped > 0 ? taken / (taken + skipped) : 0;
            const opacity = hasData ? 0.15 + 0.85 * ratio : 1;
            const backgroundColor = hasData ? "var(--nominal)" : "var(--rule-faint)";

            return (
              <div
                key={date}
                className="heatmap-cell"
                style={{ backgroundColor, opacity }}
                title={`${date}: ${taken} taken, ${skipped} skipped`}
              />
            );
          })}
        </div>
        <div className="heatmap-legend">
          <span className="legend">Less</span>
          <div className="heatmap-swatches">
            <div className="heatmap-cell" style={{ backgroundColor: "var(--nominal)", opacity: 0.15 }} />
            <div className="heatmap-cell" style={{ backgroundColor: "var(--nominal)", opacity: 0.57 }} />
            <div className="heatmap-cell" style={{ backgroundColor: "var(--nominal)", opacity: 1.0 }} />
          </div>
          <span className="legend">More</span>
        </div>
      </div>

      <div className="log-panel panel">
        <table className="log-table">
          <thead>
            <tr>
              <th className="legend">DATE</th>
              <th className="legend">EYE (TAKEN/SKIPPED)</th>
              <th className="legend">MOVE (TAKEN/SKIPPED)</th>
              <th className="legend">FOCUS (H:MM)</th>
              <th className="legend">LONGEST SIT (H:MM)</th>
              <th className="legend">BATTERY</th>
            </tr>
          </thead>
          <tbody>
            {history.map((row) => (
              <tr key={row.date} className="log-row">
                <td className="readout log-cell--date">{row.date}</td>
                <td className="readout">
                  {row.eye_breaks_taken} / {row.eye_breaks_skipped}
                </td>
                <td className="readout">
                  {row.move_breaks_taken} / {row.move_breaks_skipped}
                </td>
                <td className="readout">{formatHMM(row.focus_secs)}</td>
                <td className="readout">{formatHMM(row.longest_sit_secs)}</td>
                <td className="readout">{Math.round(row.battery)}%</td>
              </tr>
            ))}
          </tbody>
        </table>

        {history.length === 0 && (
          <div className="log-empty">
            <span className="legend">No days yet</span>
            <p className="log-empty__note">
              Your first row shows up tomorrow. Skipped breaks get counted the
              same as taken ones &mdash; the point is seeing the pattern, not
              scoring you on it.
            </p>
          </div>
        )}
      </div>

      <div className="log-section-head">
        <span className="legend">Focus sessions</span>
        <span className="legend log-section-head__count">
          {sessions.length > 0 ? `Last ${sessions.length}` : ""}
        </span>
      </div>

      <div className="log-panel panel">
        {sessions.length > 0 ? (
          <table className="log-table">
            <thead>
              <tr>
                <th className="legend">Started</th>
                <th className="legend">Length</th>
                <th className="legend">Mostly in</th>
                <th className="legend">Task</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className="log-row">
                  <td className="readout log-cell--date">{shortWhen(s.start)}</td>
                  <td className="readout">{formatHMM(s.duration_secs)}</td>
                  <td className="log-cell--process">
                    {s.dominant_process ?? "—"}
                  </td>
                  <td className="log-cell--process">
                    {s.task_title ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="log-empty">
            <span className="legend">No sessions yet</span>
            <p className="log-empty__note">
              Start one from the panel. A session runs open-ended until you stop
              it &mdash; the break it earns scales with how long you actually went.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
