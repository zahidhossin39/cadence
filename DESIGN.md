# Design — Cadence

The visual world, recorded from what was actually built.

## Direction

**Thesis.** A break app that feels like a calm room with the lights low:
minimal, soft, alive. Every screen answers one question: what's the one next
thing to do?

**System.** Material Design 3, dark scheme. Every color is an M3 role
(`--md-primary`, `--md-surface-container`, …); components never use raw hex.
Tokens live in `app/src/styles/tokens.css`; shared components (buttons, cards,
chips, state layers, type scale) live in `app/src/styles/base.css`.

**First viewport (Today).** An 88px M3 navigation rail (Today, Tasks, Journey,
Settings, plus a search button for the command palette). A greeting with a
one-line "next step" subtitle and a day-streak chip. A hero card with a slowly
breathing ring counting down to whichever break lands first, two channel bars,
and one filled action. A focus card beside it. Three stat cards (daily goal,
focus today, energy) and the activity wave below.

## Color

| Role | Sage (default) | Meaning |
|---|---|---|
| Primary | `#7dd6c0` | Eyes, main actions |
| Tertiary | `#ffb77c` | Movement, celebration, streak |
| Focus (custom) | `#c6c0ff` | Focus sessions |
| Secondary | `#b1ccc4` | Supporting UI, energy |
| Surface | `#0e1513` → containers up to `#2f3634` | Tonal elevation |
| Warning (fixed) | `#f3c96b` | "Due soon": gentle, never alarming |

Three themes share the same roles: Sage (`instrument`), Ember (`ember`) and
Ocean (`tide`). The keys are kept because the backend persists them.

## Type

One family: **Plus Jakarta Sans Variable**, on the M3 type scale (`.display-*`,
`.headline-*`, `.title-*`, `.body-*`, `.label-*`). Sentence case everywhere:
no uppercase micro-labels. Ticking numbers use `.num` (tabular figures).

## Shape and space

M3 corner scale: 8px chips, 16px stat cards and list items, 28px main cards,
pill buttons. 4dp spacing grid. Pages share a `.page` scaffold: 32px padding,
24px vertical rhythm.

## Motion

M3 easing (`--ease-standard`, `--ease-decelerate`, a light spring for
playful moments). Purposeful motion only:

- The hero ring and the rail logo breathe on an 8s cycle (3s when a break is due).
- Cards rise in with a short stagger. Views fade up on switch.
- The nav pill, switches, theme checkmark and WIP dots spring.
- Completing a task plays a check-and-slide before the row leaves.
- Two ambient blobs drift behind the app very slowly.

`prefers-reduced-motion` collapses all of it.

## Behavioural design

Adapted ethically from the six-step "addictive app" framework:

- **Paved path:** the Today subtitle always names the single next step.
- **Lazy thumb:** one filled primary action per card, steppers instead of
  typing, and the command palette (Ctrl+K or the rail button).
- **Slot machine:** each credited break shows a snackbar with a varied
  thank-you, never the same one twice in a row.
- **Piggy bank:** a day streak and a daily goal ring, value you build up.
- Deliberately not used: the "bottomless pit". There's no endless feed; the app
  wants you to leave it.

## Break overlay

Same four stages (glow → banner → dim → active), restyled: soft edge glow in
the channel color, a pill banner, a tinted dimming veil, and a large ring
countdown with a breathing orb during eye rests. It only ever gets darker,
never brighter.
