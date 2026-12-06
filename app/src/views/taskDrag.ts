import { useEffect, useRef, useState } from "react";

/*
  Long-press to drag tasks, within Now / Later and between them.

  A quick swipe still scrolls: the drag only starts after the finger (or
  mouse) has stayed put for HOLD_MS. While dragging, the lifted row follows
  the pointer and the other rows slide apart to show where it will land.
  Everything here is transforms, so nothing reflows mid-drag.
*/

export type ListKey = "now" | "later";

const HOLD_MS = 380;
const SLOP_PX = 8; // movement allowed during the hold before it counts as a scroll
const EDGE_PX = 72; // auto-scroll zone at the top and bottom of the scroller

type Drag = {
  id: string;
  from: ListKey;
  /** Natural index in its own list. */
  fromIdx: number;
  /** Row height plus the gap between rows: how far others slide. */
  h: number;
  startY: number;
  y: number;
  to: ListKey;
  /** Insert position in `to`, counted without the dragged row. */
  toIdx: number;
};

type Options = {
  lists: Record<ListKey, string[]>;
  /** False when `list` can't take another task (Now at its cap). */
  canEnter: (list: ListKey, from: ListKey) => boolean;
  onDrop: (id: string, list: ListKey, beforeId: string | null) => void;
  onStart?: () => void;
};

function scrollerOf(el: HTMLElement): HTMLElement {
  for (let n: HTMLElement | null = el.parentElement; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return (document.scrollingElement as HTMLElement) ?? document.documentElement;
}

export function useTaskDrag({ lists, canEnter, onDrop, onStart }: Options) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const opts = useRef({ lists, canEnter, onDrop, onStart });
  opts.current = { lists, canEnter, onDrop, onStart };
  const suppressClick = useRef(false);
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanup.current?.(), []);

  const set = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  /** Where would the row land if dropped at viewport y? */
  const locate = (y: number, d: Drag): { to: ListKey; toIdx: number } => {
    const sections = (["now", "later"] as ListKey[])
      .map((k) => ({ k, el: document.querySelector<HTMLElement>(`[data-drop-list="${k}"]`) }))
      .filter((s): s is { k: ListKey; el: HTMLElement } => !!s.el);
    // The section under the pointer, or the nearest one.
    let best = sections[0];
    let bestDist = Infinity;
    for (const s of sections) {
      const r = s.el.getBoundingClientRect();
      const dist = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (dist < bestDist) {
        best = s;
        bestDist = dist;
      }
    }
    const to = best?.k ?? d.from;
    // Count rows (other than the dragged one) whose middle is above y.
    // Uses their natural positions: the transform is subtracted back out.
    const ids = opts.current.lists[to].filter((id) => id !== d.id);
    let toIdx = 0;
    for (const id of ids) {
      const el = document.querySelector<HTMLElement>(`[data-task-id="${id}"]`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const shift = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42 || 0;
      if (y > r.top - shift + r.height / 2) toIdx++;
    }
    return { to, toIdx };
  };

  const begin = (e: React.PointerEvent<HTMLElement>, id: string, from: ListKey) => {
    if (e.button !== 0 || dragRef.current) return;
    const row = e.currentTarget.closest<HTMLElement>("[data-task-id]");
    if (!row) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let lastY = startY;
    let scroller: HTMLElement | null = null;
    let raf = 0;
    let started = false;

    const stop = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("touchmove", blockScroll);
      document.body.classList.remove("is-task-dragging");
      cleanup.current = null;
    };

    // Keeps the page still while a row is lifted (touch would scroll it).
    const blockScroll = (ev: TouchEvent) => {
      if (started) ev.preventDefault();
    };

    const update = () => {
      const d = dragRef.current;
      if (!d) return;
      set({ ...d, y: lastY, ...locate(lastY, d) });
    };

    // Near the top or bottom edge, scroll so long lists can be crossed.
    const edgeScroll = () => {
      if (!scroller || !dragRef.current) return;
      const r = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
      const speed = lastY < r.top + EDGE_PX ? -(r.top + EDGE_PX - lastY) / 6 : lastY > r.bottom - EDGE_PX ? (lastY - (r.bottom - EDGE_PX)) / 6 : 0;
      if (speed) {
        const before = scroller.scrollTop;
        scroller.scrollTop += speed;
        if (scroller.scrollTop !== before) {
          // Rows moved under a still pointer: keep the lifted row with it.
          const d = dragRef.current;
          set({ ...d, startY: d.startY - (scroller.scrollTop - before) });
          update();
        }
      }
      raf = requestAnimationFrame(edgeScroll);
    };

    const timer = window.setTimeout(() => {
      started = true;
      const list = opts.current.lists[from];
      const r = row.getBoundingClientRect();
      const next = row.nextElementSibling as HTMLElement | null;
      const gap = next ? next.getBoundingClientRect().top - r.bottom : 8;
      suppressClick.current = true;
      scroller = scrollerOf(row);
      document.body.classList.add("is-task-dragging");
      navigator.vibrate?.(12);
      opts.current.onStart?.();
      const fromIdx = list.indexOf(id);
      set({ id, from, fromIdx, h: r.height + gap, startY, y: lastY, to: from, toIdx: fromIdx });
      raf = requestAnimationFrame(edgeScroll);
    }, HOLD_MS);

    const move = (ev: PointerEvent) => {
      lastY = ev.clientY;
      if (!started) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > SLOP_PX) stop();
        return;
      }
      update();
    };

    const up = () => {
      const d = dragRef.current;
      stop();
      if (!d) return;
      set(null);
      // Let the click that follows this pointerup be swallowed, then re-arm.
      window.setTimeout(() => (suppressClick.current = false), 0);
      const sameSpot = d.to === d.from && d.toIdx === d.fromIdx;
      if (sameSpot || (d.to !== d.from && !opts.current.canEnter(d.to, d.from))) return;
      const ids = opts.current.lists[d.to].filter((x) => x !== d.id);
      opts.current.onDrop(d.id, d.to, ids[d.toIdx] ?? null);
    };

    const cancel = () => {
      stop();
      if (dragRef.current) set(null);
      window.setTimeout(() => (suppressClick.current = false), 0);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("touchmove", blockScroll, { passive: false });
    cleanup.current = stop;
  };

  /** How far a resting row slides to open the gap / close the hole. */
  const offset = (id: string, list: ListKey): number => {
    if (!drag || id === drag.id) return 0;
    const ids = lists[list];
    const j = ids.indexOf(id);
    let y = 0;
    if (list === drag.from && j > drag.fromIdx) y -= drag.h; // close the hole it left
    if (list === drag.to && blocked(drag) === false) {
      const p = ids.filter((x) => x !== drag.id).indexOf(id);
      if (p >= drag.toIdx) y += drag.h; // open the gap where it will land
    }
    return y;
  };

  const blocked = (d: Drag) => d.to !== d.from && !canEnter(d.to, d.from);

  return {
    drag,
    /** The list the lifted row is over, and whether it's refused there. */
    over: drag ? { list: drag.to, blocked: blocked(drag) } : null,
    /** Spread on each draggable row's handle area. */
    handle: (id: string, list: ListKey) => ({
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => begin(e, id, list),
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      onClickCapture: (e: React.MouseEvent) => {
        if (suppressClick.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
    }),
    /** Inline style for a row: lifted, sliding, or at rest. */
    rowStyle: (id: string, list: ListKey): React.CSSProperties | undefined => {
      if (!drag) return undefined;
      if (id === drag.id) return { transform: `translateY(${drag.y - drag.startY}px) scale(1.02)` };
      const y = offset(id, list);
      return y ? { transform: `translateY(${y}px)` } : undefined;
    },
  };
}
