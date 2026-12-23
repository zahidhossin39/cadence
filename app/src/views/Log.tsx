import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Icon } from "../components/Icon";
import { DayState, FocusSession } from "../types";
import { localDate } from "../taskTime";
import "./Log.css";

function hm(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function niceDate(key: string): string {
  const d = new Date(`${key}T12:00:00`);
  if (Number.isNaN(d.getTime())) return key;
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function shortWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

export function LogView({ active = true }: { active?: boolean }) {
  const [history, setHistory] = useState<DayState[]>([]);
  const [sessions, setSessions] = useState<FocusSession[]>([]);

  useEffect(() => {
    if (!active) return;
    invoke<DayState[]>("get_day_history", { days: 30 })
      .then((d) => Array.isArray(d) && setHistory(d))
      .catch(() => {});
    invoke<FocusSession[]>("get_focus_sessions", { limit: 20 })
      .then((d) => Array.isArray(d) && setSessions(d))
      .catch(() => {});
  }, [active]);

  const eyeTaken = history.reduce((a, d) => a + d.eye_breaks_taken, 0);
  const moveTaken = history.reduce((a, d) => a + d.move_breaks_taken, 0);
  const focusSecs = history.reduce((a, d) => a + d.focus_secs, 0);
  const activeDays = history.filter((d) => d.eye_breaks_taken + d.move_breaks_taken > 0).length;

  // Day keys are the local calendar date (engine and here must agree).
  // Grid ends on today and starts on a Monday so columns line up as weeks.
  const today = new Date();
  const todayIdx = (today.getDay() + 6) % 7; // Monday = 0
  const cellCount = 21 + todayIdx + 1;
  const cells = Array.from({ length: cellCount }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (cellCount - 1 - i));
    return localDate(d);
  });

  const sorted = [...history].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="page journey">
      <header className="page__header rise">
        <div>
          <h1 className="headline-m page__title">Journey</h1>
          <p className="body-l page__subtitle">
            {history.length === 0
              ? "Your story starts today. Each day adds a little more here."
              : `${activeDays} of the last ${history.length} days had at least one break. Not a score, just a pattern.`}
          </p>
        </div>
      </header>

      <section className="journey__stats">
        <article className="card big-stat rise">
          <span className="big-stat__icon" data-tone="primary"><Icon name="eye" size={20} /></span>
          <span className="headline-l num">{eyeTaken}</span>
          <span className="body-m muted">eye rests</span>
        </article>
        <article className="card big-stat rise">
          <span className="big-stat__icon" data-tone="tertiary"><Icon name="move" size={20} /></span>
          <span className="headline-l num">{moveTaken}</span>
          <span className="body-m muted">move breaks</span>
        </article>
        <article className="card big-stat rise">
          <span className="big-stat__icon" data-tone="focus"><Icon name="focus" size={20} /></span>
          <span className="headline-l num">{(focusSecs / 3600).toFixed(1)}h</span>
          <span className="body-m muted">deep focus</span>
        </article>
      </section>

      <section className="card calendar rise">
        <header className="calendar__head">
          <div>
            <h2 className="title-m">Last 4 weeks</h2>
            <p className="body-s muted">Brighter days are days you took more of your breaks.</p>
          </div>
          <div className="calendar__legend label-s muted">
            Less
            <span className="calendar__cell" style={{ opacity: 0.25 }} data-on="true" />
            <span className="calendar__cell" style={{ opacity: 0.6 }} data-on="true" />
            <span className="calendar__cell" data-on="true" />
            More
          </div>
        </header>
        <div className="calendar__grid">
          {WEEKDAYS.map((d, i) => (
            <span key={`h${i}`} className="calendar__weekday label-s muted">{d}</span>
          ))}
          {cells.map((date, i) => {
            const data = history.find((h) => h.date === date);
            const taken = data ? data.eye_breaks_taken + data.move_breaks_taken : 0;
            const skipped = data ? data.eye_breaks_skipped + data.move_breaks_skipped : 0;
            const ratio = taken + skipped > 0 ? taken / (taken + skipped) : 0;
            const on = taken > 0;
            const isToday = i === cells.length - 1;
            return (
              <span
                key={date}
                className={`calendar__cell ${isToday ? "is-today" : ""}`}
                data-on={on}
                style={{ opacity: on ? 0.3 + 0.7 * ratio : undefined, animationDelay: `${i * 12}ms` }}
                title={`${niceDate(date)}: ${taken} taken, ${skipped} skipped`}
              />
            );
          })}
        </div>
      </section>

      <section className="card list-card rise">
        <h2 className="title-m list-card__title">Day by day</h2>
        {sorted.length > 0 ? (
          <ul className="day-list">
            {sorted.map((d) => (
              <li key={d.date} className="day">
                <span className="title-s day__date">{niceDate(d.date)}</span>
                <span className="day__pills">
                  <span className="pill" data-tone="primary">
                    <Icon name="eye" size={14} />
                    <span className="num">{d.eye_breaks_taken}</span>
                    {d.eye_breaks_skipped > 0 && <span className="pill__skip num">· {d.eye_breaks_skipped} skipped</span>}
                  </span>
                  <span className="pill" data-tone="tertiary">
                    <Icon name="move" size={14} />
                    <span className="num">{d.move_breaks_taken}</span>
                    {d.move_breaks_skipped > 0 && <span className="pill__skip num">· {d.move_breaks_skipped} skipped</span>}
                  </span>
                  <span className="pill" data-tone="focus">
                    <Icon name="focus" size={14} />
                    <span className="num">{hm(d.focus_secs)}</span>
                  </span>
                  {(d.water ?? 0) > 0 && (
                    <span className="pill" data-tone="water">
                      <Icon name="drop" size={14} />
                      <span className="num">{d.water}</span>
                    </span>
                  )}
                </span>
                <span className="body-s muted day__meta num">
                  Longest sit {hm(d.longest_sit_secs)} · Energy {Math.round(d.battery)}%
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty">
            <span className="empty__icon"><Icon name="journey" size={26} /></span>
            <span className="title-s empty__title">No days yet</span>
            <p className="body-m empty__text">
              Your first day shows up tomorrow. Skips count the same as breaks here, because the point is the
              pattern, not a grade.
            </p>
          </div>
        )}
      </section>

      <section className="card list-card rise">
        <h2 className="title-m list-card__title">Focus sessions</h2>
        {sessions.length > 0 ? (
          <ul className="day-list">
            {sessions.map((s) => (
              <li key={s.id} className="session">
                <span className="session__icon"><Icon name="focus" size={18} /></span>
                <span className="session__main">
                  <span className="title-s">{s.task_title ?? s.dominant_process ?? "Focus session"}</span>
                  <span className="body-s muted">
                    {shortWhen(s.start)}
                    {s.task_title && s.dominant_process ? ` · mostly in ${s.dominant_process}` : ""}
                  </span>
                </span>
                <span className="title-s num session__len">{hm(s.duration_secs)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty">
            <span className="empty__icon"><Icon name="focus" size={26} /></span>
            <span className="title-s empty__title">No sessions yet</span>
            <p className="body-m empty__text">
              Start one from Today. It runs until you stop it, and the break it earns grows with it.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
