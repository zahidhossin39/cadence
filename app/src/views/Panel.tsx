import { useEffect, useState } from "react";
import { IS_MOBILE } from "../platform";
import { invoke } from "@tauri-apps/api/core";
import { StripChart, Sample } from "../components/StripChart";
import { Ring } from "../components/Ring";
import { Icon } from "../components/Icon";
import { DayState, LiveSnapshot, Settings } from "../types";
import { localDate } from "../taskTime";
import "./Panel.css";

type PanelViewProps = {
  snapshot: LiveSnapshot | null;
  settings: Settings | null;
  samples: Sample[];
  nowMinute: number;
};

function clock(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function minutesWord(secs: number): string {
  const m = Math.max(1, Math.round(secs / 60));
  return `${m} min`;
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Burning the midnight oil";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  if (h < 21) return "Good evening";
  return "Winding down";
}

const ESCALATING = ["due", "waiting_for_seam", "glow", "banner", "dim"];

function phaseCopy(phase: string, firm = false): { chip: string | null; text: string } {
  switch (phase) {
    case "due":
    case "waiting_for_seam":
      return IS_MOBILE
        ? { chip: "Ready", text: "Start it when you're ready, or push it back a few minutes." }
        : {
            chip: "Due · waiting for a pause",
            text: "Holding off until you pause, so it never cuts you off mid-thought.",
          };
    case "glow":
    case "banner":
      return {
        chip: "Coming up",
        text: "A gentle heads-up is on screen. Finish your line, there's still time.",
      };
    case "dim":
      return { chip: "Starting now", text: "The screen is dimming. Let your shoulders drop." };
    case "active":
      return { chip: "On a break", text: IS_MOBILE ? "Put the phone down. The break screen counts it." : "Step away. Credit counts once you actually stop typing." };
    case "verifying":
      return { chip: "Checking", text: "Making sure you really took it." };
    default:
      return {
        chip: null,
        text: IS_MOBILE
          ? firm
            ? "Counting screen time. The edges glow first, then a short rest screen."
            : "Counting down. You'll get a notification when it's time."
          : "Counting while you work. It pauses on its own when you step away.",
      };
  }
}

/* 48m, 1h 5m, 3h. Minutes alone read faster than "0.8h". */
function shortDur(secs: number): string {
  const total = Math.round(secs / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/* Consecutive days (ending today, or yesterday if today has no break yet)
   with at least one break taken. The streak is the "piggy bank": value you
   build up and don't want to lose. */
function streakDays(history: DayState[], takenToday: number): number {
  const byDate = new Map(history.map((d) => [d.date, d.eye_breaks_taken + d.move_breaks_taken]));
  const today = localDate();
  byDate.set(today, Math.max(byDate.get(today) ?? 0, takenToday));
  let count = 0;
  const d = new Date();
  if ((byDate.get(today) ?? 0) === 0) d.setDate(d.getDate() - 1);
  for (let i = 0; i < 365; i++) {
    const key = localDate(d);
    if ((byDate.get(key) ?? 0) > 0) count++;
    else break;
    d.setDate(d.getDate() - 1);
  }
  return count;
}

export function PanelView({ snapshot, settings, samples, nowMinute }: PanelViewProps) {
  const eyeInterval = settings?.eye_interval_secs ?? 1200;
  const moveInterval = settings?.move_interval_secs ?? 1800;
  const eyesRem = snapshot?.eyes_channel.seconds_remaining ?? eyeInterval;
  const moveRem = snapshot?.move_channel.seconds_remaining ?? moveInterval;
  const eyesPhase = snapshot?.eyes_channel.phase ?? "counting";
  const movePhase = snapshot?.move_channel.phase ?? "counting";

  // Whichever break lands first owns the hero.
  const isEyeNext = eyesRem <= moveRem;
  const nextKey = isEyeNext ? "eyes" : "move";
  const nextName = isEyeNext ? "Eye rest" : "Movement break";
  const nextRem = isEyeNext ? eyesRem : moveRem;
  const nextInterval = isEyeNext ? eyeInterval : moveInterval;
  const nextPhase = isEyeNext ? eyesPhase : movePhase;
  const nextColor = isEyeNext ? "var(--md-primary)" : "var(--md-tertiary)";
  const copy = phaseCopy(nextPhase, settings?.break_style === "firm");
  const isUrgent = ESCALATING.includes(nextPhase) || nextPhase === "active";

  const focusSession = snapshot?.focus_session ?? null;
  const day = snapshot?.day_state;
  const taken = (day?.eye_breaks_taken ?? 0) + (day?.move_breaks_taken ?? 0);
  const skipped = (day?.eye_breaks_skipped ?? 0) + (day?.move_breaks_skipped ?? 0);
  const goal = settings?.daily_break_goal ?? 12;
  const skipsLeft = Math.max(0, (settings?.skip_budget_per_day ?? 3) - (day?.skips_used ?? 0));
  const focusSecs = day?.focus_secs ?? 0;
  const battery = Math.round(snapshot?.battery ?? 100);
  const fatigue = snapshot?.fatigue;

  // Water: shown at once on tap, then confirmed by the next tick.
  const waterGoal = settings?.water_goal ?? 8;
  const [waterLocal, setWaterLocal] = useState<number | null>(null);
  const water = waterLocal ?? day?.water ?? 0;
  useEffect(() => setWaterLocal(null), [day?.water]);
  const addWater = (delta: number) => {
    setWaterLocal(Math.max(0, water + delta));
    invoke<number>("add_water", { delta }).then(setWaterLocal).catch(() => setWaterLocal(null));
  };

  const [history, setHistory] = useState<DayState[]>([]);
  const [lastSession, setLastSession] = useState<{ ran: number; suggested: number } | null>(null);

  useEffect(() => {
    invoke<DayState[]>("get_day_history", { days: 60 })
      .then((d) => Array.isArray(d) && setHistory(d))
      .catch(() => {});
  }, []);

  const streak = streakDays(history, taken);

  let rhythm = "Learning your rhythm";
  if (fatigue?.confident) {
    const f = fatigue.score;
    rhythm = f >= 70 ? "Running low, rest soon" : f >= 40 ? "Getting a little tired" : "Fresh and steady";
  }

  const energyWord = battery >= 70 ? "Full tank" : battery >= 40 ? "Doing okay" : "Running low";

  const handleTakeNow = () => {
    invoke("take_break_now", { channel: nextKey }).catch(() => {});
  };
  const handleLater = () => {
    invoke("postpone_break", { channel: nextKey }).catch(() => {});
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
  const handleTakeSuggested = () => {
    invoke("take_break_now", { channel: "move" }).catch(() => {});
    setLastSession(null);
  };

  // The one-line "paved path": always tell the user the single next thing.
  const subtitle = isUrgent
    ? `${nextName} is ready when you are.`
    : taken === 0
    ? `Your first ${nextName.toLowerCase()} is in ${minutesWord(nextRem)}. Easy start.`
    : taken >= goal
    ? `Daily goal reached. Everything from here is a bonus.`
    : `${goal - taken} more break${goal - taken === 1 ? "" : "s"} to hit today's goal. Next one in ${minutesWord(nextRem)}.`;

  return (
    <div className="page today">
      <header className="page__header rise">
        <div>
          <h1 className="headline-m page__title">{greeting()}</h1>
          <p className="body-l page__subtitle">{subtitle}</p>
        </div>
        <div className="today__chips">
          <span className={`chip chip--tonal streak ${streak > 0 ? "is-on" : ""}`} title="Days in a row with at least one break">
            <Icon name="flame" size={16} filled={streak > 0} />
            <span className="num">{streak}</span> day{streak === 1 ? "" : "s"} streak
          </span>
        </div>
      </header>

      <section className="today__top">
        {/* ---- Hero: the next break ---------------------------------- */}
        <article className={`card hero rise ${isUrgent ? "is-urgent" : ""}`} data-channel={nextKey}>
          <div className="hero__ring">
            <Ring
              value={nextInterval > 0 ? 1 - nextRem / nextInterval : 0}
              size={176}
              stroke={12}
              color={nextColor}
              label={`${nextName} progress`}
            >
              <div className="hero__ring-inner">
                <span className="hero__time num">{clock(nextRem)}</span>
                <span className="label-m muted">until break</span>
              </div>
            </Ring>
          </div>

          <div className="hero__body">
            <div className="hero__title-row">
              <span className="hero__badge">
                <Icon name={isEyeNext ? "eye" : "move"} size={18} />
              </span>
              <h2 className="title-l">{nextName}</h2>
              {copy.chip && <span className="hero__phase label-m">{copy.chip}</span>}
            </div>
            <p className="body-m muted hero__text">{copy.text}</p>

            <div className="hero__channels">
              <ChannelRow
                icon="eye"
                name="Eyes"
                rem={eyesRem}
                interval={eyeInterval}
                color="var(--md-primary)"
              />
              <ChannelRow
                icon="move"
                name="Move"
                rem={moveRem}
                interval={moveInterval}
                color="var(--md-tertiary)"
              />
            </div>

            <div className="hero__actions">
              <button type="button" className="btn btn--filled btn--icon-lead state" onClick={handleTakeNow}>
                <Icon name="coffee" size={18} />
                Take a break now
              </button>
              <button type="button" className="btn btn--text state" onClick={handleLater}>
                <Icon name="snooze" size={18} />
                Later
              </button>
            </div>
          </div>
        </article>

        {/* ---- Focus ------------------------------------------------- */}
        <article className={`card focus rise ${focusSession ? "is-running" : ""}`}>
          <div className="focus__head">
            <span className="focus__icon">
              <Icon name="focus" size={22} />
            </span>
            <div>
              <h2 className="title-m">Deep focus</h2>
              <p className="body-s focus__state">
                {focusSession ? (
                  <>
                    <span className="focus__live" /> In the zone
                  </>
                ) : (
                  "Ready when you are"
                )}
              </p>
            </div>
          </div>

          {lastSession ? (
            <div className="focus__done">
              <p className="body-m">
                You went <strong className="num">{clock(lastSession.ran)}</strong>. That earns about{" "}
                <strong className="num">{lastSession.suggested} min</strong> away from the screen.
              </p>
              <div className="focus__done-actions">
                <button type="button" className="btn btn--filled state" onClick={handleTakeSuggested}>
                  Take it
                </button>
                <button type="button" className="btn btn--text state" onClick={() => setLastSession(null)}>
                  Not now
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="focus__timer num">
                {focusSession ? clock(focusSession.duration_secs) : "0:00"}
              </div>
              <p className="body-s muted focus__hint">
                {focusSession
                  ? "The longer you go, the bigger the break you earn."
                  : "No timer to set. Your break grows with your focus."}
              </p>
            </>
          )}

          <button
            type="button"
            className={`btn btn--lg btn--icon-lead state focus__toggle ${focusSession ? "is-stop" : ""}`}
            onClick={handleToggleFocus}
          >
            <Icon name={focusSession ? "stop" : "play"} size={20} filled />
            {focusSession ? "Finish session" : "Start focus"}
          </button>
        </article>
      </section>

      {/* ---- Today at a glance ---------------------------------------- */}
      <section className="today__stats">
        <article className="card stat rise">
          <Ring value={goal > 0 ? taken / goal : 0} size={72} stroke={8} color="var(--md-primary)" label="Daily break goal">
            <span className="title-m num">{taken}</span>
          </Ring>
          <div className="stat__body">
            <span className="label-l">Daily goal</span>
            <span className="body-m muted">
              <span className="num">{taken}</span> of <span className="num">{goal}</span> breaks
            </span>
            <span className="body-s muted">
              {skipped > 0 ? `${skipped} skipped · ` : ""}
              {skipsLeft} skip{skipsLeft === 1 ? "" : "s"} left
            </span>
          </div>
        </article>

        <article className="card stat rise">
          <Ring value={focusSecs / 14400} size={72} stroke={8} color="var(--md-focus)" label="Focus today">
            <span className="title-m num">
              {focusSecs < 3600 ? shortDur(focusSecs) : `${(focusSecs / 3600).toFixed(1)}h`}
            </span>
          </Ring>
          <div className="stat__body">
            <span className="label-l">Focus today</span>
            <span className="body-m muted">
              {focusSecs >= 14400 ? "Big day. Ease off soon." : `${shortDur(14400 - focusSecs)} left of a 4h day`}
            </span>
            <span className="body-s muted">Longest sit {clock(day?.longest_sit_secs ?? 0)}</span>
          </div>
        </article>

        <article className="card stat rise">
          <Ring value={battery / 100} size={72} stroke={8} color="var(--md-secondary)" label="Energy">
            <span className="title-m num">{battery}%</span>
          </Ring>
          <div className="stat__body">
            <span className="label-l">Energy</span>
            <span className="body-m muted">{energyWord}</span>
            {!IS_MOBILE && (
              <span className="body-s muted stat__rhythm">
                <Icon name="keyboard" size={14} /> {rhythm}
              </span>
            )}
          </div>
        </article>

        {waterGoal > 0 && <WaterCard count={water} goal={waterGoal} onAdd={addWater} />}
      </section>

      {/* The rhythm wave is built from keyboard and mouse activity, which a phone does not expose. */}
      {!IS_MOBILE && (
      <section className="card today__chart rise">
        <StripChart samples={samples} nowMinute={nowMinute} />
      </section>
      )}
    </div>
  );
}

/* A row of glasses, filled up to today's count. Tap + to log one; tap the
   last full glass to take it back. */
function WaterCard({ count, goal, onAdd }: { count: number; goal: number; onAdd: (delta: number) => void }) {
  const slots = Math.max(goal, count);
  const left = Math.max(0, goal - count);
  return (
    <article className="card water rise">
      <div className="water__head">
        <span className="water__icon">
          <Icon name="drop" size={20} />
        </span>
        <div className="stat__body">
          <span className="label-l">Water</span>
          <span className="body-m muted">
            <span className="num">{count}</span> of <span className="num">{goal}</span> glasses
            {left === 0 ? " · goal reached" : ""}
          </span>
        </div>
        <button type="button" className="btn btn--tonal btn--icon-lead state water__add" onClick={() => onAdd(1)}>
          <Icon name="plus" size={18} /> Glass
        </button>
      </div>
      <div className="water__glasses" aria-hidden="true">
        {Array.from({ length: slots }).map((_, i) => {
          const full = i < count;
          const isLast = i === count - 1;
          return (
            <button
              key={i}
              type="button"
              tabIndex={-1}
              className={`water__glass ${full ? "is-full" : ""}`}
              onClick={() => (isLast ? onAdd(-1) : !full ? onAdd(1) : undefined)}
            />
          );
        })}
      </div>
    </article>
  );
}

function ChannelRow({
  icon,
  name,
  rem,
  interval,
  color,
}: {
  icon: string;
  name: string;
  rem: number;
  interval: number;
  color: string;
}) {
  const pct = interval > 0 ? Math.min(1, Math.max(0, 1 - rem / interval)) : 0;
  return (
    <div className="channel">
      <span className="channel__icon" style={{ color }}>
        <Icon name={icon} size={16} />
      </span>
      <span className="label-m channel__name">{name}</span>
      <span className="channel__track">
        <span className="channel__fill" style={{ transform: `scaleX(${pct})`, background: color }} />
      </span>
      <span className="label-m num channel__time">{clock(rem)}</span>
    </div>
  );
}
