// Where the hover card goes: beside the pointer, above it and to its right. In the right half it is to the left,
// and near the top it is below. It stays inside the picture where there is room for it.

interface Size {
  w: number;
  h: number;
}
interface At {
  x: number;
  y: number;
}

// Clear of the pointer to its sides and above, and of the arrow's own height below.
const ASIDE = 14;
const ABOVE = 12;
const BELOW = 22;
const EDGE = 4;

const within = (v: number, size: number, room: number) => Math.max(EDGE, Math.min(v, room - EDGE - size));

// `pointer` is from the corner of the scene, whose own corner is at `scene` in `frame`: what the card is placed in
// and seen through. A scene may be larger than its frame and begin outside it, as on the start screen.
export function tagAt(pointer: At, scene: At, frame: Size, tag: Size): At {
  const [x, y] = [pointer.x + scene.x, pointer.y + scene.y];
  const [right, left] = [x + ASIDE, x - ASIDE - tag.w];
  const [fitsRight, fitsLeft] = [right + tag.w <= frame.w - EDGE, left >= EDGE];
  const toLeft = x > frame.w / 2 ? fitsLeft || !fitsRight : !fitsRight && fitsLeft;
  const above = y - ABOVE - tag.h;
  return { x: within(toLeft ? left : right, tag.w, frame.w), y: within(above >= EDGE ? above : y + BELOW, tag.h, frame.h) };
}
