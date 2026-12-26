// The firefly mark as path data, for the logo on the page (Logo.tsx) and for pictures drawn on a
// canvas. In the mark's own units: it fills the square from (113, 84), 800 wide, turned 34 degrees.

export const MARK = {
  view: { x: 113, y: 84, size: 800 },
  turn: 34,
  // One half: an antenna, its tip and a wing. The other half is its mirror image.
  antenna: 'M538 236L584 174H642',
  tip: { x: 680, y: 174, r: 30 },
  wing: 'M612 344C762 346 851 452 874 594C810 651 711 664 636 622C626 529 623 436 612 344ZM664 444L766 514L746 542L650 474Z',
  head: 'M426 278C426 226 456 206 500 206C544 206 574 226 574 278C574 320 548 346 500 346C452 346 426 320 426 278Z',
  neck: { x: 408, y: 376, width: 184, height: 46, r: 15 },
  // The LED that is its body, the light on the LED, and the traces under it.
  body: 'M418 446H582V650A82 82 0 0 1 418 650Z',
  shine: 'M454 490V646A48 48 0 0 0 494 692',
  legs: 'M500 788V872M386 758L336 822M614 758L664 822',
} as const;

const INK = '#16191d';
const LED = '#0e7a62';

// The strip at the foot of a picture that is sent or kept: the mark and the address, small, where they cover nothing. Its
// top left is at (x, y), and it is 1.8 times as high as the mark.
export function drawStrip(g: CanvasRenderingContext2D, x: number, y: number, mark: number, font: string): void {
  const left = x + Math.round(mark * 0.6);
  const middle = y + (mark * 1.8) / 2;
  g.save();
  g.globalAlpha = 0.8;
  drawMark(g, left, middle - mark / 2, mark);
  g.font = `600 ${Math.round(mark * 0.55)}px ${font}`;
  g.fillStyle = '#5b6169';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText('circuitplan.com', left + mark * 1.25, middle);
  g.restore();
}

// The mark, size pixels square with its top left at (x, y), in the colours of the light theme.
export function drawMark(g: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  g.save();
  g.translate(x, y);
  g.scale(size / MARK.view.size, size / MARK.view.size);
  g.translate(-MARK.view.x, -MARK.view.y);
  g.translate(500, 514);
  g.rotate((MARK.turn * Math.PI) / 180);
  g.translate(-500, -514);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const side of [1, -1]) {
    g.save();
    if (side < 0) g.setTransform(g.getTransform().translate(1000, 0).scale(-1, 1));
    g.strokeStyle = INK;
    g.lineWidth = 32;
    g.stroke(new Path2D(MARK.antenna));
    g.lineWidth = 24;
    g.beginPath();
    g.arc(MARK.tip.x, MARK.tip.y, MARK.tip.r, 0, 2 * Math.PI);
    g.stroke();
    g.fillStyle = INK;
    g.fill(new Path2D(MARK.wing), 'evenodd');
    g.restore();
  }
  g.fillStyle = INK;
  g.fill(new Path2D(MARK.head));
  const { x: nx, y: ny, width, height, r } = MARK.neck;
  g.fill(new Path2D(`M${nx + r} ${ny}H${nx + width - r}A${r} ${r} 0 0 1 ${nx + width} ${ny + r}V${ny + height - r}A${r} ${r} 0 0 1 ${nx + width - r} ${ny + height}H${nx + r}A${r} ${r} 0 0 1 ${nx} ${ny + height - r}V${ny + r}A${r} ${r} 0 0 1 ${nx + r} ${ny}Z`));
  g.fillStyle = LED;
  g.fill(new Path2D(MARK.body));
  g.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  g.lineWidth = 22;
  g.stroke(new Path2D(MARK.shine));
  g.strokeStyle = LED;
  g.lineWidth = 34;
  g.stroke(new Path2D(MARK.legs));
  g.restore();
}
