import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Settings, Task } from "../types";
import { reminderLabel } from "../taskTime";
import { Icon } from "./Icon";
import "./PickToday.css";

/*
  Morning pick: the first time Breather opens each day, choose up to the cap
  (3 by default) for today. Those become the Now list, the widget, and what
  breaks ask about. "Not now" keeps the current list and doesn't ask again
  today.
*/
export function PickToday({ settings, onDone }: { settings: Settings; onDone: (s: Settings) => void }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [hint, setHint] = useState("");
  const cap = settings.wip_limit;

  useEffect(() => {
    invoke<Task[]>("list_tasks")
      .then((all) => {
        const open = all
          .filter((t) => !t.done && !t.archived)
          .sort((a, b) => Number(b.active) - Number(a.active) || b.touched.localeCompare(a.touched));
        setTasks(open);
        setPicked(open.filter((t) => t.active).map((t) => t.id).slice(0, cap));
      })
      .catch(() => setTasks([]));
  }, []);

  // Nothing to choose from: stay out of the way (and ask again once there is).
  if (!tasks || tasks.length === 0) return null;

  const toggle = (id: string) => {
    if (picked.includes(id)) {
      setPicked(picked.filter((p) => p !== id));
      setHint("");
    } else if (picked.length >= cap) {
      setHint(`Only ${cap}. Drop one first.`);
    } else {
      setPicked([...picked, id]);
      setHint("");
    }
  };

  const finish = (ids: string[]) => {
    invoke<Settings>("pick_today", { ids }).then(onDone).catch(() => onDone({ ...settings }));
  };

  const keepCurrent = () => finish(tasks.filter((t) => t.active).map((t) => t.id));

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="pick-scrim" role="dialog" aria-modal="true" aria-labelledby="pick-title">
      <div className="pick-sheet card">
        <span className="label-m muted">{greeting}</span>
        <h2 id="pick-title" className="headline-s">What matters today?</h2>
        <p className="body-m muted">
          Pick up to {cap}. They go on your Now list{" "}
          and your home-screen widget.
        </p>
        <ul className="pick-list">
          {tasks.map((t) => {
            const on = picked.includes(t.id);
            const when = reminderLabel(t);
            return (
              <li key={t.id}>
                <button type="button" className="pick-row state" aria-pressed={on} onClick={() => toggle(t.id)}>
                  <span className="pick-row__check">{on && <Icon name="check" size={14} />}</span>
                  <span className="pick-row__text">
                    <span className="body-l">{t.title}</span>
                    {(t.tag || when) && (
                      <span className="body-s muted">
                        {t.tag && `#${t.tag}`}
                        {t.tag && when && " · "}
                        {when}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="body-s pick-hint" aria-live="polite">{hint}</p>
        <div className="pick-actions">
          <button type="button" className="btn btn--text state" onClick={keepCurrent}>
            Not now
          </button>
          <button type="button" className="btn btn--filled state" onClick={() => finish(picked)}>
            Start the day · {picked.length}/{cap}
          </button>
        </div>
      </div>
    </div>
  );
}
