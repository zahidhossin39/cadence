import { useState } from "react";
import { IS_MOBILE } from "../platform";
import { invoke } from "@tauri-apps/api/core";
import { Icon } from "./Icon";
import { BreakStyle, BreakStylePicker } from "./BreakStylePicker";
import { Settings } from "../types";
import "./Onboarding.css";

type OnboardingProps = {
  settings: Settings;
  onComplete: (settings: Settings) => void;
};

type Step = { icon: string; tone: string; title: string; text: string; choice?: boolean };

const STEPS: Step[] = [
  {
    icon: "leaf",
    tone: "primary",
    title: "Breaks that wait for you",
    text: IS_MOBILE
      ? "Breather counts how long your screen has been on and reminds you to rest your eyes and move."
      : "Breather times eye rests and movement breaks to land in the natural pauses of your work, never mid-thought.",
  },
  ...(IS_MOBILE
    ? [
        {
          icon: "eye",
          tone: "tertiary",
          title: "How should breaks reach you?",
          text: "You can change this anytime in Settings.",
          choice: true,
        },
      ]
    : []),
  {
    icon: "today",
    tone: "tertiary",
    title: "One glance, one next step",
    text: "Today shows the next break, your focus timer, water and how your day is going. There's always one clear thing to do.",
  },
  {
    icon: "flame",
    tone: "focus",
    title: "Build a gentle streak",
    text: IS_MOBILE
      ? "Every finished break builds your streak. A small daily skip budget keeps you honest without nagging."
      : "Breaks only count when you actually step away. A small daily skip budget keeps you honest without nagging.",
  },
  {
    icon: "shield",
    tone: "primary",
    title: "Private by design",
    text: IS_MOBILE
      ? "No account. Your breaks, tasks and history stay on this phone. Breather only goes online to check for new versions."
      : "Only the timing between keystrokes is measured, never which keys. No account, and nothing you do leaves this PC. Breather only goes online to check for new versions.",
  },
];

export function Onboarding({ settings, onComplete }: OnboardingProps) {
  const [step, setStep] = useState(0);
  const [style, setStyle] = useState<BreakStyle>(settings.break_style === "firm" ? "firm" : "gentle");
  const last = step === STEPS.length - 1;
  const s = STEPS[step];

  const finish = () => {
    const updated = { ...settings, onboarded: true, break_style: style };
    invoke("set_settings", { settings: updated })
      .then(async () => {
        onComplete(updated);
        // Firm breaks draw over other apps, which Android asks the user to allow.
        if (IS_MOBILE && style === "firm") {
          const p = await invoke<{ overlay: boolean }>("phone_permissions").catch(() => ({ overlay: true }));
          if (!p.overlay) invoke("phone_open", { what: "overlay" }).catch(() => {});
        }
      })
      .catch(() => {});
  };

  return (
    <div className="onboarding-backdrop">
      <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <div key={step} className={`onboarding__step ${s.choice ? "is-choice" : ""}`}>
          {!s.choice && (
            <span className="onboarding__art" data-tone={s.tone}>
              <Icon name={s.icon} size={40} />
            </span>
          )}
          <h2 id="onboarding-title" className="headline-s">{s.title}</h2>
          {s.choice ? (
            <>
              <BreakStylePicker value={style} onChange={setStyle} />
              <p className="body-s muted">
                {style === "firm"
                  ? "Next, Android will ask to let Breather display over other apps. That's what draws the glow and the rest screen. "
                  : ""}
                {s.text}
              </p>
            </>
          ) : (
            <p className="body-l muted">{s.text}</p>
          )}
        </div>

        <div className="onboarding__footer">
          <div className="onboarding__dots" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
            {STEPS.map((_, i) => (
              <span key={i} className={`onboarding__dot ${i === step ? "is-active" : ""}`} />
            ))}
          </div>
          <div className="onboarding__actions">
            {step > 0 && (
              <button type="button" className="btn btn--text state" onClick={() => setStep(step - 1)}>
                Back
              </button>
            )}
            <button
              type="button"
              className="btn btn--filled state"
              onClick={last ? finish : () => setStep(step + 1)}
            >
              {last ? "Let's go" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
