import { Icon } from "./Icon";
import "./Field.css";

type FieldProps = {
  id?: string;
  label: string;
  value: number;
  onChange: (val: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  helpText?: string;
  disabled?: boolean;
};

/* M3 list item with a trailing stepper. The +/- buttons are the lazy-thumb
   path; the number stays typeable for people who know what they want. */
export function Field({
  id,
  label,
  value,
  onChange,
  min = 0,
  max,
  step = 1,
  unit,
  helpText,
  disabled = false,
}: FieldProps) {
  const clamp = (v: number) => {
    let n = Math.round(v * 100) / 100;
    if (n < min) n = min;
    if (max !== undefined && n > max) n = max;
    return n;
  };
  const helpId = helpText && id ? `${id}-help` : undefined;

  return (
    <div className={`setting-row is-static ${disabled ? "is-disabled" : ""}`}>
      <div className="setting-row__text">
        <label htmlFor={id} className="title-s setting-row__label">
          {label}
        </label>
        {helpText && (
          <p id={helpId} className="body-s setting-row__help">
            {helpText}
          </p>
        )}
      </div>

      <div className="stepper">
        <button
          type="button"
          className="stepper__btn state"
          aria-label={`Decrease ${label}`}
          disabled={disabled || value <= min}
          onClick={() => onChange(clamp(value - step))}
        >
          <Icon name="minus" size={16} />
        </button>
        <div className="stepper__value">
          <input
            id={id}
            type="number"
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            aria-describedby={helpId}
            value={Number.isNaN(value) ? "" : value}
            onChange={(e) => {
              const num = parseFloat(e.target.value);
              if (!Number.isNaN(num)) onChange(num);
            }}
            className="stepper__input title-s num"
          />
          {unit && <span className="stepper__unit label-s">{unit}</span>}
        </div>
        <button
          type="button"
          className="stepper__btn state"
          aria-label={`Increase ${label}`}
          disabled={disabled || (max !== undefined && value >= max)}
          onClick={() => onChange(clamp(value + step))}
        >
          <Icon name="plus" size={16} />
        </button>
      </div>
    </div>
  );
}
