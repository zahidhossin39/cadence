import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Toggle } from "../components/Toggle";
import { Field } from "../components/Field";
import { Settings } from "../types";
import "./Settings.css";

type SettingsViewProps = {
  settings: Settings | null;
  onSettingsUpdated: (newSettings: Settings) => void;
};

export function SettingsView({
  settings,
  onSettingsUpdated,
}: SettingsViewProps) {
  const [localSettings, setLocalSettings] = useState<Settings | null>(settings);
  const [savedBanner, setSavedBanner] = useState(false);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    setLocalSettings(settings);
  }, [settings]);

  const saveSettings = (updated: Settings) => {
    setLocalSettings(updated);
    onSettingsUpdated(updated);
    invoke("set_settings", { settings: updated })
      .then(() => {
        setSavedBanner(true);
        if (saveTimer.current) window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => {
          setSavedBanner(false);
        }, 1800);
      })
      .catch(() => {});
  };

  const handleSecsToMinsChange = (key: keyof Settings, mins: number) => {
    if (!localSettings) return;
    const secs = Math.max(0, Math.round(mins * 60));
    saveSettings({ ...localSettings, [key]: secs });
  };

  const handleSecsChange = (key: keyof Settings, secs: number) => {
    if (!localSettings) return;
    saveSettings({ ...localSettings, [key]: Math.max(0, Math.round(secs)) });
  };

  const handleValueChange = (key: keyof Settings, value: any) => {
    if (!localSettings) return;
    saveSettings({ ...localSettings, [key]: value });
  };

  const handlePickVault = () => {
    invoke<string | null>("pick_vault_folder")
      .then((path) => {
        if (path && localSettings) {
          invoke("set_vault_path", { path }).catch(() => {});
          saveSettings({ ...localSettings, vault_path: path });
        }
      })
      .catch(() => {});
  };

  if (!localSettings) {
    return (
      <div className="settings-view">
        <div className="settings-loading legend">LOADING SETTINGS...</div>
      </div>
    );
  }

  const secToMin = (secs: number) => Number((secs / 60).toFixed(1));

  return (
    <div className="settings-view">
      <div className="settings-header">
        <span className="legend">Settings</span>
        {savedBanner && <span className="settings-saved legend">SAVED</span>}
      </div>

      {/* BREAK TIMING */}
      <section className="settings-section panel">
        <div className="settings-section__head">
          <span className="legend">Break timing</span>
        </div>
        <div className="settings-section__body">
          <Field
            id="eye_interval"
            label="EYE REST INTERVAL"
            value={secToMin(localSettings.eye_interval_secs)}
            unit="MIN"
            step={0.5}
            min={1}
            helpText="The 20-20-20 rule is a common guideline but the evidence is mixed, so the interval is adjustable."
            onChange={(m) => handleSecsToMinsChange("eye_interval_secs", m)}
          />

          <Field
            id="eye_break"
            label="EYE REST DURATION"
            value={localSettings.eye_break_secs}
            unit="SEC"
            step={5}
            min={10}
            helpText="How long each eye rest lasts. Short is fine — the point is looking away, not the clock."
            onChange={(v) => handleSecsChange("eye_break_secs", v)}
          />

          <Field
            id="move_interval"
            label="MOVEMENT BREAK INTERVAL"
            value={secToMin(localSettings.move_interval_secs)}
            unit="MIN"
            step={1}
            min={1}
            helpText="How long you work before being asked to get up. Uninterrupted sitting past 30 minutes is the part the research actually flags."
            onChange={(m) => handleSecsToMinsChange("move_interval_secs", m)}
          />

          <Field
            id="move_break"
            label="MOVEMENT BREAK DURATION"
            value={secToMin(localSettings.move_break_secs)}
            unit="MIN"
            step={0.5}
            min={0.5}
            helpText="How long a movement break runs. Long enough to actually stand up and walk somewhere."
            onChange={(m) => handleSecsToMinsChange("move_break_secs", m)}
          />

          <Field
            id="daily_break_goal"
            label="DAILY BREAK GOAL"
            value={localSettings.daily_break_goal}
            unit="BREAKS"
            step={1}
            min={1}
            helpText="How many breaks a full day looks like. Used by the progress rings to show your daily completion."
            onChange={(v) => handleValueChange("daily_break_goal", v)}
          />
        </div>
      </section>

      {/* INTERRUPTION */}
      <section className="settings-section panel">
        <div className="settings-section__head">
          <span className="legend">Interruption</span>
        </div>
        <div className="settings-section__body">
          <div className="privacy-note">
            <span className="legend privacy-note__title">Privacy</span>
            <p className="privacy-note__text">
              Cadence measures the rhythm of your typing — the gaps between keys and how often you hit backspace — to work out when you are getting tired. Which keys you press is never read, never stored, and never written anywhere. There is no account and no network call; nothing leaves this machine.
            </p>
          </div>

          <Toggle
            id="adaptive_fatigue"
            label="ADAPTIVE FATIGUE DETECTION"
            checked={localSettings.adaptive_fatigue}
            helpText="Brings breaks forward by up to a quarter when your typing rhythm says you are getting tired."
            onChange={(val) => handleValueChange("adaptive_fatigue", val)}
          />

          <Field
            id="seam_max_defer"
            label="MAX SEAM DEFERRAL"
            value={secToMin(localSettings.seam_max_defer_secs)}
            unit="MIN"
            step={0.5}
            helpText="The longest a break will wait for a good moment. Once this runs out it interrupts anyway."
            onChange={(m) => handleSecsToMinsChange("seam_max_defer_secs", m)}
          />

          <Field
            id="seam_typing_pause"
            label="TYPING PAUSE COUNTS AS A GAP"
            value={localSettings.seam_typing_pause_secs}
            unit="SEC"
            step={1}
            min={3}
            helpText="How long you have to stop typing before the app treats it as a natural gap to interrupt in."
            onChange={(v) => handleSecsChange("seam_typing_pause_secs", v)}
          />

          <Field
            id="escalation_glow"
            label="EDGE GLOW LEAD TIME"
            value={localSettings.escalation_glow_secs}
            unit="SEC"
            step={10}
            min={10}
            helpText="How early the screen edge lights up as a heads-up before the break."
            onChange={(v) => handleSecsChange("escalation_glow_secs", v)}
          />

          <Field
            id="escalation_banner"
            label="BANNER LEAD TIME"
            value={localSettings.escalation_banner_secs}
            unit="SEC"
            step={5}
            min={5}
            helpText="How long the banner shows before the screen starts dimming."
            onChange={(v) => handleSecsChange("escalation_banner_secs", v)}
          />

          <Field
            id="escalation_dim"
            label="DIM LEAD TIME"
            value={localSettings.escalation_dim_secs}
            unit="SEC"
            step={5}
            min={5}
            helpText="How long the screen dims before the break actually starts."
            onChange={(v) => handleSecsChange("escalation_dim_secs", v)}
          />

          <Toggle
            id="sound_enabled"
            label="AUDIO CUES"
            checked={localSettings.sound_enabled}
            helpText="Play a soft chime at the start and end of a break to gently get your attention."
            onChange={(val) => handleValueChange("sound_enabled", val)}
          />

          <Toggle
            id="dnd_when_fullscreen"
            label="RESPECT FULLSCREEN"
            checked={localSettings.dnd_when_fullscreen}
            helpText="Hold breaks automatically while a fullscreen app or presentation is running."
            onChange={(val) => handleValueChange("dnd_when_fullscreen", val)}
          />

          <Toggle
            id="hotkeys_enabled"
            label="GLOBAL HOTKEYS"
            checked={localSettings.hotkeys_enabled}
            helpText="Enable global shortcuts: Ctrl+Alt+B to take a break, Ctrl+Alt+F to toggle focus, Ctrl+Alt+C to show or hide the window."
            onChange={(val) => handleValueChange("hotkeys_enabled", val)}
          />
        </div>
      </section>

      {/* ENFORCEMENT */}
      <section className="settings-section panel">
        <div className="settings-section__head">
          <span className="legend">Enforcement</span>
        </div>
        <div className="settings-section__body">
          <Toggle
            id="hard_lock"
            label="HARD LOCK"
            checked={localSettings.hard_lock}
            helpText="Once a break starts you cannot dismiss it at all — no Esc, no hold-to-override. Turn this on only if you actually want to be stopped."
            onChange={(val) => handleValueChange("hard_lock", val)}
          />

          <Field
            id="skip_budget"
            label="DAILY SKIP BUDGET"
            value={localSettings.skip_budget_per_day}
            unit="SKIPS"
            step={1}
            min={0}
            helpText="Free skips per day. After these are gone you can still get out, but you have to hold the button for three seconds."
            onChange={(v) => handleValueChange("skip_budget_per_day", v)}
          />

          <Field
            id="idle_reset"
            label="AWAY LONG ENOUGH TO COUNT"
            value={secToMin(localSettings.idle_reset_secs)}
            unit="MIN"
            step={1}
            min={1}
            helpText="Step away for this long and it counts as a real break — both timers reset and you get credit for it."
            onChange={(m) => handleSecsToMinsChange("idle_reset_secs", m)}
          />
        </div>
      </section>

      {/* TASKS */}
      <section className="settings-section panel">
        <div className="settings-section__head">
          <span className="legend">Tasks</span>
        </div>
        <div className="settings-section__body">
          <Field
            id="wip_limit"
            label="WIP LIMIT"
            value={localSettings.wip_limit}
            unit="TASKS"
            step={1}
            min={1}
            helpText="How many things you can have going at once. Low is the point — the cap is what keeps the list from becoming a backlog."
            onChange={(v) => handleValueChange("wip_limit", v)}
          />

          <Field
            id="task_decay"
            label="TASK DECAY THRESHOLD"
            value={localSettings.task_decay_days}
            unit="DAYS"
            step={1}
            min={1}
            helpText="How long an untouched task takes to fade out and step aside. It is archived, never deleted."
            onChange={(v) => handleValueChange("task_decay_days", v)}
          />
        </div>
      </section>

      {/* OBSIDIAN VAULT */}
      <section className="settings-section panel">
        <div className="settings-section__head">
          <span className="legend">Obsidian vault</span>
        </div>
        <div className="settings-section__body">
          <div className="vault-row">
            <div className="vault-row__info">
              <span className="legend vault-row__label">VAULT FOLDER PATH</span>
              <div className="vault-row__path readout">
                {localSettings.vault_path || "Not set"}
              </div>
            </div>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={handlePickVault}
            >
              CHOOSE FOLDER
            </button>
          </div>
          <p className="vault-help">
            Local directory path for sync and notes integration.
          </p>
        </div>
      </section>

      {/* APPEARANCE */}
      <section className="settings-section panel">
        <div className="settings-section__head">
          <span className="legend">Appearance</span>
        </div>
        <div className="settings-section__body">
          <div className="theme-picker">
            <span className="legend theme-picker__label">ACCENT THEME</span>
            <div className="theme-picker__options">
              <button
                type="button"
                className={`theme-swatch ${
                  localSettings.theme_accent === "instrument" || !localSettings.theme_accent
                    ? "is-active"
                    : ""
                }`}
                onClick={() => handleValueChange("theme_accent", "instrument")}
              >
                <div className="theme-swatch__colors" data-accent="instrument">
                  <span className="theme-swatch__color" style={{ background: "var(--accent-eyes)" }} />
                  <span className="theme-swatch__color" style={{ background: "var(--accent-move)" }} />
                  <span className="theme-swatch__color" style={{ background: "var(--accent-fatigue)" }} />
                </div>
                <span className="legend">INSTRUMENT</span>
              </button>
              
              <button
                type="button"
                className={`theme-swatch ${
                  localSettings.theme_accent === "ember" ? "is-active" : ""
                }`}
                onClick={() => handleValueChange("theme_accent", "ember")}
              >
                <div className="theme-swatch__colors" data-accent="ember">
                  <span className="theme-swatch__color" style={{ background: "var(--accent-eyes)" }} />
                  <span className="theme-swatch__color" style={{ background: "var(--accent-move)" }} />
                  <span className="theme-swatch__color" style={{ background: "var(--accent-fatigue)" }} />
                </div>
                <span className="legend">EMBER</span>
              </button>
              
              <button
                type="button"
                className={`theme-swatch ${
                  localSettings.theme_accent === "tide" ? "is-active" : ""
                }`}
                onClick={() => handleValueChange("theme_accent", "tide")}
              >
                <div className="theme-swatch__colors" data-accent="tide">
                  <span className="theme-swatch__color" style={{ background: "var(--accent-eyes)" }} />
                  <span className="theme-swatch__color" style={{ background: "var(--accent-move)" }} />
                  <span className="theme-swatch__color" style={{ background: "var(--accent-fatigue)" }} />
                </div>
                <span className="legend">TIDE</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* STARTUP */}
      <section className="settings-section panel">
        <div className="settings-section__head">
          <span className="legend">SYSTEM STARTUP</span>
        </div>
        <div className="settings-section__body">
          <Toggle
            id="autostart"
            label="AUTOSTART ON LOGIN"
            checked={localSettings.autostart}
            helpText="Launch Cadence automatically when logging into the system."
            onChange={(val) => handleValueChange("autostart", val)}
          />
        </div>
      </section>
    </div>
  );
}
