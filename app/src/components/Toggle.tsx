import "./Toggle.css";

type ToggleProps = {
  id?: string;
  label?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  helpText?: string;
};

/* M3 list item with a trailing switch. The whole row is the hit target. */
export function Toggle({ id, label, checked, onChange, disabled = false, helpText }: ToggleProps) {
  const helpId = helpText && id ? `${id}-help` : undefined;
  return (
    <div
      className={`setting-row state ${disabled ? "is-disabled" : ""}`}
      onClick={() => !disabled && onChange(!checked)}
    >
      <div className="setting-row__text">
        {label && (
          <label htmlFor={id} className="title-s setting-row__label" onClick={(e) => e.preventDefault()}>
            {label}
          </label>
        )}
        {helpText && (
          <p id={helpId} className="body-s setting-row__help">
            {helpText}
          </p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={helpId}
        disabled={disabled}
        className={`switch ${checked ? "is-on" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) onChange(!checked);
        }}
      >
        <span className="switch__handle">
          {checked && (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
          )}
        </span>
      </button>
    </div>
  );
}
