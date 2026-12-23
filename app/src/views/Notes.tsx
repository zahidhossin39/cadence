import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Icon } from "../components/Icon";
import { Task } from "../types";
import {
  Note,
  NotesSyncConfig,
  createNote,
  exportNoteAsMarkdown,
  loadNotes,
  loadSyncConfig,
  markNoteDeleted,
  sanitizeNoteHtml,
  saveNotes,
  syncWithGoogleDrive,
} from "../notesStore";
import "./Notes.css";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripHtmlPreview(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function RichNoteEditor({
  noteId,
  content,
  onChange,
}: {
  noteId: string;
  content: string;
  onChange: (next: string) => void;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastNoteId = useRef<string | null>(null);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (lastNoteId.current === noteId) return;
    lastNoteId.current = noteId;
    const isHtml = /<(div|p|h[1-6]|ul|ol|li|blockquote|span|b|strong|i|em|u|label|input)\b/i.test(content);
    if (isHtml) {
      el.innerHTML = sanitizeNoteHtml(content);
    } else if (content.trim()) {
      el.innerHTML = content
        .split("\n")
        .map((line) => {
          const todo = line.match(/^-\s+\[([ xX])\]\s*(.*)$/);
          if (todo) {
            const chk = todo[1].toLowerCase() === "x" ? "checked" : "";
            return `<div class="rich-todo"><input type="checkbox" ${chk} /> <span>${escapeHtml(todo[2])}</span></div>`;
          }
          const h1 = line.match(/^#\s+(.*)$/);
          if (h1) return `<h1>${escapeHtml(h1[1])}</h1>`;
          const h2 = line.match(/^##\s+(.*)$/);
          if (h2) return `<h2>${escapeHtml(h2[1])}</h2>`;
          return `<div>${escapeHtml(line) || "<br>"}</div>`;
        })
        .join("");
    } else {
      el.innerHTML = "";
    }
  }, [noteId, content]);

  const emit = () => {
    if (!editorRef.current) return;
    editorRef.current.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((cb) => {
      if (cb.checked) cb.setAttribute("checked", "checked");
      else cb.removeAttribute("checked");
    });
    onChange(editorRef.current.innerHTML);
  };

  const exec = (cmd: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, value);
    emit();
  };

  const makeTodoRow = (text = "", checked = false) => {
    const row = document.createElement("div");
    row.className = "rich-todo";
    const box = document.createElement("span");
    box.className = "rich-todo__box";
    box.contentEditable = "false";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = checked;
    if (checked) cb.setAttribute("checked", "checked");
    box.appendChild(cb);
    const span = document.createElement("span");
    span.className = "rich-todo__text";
    if (text) span.textContent = text;
    else span.innerHTML = "<br>";
    row.appendChild(box);
    row.appendChild(span);
    return { row, span };
  };

  const placeCaretIn = (node: HTMLElement) => {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  };

  const insertTodo = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();

    // Exit numbered/bulleted list first so checkboxes don't mix with list numbers
    if (document.queryCommandState("insertOrderedList")) {
      document.execCommand("insertOrderedList");
    }
    if (document.queryCommandState("insertUnorderedList")) {
      document.execCommand("insertUnorderedList");
    }

    const { row, span } = makeTodoRow();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      let anchor: Node | null = sel.anchorNode;
      while (anchor && anchor.parentNode !== el) {
        anchor = anchor.parentNode;
      }
      if (anchor && anchor.parentNode === el) {
        el.insertBefore(row, anchor.nextSibling);
      } else {
        el.appendChild(row);
      }
    } else {
      el.appendChild(row);
    }

    placeCaretIn(span);
    emit();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;

    const anchorEl =
      sel.anchorNode instanceof HTMLElement ? sel.anchorNode : sel.anchorNode?.parentElement;
    const todoRow = anchorEl?.closest<HTMLElement>(".rich-todo");
    if (!todoRow) return;

    const textSpan = todoRow.querySelector<HTMLElement>(".rich-todo__text");
    const text = (textSpan?.textContent ?? "").replace(/\u00a0/g, "").trim();

    if (e.key === "Enter") {
      e.preventDefault();
      if (!text) {
        // Empty to-do + Enter exits checklist cleanly to a normal line
        const plain = document.createElement("div");
        plain.innerHTML = "<br>";
        todoRow.replaceWith(plain);
        placeCaretIn(plain);
      } else {
        // Non-empty to-do + Enter creates the next checkbox right below
        const { row, span } = makeTodoRow();
        todoRow.after(row);
        placeCaretIn(span);
      }
      emit();
    } else if (e.key === "Backspace" && !text) {
      e.preventDefault();
      const plain = document.createElement("div");
      plain.innerHTML = "<br>";
      todoRow.replaceWith(plain);
      placeCaretIn(plain);
      emit();
    }
  };

  return (
    <div className="scratchpad">
      <div className="scratchpad__toolbar">
        <select
          className="fmt-select"
          aria-label="Text size"
          defaultValue="3"
          onChange={(e) => {
            const v = e.target.value;
            if (v === "h1") exec("formatBlock", "H1");
            else if (v === "h2") exec("formatBlock", "H2");
            else if (v === "h3") exec("formatBlock", "H3");
            else if (v === "small") exec("fontSize", "2");
            else if (v === "large") exec("fontSize", "5");
            else {
              exec("formatBlock", "DIV");
              exec("fontSize", "3");
            }
          }}
        >
          <option value="small">Small</option>
          <option value="3">Normal</option>
          <option value="large">Large</option>
          <option value="h3">Heading 3</option>
          <option value="h2">Heading 2</option>
          <option value="h1">Heading 1</option>
        </select>

        <button type="button" className="fmt-btn state" title="Bold" onMouseDown={(e) => { e.preventDefault(); exec("bold"); }}>
          <strong>B</strong>
        </button>
        <button type="button" className="fmt-btn state" title="Italic" onMouseDown={(e) => { e.preventDefault(); exec("italic"); }}>
          <em>I</em>
        </button>
        <button type="button" className="fmt-btn state" title="Underline" onMouseDown={(e) => { e.preventDefault(); exec("underline"); }}>
          <u>U</u>
        </button>
        <button type="button" className="fmt-btn state" title="Strikethrough" onMouseDown={(e) => { e.preventDefault(); exec("strikeThrough"); }}>
          <s>S</s>
        </button>
        <button type="button" className="fmt-btn state" title="Insert checkbox to-do" onMouseDown={(e) => { e.preventDefault(); insertTodo(); }}>
          ☑ To-do
        </button>
        <button type="button" className="fmt-btn state" title="Bulleted list" onMouseDown={(e) => { e.preventDefault(); exec("insertUnorderedList"); }}>
          • List
        </button>
        <button type="button" className="fmt-btn state" title="Numbered list" onMouseDown={(e) => { e.preventDefault(); exec("insertOrderedList"); }}>
          1. Numbered
        </button>
        <button type="button" className="fmt-btn state" title="Quote" onMouseDown={(e) => { e.preventDefault(); exec("formatBlock", "BLOCKQUOTE"); }}>
          “ Quote
        </button>
      </div>

      <div
        ref={editorRef}
        className="rich-editor"
        contentEditable
        suppressContentEditableWarning
        data-placeholder="Start writing… Use the toolbar above for text size, real checkboxes, numbered lists, and formatting."
        onInput={emit}
        onChange={emit}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}

export function NotesView({
  compactHeader = false,
  active = true,
}: {
  compactHeader?: boolean;
  active?: boolean;
}) {
  const [notes, setNotes] = useState<Note[]>(() => loadNotes());
  const [syncCfg, setSyncCfg] = useState<NotesSyncConfig>(() => loadSyncConfig());
  const [selectedId, setSelectedId] = useState<string | null>(
    () => loadNotes().find((n) => !n.deletedAt)?.id ?? null
  );
  const [search, setSearch] = useState("");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const [addingTag, setAddingTag] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string>("");
  const [syncing, setSyncing] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [mobileShowEditor, setMobileShowEditor] = useState(false);

  // Refresh sync config & task list whenever Notes becomes visible
  useEffect(() => {
    if (!active) return;
    setSyncCfg(loadSyncConfig());
    invoke<Task[]>("get_tasks").then(setTasks).catch(() => {});
  }, [active]);

  const persistNotes = (next: Note[]) => {
    setNotes(next);
    saveNotes(next);
  };

  const handleSync = async (currentNotes = notes, cfg = syncCfg) => {
    if (cfg.mode !== "gdrive") return;
    setSyncing(true);
    setSyncStatus("Syncing…");
    const res = await syncWithGoogleDrive(currentNotes, cfg);
    setSyncing(false);
    setSyncStatus(res.message);
    if (res.notes) setNotes(res.notes);
    if (res.config) setSyncCfg(res.config);
  };

  const visibleNotes = useMemo(() => notes.filter((n) => !n.deletedAt), [notes]);

  const activeNote = useMemo(
    () => visibleNotes.find((n) => n.id === selectedId) ?? null,
    [visibleNotes, selectedId]
  );

  const allTags = useMemo(() => {
    const set = new Set<string>();
    visibleNotes.forEach((n) => n.tags.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [visibleNotes]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleNotes
      .filter((n) => {
        if (tagFilter && !n.tags.includes(tagFilter)) return false;
        if (!q) return true;
        return (
          n.title.toLowerCase().includes(q) ||
          stripHtmlPreview(n.content).toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [visibleNotes, search, tagFilter]);

  const handleCreate = () => {
    const fresh = createNote();
    const next = [fresh, ...notes];
    persistNotes(next);
    setSelectedId(fresh.id);
    setMobileShowEditor(true);
  };

  const updateActive = (patch: Partial<Note>) => {
    if (!activeNote) return;
    const updated: Note = {
      ...activeNote,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    const next = notes.map((n) => (n.id === activeNote.id ? updated : n));
    persistNotes(next);
  };

  const handleDelete = (id: string) => {
    const next = markNoteDeleted(notes, id);
    persistNotes(next);
    if (selectedId === id) {
      const remaining = next.find((n) => !n.deletedAt);
      setSelectedId(remaining?.id ?? null);
      setMobileShowEditor(false);
    }
  };

  const addTagToActive = () => {
    const clean = tagDraft.trim().replace(/^#+/, "").toLowerCase().slice(0, 18);
    if (clean && activeNote && !activeNote.tags.includes(clean)) {
      updateActive({ tags: [...activeNote.tags, clean] });
    }
    setTagDraft("");
    setAddingTag(false);
  };

  return (
    <div className={`${compactHeader ? "" : "page "}notes-view ${mobileShowEditor ? "is-editing" : ""}`}>
      {!compactHeader && (
        <header className="page__header notes-head">
          <div>
            <h1 className="headline-m page__title">Notes</h1>
            <p className="body-m page__subtitle">
              Simple, fast notes — saved{" "}
              {syncCfg.mode === "gdrive" ? "locally & synced to Google Drive" : "locally on this device"}.
            </p>
          </div>
          <div className="notes-head__actions">
            {syncCfg.mode === "gdrive" && (
              <button
                type="button"
                className="btn btn--tonal state"
                disabled={syncing}
                onClick={() => handleSync()}
                title={syncStatus || "Sync notes with Google Drive"}
              >
                <Icon name="revive" size={16} />
                {syncing ? "Syncing…" : "Sync Drive"}
              </button>
            )}
            <button type="button" className="btn btn--tonal state notes-new-btn" onClick={handleCreate}>
              <Icon name="plus" size={18} /> New note
            </button>
          </div>
        </header>
      )}

      {syncStatus && (
        <div className="notes-sync-bar body-s muted" role="status">
          {syncStatus}
        </div>
      )}

      <div className="notes-workspace">
        <aside className="notes-list-pane card">
          <div className="notes-list-pane__top">
            <div className="notes-search">
              <Icon name="search" size={16} />
              <input
                type="search"
                className="notes-search__input"
                placeholder="Search notes…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {compactHeader && (
              <button
                type="button"
                className="btn btn--filled state notes-compact-new"
                onClick={handleCreate}
              >
                <Icon name="plus" size={16} /> New
              </button>
            )}
          </div>

          {allTags.length > 0 && (
            <div className="notes-tags-filter">
              <button
                type="button"
                className={`pick-chip state ${tagFilter === null ? "is-selected" : ""}`}
                aria-pressed={tagFilter === null}
                onClick={() => setTagFilter(null)}
              >
                All
              </button>
              {allTags.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="pick-chip state"
                  aria-pressed={tagFilter === t}
                  onClick={() => setTagFilter(tagFilter === t ? null : t)}
                >
                  #{t}
                </button>
              ))}
            </div>
          )}

          <div className="notes-items">
            {filteredNotes.length === 0 ? (
              <div className="notes-empty">
                <p className="body-m muted">
                  {notes.length === 0 ? "No notes yet. Create your first one!" : "No matching notes."}
                </p>
              </div>
            ) : (
              filteredNotes.map((n) => {
                const active = n.id === selectedId;
                return (
                  <button
                    key={n.id}
                    type="button"
                    className={`note-card state ${active ? "is-active" : ""}`}
                    onClick={() => {
                      setSelectedId(n.id);
                      setMobileShowEditor(true);
                    }}
                  >
                    <div className="note-card__head">
                      <span className="title-s note-card__title">
                        {n.pinned && <span className="note-card__pin" title="Pinned">★ </span>}
                        {n.title.trim() || "Untitled note"}
                      </span>
                    </div>
                    <p className="body-s muted note-card__preview">
                      {stripHtmlPreview(n.content).slice(0, 85) || "Empty note"}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <section className="notes-editor-pane card">
          {!activeNote ? (
            <div className="notes-editor-empty">
              <Icon name="notes" size={36} />
              <h2 className="title-m">Pick a note or start a fresh one</h2>
              <p className="body-m muted">
                Format text sizes, real checkboxes, numbered lists, and link notes to your tasks.
              </p>
              <button type="button" className="btn btn--filled state" onClick={handleCreate}>
                <Icon name="plus" size={18} /> Create note
              </button>
            </div>
          ) : (
            <>
              <div className="notes-editor__bar">
                <button
                  type="button"
                  className="btn btn--tonal state notes-mobile-back"
                  onClick={() => setMobileShowEditor(false)}
                >
                  ← Notes
                </button>
                <span className="body-s muted">
                  Updated {new Date(activeNote.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
                <div className="notes-editor__actions">
                  <button
                    type="button"
                    className={`icon-btn state ${activeNote.pinned ? "is-pinned" : ""}`}
                    title={activeNote.pinned ? "Unpin note" : "Pin note"}
                    aria-label={activeNote.pinned ? "Unpin note" : "Pin note"}
                    onClick={() => updateActive({ pinned: !activeNote.pinned })}
                  >
                    ★
                  </button>
                  <button
                    type="button"
                    className="icon-btn state"
                    title="Export as Markdown (.md)"
                    aria-label="Export as Markdown"
                    onClick={() => exportNoteAsMarkdown(activeNote)}
                  >
                    <Icon name="folder" size={18} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn state"
                    title="Delete note"
                    aria-label="Delete note"
                    onClick={() => handleDelete(activeNote.id)}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                </div>
              </div>

              <input
                className="notes-title-input"
                placeholder="Note title…"
                value={activeNote.title}
                onChange={(e) => updateActive({ title: e.target.value })}
              />

              <div className="notes-meta-row">
                <div className="notes-tags-inline">
                  {activeNote.tags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className="pick-chip state"
                      title="Click to remove tag"
                      onClick={() =>
                        updateActive({ tags: activeNote.tags.filter((x) => x !== t) })
                      }
                    >
                      #{t} ×
                    </button>
                  ))}
                  {addingTag ? (
                    <span className="pick-chip pick-chip--input">
                      #
                      <input
                        autoFocus
                        className="pick-chip__field"
                        placeholder="tag"
                        value={tagDraft}
                        onChange={(e) => setTagDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addTagToActive();
                          } else if (e.key === "Escape") {
                            setTagDraft("");
                            setAddingTag(false);
                          }
                        }}
                        onBlur={addTagToActive}
                      />
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="pick-chip pick-chip--new state"
                      onClick={() => setAddingTag(true)}
                    >
                      <Icon name="plus" size={12} /> Tag
                    </button>
                  )}
                </div>

                {tasks.length > 0 && (
                  <select
                    className="notes-task-link"
                    aria-label="Link to a task"
                    value={activeNote.linkedTaskId ?? ""}
                    onChange={(e) =>
                      updateActive({ linkedTaskId: e.target.value || null })
                    }
                  >
                    <option value="">Link to task…</option>
                    {tasks
                      .filter((t) => !t.archived)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.done ? "✓ " : ""}
                          {t.title}
                        </option>
                      ))}
                  </select>
                )}
              </div>

              <div className="notes-editor__body">
                <RichNoteEditor
                  noteId={activeNote.id}
                  content={activeNote.content}
                  onChange={(content) => updateActive({ content })}
                />
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
