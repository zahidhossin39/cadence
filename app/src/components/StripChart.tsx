import { useEffect, useRef } from "react";
import "./StripChart.css";

export type Sample = {
  /** Minutes since local midnight. */
  minute: number;
  /** 0–1 input intensity for that minute. */
  intensity: number;
  kind: "active" | "break" | "away";
};

type Props = {
  samples: Sample[];
  /** Minutes since local midnight for the "now" cursor. */
  nowMinute: number;
  /** Window shown, in minutes. Defaults to the last 8 hours. */
  windowMinutes?: number;
  height?: number;
};

const CSS_VAR_CACHE = new Map<string, string>();

function token(name: string): string {
  const hit = CSS_VAR_CACHE.get(name);
  if (hit) return hit;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  CSS_VAR_CACHE.set(name, value);
  return value;
}

export function StripChart({
  samples,
  nowMinute,
  windowMinutes = 480,
  height = 168,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Canvas is sized in device pixels and scaled back down, otherwise the
    // hairlines that make this read as ruled paper come out soft on HiDPI.
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const padTop = 34;
    const padBottom = 22;
    const padX = 0;
    const plotH = h - padTop - padBottom;
    const start = Math.max(0, nowMinute - windowMinutes);
    const span = Math.max(1, nowMinute - start);
    const x = (minute: number) => padX + ((minute - start) / span) * (w - padX * 2);
    const baseline = padTop + plotH;

    const rule = token("--rule-faint");
    const ruleStrong = token("--rule");
    const inkFaint = token("--ink-faint");
    const advisory = token("--advisory");
    const nominal = token("--nominal");
    const accentFocus = token("--accent-focus") || advisory;

    function toRgba(colorStr: string, alpha: number): string {
      const clean = colorStr.replace("#", "").trim();
      if (clean.length === 6) {
        const r = parseInt(clean.substring(0, 2), 16);
        const g = parseInt(clean.substring(2, 4), 16);
        const b = parseInt(clean.substring(4, 6), 16);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      }
      return colorStr;
    }

    // Hour rules + labels: the ruled paper under the trace.
    ctx.font = `500 10px ${token("--font-label") || "sans-serif"}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const firstHour = Math.ceil(start / 60);
    const lastHour = Math.floor(nowMinute / 60);
    for (let hour = firstHour; hour <= lastHour; hour++) {
      const px = Math.round(x(hour * 60)) + 0.5;
      ctx.beginPath();
      ctx.strokeStyle = hour % 3 === 0 ? ruleStrong : rule;
      ctx.lineWidth = 1;
      ctx.moveTo(px, padTop - 6);
      ctx.lineTo(px, baseline + 5);
      ctx.stroke();
      if (hour % 2 === 0) {
        ctx.fillStyle = inkFaint;
        ctx.fillText(String(hour).padStart(2, "0"), px, baseline + 9);
      }
    }

    // Baseline rule.
    ctx.beginPath();
    ctx.strokeStyle = ruleStrong;
    ctx.lineWidth = 1;
    ctx.moveTo(0, Math.round(baseline) + 0.5);
    ctx.lineTo(w, Math.round(baseline) + 0.5);
    ctx.stroke();

    const visible = samples.filter((s) => s.minute >= start && s.minute <= nowMinute);

    // Break and away bands sit under the trace so the trace stays readable.
    for (const s of visible) {
      if (s.kind === "active") continue;
      const px = x(s.minute);
      const pw = Math.max(1, (w - padX * 2) / span);
      ctx.fillStyle = s.kind === "break" ? `${nominal}22` : `${ruleStrong}88`;
      ctx.fillRect(px, padTop, pw, plotH);
    }

    // The trace itself: a gradient-filled area under a 1.5px ink line.
    if (visible.length > 1) {
      const point = (s: Sample) => ({
        px: x(s.minute),
        py: baseline - Math.max(0.02, Math.min(1, s.intensity)) * plotH,
      });

      ctx.beginPath();
      ctx.moveTo(point(visible[0]).px, baseline);
      for (const s of visible) {
        const p = point(s);
        ctx.lineTo(p.px, p.py);
      }
      ctx.lineTo(point(visible[visible.length - 1]).px, baseline);
      ctx.closePath();
      const fill = ctx.createLinearGradient(0, padTop, 0, baseline);
      fill.addColorStop(0, toRgba(accentFocus, 0.38));
      fill.addColorStop(1, toRgba(accentFocus, 0.01));
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.beginPath();
      for (const [i, s] of visible.entries()) {
        const p = point(s);
        if (i === 0) ctx.moveTo(p.px, p.py);
        else ctx.lineTo(p.px, p.py);
      }
      ctx.strokeStyle = accentFocus;
      ctx.lineWidth = 1.5;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();
    }

    // The now cursor.
    const nowX = Math.round(x(nowMinute)) + 0.5;
    ctx.beginPath();
    ctx.strokeStyle = accentFocus;
    ctx.lineWidth = 1;
    ctx.moveTo(nowX, padTop - 8);
    ctx.lineTo(nowX, baseline);
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = accentFocus;
    ctx.arc(nowX, padTop - 8, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }, [samples, nowMinute, windowMinutes, height]);

  return (
    <figure className="strip" style={{ height }}>
      <canvas ref={ref} className="strip__canvas" />
      <div className="strip__head">
        <span className="legend">Activity trace · last {windowMinutes / 60}h</span>
        <div className="strip__key">
          <span className="strip__key-item">
            <span className="strip__swatch" data-key="active" />
            <span className="legend">Input</span>
          </span>
          <span className="strip__key-item">
            <span className="strip__swatch" data-key="break" />
            <span className="legend">Break</span>
          </span>
          <span className="strip__key-item">
            <span className="strip__swatch" data-key="away" />
            <span className="legend">Away</span>
          </span>
        </div>
      </div>
      {samples.length === 0 && (
        <div className="strip__empty">
          <span className="strip__empty-title">No trace yet</span>
          <p className="strip__empty-note">
            The trace draws itself as you work. Give it a few minutes at the
            keyboard and your day starts showing up here.
          </p>
        </div>
      )}
    </figure>
  );
}
