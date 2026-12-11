import { PALETTE as P } from "./palette";

/**
 * A nine-branch menorah, drawn procedurally so it can be full size (on the
 * snow) or small (on the mantel). All eight lights plus the shamash are lit.
 *
 * Returns the top row of solid metal or wax in each column it covers, so
 * callers can let snow land on the arms and candles.
 */
export type MenorahSize = "large" | "small";

type Geometry = {
  spacing: number;
  candle: number;
  base: number[];
  stem: number;
  shamashLift: number;
};

const GEOMETRY: Record<MenorahSize, Geometry> = {
  // 25 wide, 17 tall including flames
  large: { spacing: 3, candle: 3, base: [9, 5], stem: 4, shamashLift: 3 },
  // 17 wide, 8 tall including flames
  small: { spacing: 2, candle: 2, base: [7], stem: 1, shamashLift: 2 },
};

export const menorahWidth = (size: MenorahSize) =>
  GEOMETRY[size].spacing * 8 + 1;

/** Total height in pixels, flames included. */
export const menorahHeight = (size: MenorahSize) => {
  const g = GEOMETRY[size];
  return g.base.length + g.stem + 1 + 1 + g.candle + g.shamashLift + 2;
};

/**
 * Draw with the bottom-left corner of the base at (x, bottom).
 * `frame` drives flame flicker; `seed` keeps each flame on its own rhythm.
 */
export function drawMenorah(
  ctx: CanvasRenderingContext2D,
  x: number,
  bottom: number,
  frame: number,
  size: MenorahSize = "large",
  candleColors: readonly string[] = [P.sky, P.silver]
): number[] {
  const g = GEOMETRY[size];
  const w = menorahWidth(size);
  const cx = x + Math.floor(w / 2);
  const tops: number[] = Array(w).fill(Infinity);
  const px = (px: number, py: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(px, py, 1, 1);
    const i = px - x;
    if (i >= 0 && i < w) tops[i] = Math.min(tops[i], py);
  };

  // Base, widest at the bottom
  let y = bottom;
  for (const bw of g.base) {
    for (let i = 0; i < bw; i++) px(cx - Math.floor(bw / 2) + i, y, P.brass);
    y--;
  }
  // Stem
  for (let i = 0; i < g.stem; i++) px(cx, y--, P.gold);
  // The bar the branches rise from
  const barY = y;
  for (let i = 0; i < w; i++) px(x + i, barY, P.gold);

  for (let b = 0; b < 9; b++) {
    const bx = x + b * g.spacing;
    const isShamash = b === 4;
    let top = barY - 1;
    if (isShamash) {
      for (let i = 0; i < g.shamashLift; i++) px(bx, top--, P.gold);
    }
    px(bx, top--, P.brass); // cup
    const wax = isShamash ? P.white : candleColors[b % candleColors.length];
    for (let i = 0; i < g.candle; i++) px(bx, top--, wax);
    drawFlame(ctx, bx, top, frame, b * 7 + 3);
  }
  return tops;
}

/** A two-pixel candle flame whose tip flickers and sometimes leans. */
export function drawFlame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  frame: number,
  seed: number
) {
  const n = Math.sin(frame * 0.9 + seed * 1.7) + Math.sin(frame * 0.37 + seed);
  ctx.fillStyle = n > 0.6 ? P.yellow : P.amber;
  ctx.fillRect(x, y, 1, 1);
  const lean = n > 1.4 ? (seed % 2 ? 1 : -1) : 0;
  ctx.fillStyle = n < -1.2 ? P.yellow : P.white;
  if (n > -1.6) ctx.fillRect(x + lean, y - 1, 1, 1);
}
