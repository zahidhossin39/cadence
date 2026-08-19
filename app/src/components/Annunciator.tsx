import "./Annunciator.css";

export type LampState = "nominal" | "advisory" | "caution" | "warning";

export type LampProps = {
  legend: string;
  value: string;
  unit?: string;
  status: string;
  state: LampState;
  lit: boolean;
  /** 0–1. Draws the hairline along the bottom edge. Omit to hide it. */
  progress?: number;
  onClick?: () => void;
  channel?: string;
};

export function Lamp({
  legend,
  value,
  unit,
  status,
  state,
  lit,
  progress,
  onClick,
}: LampProps) {
  const className = ["lamp", lit && "is-lit", !onClick && "is-static"]
    .filter(Boolean)
    .join(" ");

  const channel = legend.toLowerCase();

  const body = (
    <>
      <div className="lamp__head">
        <span className="legend lamp__legend">{legend}</span>
        <span className="lamp__pilot" />
      </div>
      <div className="lamp__value readout">
        {value}
        {unit && <span className="lamp__unit">{unit}</span>}
      </div>
      <span className="lamp__status">{status}</span>
      {progress !== undefined && (
        <span
          className="lamp__progress"
          style={{ transform: `scaleX(${Math.min(1, Math.max(0, progress))})` }}
        />
      )}
    </>
  );

  if (!onClick) {
    return (
      <div className={className} data-state={state} data-channel={channel}>
        {body}
      </div>
    );
  }

  return (
    <button className={className} data-state={state} data-channel={channel} onClick={onClick}>
      {body}
    </button>
  );
}

export function Annunciator({ children }: { children: React.ReactNode }) {
  return <div className="annunciator">{children}</div>;
}
