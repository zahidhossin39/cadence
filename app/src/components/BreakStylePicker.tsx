import { Icon } from "./Icon";
import "./BreakStylePicker.css";

export type BreakStyle = "gentle" | "firm";

const OPTIONS: { key: BreakStyle; icon: string; title: string; text: string }[] = [
  {
    key: "gentle",
    icon: "bell",
    title: "Gentle",
    text: "A notification when a break is due. You decide when to take it.",
  },
  {
    key: "firm",
    icon: "eye",
    title: "Firm",
    text: "The screen edges glow softly for 30 seconds, then a rest screen covers the phone for the eye rest. Waits while you play a game; never during a call.",
  },
];

/** Gentle or firm phone breaks. Used by setup and Settings. */
export function BreakStylePicker({ value, onChange }: { value: BreakStyle; onChange: (v: BreakStyle) => void }) {
  return (
    <div className="style-pick" role="radiogroup" aria-label="How breaks reach you">
      {OPTIONS.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          className="style-pick__opt state"
          onClick={() => onChange(o.key)}
        >
          <span className="style-pick__icon">
            <Icon name={o.icon} size={20} />
          </span>
          <span className="style-pick__body">
            <span className="title-s">{o.title}</span>
            <span className="body-s muted">{o.text}</span>
          </span>
          <span className="style-pick__radio" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
