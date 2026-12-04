import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import "./TimePicker.css";

/*
  Date + time picker for task reminders: a strip of days, then a clock dial.
  Drag (or tap) the dial to pick the hour; it hands over to minutes on its own.
  The hand follows the finger freely while dragging and springs onto the
  exact value when let go, so it never feels steppy.
*/

type Props = {
  open: boolean;
  /** Starting point. Ignored if it's in the past. */
  initial?: Date | null;
  onCancel: () => void;
  onSet: (at: Date) => void;
  /** Shown as "Remove reminder" when given. */
  onClear?: () => void;
};

const DAYS_AHEAD = 60;
const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const RING = 39; // label radius, % of the dial
const CLOSE_MS = 200;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const sameDay = (a: Date, b: Date) => startOfDay(a).getTime() === startOfDay(b).getTime();
const pad = (n: number) => String(n).padStart(2, "0");

/** The next quarter hour at least 45 minutes away: a sensible "later". */
function suggested(): Date {
  const d = new Date(Date.now() + 60 * 60_000);
  d.setSeconds(0, 0);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15);
  return d;
}

/** Shortest way round from `prev` to `target` (degrees), kept continuous. */
function unwrap(prev: number, target: number) {
  const d = ((((target - prev) % 360) + 540) % 360) - 180;
  return prev + d;
}

function relative(at: Date, now: Date): string {
  const mins = Math.round((at.getTime() - now.getTime()) / 60_000);
  if (mins < 1) return "in under a minute";
  if (mins < 60) return `in ${mins} min`;
  const days = Math.round((startOfDay(at).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (days === 0 || mins < 12 * 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `in ${h} h${m ? ` ${m} min` : ""}`;
  }
  if (days === 1) return "tomorrow";
  if (days < 14) return `in ${days} days`;
  const weeks = Math.round(days / 7);
  return `in ${weeks} weeks`;
}

export function TimePicker({ open, initial, onCancel, onSet, onClear }: Props) {
  // Mounted while open and for the length of the closing animation.
  const [shown, setShown] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setShown(true);
      setClosing(false);
    } else if (shown) {
      setClosing(true);
      const t = window.setTimeout(() => {
        setShown(false);
        setClosing(false);
      }, CLOSE_MS);
      return () => window.clearTimeout(t);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!shown) return null;
  return createPortal(
    <PickerSheet
      closing={closing}
      initial={initial}
      onCancel={onCancel}
      onSet={onSet}
      onClear={onClear}
    />,
    document.body
  );
}

function PickerSheet({
  closing,
  initial,
  onCancel,
  onSet,
  onClear,
}: Omit<Props, "open"> & { closing: boolean }) {
  const start = useMemo(() => {
    const now = Date.now();
    return initial && initial.getTime() > now ? initial : suggested();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [day, setDay] = useState(() => startOfDay(start));
  const [hour24, setHour24] = useState(start.getHours());
  const [minute, setMinute] = useState(start.getMinutes());
  const [mode, setMode] = useState<"h" | "m">("h");
  const [dragging, setDragging] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const sheetRef = useRef<HTMLDivElement>(null);
  const dialRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const handoff = useRef<number | null>(null);

  // Keep "in 12 min" honest while the picker sits open.
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => () => {
    if (handoff.current) window.clearTimeout(handoff.current);
  }, []);

  const pm = hour24 >= 12;
  const hour12 = hour24 % 12 || 12;
  const chosen = useMemo(
    () => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour24, minute),
    [day, hour24, minute]
  );
  const past = chosen.getTime() <= now.getTime();

  const days = useMemo(() => {
    const today = startOfDay(new Date());
    return Array.from({ length: DAYS_AHEAD }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      return d;
    });
  }, []);

  // ---- Hand angle --------------------------------------------------------
  const valueAngle = mode === "h" ? (hour12 % 12) * 30 : minute * 6;
  const [angle, setAngle] = useState(valueAngle);
  useEffect(() => {
    if (!dragging) setAngle((prev) => unwrap(prev, valueAngle));
  }, [valueAngle, dragging]);

  const setHour12 = useCallback(
    (h: number) => setHour24((cur) => (h % 12) + (cur >= 12 ? 12 : 0)),
    []
  );

  const fromPointer = (e: React.PointerEvent) => {
    const r = dialRef.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    let deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    setAngle((prev) => unwrap(prev, deg));
    if (mode === "h") setHour12(Math.round(deg / 30) % 12 || 12);
    else setMinute(Math.round(deg / 6) % 60);
  };

  const onDown = (e: React.PointerEvent) => {
    if (handoff.current) window.clearTimeout(handoff.current);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    fromPointer(e);
  };
  const onMove = (e: React.PointerEvent) => {
    if (dragging) fromPointer(e);
  };
  const onUp = () => {
    if (!dragging) return;
    setDragging(false);
    // Let the hand settle on the hour, then move on to minutes.
    if (mode === "h") handoff.current = window.setTimeout(() => setMode("m"), 260);
  };

  const step = (delta: number) => {
    if (mode === "h") setHour24((h) => (h + delta + 24) % 24);
    else setMinute((m) => (m + delta + 60) % 60);
  };

  // ---- Days strip ----------------------------------------------------------
  useLayoutEffect(() => {
    const el = stripRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    el?.scrollIntoView({ inline: "center", block: "nearest" });
  }, []);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    // A mouse wheel scrolls the strip sideways.
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      strip.scrollBy({ left: e.deltaY, behavior: "auto" });
    };
    strip.addEventListener("wheel", wheel, { passive: false });
    return () => strip.removeEventListener("wheel", wheel);
  }, []);

  const pickDay = (d: Date, el: HTMLElement) => {
    setDay(d);
    el.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  };

  const scrollStrip = (dir: number) => {
    const strip = stripRef.current;
    if (strip) strip.scrollBy({ left: dir * strip.clientWidth * 0.7, behavior: "smooth" });
  };

  // ---- Keyboard ------------------------------------------------------------
  useEffect(() => {
    sheetRef.current?.focus({ preventScroll: true });
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onCancel();
    } else if (e.key === "Enter" && !past && (e.target as HTMLElement).tagName !== "BUTTON") {
      onSet(chosen);
    }
  };

  const onDialKey = (e: React.KeyboardEvent) => {
    const map: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };
    if (e.key in map) {
      e.preventDefault();
      step(map[e.key] * (mode === "m" && e.shiftKey ? 5 : 1));
    }
  };

  const monthLabel = day.toLocaleDateString([], {
    month: "long",
    ...(day.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
  const dateText = sameDay(chosen, now)
    ? "Today"
    : sameDay(chosen, new Date(now.getTime() + 86_400_000))
      ? "Tomorrow"
      : chosen.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  const timeText = `${hour12}:${pad(minute)} ${pm ? "pm" : "am"}`;

  const selectedLabel = mode === "h" ? String(hour12) : pad(minute);

  return (
    <div
      className={`tp-scrim ${closing ? "is-closing" : ""}`}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={sheetRef}
        className="tp"
        role="dialog"
        aria-modal="true"
        aria-label="Pick a reminder time"
        tabIndex={-1}
        onKeyDown={onKey}
      >
        <span className="tp__grabber" aria-hidden="true" />

        <header className="tp__head">
          <span className="label-m tp__eyebrow">
            <Icon name="bell" size={14} /> Remind me
          </span>
          <div className="tp__summary" aria-live="polite">
            <span key={dateText} className="tp__summary-date">{dateText}</span>
            <span className="tp__summary-dot" aria-hidden="true">·</span>
            <span className="tp__summary-time">{timeText}</span>
          </div>
          <span className={`tp__rel ${past ? "is-past" : ""}`}>
            {past ? "That time has passed. Pick a later one." : relative(chosen, now)}
          </span>
        </header>

        <section className="tp__days" aria-label="Day">
          <div className="tp__days-head">
            <span key={monthLabel} className="label-m tp__month">{monthLabel}</span>
            <span className="tp__days-nav">
              <button type="button" className="icon-btn icon-btn--sm state" aria-label="Earlier days" onClick={() => scrollStrip(-1)}>
                <Icon name="chevron" size={16} className="tp__chev-back" />
              </button>
              <button type="button" className="icon-btn icon-btn--sm state" aria-label="Later days" onClick={() => scrollStrip(1)}>
                <Icon name="chevron" size={16} />
              </button>
            </span>
          </div>
          <div className="tp__strip" ref={stripRef}>
            {days.map((d, i) => {
              const on = sameDay(d, day);
              const top = i === 0 ? "Today" : i === 1 ? "Tmrw" : d.toLocaleDateString([], { weekday: "short" });
              const firstOfMonth = d.getDate() === 1 && i > 0;
              return (
                <button
                  key={d.getTime()}
                  type="button"
                  className={`tp__day state ${firstOfMonth ? "is-month-start" : ""}`}
                  aria-pressed={on}
                  aria-label={d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}
                  onClick={(e) => pickDay(d, e.currentTarget)}
                >
                  <span className="tp__day-top">{top}</span>
                  <span className="tp__day-num">{d.getDate()}</span>
                  {firstOfMonth && (
                    <span className="tp__day-month">{d.toLocaleDateString([], { month: "short" })}</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        <section className="tp__body" aria-label="Time">
          <div className="tp__readout">
            <div className="tp__digits">
              <button
                type="button"
                className="tp__seg state"
                aria-pressed={mode === "h"}
                aria-label={`Hour, ${hour12}`}
                onClick={() => setMode("h")}
              >
                <span key={hour12} className="tp__digit">{hour12}</span>
              </button>
              <span className="tp__colon" aria-hidden="true">:</span>
              <button
                type="button"
                className="tp__seg state"
                aria-pressed={mode === "m"}
                aria-label={`Minute, ${pad(minute)}`}
                onClick={() => setMode("m")}
              >
                <span key={minute} className="tp__digit">{pad(minute)}</span>
              </button>
            </div>
            <div className={`tp__ampm ${pm ? "is-pm" : ""}`} role="group" aria-label="AM or PM">
              <span className="tp__ampm-thumb" aria-hidden="true" />
              <button type="button" aria-pressed={!pm} onClick={() => pm && setHour24(hour24 - 12)}>
                AM
              </button>
              <button type="button" aria-pressed={pm} onClick={() => !pm && setHour24(hour24 + 12)}>
                PM
              </button>
            </div>
            <p className="body-s muted tp__hint">
              {mode === "h" ? "Drag round the dial to pick the hour." : "Now the minutes. Arrow keys nudge by one."}
            </p>
          </div>

          <div
            ref={dialRef}
            className={`tp__dial ${dragging ? "is-dragging" : ""} is-${mode}`}
            role="slider"
            tabIndex={0}
            aria-label={mode === "h" ? "Hour" : "Minute"}
            aria-valuemin={mode === "h" ? 1 : 0}
            aria-valuemax={mode === "h" ? 12 : 59}
            aria-valuenow={mode === "h" ? hour12 : minute}
            aria-valuetext={timeText}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onKeyDown={onDialKey}
            onWheel={(e) => step(e.deltaY < 0 ? 1 : -1)}
          >
            <div className="tp__track" aria-hidden="true" />
            <div className="tp__ring tp__ring--h" aria-hidden="true">
              {HOURS.map((h, i) => (
                <span
                  key={h}
                  className={`tp__num ${h === hour12 ? "is-on" : ""}`}
                  style={{
                    left: `${50 + RING * Math.sin((i * Math.PI) / 6)}%`,
                    top: `${50 - RING * Math.cos((i * Math.PI) / 6)}%`,
                    transitionDelay: `${i * 12}ms`,
                  }}
                >
                  {h}
                </span>
              ))}
            </div>
            <div className="tp__ring tp__ring--m" aria-hidden="true">
              {MINUTES.map((m, i) => (
                <span
                  key={m}
                  className={`tp__num ${m === minute ? "is-on" : ""}`}
                  style={{
                    left: `${50 + RING * Math.sin((i * Math.PI) / 6)}%`,
                    top: `${50 - RING * Math.cos((i * Math.PI) / 6)}%`,
                    transitionDelay: `${i * 12}ms`,
                  }}
                >
                  {pad(m)}
                </span>
              ))}
            </div>
            <div className="tp__hand" style={{ transform: `translateX(-50%) rotate(${angle}deg)` }} aria-hidden="true">
              <span className="tp__bubble">
                <span className="tp__bubble-text" style={{ transform: `rotate(${-angle}deg)` }}>
                  {selectedLabel}
                </span>
              </span>
            </div>
            <span className="tp__pivot" aria-hidden="true" />
          </div>
        </section>

        <footer className="tp__foot">
          {onClear && (
            <button type="button" className="btn btn--text state tp__clear" onClick={onClear}>
              Remove reminder
            </button>
          )}
          <span className="tp__foot-gap" />
          <button type="button" className="btn btn--text state" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn--filled state" disabled={past} onClick={() => onSet(chosen)}>
            <Icon name="bell" size={16} /> Set reminder
          </button>
        </footer>
      </div>
    </div>
  );
}
