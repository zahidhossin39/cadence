import { cancelUpdate, dismissUpdate, installUpdate, useUpdate } from "../update";
import { Icon } from "./Icon";
import "./UpdateBanner.css";

/** Corner card that offers a new version and shows the download. */
export function UpdateBanner() {
  const u = useUpdate();
  const busy = u.status === "downloading";
  // "Later" hides it for this run; a download in progress always shows.
  const show =
    busy ||
    (!u.dismissed &&
      (u.status === "available" ||
        u.status === "needs-permission" ||
        u.status === "installing" ||
        (u.status === "error" && u.version !== null)));
  if (!show) return null;

  const pct = u.progress >= 0 ? Math.round(u.progress * 100) : null;
  const title =
    u.status === "downloading"
      ? `Downloading Breather ${u.version ?? ""}`
      : u.status === "needs-permission"
      ? "One more step"
      : u.status === "installing"
      ? "Finish in the installer"
      : u.status === "error"
      ? "Update didn't finish"
      : `Breather ${u.version} is ready`;
  const body =
    u.status === "downloading"
      ? pct !== null
        ? `${pct}%`
        : "Starting…"
      : u.status === "needs-permission"
      ? "Allow Breather to install updates in the screen that opened, then come back and tap Update."
      : u.status === "installing"
      ? "Tap Update in Android's installer. Breather reopens on the new version."
      : u.status === "error"
      ? "Check your connection and try again."
      : "A new version is out. It takes a few seconds and keeps all your data.";

  return (
    <aside className="update-card card" role="status" aria-live="polite">
      <span className="update-card__icon">
        <Icon name="sparkle" size={18} />
      </span>
      <div className="update-card__text">
        <span className="title-s">{title}</span>
        <span className="body-s muted">{body}</span>
        {busy && (
          <span className="update-card__bar" aria-hidden="true">
            <span
              className={pct === null ? "is-indeterminate" : ""}
              style={pct === null ? undefined : { width: `${pct}%` }}
            />
          </span>
        )}
      </div>
      <div className="update-card__actions">
        {busy ? (
          <button type="button" className="btn btn--text state" onClick={cancelUpdate}>
            Cancel
          </button>
        ) : u.status === "installing" ? (
          <button type="button" className="btn btn--text state" onClick={dismissUpdate}>
            OK
          </button>
        ) : (
          <>
            <button type="button" className="btn btn--text state" onClick={dismissUpdate}>
              Later
            </button>
            <button type="button" className="btn btn--filled state" onClick={installUpdate}>
              {u.status === "error" ? "Try again" : "Update"}
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
