import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Icon } from "../components/Icon";
import { Settings, Task } from "../types";
import { TimePicker } from "../components/TimePicker";
import { allTags, customWhen, dateLabel, isFading, reminderLabel, whenDate } from "../taskTime";
import { ListKey, useTaskDrag } from "./taskDrag";
import "./Tasks.css";

type TasksViewProps = {
  settings: Settings | null;
  /** Opened from the widget's + button: put the cursor in the add field. */
  autoFocusAdd?: boolean;
};

type RowAction = { icon: string; label: string; onClick: () => void; danger?: boolean };

/**
 * Tag chips. Tapping the chosen one again clears it; "+ New" turns into a
 * small field right in the row, and the typed tag is created and chosen.
 */
function TagPick({ tags, value, onChange }: { tags: string[]; value: string | null; onChange: (v: string | null) => void }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const shown = value && !tags.includes(value) ? [...tags, value] : tags;
  const commit = () => {
    const t = draft.trim().replace(/^#+/, "").toLowerCase().slice(0, 16);
    if (t) onChange(t);
    setDraft("");
    setAdding(false);
  };
  return (
    <div className="chip-pick" role="group" aria-label="Tag">
      <span className="label-m muted chip-pick__label">Tag</span>
      {shown.map((t) => (
        <button
          key={t}
          type="button"
          className="pick-chip state"
          aria-pressed={value === t}
          onClick={() => onChange(value === t ? null : t)}
        >
          #{t}
        </button>
      ))}
      {adding ? (
        <span className="pick-chip pick-chip--input">
          #
          <input
            autoFocus
            className="pick-chip__field"
            aria-label="New tag"
            placeholder="tag"
            maxLength={16}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Enter here must not submit the add-task form around it.
              if (e.key === "Enter") {
                e.preventDefault();
                commit();
              } else if (e.key === "Escape") {
                setDraft("");
                setAdding(false);
              }
            }}
            onBlur={commit}
          />
        </span>
      ) : (
        <button type="button" className="pick-chip pick-chip--new state" onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} /> New
        </button>
      )}
    </div>
  );
}

/**
 * Reminder: "Next break" (whenever Breather's next break comes), or an exact
 * day and time from the picker. A picked time shows as a chip: tap to change
 * it, ✕ to clear. Values are "when" keys; `onChange(null)` means none.
 */
function RemindPick({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [picking, setPicking] = useState(false);
  const picked = whenDate(value);
  return (
    <div className="chip-pick" role="group" aria-label="Remind">
      <span className="label-m muted chip-pick__label">Remind</span>
      <button
        type="button"
        className="pick-chip state"
        aria-pressed={value === "next_break"}
        onClick={() => onChange(value === "next_break" ? null : "next_break")}
      >
        <Icon name="leaf" size={14} /> Next break
      </button>
      {picked ? (
        <span className="pick-time" key={picked.getTime()}>
          <button
            type="button"
            className="pick-chip pick-time__main state"
            aria-pressed="true"
            aria-haspopup="dialog"
            aria-label={`Reminder ${dateLabel(picked)}. Change`}
            onClick={() => setPicking(true)}
          >
            <Icon name="bell" size={14} /> {dateLabel(picked)}
          </button>
          <button type="button" className="pick-time__clear state" aria-label="Clear reminder" onClick={() => onChange(null)}>
            <Icon name="close" size={14} />
          </button>
        </span>
      ) : (
        <button type="button" className="pick-chip pick-chip--time state" aria-haspopup="dialog" onClick={() => setPicking(true)}>
          <Icon name="timer" size={15} /> Set time
        </button>
      )}
      <TimePicker
        open={picking}
        initial={picked}
        onCancel={() => setPicking(false)}
        onSet={(at) => {
          setPicking(false);
          onChange(customWhen(at));
        }}
        onClear={
          picked
            ? () => {
                setPicking(false);
                onChange(null);
              }
            : undefined
        }
      />
    </div>
  );
}

/** A task's reminder as a "when" key, for RemindPick. */
function taskWhen(t: Task): string | null {
  if (t.remind_on_break) return "next_break";
  if (t.remind_at && !t.reminded) return customWhen(new Date(t.remind_at));
  return null;
}

export function TasksView({ settings, autoFocusAdd }: TasksViewProps) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const addRef = useRef<HTMLInputElement>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newTag, setNewTag] = useState<string | null>(null);
  const [newWhen, setNewWhen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [stepDraft, setStepDraft] = useState("");
  const [titleDraft, setTitleDraft] = useState("");
  const [refused, setRefused] = useState(false);

  const reload = () => {
    invoke<Task[]>("list_tasks").then(setTasks).catch(() => {});
  };

  useEffect(reload, []);
  useEffect(() => {
    if (autoFocusAdd) addRef.current?.focus();
  }, [autoFocusAdd]);

  const fail = (err: unknown) => {
    if (typeof err === "string") setError(err);
    else if (err instanceof Error) setError(err.message);
  };

  const run = (cmd: string, args: Record<string, unknown>) =>
    invoke(cmd, args)
      .then(() => {
        setError(null);
        reload();
      })
      .catch(fail);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    invoke<Task>("add_task", { title: newTitle.trim(), tag: newTag, when: newWhen })
      .then(() => {
        setNewTitle("");
        setNewWhen(null);
        setError(null);
        reload();
      })
      .catch(fail);
  };

  // Let the check animation play before the row leaves: finishing should feel good.
  const handleComplete = (id: string) => {
    setCompleting(id);
    window.setTimeout(() => {
      invoke<Task>("complete_task", { id })
        .then(() => {
          setError(null);
          reload();
        })
        .catch(() => {})
        .finally(() => setCompleting(null));
    }, 420);
  };

  const openEditor = (t: Task) => {
    if (editing === t.id) {
      setEditing(null);
      return;
    }
    setEditing(t.id);
    setStepDraft(t.first_step ?? "");
    setTitleDraft(t.title);
  };

  const saveTitle = (t: Task) => {
    const title = titleDraft.trim();
    if (!title) setTitleDraft(t.title); // emptied: put the old name back
    else if (title !== t.title) run("rename_task", { id: t.id, title });
  };

  const wipLimit = settings?.wip_limit ?? 3;
  const decayDays = settings?.task_decay_days ?? 14;
  const tags = allTags(tasks);

  const open = tasks.filter((t) => !t.archived && !t.done);
  const active = open.filter((t) => t.active);
  const parked = open.filter((t) => !t.active);

  const sortDrag = useTaskDrag({
    lists: { now: active.map((t) => t.id), later: parked.map((t) => t.id) },
    canEnter: (list, from) => list !== "now" || from === "now" || active.length < wipLimit,
    onStart: () => setEditing(null),
    onDrop: (id, list, before) => {
      // Show the new order at once; the reload confirms it.
      setTasks((all) => {
        const me = all.find((t) => t.id === id);
        if (!me) return all;
        const rest = all.filter((t) => t.id !== id);
        const moved = { ...me, active: list === "now" };
        let at = before ? rest.findIndex((t) => t.id === before) : -1;
        if (at < 0) {
          const last = rest.map((t) => !t.done && !t.archived && t.active === moved.active).lastIndexOf(true);
          at = last < 0 ? rest.length : last + 1;
        }
        rest.splice(at, 0, moved);
        return rest;
      });
      run("move_task", { id, active: list === "now", before });
    },
  });

  // Hovering a full Now with a Later task: nudge so the refusal is felt.
  const overFull = sortDrag.over?.list === "now" && sortDrag.over.blocked;
  useEffect(() => {
    if (!overFull) return;
    setRefused(true);
    const t = window.setTimeout(() => setRefused(false), 420);
    return () => window.clearTimeout(t);
  }, [overFull]);
  const done = tasks.filter((t) => t.done);
  const faded = tasks.filter((t) => t.archived && !t.done);
  const fading = open.filter((t) => isFading(t, decayDays));

  // Untouched tasks gently fade instead of turning into overdue guilt.
  const freshness = (touched: string) => {
    const t = new Date(touched).getTime();
    if (Number.isNaN(t)) return 1;
    const days = Math.max(0, (Date.now() - t) / 86_400_000);
    return Math.max(0.4, 1 - (days / Math.max(1, decayDays)) * 0.6);
  };

  const editor = (t: Task) => (
    <div className="task-editor">
      <TagPick tags={tags} value={t.tag} onChange={(v) => run("set_task_tag", { id: t.id, tag: v })} />
      <RemindPick value={taskWhen(t)} onChange={(v) => run("set_task_when", { id: t.id, when: v ?? "none" })} />
      <form
        className="task-editor__row"
        onSubmit={(e) => {
          e.preventDefault();
          run("set_task_step", { id: t.id, step: stepDraft });
        }}
      >
        <input
          className="task-editor__input body-m"
          placeholder="First tiny step (2 minutes or less)"
          aria-label="First tiny step"
          value={stepDraft}
          onChange={(e) => setStepDraft(e.target.value)}
        />
        <button type="submit" className="btn btn--tonal state">
          Save step
        </button>
      </form>
      <div className="task-editor__foot">
        <button
          type="button"
          className="btn btn--text state"
          disabled={!t.active && active.length >= wipLimit}
          title={!t.active && active.length >= wipLimit ? `Now holds ${wipLimit} at a time` : undefined}
          onClick={() => {
            setEditing(null);
            run("toggle_task_active", { id: t.id });
          }}
        >
          <Icon name={t.active ? "later" : "now"} size={16} /> {t.active ? "Move to Later" : "Move to Now"}
        </button>
        <span className="body-s muted task-editor__hint">Tip: hold a task to drag it</span>
      </div>
    </div>
  );

  const row = (task: Task, actions: RowAction[], checkable = true, list?: ListKey) => {
    const when = reminderLabel(task);
    const isEditing = editing === task.id;
    const lifted = sortDrag.drag?.id === task.id;
    const meta = (task.tag || when || task.steps_done > 0) && (
      <span className="task__meta">
        {task.tag && <span className="task__tag">#{task.tag}</span>}
        {when && (
          <span className="task__when">
            <Icon name="bell" size={13} /> {when}
          </span>
        )}
        {task.steps_done > 0 && (
          <span className="task__steps">
            {task.steps_done} step{task.steps_done === 1 ? "" : "s"} done
          </span>
        )}
      </span>
    );
    return (
      <li
        key={task.id}
        data-task-id={list ? task.id : undefined}
        className={`task state ${completing === task.id ? "is-completing" : ""} ${task.done ? "is-done" : ""} ${isEditing ? "is-editing" : ""} ${lifted ? "is-lifted" : ""} ${sortDrag.drag && !lifted ? "is-sliding" : ""}`}
        style={{
          opacity: checkable && !isEditing && !lifted ? freshness(task.touched) : undefined,
          ...(list ? sortDrag.rowStyle(task.id, list) : undefined),
        }}
      >
        <div className="task__main" {...(list && !isEditing ? sortDrag.handle(task.id, list) : {})}>
          {checkable ? (
            <button
              type="button"
              className="task__check"
              aria-label={`Mark "${task.title}" done`}
              onClick={() => handleComplete(task.id)}
            >
              <Icon name="check" size={14} />
            </button>
          ) : (
            <span className="task__check task__check--static" aria-hidden="true">
              <Icon name="check" size={14} />
            </span>
          )}
          {isEditing ? (
            <div className="task__body task__body--editing">
              <label className="task__title-edit">
                <input
                  className="body-l task__title-input"
                  aria-label="Task name"
                  value={titleDraft}
                  maxLength={120}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => saveTitle(task)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    else if (e.key === "Escape") {
                      setTitleDraft(task.title);
                      e.currentTarget.blur();
                    }
                  }}
                />
                <Icon name="edit" size={15} className="task__title-pen" />
              </label>
              {meta}
            </div>
          ) : (
            <button
              type="button"
              className="task__body"
              disabled={!checkable}
              aria-expanded={checkable ? false : undefined}
              onClick={() => checkable && openEditor(task)}
            >
              <span className="body-l task__title">{task.title}</span>
              {meta}
            </button>
          )}
          <span className="task__actions">
            {isEditing && (
              <button
                type="button"
                className="icon-btn icon-btn--sm state task__close"
                aria-label="Close"
                aria-expanded="true"
                title="Close"
                onClick={() => setEditing(null)}
              >
                <Icon name="chevron" size={18} />
              </button>
            )}
            {actions.map((a) => (
              <button
                key={a.label}
                type="button"
                className={`icon-btn icon-btn--sm state ${a.danger ? "btn--danger" : ""}`}
                aria-label={`${a.label} "${task.title}"`}
                title={a.label}
                onClick={a.onClick}
              >
                <Icon name={a.icon} size={18} />
              </button>
            ))}
          </span>
        </div>
        {checkable && task.first_step && !isEditing && (
          <div className="task__step">
            <Icon name="arrow" size={14} />
            <span className="body-m task__step-text">{task.first_step}</span>
            <button
              type="button"
              className="btn btn--text state task__step-done"
              onClick={() => {
                invoke("complete_step", { id: task.id, next: null })
                  .then(() => {
                    reload();
                    setEditing(task.id);
                    setStepDraft("");
                  })
                  .catch(fail);
              }}
            >
              Step done
            </button>
          </div>
        )}
        {isEditing && editor(task)}
      </li>
    );
  };

  // "Today" from the fade check-in: onto the Now list if there's room,
  // otherwise a reminder tonight. Either way it's touched, so it stops fading.
  const keepToday = (t: Task) => {
    const viaReminder = () => run("set_task_when", { id: t.id, when: "tonight" });
    if (t.active || active.length >= wipLimit) viaReminder();
    else run("toggle_task_active", { id: t.id });
  };

  const del = (id: string): RowAction => ({ icon: "trash", label: "Delete", onClick: () => run("delete_task", { id }), danger: true });

  return (
    <div className="page tasks">
      <header className="page__header rise">
        <div>
          <h1 className="headline-m page__title">Tasks</h1>
          <p className="body-l page__subtitle">
            A short list you'll actually open. Up to {wipLimit} at a time. Tap a task to tag it, set a reminder, or
            give it a tiny first step.
          </p>
        </div>
      </header>

      <form className="task-add-wrap rise" onSubmit={handleAdd}>
        <div className="task-add">
          <Icon name="plus" size={22} className="task-add__icon" />
          <input
            type="text"
            ref={addRef}
            className="task-add__input body-l"
            placeholder="Add something to do…"
            aria-label="New task"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />
          <button type="submit" className="btn btn--filled state" disabled={!newTitle.trim()}>
            Add
          </button>
        </div>
        {newTitle.trim() && (
          <div className="task-add__options">
            <TagPick tags={tags} value={newTag} onChange={setNewTag} />
            <RemindPick value={newWhen} onChange={setNewWhen} />
          </div>
        )}
      </form>

      {error && (
        <div className="task-error body-m" role="alert">
          <Icon name="bell" size={18} />
          {error}
        </div>
      )}

      {fading.length > 0 && (
        <section className="card fade-check rise" aria-label="Tasks about to fade">
          <header className="fade-check__head">
            <Icon name="leaf" size={20} />
            <div>
              <h2 className="title-m">About to fade</h2>
              <p className="body-s muted">Untouched for a while. Still want to do these?</p>
            </div>
          </header>
          <ul className="fade-check__list">
            {fading.map((t) => (
              <li key={t.id} className="fade-check__item">
                <span className="body-l fade-check__title">{t.title}</span>
                <span className="fade-check__acts">
                  <button type="button" className="btn btn--tonal state" onClick={() => keepToday(t)}>
                    Today
                  </button>
                  <button type="button" className="btn btn--text state" onClick={() => run("set_task_when", { id: t.id, when: "next_week" })}>
                    Next week
                  </button>
                  <button type="button" className="btn btn--text state" onClick={() => run("archive_task", { id: t.id })}>
                    Let it go
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section
        data-drop-list="now"
        className={`card task-group rise ${sortDrag.over?.list === "now" ? (overFull ? "is-drop-refused" : "is-drop-target") : ""} ${refused ? "is-shaking" : ""}`}
      >
        <header className="task-group__head">
          <h2 className="title-m">Now</h2>
          <span className="wip" aria-label={`${active.length} of ${wipLimit} slots used`}>
            {Array.from({ length: wipLimit }).map((_, i) => (
              <span key={i} className={`wip__dot ${i < active.length ? "is-full" : ""}`} />
            ))}
          </span>
          <span className="label-m muted">
            {active.length} / {wipLimit}
          </span>
        </header>
        {active.length > 0 ? (
          <ul className="task-list">
            {active.map((t) => row(t, [del(t.id)], true, "now"))}
          </ul>
        ) : (
          <div className="empty">
            <span className="empty__icon">
              <Icon name="leaf" size={26} />
            </span>
            <span className="title-s empty__title">Nothing on your plate</span>
            <p className="body-m empty__text">
              Pull up to {wipLimit} things in here at once. The cap is what keeps this list light.
            </p>
          </div>
        )}
      </section>

      <section
        data-drop-list="later"
        className={`card task-group rise ${sortDrag.over?.list === "later" && sortDrag.drag?.from === "now" ? "is-drop-target" : ""}`}
      >
        <header className="task-group__head">
          <h2 className="title-m">Later</h2>
          <span className="label-m muted">{parked.length}</span>
        </header>
        {parked.length > 0 ? (
          <ul className="task-list">
            {parked.map((t) => row(t, [del(t.id)], true, "later"))}
          </ul>
        ) : (
          <p className="body-m muted task-group__note">
            New tasks wait here. Left alone, they softly fade over {decayDays} days instead of going overdue.
          </p>
        )}
      </section>

      {done.length > 0 && (
        <details className="card task-group task-group--fold rise">
          <summary className="task-group__head">
            <h2 className="title-m">Done</h2>
            <span className="chip chip--tonal task-done-chip">
              <Icon name="sparkle" size={14} /> {done.length}
            </span>
            <Icon name="chevron" size={18} className="fold__chevron" />
          </summary>
          <ul className="task-list">{done.map((t) => row(t, [del(t.id)], false))}</ul>
        </details>
      )}

      {faded.length > 0 && (
        <details className="card task-group task-group--fold rise">
          <summary className="task-group__head">
            <h2 className="title-m">Faded out</h2>
            <span className="label-m muted">{faded.length}</span>
            <Icon name="chevron" size={18} className="fold__chevron" />
          </summary>
          <p className="body-s muted task-group__note">
            Untouched long enough to step aside. Nothing was deleted.
          </p>
          <ul className="task-list">
            {faded.map((t) =>
              row(t, [{ icon: "revive", label: "Bring back", onClick: () => run("toggle_task_active", { id: t.id }) }, del(t.id)], false)
            )}
          </ul>
        </details>
      )}
    </div>
  );
}
