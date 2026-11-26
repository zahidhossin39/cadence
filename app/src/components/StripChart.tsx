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

// Read live, not cached: the theme can change while the chart is mounted.
function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function withAlpha(hex: string, alpha: number): string {
  const c = hex.replace("#", "");
  if (c.length !== 6) return hex;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function StripChart({ samples, nowMinute, windowMinutes = 480, height = 150 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Sized in device pixels so lines stay crisp on HiDPI screens.
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const padTop = 8;
    const padBottom = 22;
    const plotH = h - padTop - padBottom;
    const start = Math.max(0, nowMinute - windowMinutes);
    const span = Math.max(1, nowMinute - start);
    const x = (minute: number) => ((minute - start) / span) * w;
    const baseline = padTop + plotH;

    const grid = token("--md-outline-variant");
    const label = token("--md-on-surface-variant");
    const primary = token("--md-primary");
    const tertiary = token("--md-tertiary");
    const font = token("--font") || "sans-serif";

    // Hour labels with soft dotted guides.
    ctx.font = `600 11px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.setLineDash([2, 4]);
    const firstHour = Math.ceil(start / 60);
    const lastHour = Math.floor(nowMinute / 60);
    for (let hour = firstHour; hour <= lastHour; hour++) {
      const px = Math.round(x(hour * 60)) + 0.5;
      ctx.beginPath();
      ctx.strokeStyle = withAlpha(grid, 0.9);
      ctx.lineWidth = 1;
      ctx.moveTo(px, padTop);
      ctx.lineTo(px, baseline);
      ctx.stroke();
      if (hour % 2 === 0 && px > 12 && px < w - 12) {
        ctx.fillStyle = label;
        const h12 = hour % 12 === 0 ? 12 : hour % 12;
        ctx.fillText(`${h12}${hour < 12 ? "am" : "pm"}`, px, baseline + 7);
      }
    }
    ctx.setLineDash([]);

    const visible = samples.filter((s) => s.minute >= start && s.minute <= nowMinute);
    const colW = Math.max(1, w / span);

    // Break moments as rounded apricot pills along the floor.
    for (const s of visible) {
      if (s.kind !== "break") continue;
      ctx.fillStyle = withAlpha(tertiary, 0.22);
      ctx.fillRect(x(s.minute), padTop, colW, plotH);
    }

    // The activity wave: smoothed with quadratic midpoints so it reads
    // like a calm tide rather than a seismograph.
    if (visible.length > 1) {
      const pts = visible.map((s) => ({
        px: x(s.minute),
        py: baseline - (s.kind === "away" ? 0.02 : Math.max(0.04, Math.min(1, s.intensity))) * plotH * 0.92,
      }));

      const trace = () => {
        ctx.moveTo(pts[0].px, pts[0].py);
        for (let i = 1; i < pts.length; i++) {
          const mx = (pts[i - 1].px + pts[i].px) / 2;
          const my = (pts[i - 1].py + pts[i].py) / 2;
          ctx.quadraticCurveTo(pts[i - 1].px, pts[i - 1].py, mx, my);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.px, last.py);
      };

      ctx.beginPath();
      trace();
      ctx.lineTo(pts[pts.length - 1].px, baseline);
      ctx.lineTo(pts[0].px, baseline);
      ctx.closePath();
      const fill = ctx.createLinearGradient(0, padTop, 0, baseline);
      fill.addColorStop(0, withAlpha(primary, 0.35));
      fill.addColorStop(1, withAlpha(primary, 0));
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.beginPath();
      trace();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 2.5;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();
    }

    // "Now" dot with a soft halo.
    if (visible.length > 0) {
      const last = visible[visible.length - 1];
      const nx = x(nowMinute);
      const ny =
        baseline - (last.kind === "away" ? 0.02 : Math.max(0.04, Math.min(1, last.intensity))) * plotH * 0.92;
      ctx.beginPath();
      ctx.fillStyle = withAlpha(primary, 0.25);
      ctx.arc(Math.min(nx, w - 8), ny, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = primary;
      ctx.arc(Math.min(nx, w - 8), ny, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [samples, nowMinute, windowMinutes, height]);

  return (
    <figure className="strip">
      <figcaption className="strip__head">
        <div>
          <span className="title-m">Your rhythm</span>
          <span className="body-s muted strip__sub">Last {windowMinutes / 60} hours</span>
        </div>
        <div className="strip__key">
          <span className="strip__key-item label-m">
            <span className="strip__swatch" data-key="active" /> Activity
          </span>
          <span className="strip__key-item label-m">
            <span className="strip__swatch" data-key="break" /> Breaks
          </span>
        </div>
      </figcaption>
      <div className="strip__plot" style={{ height }}>
        <canvas ref={ref} className="strip__canvas" aria-label="Activity over the last hours" role="img" />
        {samples.length < 2 && (
          <div className="strip__empty">
            <span className="title-s">Your wave starts here</span>
            <p className="body-s muted">
              Give it a few minutes at the keyboard and your day starts drawing itself.
            </p>
          </div>
        )}
      </div>
    </figure>
  );
}
