import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Icon } from "./Icon";
import { IS_MOBILE } from "../platform";
import "./CommandPalette.css";

type Command = {
  id: string;
  label: string;
  icon: string;
  hint?: string;
  run: () => void;
};

const OPEN_EVENT = "cadence:open-palette";

/** Lets any button open the palette, not just Ctrl+K. */
export function openPalette() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export function CommandPalette({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const commands: Command[] = [
    { id: "break-now", label: "Take a break now", icon: "coffee", hint: "Ctrl+Alt+B", run: () => { invoke("take_break_now", { channel: "eyes" }).catch(() => {}); } },
    { id: "start-focus", label: "Start focus session", icon: "play", hint: "Ctrl+Alt+F", run: () => { invoke("start_focus").catch(() => {}); } },
    { id: "stop-focus", label: "Finish focus session", icon: "stop", run: () => { invoke("stop_focus").catch(() => {}); } },
    { id: "nav-panel", label: "Go to Today", icon: "today", run: () => onNavigate("panel") },
    { id: "nav-tasks", label: "Go to Tasks", icon: "tasks", run: () => onNavigate("tasks") },
    ...(!IS_MOBILE ? [{ id: "nav-notes", label: "Go to Notes", icon: "notes", run: () => onNavigate("notes") }] : []),
    { id: "nav-log", label: "Go to Journey", icon: "journey", run: () => onNavigate("log") },
    { id: "nav-settings", label: "Go to Settings", icon: "settings", run: () => onNavigate("settings") },
  ];

  const filtered = commands.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => {
    const open = () => {
      setIsOpen(true);
      setQuery("");
      setSelectedIndex(0);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, open);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, open);
    };
  }, []);

  useEffect(() => {
    if (isOpen) inputRef.current?.focus();
  }, [isOpen]);

  useEffect(() => setSelectedIndex(0), [query]);

  useEffect(() => {
    const el = listRef.current?.children[selectedIndex] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const close = () => setIsOpen(false);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((p) => Math.min(p + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((p) => Math.max(p - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const cmd = filtered[selectedIndex];
      if (cmd) {
        cmd.run();
        close();
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div className="palette-backdrop" onClick={close}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="palette__search">
          <Icon name="search" size={20} />
          <input
            ref={inputRef}
            className="palette__input body-l"
            placeholder="What would you like to do?"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            aria-label="Search commands"
          />
          <kbd className="palette__kbd label-s">Esc</kbd>
        </div>
        <div className="palette__list" ref={listRef} role="listbox">
          {filtered.length > 0 ? (
            filtered.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                role="option"
                aria-selected={idx === selectedIndex}
                className={`palette__item state ${idx === selectedIndex ? "is-selected" : ""}`}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => {
                  cmd.run();
                  close();
                }}
              >
                <span className="palette__item-icon">
                  <Icon name={cmd.icon} size={18} />
                </span>
                <span className="body-l palette__item-label">{cmd.label}</span>
                {cmd.hint && <kbd className="palette__kbd label-s">{cmd.hint}</kbd>}
              </button>
            ))
          ) : (
            <div className="palette__empty body-m muted">Nothing matches “{query}”.</div>
          )}
        </div>
      </div>
    </div>
  );
}
