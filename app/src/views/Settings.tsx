import { useEffect, useRef, useState } from "react";
import { IS_MOBILE } from "../platform";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { checkNow, installUpdate, useUpdate } from "../update";
import { Toggle } from "../components/Toggle";
import { Field } from "../components/Field";
import { Icon } from "../components/Icon";
import { BreakStyle, BreakStylePicker } from "../components/BreakStylePicker";
import { Settings } from "../types";
import {
  NotesSyncConfig,
  NotesSyncMode,
  buildGoogleAuthUrl,
  loadNotes,
  loadSyncConfig,
  saveSyncConfig,
  syncWithGoogleDrive,
} from "../notesStore";
import "./Settings.css";

type SettingsViewProps = {
  settings: Settings | null;
  onSettingsUpdated: (newSettings: Settings) => void;
};

const THEMES = [
  { key: "instrument", name: "Sage", note: "Calm and green" },
  { key: "ember", name: "Ember", note: "Warm and cosy" },
  { key: "tide", name: "Ocean", note: "Cool and clear" },
];

function Section({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card settings-section rise">
      <header className="settings-section__head">
        <span className="settings-section__icon">
          <Icon name={icon} size={20} />
        </span>
        <div>
          <h2 className="title-m">{title}</h2>
          {subtitle && <p className="body-s muted">{subtitle}</p>}
        </div>
      </header>
      <div className="settings-section__body">{children}</div>
    </section>
  );
}

function UpdateRow() {
  const u = useUpdate();
  const [version, setVersion] = useState("");
  useEffect(() => {
    getVersion().then(setVersion, () => {});
  }, []);
  const msg =
    u.status === "checking"
      ? "Checking…"
      : u.status === "none"
      ? "You're on the newest version."
      : u.status === "available"
      ? `Version ${u.version} is out.`
      : u.status === "downloading"
      ? "Downloading…"
      : u.status === "error"
      ? "Couldn't check. Try again later."
      : "";
  return (
    <div className="setting-row is-static">
      <div className="setting-row__text">
        <span className="title-s">Breather {version && `v${version}`}</span>
        <span className="body-s muted" aria-live="polite">{msg || "Tap to look for a newer version."}</span>
      </div>
      {u.status === "available" ? (
        <button type="button" className="btn btn--filled state" onClick={installUpdate}>
          Update
        </button>
      ) : (
        <button type="button" className="btn btn--tonal state" disabled={u.status === "checking" || u.status === "downloading"}
          onClick={() => checkNow()}>
          Check now
        </button>
      )}
    </div>
  );
}

/** One Android permission: what it's for, whether it's on, and a way to turn it on. */
function PermissionRow({ title, text, granted, onOpen }: { title: string; text: string; granted: boolean; onOpen: () => void }) {
  return (
    <div className="setting-row is-static">
      <div className="setting-row__text">
        <span className="title-s">{title}</span>
        <span className="body-s muted">{text}</span>
      </div>
      {granted ? (
        <span className="chip chip--tonal perm__ok">
          <Icon name="check" size={16} /> On
        </span>
      ) : (
        <button type="button" className="btn btn--tonal state" onClick={onOpen}>
          Allow
        </button>
      )}
    </div>
  );
}

/** Phone: gentle or firm breaks, and the permissions firm breaks need. */
function PhoneBreaks({ style, onStyle }: { style: BreakStyle; onStyle: (s: BreakStyle) => void }) {
  const [perm, setPerm] = useState({ overlay: false, usage: false });
  useEffect(() => {
    const load = () => invoke<{ overlay: boolean; usage: boolean }>("phone_permissions").then(setPerm).catch(() => {});
    load();
    // Coming back from Android's settings screen.
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);
  const open = (what: string) => invoke("phone_open", { what }).catch(() => {});

  return (
    <>
      <BreakStylePicker
        value={style}
        onChange={(s) => {
          onStyle(s);
          if (s === "firm" && !perm.overlay) open("overlay");
        }}
      />
      {style === "firm" && (
        <>
          <PermissionRow
            title="Display over other apps"
            text="Needed for the edge glow and the rest screen. Without it, breaks fall back to notifications."
            granted={perm.overlay}
            onOpen={() => open("overlay")}
          />
          <PermissionRow
            title="Pause during games"
            text="Usage access lets Breather see when a game is in front and wait until you're done. Without it, it waits while the phone is sideways."
            granted={perm.usage}
            onOpen={() => open("usage")}
          />
          <div className="setting-row is-static">
            <div className="setting-row__text">
              <span className="title-s">Try it</span>
              <span className="body-s muted">A short glow, then the rest screen. Doesn't count toward your day.</span>
            </div>
            <button type="button" className="btn btn--tonal state" disabled={!perm.overlay} onClick={() => open("preview")}>
              Try a firm break
            </button>
          </div>
        </>
      )}
      <div className="setting-row is-static">
        <div className="setting-row__text">
          <span className="title-s">Breaks stopped arriving?</span>
          <span className="body-s muted">
            Some phones (Xiaomi, Samsung) stop background apps to save battery. Set Breather's battery use to "No
            restrictions" and, on Xiaomi, turn on Autostart.
          </span>
        </div>
        <button type="button" className="btn btn--text state" onClick={() => open("battery")}>
          App settings
        </button>
      </div>
    </>
  );
}

export function SettingsView({ settings, onSettingsUpdated }: SettingsViewProps) {
  const [local, setLocal] = useState<Settings | null>(settings);
  const [saved, setSaved] = useState(false);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => setLocal(settings), [settings]);

  const save = (updated: Settings) => {
    setLocal(updated);
    onSettingsUpdated(updated);
    invoke("set_settings", { settings: updated })
      .then(() => {
        setSaved(true);
        if (saveTimer.current) window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => setSaved(false), 1800);
      })
      .catch(() => {});
  };

  const setMins = (key: keyof Settings, mins: number) => {
    if (local) save({ ...local, [key]: Math.max(0, Math.round(mins * 60)) });
  };
  const setSecs = (key: keyof Settings, secs: number) => {
    if (local) save({ ...local, [key]: Math.max(0, Math.round(secs)) });
  };
  const setValue = (key: keyof Settings, value: unknown) => {
    if (local) save({ ...local, [key]: value });
  };

  const pickVault = () => {
    invoke<string | null>("pick_vault_folder")
      .then((path) => {
        if (path && local) {
          invoke("set_vault_path", { path }).catch(() => {});
          save({ ...local, vault_path: path });
        }
      })
      .catch(() => {});
  };

  if (!local) {
    return (
      <div className="page">
        <p className="body-m muted">Loading settings…</p>
      </div>
    );
  }

  const toMin = (secs: number) => Number((secs / 60).toFixed(1));
  const activeTheme = local.theme_accent || "instrument";

  return (
    <div className="page settings">
      <header className="page__header rise">
        <div>
          <h1 className="headline-m page__title">Settings</h1>
          <p className="body-l page__subtitle">Shape Breather around the way you work.</p>
        </div>
        <span className={`chip chip--tonal settings__saved ${saved ? "is-visible" : ""}`} role="status">
          <Icon name="check" size={16} /> Saved
        </span>
      </header>

      <Section icon="palette" title="Look and feel" subtitle="Pick the mood that feels good to you.">
        <div className="themes">
          {THEMES.map((t) => (
            <button
              key={t.key}
              type="button"
              data-accent={t.key}
              className={`theme state ${activeTheme === t.key ? "is-active" : ""}`}
              aria-pressed={activeTheme === t.key}
              onClick={() => setValue("theme_accent", t.key)}
            >
              <span className="theme__preview">
                <span className="theme__dot" style={{ background: "var(--md-primary)" }} />
                <span className="theme__dot" style={{ background: "var(--md-tertiary)" }} />
                <span className="theme__dot" style={{ background: "var(--md-focus)" }} />
                {activeTheme === t.key && (
                  <span className="theme__check">
                    <Icon name="check" size={14} />
                  </span>
                )}
              </span>
              <span className="title-s">{t.name}</span>
              <span className="body-s muted">{t.note}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section icon="timer" title="Break rhythm" subtitle="How often you rest, and for how long.">
        <Field id="eye_interval" label="Eye rest every" value={toMin(local.eye_interval_secs)} unit="min" step={0.5} min={1}
          helpText="20 minutes is a common guideline, but the evidence is mixed. Tune it to what feels right."
          onChange={(m) => setMins("eye_interval_secs", m)} />
        <Field id="eye_break" label="Eye rest length" value={local.eye_break_secs} unit="sec" step={5} min={10}
          helpText="Short is fine. The point is looking away, not the clock."
          onChange={(v) => setSecs("eye_break_secs", v)} />
        <Field id="move_interval" label="Move every" value={toMin(local.move_interval_secs)} unit="min" step={1} min={1}
          helpText="Sitting still past 30 minutes is the part research actually flags."
          onChange={(m) => setMins("move_interval_secs", m)} />
        <Field id="move_break" label="Movement break length" value={toMin(local.move_break_secs)} unit="min" step={0.5} min={0.5}
          helpText="Long enough to stand up and walk somewhere."
          onChange={(m) => setMins("move_break_secs", m)} />
        <Field id="daily_break_goal" label="Daily break goal" value={local.daily_break_goal} unit="breaks" step={1} min={1}
          helpText="What a good day looks like. Fills the goal ring on Today."
          onChange={(v) => setValue("daily_break_goal", v)} />
      </Section>

      {IS_MOBILE && (
        <Section icon="eye" title="How breaks reach you" subtitle="Breather counts the time your screen is on and unlocked.">
          <PhoneBreaks
            style={local.break_style === "firm" ? "firm" : "gentle"}
            onStyle={(s) => setValue("break_style", s)}
          />
        </Section>
      )}

      <Section icon="bell" title="Gentle interruptions" subtitle={IS_MOBILE ? "How breaks sound." : "How breaks find the right moment."}>
        {!IS_MOBILE && (<>
<Toggle id="adaptive_fatigue" label="Adapt to tiredness" checked={local.adaptive_fatigue}
          helpText="Brings breaks forward by up to a quarter when your typing rhythm says you're getting tired."
          onChange={(v) => setValue("adaptive_fatigue", v)} />
        <Field id="seam_max_defer" label="Wait for a pause, at most" value={toMin(local.seam_max_defer_secs)} unit="min" step={0.5}
          helpText="The longest a break will wait for a natural gap before it steps in anyway."
          onChange={(m) => setMins("seam_max_defer_secs", m)} />
        <Field id="seam_typing_pause" label="A pause means" value={local.seam_typing_pause_secs} unit="sec" step={1} min={3}
          helpText="How long you stop typing before it counts as a good moment to interrupt."
          onChange={(v) => setSecs("seam_typing_pause_secs", v)} />
        <Field id="escalation_glow" label="Edge glow heads-up" value={local.escalation_glow_secs} unit="sec" step={10} min={10}
          helpText="How early the screen edge softly lights up before a break."
          onChange={(v) => setSecs("escalation_glow_secs", v)} />
        <Field id="escalation_banner" label="Banner heads-up" value={local.escalation_banner_secs} unit="sec" step={5} min={5}
          helpText="How long the banner shows before the screen starts dimming."
          onChange={(v) => setSecs("escalation_banner_secs", v)} />
        <Field id="escalation_dim" label="Dim before start" value={local.escalation_dim_secs} unit="sec" step={5} min={5}
          helpText="How long the screen dims before the break begins."
          onChange={(v) => setSecs("escalation_dim_secs", v)} />
</>)}
        <Toggle id="sound_enabled" label="Soft chimes" checked={local.sound_enabled}
          helpText="A gentle two-note chime when a break starts and ends."
          onChange={(v) => setValue("sound_enabled", v)} />
        {!IS_MOBILE && (<>
<Toggle id="dnd_when_fullscreen" label="Respect fullscreen" checked={local.dnd_when_fullscreen}
          helpText="Hold breaks while a fullscreen app or presentation is running."
          onChange={(v) => setValue("dnd_when_fullscreen", v)} />
        <Toggle id="hotkeys_enabled" label="Keyboard shortcuts" checked={local.hotkeys_enabled}
          helpText="Ctrl+Alt+B takes a break, Ctrl+Alt+F toggles focus, Ctrl+Alt+C shows or hides Breather."
          onChange={(v) => setValue("hotkeys_enabled", v)} />
</>)}
      </Section>

      <Section icon="lock" title="Commitment" subtitle="How firmly breaks hold you to them.">
        {!IS_MOBILE && (<>
<Toggle id="hard_lock" label="Hard lock" checked={local.hard_lock}
          helpText="Once a break starts, it can't be dismissed. Only turn this on if you really want to be stopped."
          onChange={(v) => setValue("hard_lock", v)} />
</>)}
        <Field id="skip_budget" label="Free skips per day" value={local.skip_budget_per_day} unit="skips" step={1} min={0}
          helpText="After these, you can still get out, but you'll need to hold the button for three seconds."
          onChange={(v) => setValue("skip_budget_per_day", v)} />
        <Field id="idle_reset" label={IS_MOBILE ? "Screen off counts as rest after" : "Away counts as a break after"}
          value={toMin(local.idle_reset_secs)} unit="min" step={1} min={1}
          helpText={IS_MOBILE ? "Lock the phone this long and both timers start over." : "Step away this long and both timers reset. You get credit for it."}
          onChange={(m) => setMins("idle_reset_secs", m)} />
      </Section>

      <Section icon="drop" title="Water" subtitle="A simple count, with a nudge if the day gets dry.">
        <Field id="water_goal" label="Glasses a day" value={local.water_goal} unit="glasses" step={1} min={0}
          helpText="About 8 glasses (2 litres) suits most people. Set 0 to hide water."
          onChange={(v) => setValue("water_goal", v)} />
        <Toggle id="water_reminders" label="Water reminders" checked={local.water_reminders}
          helpText="Between 9 am and 9 pm, only if you're behind and haven't logged a glass in 90 minutes."
          onChange={(v) => setValue("water_reminders", v)} />
      </Section>

      <Section icon="tasks" title="Tasks" subtitle="Keep the list short and kind.">
        <Field id="wip_limit" label="Active at once" value={local.wip_limit} unit="tasks" step={1} min={1}
          helpText="A low cap is the point. It keeps the list from becoming a backlog."
          onChange={(v) => setValue("wip_limit", v)} />
        <Field id="task_decay" label="Fade untouched tasks after" value={local.task_decay_days} unit="days" step={1} min={1}
          helpText="Old tasks quietly step aside. They're archived, never deleted."
          onChange={(v) => setValue("task_decay_days", v)} />
      </Section>

      <Section icon="notes" title="Notes & sync" subtitle="Saved locally by default, with optional Google Drive sync.">
        <NotesSyncSettings />
      </Section>

      {!IS_MOBILE && (<>
<Section icon="folder" title="Obsidian vault" subtitle="Sync notes into a local folder.">
        <div className="setting-row is-static vault">
          <div className="setting-row__text">
            <span className="title-s">Vault folder</span>
            <span className={`body-s vault__path ${local.vault_path ? "" : "muted"}`}>
              {local.vault_path || "No folder chosen yet"}
            </span>
          </div>
          <button type="button" className="btn btn--tonal btn--icon-lead state" onClick={pickVault}>
            <Icon name="folder" size={18} />
            {local.vault_path ? "Change" : "Choose folder"}
          </button>
        </div>
      </Section>
</>)}

      <Section icon="shield" title={IS_MOBILE ? "Privacy" : "Privacy and startup"}>
        <div className="privacy">
          <Icon name="shield" size={20} />
          <p className="body-m">
            {IS_MOBILE ? (
              <>
                No account. Your breaks, tasks and history stay on this phone. The only thing Breather fetches is the
                version number of the newest release.
              </>
            ) : (
              <>
                Breather only measures the <strong>rhythm</strong> of your typing, the gaps between keys, to notice when
                you're getting tired. Which keys you press is never read or stored. No account, and nothing you do
                leaves this machine. The only thing Breather fetches is the version number of the newest release.
              </>
            )}
          </p>
        </div>
        {!IS_MOBILE && (<>
<Toggle id="autostart" label="Start with Windows" checked={local.autostart}
          helpText="Open Breather automatically when you log in."
          onChange={(v) => setValue("autostart", v)} />
</>)}
      </Section>

      <Section icon="sparkle" title="Updates" subtitle="New versions come from Breather's GitHub releases.">
        <Toggle id="check_updates" label="Check for updates" checked={local.check_updates}
          helpText="Look for a new version on launch and every few hours. Nothing installs until you tap Update."
          onChange={(v) => setValue("check_updates", v)} />
        <UpdateRow />
      </Section>
    </div>
  );
}

function NotesSyncSettings() {
  const [cfg, setCfg] = useState<NotesSyncConfig>(() => loadSyncConfig());
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const update = (patch: Partial<NotesSyncConfig>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    saveSyncConfig(next);
  };

  const handleConnectDrive = async () => {
    if (!cfg.gdriveClientId.trim()) {
      setStatus("Paste your Google OAuth Client ID first.");
      return;
    }
    const url = buildGoogleAuthUrl(cfg.gdriveClientId);
    try {
      await openUrl(url);
      setStatus("Opened Google sign-in in your browser. Paste the access token below once authorized.");
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleSyncNow = async () => {
    setBusy(true);
    setStatus("Syncing…");
    const res = await syncWithGoogleDrive(loadNotes(), cfg);
    setBusy(false);
    setStatus(res.message);
    if (res.config) setCfg(res.config);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="setting-row is-static">
        <div className="setting-row__text">
          <span className="title-s">Storage location</span>
          <span className="body-s muted">
            Local keeps notes on this device. Google Drive syncs them across Windows and Android.
          </span>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {(["local", "gdrive"] as NotesSyncMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`btn ${cfg.mode === mode ? "btn--filled" : "btn--tonal"} state`}
              onClick={() => update({ mode })}
            >
              {mode === "local" ? "Local (Default)" : "Google Drive"}
            </button>
          ))}
        </div>
      </div>

      {cfg.mode === "gdrive" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 4 }}>
          <div className="setting-row is-static">
            <div className="setting-row__text">
              <span className="title-s">Google OAuth Client ID</span>
              <span className="body-s muted">
                From Google Cloud Console (Drive API enabled, redirect URI http://127.0.0.1).
              </span>
            </div>
            <input
              type="text"
              className="notes-task-link"
              style={{ minWidth: 220 }}
              placeholder="xxxx.apps.googleusercontent.com"
              value={cfg.gdriveClientId}
              onChange={(e) => update({ gdriveClientId: e.target.value })}
            />
          </div>

          <div className="setting-row is-static">
            <div className="setting-row__text">
              <span className="title-s">Access token</span>
              <span className="body-s muted">
                Copy the access_token from the browser redirect URL after signing in.
              </span>
            </div>
            <input
              type="password"
              className="notes-task-link"
              style={{ minWidth: 220 }}
              placeholder="ya29.…"
              value={cfg.gdriveAccessToken ?? ""}
              onChange={(e) => update({ gdriveAccessToken: e.target.value.trim() || null })}
            />
          </div>

          <div className="setting-row is-static">
            <div className="setting-row__text">
              <span className="title-s">
                {cfg.gdriveAccessToken ? "Connected to Google Drive" : "Not connected yet"}
              </span>
              <span className="body-s muted">
                {status ||
                  (cfg.lastSyncedAt
                    ? `Last synced ${new Date(cfg.lastSyncedAt).toLocaleString()}`
                    : "Sign in in your browser, paste the token, then tap Sync now.")}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="btn btn--tonal state"
                onClick={handleConnectDrive}
              >
                Open Google sign-in
              </button>
              {cfg.gdriveAccessToken && (
                <button
                  type="button"
                  className="btn btn--filled state"
                  disabled={busy}
                  onClick={handleSyncNow}
                >
                  {busy ? "Syncing…" : "Sync now"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
