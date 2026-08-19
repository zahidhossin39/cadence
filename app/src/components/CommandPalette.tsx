import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./CommandPalette.css";

type Command = {
  id: string;
  label: string;
  run: () => void;
};

type CommandPaletteProps = {
  onNavigate: (tab: string) => void;
};

export function CommandPalette({ onNavigate }: CommandPaletteProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const commands: Command[] = [
    { id: "break-now", label: "Take a break now", run: () => { invoke("take_break_now", { channel: "eyes" }).catch(() => {}); } },
    { id: "start-focus", label: "Start focus session", run: () => { invoke("start_focus").catch(() => {}); } },
    { id: "stop-focus", label: "Stop focus session", run: () => { invoke("stop_focus").catch(() => {}); } },
    { id: "nav-panel", label: "Go to Panel", run: () => onNavigate("panel") },
    { id: "nav-tasks", label: "Go to Tasks", run: () => onNavigate("tasks") },
    { id: "nav-log", label: "Go to Log", run: () => onNavigate("log") },
    { id: "nav-settings", label: "Go to Settings", run: () => onNavigate("settings") },
  ];

  const filteredCommands = commands.filter((cmd) =>
    cmd.label.toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen(true);
        setQuery("");
        setSelectedIndex(0);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, []);

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
    }
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const close = () => setIsOpen(false);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        prev < filteredCommands.length - 1 ? prev + 1 : prev
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : prev));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const cmd = filteredCommands[selectedIndex];
      if (cmd) {
        cmd.run();
        close();
      }
    }
  };

  useEffect(() => {
    if (listRef.current && filteredCommands.length > 0) {
      const activeEl = listRef.current.children[selectedIndex] as HTMLElement;
      if (activeEl) {
        activeEl.scrollIntoView({ block: "nearest" });
      }
    }
  }, [selectedIndex, filteredCommands.length]);

  if (!isOpen) return null;

  return (
    <div className="palette-backdrop" onClick={close}>
      <div
        className="palette-card"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          className="palette-input"
          placeholder="Type a command..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <div className="palette-list" ref={listRef}>
          {filteredCommands.length > 0 ? (
            filteredCommands.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                className={`palette-item ${idx === selectedIndex ? "is-selected" : ""}`}
                onClick={() => {
                  cmd.run();
                  close();
                }}
              >
                {cmd.label}
              </button>
            ))
          ) : (
            <div className="palette-empty legend">NO COMMANDS FOUND</div>
          )}
        </div>
      </div>
    </div>
  );
}
