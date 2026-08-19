import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Settings } from "../types";
import "./Onboarding.css";

type OnboardingProps = {
  settings: Settings;
  onComplete: (settings: Settings) => void;
};

export function Onboarding({ settings, onComplete }: OnboardingProps) {
  const [step, setStep] = useState(0);

  const steps = [
    {
      title: "Natural breaks",
      text: "Cadence gives you eye and movement breaks timed to land at natural pauses in your work, rather than interrupting you mid-thought.",
    },
    {
      title: "The annunciator",
      text: "The strip at the top monitors five channels. The four status colors — green, cyan, amber, red — mean nominal, advisory, caution, and warning.",
    },
    {
      title: "Verified rests",
      text: "Credit only counts if you actually stop typing. You get a daily skip budget rather than an unlimited skip button.",
    },
    {
      title: "Privacy",
      text: "The keyboard hook measures only the timing between keystrokes to estimate motor fatigue. It never records which keys you press, and nothing leaves this machine.",
    },
  ];

  const handleNext = () => {
    if (step < steps.length - 1) {
      setStep((prev) => prev + 1);
    }
  };

  const handleBack = () => {
    if (step > 0) {
      setStep((prev) => prev - 1);
    }
  };

  const handleFinish = () => {
    const updated = { ...settings, onboarded: true };
    invoke("set_settings", { settings: updated })
      .then(() => {
        onComplete(updated);
      })
      .catch(() => {});
  };

  return (
    <div className="onboarding-backdrop">
      <div className="onboarding-card">
        <div className="onboarding-content">
          {steps.map((s, i) => (
            <div
              key={i}
              className={`onboarding-step ${i === step ? "is-active" : ""}`}
            >
              <h2 className="onboarding-title">{s.title}</h2>
              <p className="onboarding-text">{s.text}</p>
            </div>
          ))}
        </div>

        <div className="onboarding-footer">
          <div className="onboarding-dots">
            {steps.map((_, i) => (
              <span
                key={i}
                className={`onboarding-dot ${i === step ? "is-active" : ""}`}
              />
            ))}
          </div>
          <div className="onboarding-actions">
            {step > 0 && (
              <button
                type="button"
                className="onboarding-btn onboarding-btn--secondary"
                onClick={handleBack}
              >
                Back
              </button>
            )}
            {step < steps.length - 1 ? (
              <button
                type="button"
                className="onboarding-btn"
                onClick={handleNext}
              >
                Next
              </button>
            ) : (
              <button
                type="button"
                className="onboarding-btn"
                onClick={handleFinish}
              >
                Get started
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
