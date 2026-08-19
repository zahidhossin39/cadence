import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Annunciator, Lamp, LampState } from "./components/Annunciator";
import { Sample } from "./components/StripChart";
import { LiveSnapshot, Settings } from "./types";
import { PanelView } from "./views/Panel";
import { TasksView } from "./views/Tasks";
import { LogView } from "./views/Log";
import { SettingsView } from "./views/Settings";
import { CommandPalette } from "./components/CommandPalette";
import { Onboarding } from "./components/Onboarding";
import "./App.css";

type Tab = "panel" | "tasks" | "log" | "settings";

function formatMmSs(secs: number): string {
  const total = Math.max(0, Math.floor(secs));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/* The engine's phase names are internal. The panel reads in annunciator
   language, which is what the user actually has to scan at a glance. */
const PHASE_LABEL: Record<string, string> = {
  counting: "NOMINAL",
  due: "DUE NOW",
  waiting_for_seam: "AWAITING PAUSE",
  glow: "STANDBY",
  banner: "STANDBY",
  dim: "IMMINENT",
  active: "IN BREAK",
  verifying: "VERIFYING",
  complete: "CLEARED",
  skipped: "SKIPPED",
};

const ESCALATING = ["due", "waiting_for_seam", "glow", "banner"];

function phaseLabel(phase: string): string {
  return PHASE_LABEL[phase] ?? phase.toUpperCase().replace(/_/g, " ");
}

export default function App() {
  const [activeTab, setActiveTabState] = useState<Tab>("panel");

  // Reopen on whatever the user was last looking at.
  const setActiveTab = (tab: Tab) => {
    setActiveTabState(tab);
    invoke("set_last_view", { view: tab }).catch(() => {});
  };
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);

  // Keep strip chart samples persistent across view switches within the session
  const samplesRef = useRef<Sample[]>([]);
  const [samples, setSamples] = useState<Sample[]>([]);
  const lastMinuteRef = useRef<number>(-1);

  // Initial fetch on mount
  useEffect(() => {
    invoke<LiveSnapshot>("get_snapshot")
      .then(setSnapshot)
      .catch(() => {});
    invoke<Settings>("get_settings")
      .then((cfg) => {
        setSettings(cfg);
        const saved = cfg.last_view as Tab;
        if (["panel", "tasks", "log", "settings"].includes(saved)) {
          setActiveTabState(saved);
        }
      })
      .catch(() => {});

    const unlisten = listen<LiveSnapshot>("tick", (event) => {
      const snap = event.payload;
      setSnapshot(snap);

      // Accumulate sample per minute
      const now = new Date();
      const currentMinute = now.getHours() * 60 + now.getMinutes();

      const isBreak =
        snap.eyes_channel.phase === "active" ||
        snap.move_channel.phase === "active";
      const isAway = snap.idle_secs >= 300;
      const kind: "active" | "break" | "away" = isBreak
        ? "break"
        : isAway
        ? "away"
        : "active";
      const intensity = Math.max(0, 1 - Math.min(1, snap.idle_secs / 60));

      if (currentMinute !== lastMinuteRef.current) {
        lastMinuteRef.current = currentMinute;
        const newSample: Sample = {
          minute: currentMinute,
          intensity,
          kind,
        };
        const updated = [...samplesRef.current, newSample];
        samplesRef.current = updated;
        setSamples(updated);
      } else {
        // Update existing sample for current minute
        if (samplesRef.current.length > 0) {
          const lastIndex = samplesRef.current.length - 1;
          samplesRef.current[lastIndex] = {
            ...samplesRef.current[lastIndex],
            intensity: Math.max(samplesRef.current[lastIndex].intensity, intensity),
            kind: isBreak ? "break" : isAway ? "away" : samplesRef.current[lastIndex].kind,
          };
          setSamples([...samplesRef.current]);
        }
      }
    });

    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (settings) {
      document.documentElement.setAttribute(
        "data-accent",
        settings.theme_accent || "instrument"
      );
    }
  }, [settings?.theme_accent]);

  const eyeInterval = settings?.eye_interval_secs ?? 1200;
  const moveInterval = settings?.move_interval_secs ?? 1800;

  // Lamp 1: EYES
  const eyesRem = snapshot?.eyes_channel.seconds_remaining ?? eyeInterval;
  const eyesPhase = snapshot?.eyes_channel.phase ?? "counting";
  let eyesState: LampState = "nominal";
  if (eyesPhase === "dim" || eyesPhase === "active") eyesState = "warning";
  else if (ESCALATING.includes(eyesPhase)) eyesState = "caution";
  else if (eyesRem <= eyeInterval * 0.25) eyesState = "advisory";

  const eyesLit = eyesState !== "nominal";
  const eyesElapsed = Math.max(0, eyeInterval - eyesRem);
  const eyesProgress = eyeInterval > 0 ? eyesElapsed / eyeInterval : 0;

  // Lamp 2: MOVE
  const moveRem = snapshot?.move_channel.seconds_remaining ?? moveInterval;
  const movePhase = snapshot?.move_channel.phase ?? "counting";
  let moveState: LampState = "nominal";
  if (movePhase === "dim" || movePhase === "active") moveState = "warning";
  else if (ESCALATING.includes(movePhase)) moveState = "caution";
  else if (moveRem <= moveInterval * 0.25) moveState = "advisory";

  const moveLit = moveState !== "nominal";
  const moveElapsed = Math.max(0, moveInterval - moveRem);
  const moveProgress = moveInterval > 0 ? moveElapsed / moveInterval : 0;

  // Lamp 3: FATIGUE
  const fatigue = snapshot?.fatigue;
  const fatigueScore = fatigue ? Math.round(fatigue.score) : 0;
  const confident = fatigue?.confident ?? false;
  let fatigueStatus = "LOW";
  let fatigueState: LampState = "nominal";

  if (!confident) {
    fatigueStatus = "SAMPLING";
    fatigueState = "nominal";
  } else if (fatigueScore >= 70) {
    fatigueStatus = "HIGH";
    fatigueState = "warning";
  } else if (fatigueScore >= 40) {
    fatigueStatus = "RISING";
    fatigueState = "caution";
  }

  const fatigueLit = confident && fatigueScore >= 40;

  // Lamp 4: FOCUS
  const focusSession = snapshot?.focus_session ?? null;
  const focusVal = focusSession
    ? formatMmSs(focusSession.duration_secs)
    : "--:--";
  const focusStatus = focusSession ? "RUNNING" : "IDLE";
  const focusLit = focusSession !== null;

  // Lamp 5: BATTERY
  const battery = Math.round(snapshot?.battery ?? 100);
  let batteryStatus = "CHARGED";
  let batteryState: LampState = "nominal";
  if (battery < 25) {
    batteryStatus = "LOW";
    batteryState = "warning";
  } else if (battery <= 60) {
    batteryStatus = "DRAINING";
    batteryState = "caution";
  }

  const nowMinute =
    new Date().getHours() * 60 + new Date().getMinutes();

  return (
    <div className="app-shell">
      <nav className="rail">
        <button
          type="button"
          className={`rail__item ${activeTab === "panel" ? "is-active" : ""}`}
          onClick={() => setActiveTab("panel")}
        >
          {activeTab === "panel" && <span className="rail__bar" />}
          <svg
            className="rail__icon"
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="square"
          >
            <rect x="2" y="2" width="14" height="14" />
            <line x1="9" y1="2" x2="9" y2="16" />
            <line x1="2" y1="9" x2="16" y2="9" />
          </svg>
          <span className="legend rail__label">PANEL</span>
        </button>

        <button
          type="button"
          className={`rail__item ${activeTab === "tasks" ? "is-active" : ""}`}
          onClick={() => setActiveTab("tasks")}
        >
          {activeTab === "tasks" && <span className="rail__bar" />}
          <svg
            className="rail__icon"
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="square"
          >
            <rect x="2.5" y="2.5" width="13" height="13" />
            <path d="M6 6h6M6 9h6M6 12h4" />
          </svg>
          <span className="legend rail__label">TASKS</span>
        </button>

        <button
          type="button"
          className={`rail__item ${activeTab === "log" ? "is-active" : ""}`}
          onClick={() => setActiveTab("log")}
        >
          {activeTab === "log" && <span className="rail__bar" />}
          <svg
            className="rail__icon"
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="square"
          >
            <line x1="2" y1="4" x2="16" y2="4" />
            <line x1="2" y1="9" x2="16" y2="9" />
            <line x1="2" y1="14" x2="16" y2="14" />
            <line x1="6" y1="2" x2="6" y2="16" />
          </svg>
          <span className="legend rail__label">LOG</span>
        </button>

        <button
          type="button"
          className={`rail__item ${activeTab === "settings" ? "is-active" : ""}`}
          onClick={() => setActiveTab("settings")}
        >
          {activeTab === "settings" && <span className="rail__bar" />}
          <svg
            className="rail__icon"
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="square"
          >
            <circle cx="9" cy="9" r="3" />
            <path d="M9 1v2M9 15v2M1 9h2M15 9h2M3.34 3.34l1.42 1.42M13.24 13.24l1.42 1.42M3.34 14.66l1.42-1.42M13.24 4.76l1.42-1.42" />
          </svg>
          <span className="legend rail__label">SETTINGS</span>
        </button>
      </nav>

      <div className="main-column">
        <Annunciator>
          <Lamp
            legend="EYES"
            value={formatMmSs(eyesRem)}
            status={phaseLabel(eyesPhase)}
            state={eyesState}
            lit={eyesLit}
            progress={eyesProgress}
            onClick={() => setActiveTab("panel")}
          />
          <Lamp
            legend="MOVE"
            value={formatMmSs(moveRem)}
            status={phaseLabel(movePhase)}
            state={moveState}
            lit={moveLit}
            progress={moveProgress}
            onClick={() => setActiveTab("panel")}
          />
          <Lamp
            legend="FATIGUE"
            value={fatigueScore.toString()}
            unit="IDX"
            status={fatigueStatus}
            state={fatigueState}
            lit={fatigueLit}
            onClick={() => setActiveTab("panel")}
          />
          <Lamp
            legend="FOCUS"
            value={focusVal}
            status={focusStatus}
            state="nominal"
            lit={focusLit}
            onClick={() => setActiveTab("panel")}
          />
          <Lamp
            legend="BATTERY"
            value={battery.toString()}
            unit="%"
            status={batteryStatus}
            state={batteryState}
            lit={true}
          />
        </Annunciator>

        <main className="view-container">
          <div key={activeTab} className="view-transition">
            {activeTab === "panel" && (
              <PanelView
                snapshot={snapshot}
                settings={settings}
                samples={samples}
                nowMinute={nowMinute}
              />
            )}
            {activeTab === "tasks" && <TasksView settings={settings} />}
            {activeTab === "log" && <LogView />}
            {activeTab === "settings" && (
              <SettingsView
                settings={settings}
                onSettingsUpdated={(newSet) => setSettings(newSet)}
              />
            )}
          </div>
        </main>
      </div>
      <CommandPalette onNavigate={(tab) => setActiveTab(tab as Tab)} />
      {settings && !settings.onboarded && (
        <Onboarding settings={settings} onComplete={(newSettings) => setSettings(newSettings)} />
      )}
    </div>
  );
}
