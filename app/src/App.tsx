import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Sample } from "./components/StripChart";
import { LiveSnapshot, Settings } from "./types";
import { PanelView } from "./views/Panel";
import { TasksView } from "./views/Tasks";
import { NotesView } from "./views/Notes";
import { LogView } from "./views/Log";
import { SettingsView } from "./views/Settings";
import { CommandPalette, openPalette } from "./components/CommandPalette";
import { Onboarding } from "./components/Onboarding";
import { Icon } from "./components/Icon";
import { Overlay } from "./overlay/Overlay";
import { IS_MOBILE } from "./platform";
import { initReminders, syncReminders, syncTaskReminders } from "./mobile/reminders";
import { UpdateBanner } from "./components/UpdateBanner";
import { startUpdateChecks } from "./update";
import { PickToday } from "./components/PickToday";
import { localDate } from "./taskTime";
import "./App.css";

type Tab = "panel" | "tasks" | "notes" | "log" | "settings";

const NAV: { tab: Tab; label: string; icon: string }[] = IS_MOBILE
  ? [
      { tab: "panel", label: "Today", icon: "today" },
      { tab: "tasks", label: "Tasks", icon: "tasks" },
      { tab: "log", label: "Journey", icon: "journey" },
      { tab: "settings", label: "Settings", icon: "settings" },
    ]
  : [
      { tab: "panel", label: "Today", icon: "today" },
      { tab: "tasks", label: "Tasks", icon: "tasks" },
      { tab: "notes", label: "Notes", icon: "notes" },
      { tab: "log", label: "Journey", icon: "journey" },
      { tab: "settings", label: "Settings", icon: "settings" },
    ];

/* Variable reward: the same action never gets the same thank-you twice in a
   row. Small surprise is what makes a habit feel good instead of nagging. */
const CHEERS = [
  "Nice one. Your eyes say thanks.",
  "Break banked. That's how a good day is built.",
  "Look at you, taking care of yourself.",
  "Fresh reset. Back at it whenever you're ready.",
  "Another one in the jar.",
  "Smooth. Your future self is grateful.",
  "That's the rhythm. Keep it rolling.",
];

export default function App() {
  const [activeTab, setActiveTabState] = useState<Tab>("panel");
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  // Bumped when tasks change outside the Tasks view, so it reloads.
  const [taskVersion, setTaskVersion] = useState(0);
  // Set briefly when the widget's + button opened the app.
  const [focusAdd, setFocusAdd] = useState(false);
  // Mobile combines Tasks and Notes into one tab with a quick toggle.
  const [mobileWorkMode, setMobileWorkMode] = useState<"tasks" | "notes">("tasks");

  const mainRef = useRef<HTMLElement>(null);
  const setActiveTab = (tab: Tab) => {
    setActiveTabState(tab);
    // One scroll box holds every view, so a new tab would open at the old
    // tab's scroll depth. Each tab starts at the top.
    mainRef.current?.scrollTo({ top: 0 });
    invoke("set_last_view", { view: tab }).catch(() => {});
  };

  // Keep chart samples across view switches within the session.
  const samplesRef = useRef<Sample[]>([]);
  const [samples, setSamples] = useState<Sample[]>([]);
  const lastMinuteRef = useRef<number>(-1);
  const takenRef = useRef<number | null>(null);
  const cheerRef = useRef(-1);
  const taskSyncRef = useRef(0);

  useEffect(() => {
    if (IS_MOBILE) initReminders();
    invoke<LiveSnapshot>("get_snapshot").then(setSnapshot).catch(() => {});
    invoke<Settings>("get_settings")
      .then((cfg) => {
        setSettings(cfg);
        const saved = cfg.last_view as Tab;
        if (["panel", "tasks", "notes", "log", "settings"].includes(saved)) {
          setActiveTabState(IS_MOBILE && saved === "notes" ? "tasks" : saved);
        }
      })
      .catch(() => {});

    const unlisten = listen<LiveSnapshot>("tick", (event) => {
      const snap = event.payload;
      setSnapshot(snap);
      if (IS_MOBILE) {
        syncReminders(snap);
        if (++taskSyncRef.current % 10 === 1) syncTaskReminders();
      }

      const now = new Date();
      const currentMinute = now.getHours() * 60 + now.getMinutes();
      const isBreak =
        snap.eyes_channel.phase === "active" || snap.move_channel.phase === "active";
      const isAway = snap.idle_secs >= 300;
      const kind: Sample["kind"] = isBreak ? "break" : isAway ? "away" : "active";
      const intensity = Math.max(0, 1 - Math.min(1, snap.idle_secs / 60));

      if (currentMinute !== lastMinuteRef.current) {
        lastMinuteRef.current = currentMinute;
        samplesRef.current = [...samplesRef.current, { minute: currentMinute, intensity, kind }];
        setSamples(samplesRef.current);
      } else if (samplesRef.current.length > 0) {
        const i = samplesRef.current.length - 1;
        const prev = samplesRef.current[i];
        samplesRef.current[i] = {
          ...prev,
          intensity: Math.max(prev.intensity, intensity),
          kind: isBreak ? "break" : isAway ? "away" : prev.kind,
        };
        setSamples([...samplesRef.current]);
      }

      // Celebrate each break the moment it's credited.
      const taken = snap.day_state.eye_breaks_taken + snap.day_state.move_breaks_taken;
      if (takenRef.current !== null && taken > takenRef.current) {
        let next = Math.floor(Math.random() * CHEERS.length);
        if (next === cheerRef.current) next = (next + 1) % CHEERS.length;
        cheerRef.current = next;
        setToast({ id: Date.now(), text: CHEERS[next] });
      }
      takenRef.current = taken;
    });

    // Tasks ticked off on the phone widget.
    const unlistenTasks = listen("tasks-changed", () => setTaskVersion((v) => v + 1));

    return () => {
      unlisten.then((fn) => fn());
      unlistenTasks.then((fn) => fn());
    };
  }, []);

  // The widget's + button opens the app and leaves an "add" request behind.
  useEffect(() => {
    if (!IS_MOBILE) return;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      invoke<string>("widget_take_action")
        .then((action) => {
          if (action !== "add") return;
          setActiveTab("tasks");
          setMobileWorkMode("tasks");
          setFocusAdd(true);
          window.setTimeout(() => setFocusAdd(false), 800);
        })
        .catch(() => {});
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);

  // Background update checks, unless turned off in Settings.
  const checkUpdates = settings?.check_updates;
  useEffect(() => {
    if (!checkUpdates || import.meta.env.DEV) return;
    return startUpdateChecks();
  }, [checkUpdates]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    document.documentElement.setAttribute(
      "data-accent",
      settings?.theme_accent || "instrument"
    );
  }, [settings?.theme_accent]);

  const nowMinute = new Date().getHours() * 60 + new Date().getMinutes();
  // Phones have no overlay windows: the break screen is drawn in the app.
  const breakRunning =
    snapshot?.eyes_channel.phase === "active" || snapshot?.move_channel.phase === "active";

  return (
    <div className="app-shell">
      <div className="ambient" aria-hidden="true">
        <span className="ambient__blob ambient__blob--a" />
        <span className="ambient__blob ambient__blob--b" />
      </div>

      <nav className="rail" aria-label="Main">
        <div className="rail__brand" aria-hidden="true">
          <span className="rail__logo">
            {/* The app icon's leaf (src-tauri/icons/source/breather-tile.svg). */}
            <svg className="rail__leaf" viewBox="0 0 1024 1024" width="30" height="30">
              <g transform="rotate(45 512 512)">
                <path d="M512 788 C 316 690 320 378 512 236 C 708 372 704 712 512 788 Z" fill="var(--md-primary)" />
                <path d="M512 742 C 456 610 570 448 512 300" fill="none" stroke="var(--md-surface-container-lowest)" strokeWidth="44" strokeLinecap="round" />
                <path d="M512 786 L 512 846" fill="none" stroke="var(--md-primary)" strokeWidth="44" strokeLinecap="round" />
              </g>
            </svg>
          </span>
        </div>

        <div className="rail__items">
          {NAV.map(({ tab, label, icon }) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                className={`rail__item ${active ? "is-active" : ""}`}
                aria-current={active ? "page" : undefined}
                onClick={() => setActiveTab(tab)}
              >
                <span className="rail__indicator state">
                  <Icon name={icon} size={22} />
                </span>
                <span className="rail__label label-m">{label}</span>
              </button>
            );
          })}
        </div>

        {!IS_MOBILE && <button
          type="button"
          className="rail__search icon-btn state"
          onClick={openPalette}
          aria-label="Open command palette (Ctrl+K)"
          title="Command palette · Ctrl+K"
        >
          <Icon name="search" size={20} />
        </button>}
      </nav>

      <main className="view-container" ref={mainRef}>
        <div className={`tab-pane ${activeTab === "panel" ? "is-active" : ""}`} aria-hidden={activeTab !== "panel"}>
          <PanelView
            snapshot={snapshot}
            settings={settings}
            samples={samples}
            nowMinute={nowMinute}
          />
        </div>

        <div className={`tab-pane ${activeTab === "tasks" ? "is-active" : ""}`} aria-hidden={activeTab !== "tasks"}>
          {IS_MOBILE ? (
            <div className="page">
              <div className="mobile-work-switch" role="tablist" aria-label="Tasks or Notes">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileWorkMode === "tasks"}
                  className={`mobile-work-switch__btn state ${mobileWorkMode === "tasks" ? "is-active" : ""}`}
                  onClick={() => setMobileWorkMode("tasks")}
                >
                  <Icon name="tasks" size={16} /> Tasks
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileWorkMode === "notes"}
                  className={`mobile-work-switch__btn state ${mobileWorkMode === "notes" ? "is-active" : ""}`}
                  onClick={() => setMobileWorkMode("notes")}
                >
                  <Icon name="notes" size={16} /> Notes
                </button>
              </div>
              <div className={`tab-pane ${mobileWorkMode === "tasks" ? "is-active" : ""}`}>
                <TasksView key={taskVersion} settings={settings} autoFocusAdd={focusAdd} />
              </div>
              <div className={`tab-pane ${mobileWorkMode === "notes" ? "is-active" : ""}`}>
                <NotesView compactHeader active={activeTab === "tasks" && mobileWorkMode === "notes"} />
              </div>
            </div>
          ) : (
            <TasksView key={taskVersion} settings={settings} autoFocusAdd={focusAdd} />
          )}
        </div>

        {!IS_MOBILE && (
          <div className={`tab-pane ${activeTab === "notes" ? "is-active" : ""}`} aria-hidden={activeTab !== "notes"}>
            <NotesView active={activeTab === "notes"} />
          </div>
        )}

        <div className={`tab-pane ${activeTab === "log" ? "is-active" : ""}`} aria-hidden={activeTab !== "log"}>
          <LogView active={activeTab === "log"} />
        </div>

        <div className={`tab-pane ${activeTab === "settings" ? "is-active" : ""}`} aria-hidden={activeTab !== "settings"}>
          <SettingsView settings={settings} onSettingsUpdated={setSettings} />
        </div>
      </main>

      {toast && (
        <div key={toast.id} className="snackbar" role="status">
          <span className="snackbar__icon">
            <Icon name="sparkle" size={18} />
          </span>
          <span className="body-m">{toast.text}</span>
        </div>
      )}

      {IS_MOBILE && breakRunning && (
        <div className="mobile-break">
          <Overlay embedded />
        </div>
      )}

      {!breakRunning && <UpdateBanner />}

      <CommandPalette onNavigate={(tab) => setActiveTab(tab as Tab)} />
      {settings && !settings.onboarded && (
        <Onboarding settings={settings} onComplete={setSettings} />
      )}
      {settings && settings.onboarded && settings.last_pick_date !== localDate() && !breakRunning && (
        <PickToday
          settings={settings}
          onDone={(s) => {
            setSettings(s);
            setTaskVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}
