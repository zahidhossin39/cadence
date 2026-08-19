# Design — Cadence

The visual world, recorded from what was actually built.

## Direction contract

**THESIS.** A break app that reads like an instrument watching a system, not a
timer counting down at you. It refuses the category default: a progress ring on
a pastel card with a tomato somewhere.

**OWN-WORLD.** Aviation annunciator panel. Deep desaturated blue-black painted
metal, engraved hairline rules, backlit legend plates, and a four-lamp status
vocabulary lifted intact from cockpit convention — nominal, advisory, caution,
warning. Barely-rounded geometry (2–10px) and condensed uppercase legends carry
the identity with all content removed.

**STORY.** The user sees five live channels at once, understands which one needs
them without reading a word, and trusts that the app is measuring something real
rather than running a stopwatch.

**FIRST VIEWPORT.** Left rail (60px, four destinations). Across the top, the
annunciator strip — five backlit plates, dim when nominal, lit in their status
color when they want attention. Below it, the day's activity trace cut into a
recessed well. Under that, NEXT BREAK on the left with the countdown and its two
controls, SESSION on the right with focus control and today's figures.

**FORM.** Annunciator panel, chosen over a seismograph-trace world because a full
app (tasks, log, settings) needs somewhere for everything to live, and over the
category standard because the category standard is what gets uninstalled.

## Color

Strategy: **Restrained** — neutrals plus a semantic four-lamp vocabulary. The
status colors are never decoration, never category coloring, never applied to
inactive elements. Dark only; the physical scene is a developer at hour eight in
a dim room next to a dark IDE, and a surface that goes bright is hostile there.

| Role | Token | Value |
|---|---|---|
| Ground (app) | `--panel-base` | `#090d13` |
| Panel face | `--panel-surface` | `#0e141c` |
| Raised control | `--panel-raised` | `#141c26` |
| Recessed well | `--panel-recess` | `#06090e` |
| Overlay ground | `--panel-void` | `#04060a` |
| Hairline | `--rule` | `#1d2733` |
| Ink | `--ink` / `--ink-bright` | `#b2c0d1` / `#e6ecf4` |
| Unlit legend | `--ink-ghost` | `#313d4c` |
| Nominal (engaged) | `--nominal` | `#4ed89f` |
| Advisory (primary) | `--advisory` | `#46c9e2` |
| Caution | `--caution` | `#f0b429` |
| Warning | `--warning` | `#ff5f45` |

The ground is blue-black, never neutral grey and never `#000` — painted metal
has a hue, and that is what separates this from a generic dark dashboard.

## Type

One family plus one measurement face.

- `--font-ui`: **Barlow** — a low-contrast grotesk drawn from Californian
  highway and public signage, the same lineage as panel legends.
- `--font-label`: **Barlow Condensed** — every label in the app, uppercase at
  `0.16em` tracking via `.legend`. This single class is the signature.
- `--font-data`: **JetBrains Mono** — via `.readout`, with tabular figures.
  Used only for measured quantities: timers, counts, scores. Not costume; every
  number it sets is a measurement, and tabular figures stop readouts jittering
  as they count.

Fixed rem scale, ratio ~1.2: 11 / 12 / 14 / 16 / 18 / 22 / 28, plus 44 for panel
readouts and 80 for the overlay countdown. All fonts are self-hosted via
`@fontsource` — the app makes no network requests of any kind.

## Geometry and elevation

Radii stop at 10px (`--r-xs` 2 through `--r-lg` 10). Instrument hardware is
barely rounded, and staying here is what keeps the app out of the rounded-2xl
card look.

Elevation is declared once per element. Panels use a 1px hairline border and no
shadow. `--shadow-float` is reserved for things that genuinely float: the break
banner and menus. `.bevel` adds the milled-metal catch-light (light top edge,
dark bottom) where a face should read as machined.

## Components

- **`.lamp`** — the annunciator plate. Unlit: ghost text on a recessed face.
  Lit: a gradient wash rising from the bottom edge (the lamp sits *behind* the
  plate, so light throws upward), legend and pilot light in the status color, and
  a 1px top edge in it. Caution and warning breathe on a 4.2s cycle — slow enough
  to read as an instrument coming alive, never a notification flashing.
- **`.strip`** — recessed well, canvas-drawn trace at device-pixel resolution so
  the ruled hairlines stay crisp on HiDPI. Hour rules, break/away bands under the
  trace, live now-cursor.
- **`.ov`** — the break overlay. Four escalating stages, each moving *darker*,
  never brighter. Edge glow (click-through) → banner (click-through) → veil dim →
  full break. The veil uses `backdrop-filter: blur(18px)` so the work behind stays
  faintly legible: deliberate, since seeing the page you left lowers the cost of
  returning to it.
- **Gauge, not ring** — the overlay measures on a graduated linear scale with
  real tick marks. Progress rings standing in for content are banned here.

## Motion

140–340ms on state transitions, `cubic-bezier(0.16, 1, 0.3, 1)`. Motion conveys
state change only. Progress bars animate `transform: scaleX()` rather than
`width`, because they tick every second for the whole working day and animating
width would relayout on every frame.

`prefers-reduced-motion` collapses all durations to 1ms and flattens every
breathing animation to a steady lamp. The overlay must never flash or strobe —
it fires unannounced, full-screen, possibly at hour eight in a dim room.

## Voice

Plain, direct, and never scolding. The app explains what it is doing and why in
the user's terms: "Holding off until you pause. Interrupting mid-thought costs
more than the break saves." Not "Signaling upcoming rest with ambient
illumination wash."

Two hard copy rules:
1. **No theme cosplay in functional labels.** The panel world lives in the
   visuals, not in the button text.
2. **No false certainty.** The eye-interval help text states outright that the
   20-20-20 evidence is mixed. The product does not pretend settled medicine.

Empty states teach the mechanism rather than announcing absence. Nothing in the
app is allowed to make the user feel behind — a recharging battery, never a
breakable streak.
