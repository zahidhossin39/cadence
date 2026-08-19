import "./Toggle.css";

type ToggleProps = {
  id?: string;
  label?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  helpText?: string;
};

export function Toggle({
  id,
  label,
  checked,
  onChange,
  disabled = false,
  helpText,
}: ToggleProps) {
  return (
    <div className={`toggle-group ${disabled ? "is-disabled" : ""}`}>
      <div className="toggle-group__row">
        {label && (
          <label htmlFor={id} className="legend toggle-group__label">
            {label}
          </label>
        )}
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-disabled={disabled}
          disabled={disabled}
          className={`toggle-switch ${checked ? "is-checked" : ""}`}
          onClick={() => !disabled && onChange(!checked)}
        >
          <span className="toggle-switch__track" />
          <span className="toggle-switch__thumb" />
        </button>
      </div>
      {helpText && <p className="toggle-group__help">{helpText}</p>}
    </div>
  );
}
