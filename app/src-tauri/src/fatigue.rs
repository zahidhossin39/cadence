use crate::win::KeyEvent;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

#[derive(Serialize, Deserialize, Clone, Copy, Debug)]
pub struct Fatigue {
    pub score: f32,
    pub jitter: f32,
    pub backspace_ratio: f32,
    pub confident: bool,
}

pub fn interval_scale(score: f32) -> f64 {
    let clamped = score.clamp(0.0, 100.0) as f64;
    1.0 - (clamped / 100.0) * 0.25
}

const WINDOW: Duration = Duration::from_secs(180);
const CAPACITY: usize = 600;
const MIN_KEYS: usize = 40;
const MIN_INTERVALS: usize = 20;
/// Gaps longer than this are thinking or reading, not motor rhythm. Leaving
/// them in makes the variation measure track how often you pause rather than
/// how steadily you type.
const MAX_INTERVAL: f32 = 2.0;
const CALIBRATION: Duration = Duration::from_secs(300);

pub struct FatigueTracker {
    events: Vec<(Instant, KeyEvent)>,
    score: f32,
    baseline: Option<f32>,
    baseline_accum: f32,
    baseline_samples: u32,
    typing_start: Option<Instant>,
}

impl FatigueTracker {
    pub fn new() -> Self {
        Self {
            events: Vec::with_capacity(CAPACITY),
            score: 0.0,
            baseline: None,
            baseline_accum: 0.0,
            baseline_samples: 0,
            typing_start: None,
        }
    }

    pub fn push(&mut self, event: KeyEvent) {
        let now = Instant::now();
        if self.typing_start.is_none() {
            self.typing_start = Some(now);
        }
        if self.events.len() >= CAPACITY {
            self.events.remove(0);
        }
        self.events.push((now, event));
    }

    pub fn compute(&mut self) -> Fatigue {
        let now = Instant::now();
        self.events
            .retain(|(t, _)| now.duration_since(*t) <= WINDOW);

        let total = self.events.len();
        if total < MIN_KEYS {
            // Nothing to read right now, so let the last reading fall back
            // toward rested rather than freezing at whatever it last saw.
            self.score = (self.score - 0.15).max(0.0);
            return Fatigue {
                score: self.score,
                jitter: 0.0,
                backspace_ratio: 0.0,
                confident: false,
            };
        }

        let backspaces = self
            .events
            .iter()
            .filter(|(_, ev)| *ev == KeyEvent::Backspace)
            .count();
        let backspace_ratio = backspaces as f32 / total as f32;

        let intervals: Vec<f32> = self
            .events
            .windows(2)
            .map(|w| w[1].0.duration_since(w[0].0).as_secs_f32())
            .filter(|dt| *dt > 0.0 && *dt <= MAX_INTERVAL)
            .collect();

        if intervals.len() < MIN_INTERVALS {
            return Fatigue {
                score: self.score,
                jitter: 0.0,
                backspace_ratio,
                confident: false,
            };
        }

        let mean = intervals.iter().sum::<f32>() / intervals.len() as f32;
        let jitter = if mean > 0.001 {
            let var = intervals.iter().map(|x| (x - mean).powi(2)).sum::<f32>()
                / intervals.len() as f32;
            var.sqrt() / mean
        } else {
            0.0
        };

        // Both signals are normalized against what steady typing actually looks
        // like before being combined. The raw coefficient of variation is
        // unbounded, so feeding it in directly pins the score at maximum within
        // seconds of the first thinking pause.
        let jitter_norm = ((jitter - 0.5) / 1.3).clamp(0.0, 1.0);
        let bs_norm = ((backspace_ratio - 0.04) / 0.14).clamp(0.0, 1.0);
        let raw = 100.0 * (0.6 * jitter_norm + 0.4 * bs_norm);

        if let Some(start) = self.typing_start {
            if self.baseline.is_none() {
                if start.elapsed() < CALIBRATION {
                    self.baseline_accum += raw;
                    self.baseline_samples += 1;
                } else if self.baseline_samples > 0 {
                    self.baseline = Some(self.baseline_accum / self.baseline_samples as f32);
                }
            }
        }

        // Half the reading is absolute, half is how far you have drifted from
        // your own calibrated rhythm — so a naturally erratic typist does not
        // sit permanently at high, and a steady one still registers a real rise.
        let target = match self.baseline {
            Some(base) => {
                let relative = ((raw - base).max(0.0) * 1.5).clamp(0.0, 100.0);
                (0.5 * raw + 0.5 * relative).clamp(0.0, 100.0)
            }
            None => raw,
        };

        self.score = (self.score * 0.85 + target * 0.15).clamp(0.0, 100.0);

        Fatigue {
            score: self.score,
            jitter,
            backspace_ratio,
            confident: true,
        }
    }
}
