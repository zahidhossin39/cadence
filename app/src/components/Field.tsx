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
  return (
    <div className={`field-group ${disabled ? "is-disabled" : ""}`}>
      <div className="field-group__row">
        <label htmlFor={id} className="legend field-group__label">
          {label}
        </label>
        <div className="field-group__input-wrap">
          <input
            id={id}
            type="number"
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            value={Number.isNaN(value) ? "" : value}
            onChange={(e) => {
              const num = parseFloat(e.target.value);
              if (!Number.isNaN(num)) {
                onChange(num);
              }
            }}
            className="field-group__input readout"
          />
          {unit && <span className="field-group__unit legend">{unit}</span>}
        </div>
      </div>
      {helpText && <p className="field-group__help">{helpText}</p>}
    </div>
  );
}
