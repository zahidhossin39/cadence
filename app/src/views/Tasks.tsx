import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Icon } from "../components/Icon";
import { Settings, Task } from "../types";
import "./Tasks.css";

type TasksViewProps = {
  settings: Settings | null;
};

type RowAction = { icon: string; label: string; onClick: () => void; danger?: boolean };

export function TasksView({ settings }: TasksViewProps) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);

  const reload = () => {
    invoke<Task[]>("list_tasks").then(setTasks).catch(() => {});
  };

  useEffect(reload, []);

  const fail = (err: unknown) => {
    if (typeof err === "string") setError(err);
    else if (err instanceof Error) setError(err.message);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    invoke<Task>("add_task", { title: newTitle.trim() })
      .then(() => {
        setNewTitle("");
        setError(null);
        reload();
      })
      .catch(fail);
  };

  const handleToggleActive = (id: string) => {
    invoke<Task>("toggle_task_active", { id })
      .then(() => {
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

  const handleDelete = (id: string) => {
    invoke("delete_task", { id })
      .then(() => {
        setError(null);
        reload();
      })
      .catch(() => {});
  };

  const wipLimit = settings?.wip_limit ?? 3;
  const decayDays = settings?.task_decay_days ?? 14;

  const open = tasks.filter((t) => !t.archived && !t.done);
  const active = open.filter((t) => t.active);
  const parked = open.filter((t) => !t.active);
  const done = tasks.filter((t) => t.done);
  const faded = tasks.filter((t) => t.archived && !t.done);

  // Untouched tasks gently fade instead of turning into overdue guilt.
  const freshness = (touched: string) => {
    const t = new Date(touched).getTime();
    if (Number.isNaN(t)) return 1;
    const days = Math.max(0, (Date.now() - t) / 86_400_000);
    return Math.max(0.4, 1 - (days / Math.max(1, decayDays)) * 0.6);
  };

  const row = (task: Task, actions: RowAction[], checkable = true) => (
    <li
      key={task.id}
      className={`task state ${completing === task.id ? "is-completing" : ""} ${task.done ? "is-done" : ""}`}
      style={{ opacity: checkable ? freshness(task.touched) : undefined }}
    >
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
      <span className="body-l task__title">{task.title}</span>
      <span className="task__actions">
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
    </li>
  );

  const del = (id: string): RowAction => ({ icon: "trash", label: "Delete", onClick: () => handleDelete(id), danger: true });

  return (
    <div className="page tasks">
      <header className="page__header rise">
        <div>
          <h1 className="headline-m page__title">Tasks</h1>
          <p className="body-l page__subtitle">
            A short list you'll actually open. Up to {wipLimit} at a time.
          </p>
        </div>
      </header>

      <form className="task-add rise" onSubmit={handleAdd}>
        <Icon name="plus" size={22} className="task-add__icon" />
        <input
          type="text"
          className="task-add__input body-l"
          placeholder="Add something to do…"
          aria-label="New task"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
        />
        <button type="submit" className="btn btn--filled state" disabled={!newTitle.trim()}>
          Add
        </button>
      </form>

      {error && (
        <div className="task-error body-m" role="alert">
          <Icon name="bell" size={18} />
          {error}
        </div>
      )}

      <section className="card task-group rise">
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
            {active.map((t) =>
              row(t, [{ icon: "park", label: "Move to later", onClick: () => handleToggleActive(t.id) }, del(t.id)])
            )}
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

      <section className="card task-group rise">
        <header className="task-group__head">
          <h2 className="title-m">Later</h2>
          <span className="label-m muted">{parked.length}</span>
        </header>
        {parked.length > 0 ? (
          <ul className="task-list">
            {parked.map((t) =>
              row(t, [{ icon: "arrow", label: "Start now", onClick: () => handleToggleActive(t.id) }, del(t.id)])
            )}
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
              row(t, [{ icon: "revive", label: "Bring back", onClick: () => handleToggleActive(t.id) }, del(t.id)], false)
            )}
          </ul>
        </details>
      )}
    </div>
  );
}
