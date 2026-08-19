let ctx: AudioContext | null = null;

export function chime(kind: "start" | "end"): void {
  // Built at first call, not at import: a context created before any user
  // gesture starts suspended and the first chime would be silent.
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});

  const [first, second] = kind === "start" ? [660, 440] : [440, 660];

  function note(freq: number, at: number) {
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    osc.connect(gain);
    gain.connect(ctx!.destination);

    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.08, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.18);

    osc.start(at);
    osc.stop(at + 0.18);
  }

  note(first, ctx.currentTime);
  note(second, ctx.currentTime + 0.18);
}
