// A card's picture turned by a finger drawn sideways across it, as its arrow turns it: to the left
// goes on to the second side, to the right back to the first. Up and down is left to the page, which
// still scrolls under the finger; a mouse uses the arrow.

import { useRef } from 'react';
import type { PointerEvent } from 'react';

// How far a finger moves before it is known to go sideways or up and down, in CSS pixels.
export const SLOP = 10;
// How far a stroke goes for the picture to turn; a quick one turns it from half as far.
export const FAR = 48;
export const QUICK = 0.4; // pixels a millisecond
// How far the picture follows the finger, at most.
export const REACH = 56;

/** Where a stroke is going once it has moved past SLOP: sideways, or up and down. */
export function strokeAxis(dx: number, dy: number): 'side' | 'up' | undefined {
  if (Math.hypot(dx, dy) < SLOP) return undefined;
  return Math.abs(dx) > Math.abs(dy) ? 'side' : 'up';
}

/** Whether a finished stroke turns the picture: it went toward the other side, far or quick enough. */
export function strokeTurns(dx: number, ms: number, onSecond: boolean): boolean {
  if (dx === 0 || (dx < 0) === onSecond) return false;
  const far = Math.abs(dx);
  return far >= FAR || (far >= FAR / 2 && far / Math.max(ms, 1) >= QUICK);
}

/** How far the picture moves under the finger: with it toward the other side, only a little the way there is none. */
export function strokeShift(dx: number, onSecond: boolean): number {
  const toward = (dx < 0) !== onSecond;
  return Math.max(-REACH, Math.min(REACH, dx * (toward ? 0.6 : 0.2)));
}

/**
 * Handlers for the picture, and a check for the click that ends a stroke, which should open nothing.
 * While a finger moves it the picture carries data-swiping and its shift in --swipe. `starting` is
 * called once a stroke is known to go sideways, before it ends.
 */
export function useSwipe({ on, onSecond, turn, starting }: { on: boolean; onSecond: boolean; turn: () => void; starting?: () => void }) {
  const stroke = useRef<{ id: number; x: number; y: number; t: number; side: boolean } | null>(null);
  const swiped = useRef(false);
  const end = (el: HTMLElement) => {
    stroke.current = null;
    delete el.dataset.swiping;
    el.style.removeProperty('--swipe');
  };
  const handlers = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      swiped.current = false;
      if (!on || e.pointerType === 'mouse' || !e.isPrimary) return;
      stroke.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, side: false };
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const s = stroke.current;
      if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.x;
      if (!s.side) {
        const axis = strokeAxis(dx, e.clientY - s.y);
        if (!axis) return;
        if (axis === 'up') return void (stroke.current = null);
        s.side = true;
        swiped.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.dataset.swiping = '';
        starting?.();
      }
      e.currentTarget.style.setProperty('--swipe', `${strokeShift(dx, onSecond)}px`);
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const s = stroke.current;
      if (!s || e.pointerId !== s.id) return;
      if (s.side && strokeTurns(e.clientX - s.x, e.timeStamp - s.t, onSecond)) turn();
      end(e.currentTarget);
    },
    onPointerCancel(e: PointerEvent<HTMLElement>) {
      if (stroke.current?.id === e.pointerId) end(e.currentTarget);
    },
  };
  const wasSwipe = () => {
    const was = swiped.current;
    swiped.current = false;
    return was;
  };
  return { handlers, wasSwipe };
}
