import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Settings, Task } from "../types";
import "./Tasks.css";

type TasksViewProps = {
  settings: Settings | null;
};

export function TasksView({ settings }: TasksViewProps) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [wipError, setWipError] = useState<string | null>(null);

  const reloadTasks = () => {
    invoke<Task[]>("list_tasks")
      .then(setTasks)
      .catch(() => {});
  };

  useEffect(() => {
    reloadTasks();
  }, []);

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    invoke<Task>("add_task", { title: newTitle.trim() })
      .then(() => {
        setNewTitle("");
        setWipError(null);
        reloadTasks();
      })
      .catch((err) => {
        if (typeof err === "string") setWipError(err);
      });
  };

  const handleToggleActive = (id: string) => {
    invoke<Task>("toggle_task_active", { id })
      .then(() => {
        setWipError(null);
        reloadTasks();
      })
      .catch((err) => {
        if (typeof err === "string") setWipError(err);
        else if (err instanceof Error) setWipError(err.message);
      });
  };

  const handleComplete = (id: string) => {
    invoke<Task>("complete_task", { id })
      .then(() => {
        setWipError(null);
        reloadTasks();
      })
      .catch(() => {});
  };

  const handleDelete = (id: string) => {
    invoke("delete_task", { id })
      .then(() => {
        setWipError(null);
        reloadTasks();
      })
      .catch(() => {});
  };

  const wipLimit = settings?.wip_limit ?? 3;
  const decayDays = settings?.task_decay_days ?? 14;

  // Filter tasks into categories
  const unarchived = tasks.filter((t) => !t.archived && !t.done);
  const activeTasks = unarchived.filter((t) => t.active);
  const parkedTasks = unarchived.filter((t) => !t.active);
  const doneTasks = tasks.filter((t) => t.done);
  const archivedTasks = tasks.filter((t) => t.archived && !t.done);

  const getTaskOpacity = (touched: string) => {
    const touchedDate = new Date(touched).getTime();
    if (Number.isNaN(touchedDate)) return 1;
    const now = Date.now();
    const days = Math.max(0, (now - touchedDate) / (1000 * 60 * 60 * 24));
    const opacity = 1 - (days / Math.max(1, decayDays)) * 0.65;
    return Math.max(0.35, opacity);
  };

  return (
    <div className="tasks-view">
      {/* Pinned Add Input */}
      <form className="tasks-add" onSubmit={handleAddTask}>
        <input
          type="text"
          className="tasks-add__input"
          placeholder="What needs doing? Press Enter to add it."
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
        />
      </form>

      {/* ACTIVE SECTION */}
      <section className="tasks-section">
        <div className="tasks-section__head">
          <span className="legend">
            ACTIVE ({activeTasks.length} / {wipLimit})
          </span>
        </div>
        {wipError && <div className="tasks-wip-error legend">{wipError}</div>}

        <div className="tasks-list">
          {activeTasks.map((task) => {
            const opacity = getTaskOpacity(task.touched);
            return (
              <div
                key={task.id}
                className="task-row"
                style={{ opacity }}
              >
                <button
                  type="button"
                  className="task-row__check"
                  title="Mark Complete"
                  onClick={() => handleComplete(task.id)}
                >
                  <span className="task-row__check-box" />
                </button>

                <span className="task-row__title">{task.title}</span>

                <div className="task-row__actions">
                  <button
                    type="button"
                    className="task-action legend"
                    onClick={() => handleToggleActive(task.id)}
                  >
                    PARK
                  </button>
                  <button
                    type="button"
                    className="task-action task-action--danger legend"
                    onClick={() => handleDelete(task.id)}
                  >
                    DELETE
                  </button>
                </div>
              </div>
            );
          })}

          {activeTasks.length === 0 && (
            <div className="tasks-empty">
              <span className="legend">Nothing active</span>
              <p className="tasks-empty__note">
                Pull up to three things in here at once. The cap is the point &mdash;
                it is what stops this turning into a list you avoid opening.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* PARKED SECTION */}
      <section className="tasks-section">
        <div className="tasks-section__head">
          <span className="legend">PARKED ({parkedTasks.length})</span>
        </div>

        <div className="tasks-list">
          {parkedTasks.map((task) => {
            const opacity = getTaskOpacity(task.touched);
            return (
              <div
                key={task.id}
                className="task-row"
                style={{ opacity }}
              >
                <button
                  type="button"
                  className="task-row__check"
                  title="Mark Complete"
                  onClick={() => handleComplete(task.id)}
                >
                  <span className="task-row__check-box" />
                </button>

                <span className="task-row__title">{task.title}</span>

                <div className="task-row__actions">
                  <button
                    type="button"
                    className="task-action legend"
                    onClick={() => handleToggleActive(task.id)}
                  >
                    ACTIVATE
                  </button>
                  <button
                    type="button"
                    className="task-action task-action--danger legend"
                    onClick={() => handleDelete(task.id)}
                  >
                    DELETE
                  </button>
                </div>
              </div>
            );
          })}

          {parkedTasks.length === 0 && (
            <div className="tasks-empty">
              <span className="legend">Nothing parked</span>
              <p className="tasks-empty__note">
                Anything you add but do not activate waits here. Untouched, it
                fades out over time instead of going overdue.
              </p>
            </div>
          )}
        </div>
      </section>

      {doneTasks.length > 0 && (
        <details className="tasks-faded-disclosure">
          <summary className="legend tasks-faded-summary">
            Done ({doneTasks.length})
          </summary>
          <p className="tasks-faded-explanation">
            Finished. Kept so the week has something to show for itself.
          </p>
          <div className="tasks-list">
            {doneTasks.map((task) => (
              <div key={task.id} className="task-row is-archived">
                <span className="task-row__title">{task.title}</span>
                <div className="task-row__actions">
                  <button
                    type="button"
                    className="task-action task-action--danger legend"
                    onClick={() => handleDelete(task.id)}
                  >
                    DELETE
                  </button>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}

      {archivedTasks.length > 0 && (
        <details className="tasks-faded-disclosure">
          <summary className="legend tasks-faded-summary">
            Faded out ({archivedTasks.length})
          </summary>
          <p className="tasks-faded-explanation">
            These sat untouched long enough to fade out on their own. Nothing was
            deleted &mdash; they are just out of the way.
          </p>
          <div className="tasks-list">
            {archivedTasks.map((task) => (
              <div key={task.id} className="task-row is-archived">
                <span className="task-row__title">{task.title}</span>
                <div className="task-row__actions">
                  <button
                    type="button"
                    className="task-action legend"
                    onClick={() => handleToggleActive(task.id)}
                  >
                    REVIVE
                  </button>
                  <button
                    type="button"
                    className="task-action task-action--danger legend"
                    onClick={() => handleDelete(task.id)}
                  >
                    DELETE
                  </button>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* TEACHING EMPTY STATE */}
      {tasks.length === 0 && (
        <div className="tasks-teaching-empty">
          <span className="legend">How this list behaves</span>
          <p className="tasks-teaching-note">
            You can only have {wipLimit} things active at once, and anything you
            leave untouched for {decayDays} days quietly fades out instead of
            turning into an overdue pile you avoid opening.
          </p>
        </div>
      )}
    </div>
  );
}
