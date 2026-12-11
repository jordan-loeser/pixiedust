import { Applet } from "pixiedust";
import { drawFlame, drawMenorah, menorahWidth } from "../lib/menorah";
import { CLASSIC_BULBS, PALETTE as P } from "../lib/palette";
import { SeasonalConfig, isSeasonActive } from "../lib/schedule";
import { Sprite, drawSprite, mulberry32 } from "../lib/sprite";

const DEFAULT_FRAME_RATE = 15;
const DEFAULT_DURATION_S = 15;

// Layout on the 128 × 32 panel
const MANTEL = { x0: 31, x1: 96, y: 8 };
const BRICK = { x0: 35, x1: 92, y0: 10, y1: 30 };
const BOX = { x0: 46, x1: 81, y0: 15, y1: 30 };
const WINDOW = { x0: 4, x1: 25, y0: 3, y1: 22 };
const TREE = { cx: 112, top: 2, bottom: 27 };

/**
 * Fire palette by heat. Gamma 2.8 crushes dim reds to nothing, so the low end
 * jumps straight from off to a saturated ember instead of fading through
 * browns: every pixel is either clearly lit or black.
 */
const HEAT = [
  null, null, null, null,
  P.ember, P.ember, P.red, P.red, P.red,
  P.orange, P.orange, P.orange, P.amber, P.amber,
  P.yellow, P.yellow, P.white,
];
const MAX_HEAT = HEAT.length - 1;

const STOCKING = (body: string): Sprite => ({
  rows: [
    "WWWW..",
    "WWWW..",
    "BBBB..",
    "BbBB..",
    "BBBB..",
    "BBbB..",
    "BBBBB.",
    "BBBBBB",
    ".BBBBB",
  ],
  legend: { W: P.cuff, B: body, b: P.snow },
});

export type FireplaceSchema = SeasonalConfig & {
  frameRate?: number;
  duration?: number;
  /** A lit menorah on the mantel; otherwise three pillar candles. */
  menorah?: boolean;
  /** The tree to the right of the hearth. */
  tree?: boolean;
  /** The snowy window to the left. */
  window?: boolean;
};

/**
 * A living room at night: a brick hearth with a log fire, stockings hung
 * from the mantel, a menorah lit on top. Snow falls past the window on the
 * left and the tree's lights blink on the right.
 */
export class FireplaceApplet extends Applet {
  public id = "holiday-fireplace";
  public isDone = false;
  public isActive = false;
  protected gifQuality = 1;

  private config: FireplaceSchema;
  private duration: number;
  private frame = 0;
  private rand = mulberry32(1);
  private heat: number[][] = [];
  private bricks: string[][] = [];
  private snow: { x: number; y: number; v: number }[] = [];
  private treeLights: { x: number; y: number; c: string; p: number }[] = [];
  private treeRows: [number, number, number][] = [];

  constructor(canvas: HTMLCanvasElement, config: FireplaceSchema = {}) {
    super(canvas, config.frameRate ?? DEFAULT_FRAME_RATE);
    this.config = config;
    this.duration = config.duration ?? DEFAULT_DURATION_S;
  }

  async setup() {
    this.frame = 0;
    this.isDone = false;
    this.isActive = isSeasonActive(this.config);
    if (!this.isActive) return;
    this.rand = mulberry32(Date.now());

    const w = BOX.x1 - BOX.x0 + 1;
    const h = BOX.y1 - BOX.y0 + 1;
    this.heat = Array.from({ length: h }, () => Array(w).fill(0));
    // Start with the fire already going
    for (let i = 0; i < 40; i++) this.stepFire();

    // Running-bond bricks: 5×2 with a 1px mortar line, a few lighter ones
    this.bricks = [];
    for (let y = BRICK.y0; y <= BRICK.y1; y++) {
      const row: string[] = [];
      const course = Math.floor((y - BRICK.y0) / 3);
      const offset = course % 2 ? 3 : 0;
      for (let x = BRICK.x0; x <= BRICK.x1; x++) {
        const mortar = (y - BRICK.y0) % 3 === 2 || (x - BRICK.x0 + offset) % 6 === 5;
        const id = Math.floor((x - BRICK.x0 + offset) / 6) * 31 + course * 7;
        row.push(mortar ? "" : id % 5 === 0 ? P.brickHi : P.brick);
      }
      this.bricks.push(row);
    }

    this.snow = Array.from({ length: 14 }, () => ({
      x: WINDOW.x0 + 1 + this.rand() * (WINDOW.x1 - WINDOW.x0 - 1),
      y: WINDOW.y0 + this.rand() * (WINDOW.y1 - WINDOW.y0),
      v: 0.15 + this.rand() * 0.2,
    }));

    // Tree tiers: [y, left, right]
    this.treeRows = [];
    const tiers = [
      { y0: TREE.top + 2, y1: 10, w0: 1, w1: 7 },
      { y0: 9, y1: 17, w0: 4, w1: 10 },
      { y0: 16, y1: TREE.bottom - 3, w0: 6, w1: 13 },
    ];
    for (const t of tiers) {
      for (let y = t.y0; y <= t.y1; y++) {
        const k = (y - t.y0) / (t.y1 - t.y0);
        const half = Math.round(t.w0 + (t.w1 - t.w0) * k);
        this.treeRows.push([y, TREE.cx - half, TREE.cx + half]);
      }
    }
    this.treeLights = [];
    let n = 0;
    for (const [y, l, r] of this.treeRows) {
      if (y % 3 !== 1) continue;
      for (let x = l + 1 + (y % 2); x < r; x += 4) {
        this.treeLights.push({
          x,
          y,
          c: CLASSIC_BULBS[n++ % CLASSIC_BULBS.length],
          p: this.rand() * Math.PI * 2,
        });
      }
    }
  }

  draw() {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (this.config.window !== false) this.drawWindow();
    if (this.config.tree !== false) this.drawTree();
    this.drawHearth();
    this.stepFire();
    this.drawFire();
    this.drawLogs();
    this.drawMantel();

    this.frame += 1;
    this.isDone = this.frame >= this.frameRate * this.duration;
  }

  private px(x: number, y: number, c: string) {
    this.ctx.fillStyle = c;
    this.ctx.fillRect(x, y, 1, 1);
  }

  private drawHearth() {
    this.bricks.forEach((row, ry) =>
      row.forEach((c, rx) => {
        if (!c) return;
        const x = BRICK.x0 + rx;
        const y = BRICK.y0 + ry;
        // Leave the firebox open, with its top corners rounded
        const inBox = x >= BOX.x0 && x <= BOX.x1 && y >= BOX.y0;
        const corner =
          y === BOX.y0 && (x === BOX.x0 || x === BOX.x1);
        if (inBox && !corner) return;
        this.px(x, y, c);
      })
    );
    // Hearthstone
    for (let x = MANTEL.x0 + 1; x <= MANTEL.x1 - 1; x++) this.px(x, 31, P.star);
  }

  /** Classic spreading fire: heat rises, drifts sideways, and cools. */
  private stepFire() {
    const h = this.heat.length;
    const w = this.heat[0].length;
    // The source: hot where the logs are, flaring a little at random
    const src = h - 3;
    for (let x = 0; x < w; x++) {
      const d = Math.abs(x - (w - 1) / 2);
      const base = d < 11 ? MAX_HEAT : d < 14 ? MAX_HEAT - 5 : 0;
      this.heat[src][x] = Math.max(0, base - Math.floor(this.rand() * 4));
    }
    for (let y = 1; y <= src; y++) {
      for (let x = 0; x < w; x++) {
        const v = this.heat[y][x];
        const r = Math.floor(this.rand() * 3);
        const dst = Math.min(w - 1, Math.max(0, x - r + 1));
        this.heat[y - 1][dst] = Math.max(0, v - (this.rand() < 0.62 ? 1 : 0) - (r === 2 ? 1 : 0));
      }
    }
  }

  private drawFire() {
    this.heat.forEach((row, ry) =>
      row.forEach((v, rx) => {
        const c = HEAT[Math.min(v, MAX_HEAT)];
        if (!c) return;
        const x = BOX.x0 + rx;
        const y = BOX.y0 + ry;
        if (y === BOX.y0 && (x === BOX.x0 || x === BOX.x1)) return;
        this.px(x, y, c);
      })
    );
  }

  private drawLogs() {
    const cx = Math.floor((BOX.x0 + BOX.x1) / 2);
    const log = (x0: number, x1: number, y: number) => {
      for (let x = x0; x <= x1; x++) {
        this.px(x, y, P.wood);
        this.px(x, y + 1, P.woodDark);
      }
      this.px(x0, y, P.amber);
      this.px(x1, y, P.amber);
    };
    log(cx - 13, cx + 12, 29);
    log(cx - 8, cx + 8, 27);
    // Embers glowing along the top of the logs
    for (let x = cx - 12; x <= cx + 11; x += 2) {
      const v = Math.sin(this.frame * 0.4 + x * 1.3);
      if (v > 0.3) this.px(x, 29, v > 0.8 ? P.yellow : P.orange);
    }
  }

  private drawMantel() {
    const { y } = MANTEL;
    for (let x = MANTEL.x0; x <= MANTEL.x1; x++) {
      this.px(x, y, P.wood);
      this.px(x, y + 1, P.woodDark);
    }

    // Garland scalloped along the mantel's edge, with lights
    let n = 0;
    for (let x = MANTEL.x0 + 1; x <= MANTEL.x1 - 1; x++) {
      const dip = Math.round(Math.sin(((x - MANTEL.x0) / 11) * Math.PI) ** 2 * 2);
      this.px(x, y + 2 + dip, P.green);
      if ((x - MANTEL.x0) % 11 === 5) {
        const on = Math.sin(this.frame * 0.25 + n * 2.1) > -0.2;
        this.px(x, y + 3 + dip, on ? CLASSIC_BULBS[n % CLASSIC_BULBS.length] : P.pine);
        n++;
      }
    }

    // Stockings hang over the brick on either side of the firebox
    this.drawStocking(STOCKING(P.green), 38, y + 4);
    this.drawStocking(STOCKING(P.cranberry), 84, y + 4);

    // On top: a lit menorah, or three pillar candles
    if (this.config.menorah !== false) {
      const mw = menorahWidth("small");
      drawMenorah(this.ctx, Math.floor((MANTEL.x0 + MANTEL.x1 - mw) / 2) + 1, y - 1, this.frame, "small");
    } else {
      [[54, 5], [63, 7], [72, 4]].forEach(([x, h], i) => {
        for (let k = 0; k < h; k++) {
          this.px(x, y - 1 - k, P.cuff);
          this.px(x + 1, y - 1 - k, P.cuff);
        }
        drawFlame(this.ctx, x + (i % 2), y - 1 - h, this.frame, i * 5);
      });
    }
  }

  /** Stockings get a 1px black outline so they stand clear of the brick. */
  private drawStocking(s: Sprite, x: number, y: number) {
    const { ctx } = this;
    ctx.fillStyle = "#000";
    s.rows.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) {
        if (row[rx] === ".") continue;
        ctx.fillRect(x + rx - 1, y + ry, 3, 1);
        ctx.fillRect(x + rx, y + ry - 1, 1, 3);
      }
    });
    drawSprite(ctx, s, x, y);
  }

  private drawWindow() {
    const { x0, x1, y0, y1 } = WINDOW;
    // Moon in the upper pane
    const mx = x1 - 6;
    const my = y0 + 5;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++)
        if (dx * dx + dy * dy <= 5) this.px(mx + dx, my + dy, P.moon);

    // Falling snow behind the glass
    for (const f of this.snow) {
      f.y += f.v;
      if (f.y > y1 - 2) {
        f.y = y0 + 1;
        f.x = x0 + 1 + this.rand() * (x1 - x0 - 1);
      }
      const sx = Math.round(f.x + Math.sin(this.frame * 0.08 + f.x) * 0.8);
      if (sx > x0 && sx < x1) this.px(sx, Math.round(f.y), P.frost);
    }
    // Snow on the outside sill
    for (let x = x0 + 1; x < x1; x++) this.px(x, y1 - 1, P.snow);

    // Frame and muntins
    const mid = Math.floor((x0 + x1) / 2);
    const midY = Math.floor((y0 + y1) / 2);
    for (let x = x0; x <= x1; x++) {
      this.px(x, y0, P.wood);
      this.px(x, midY, P.wood);
      this.px(x, y1, P.wood);
    }
    for (let y = y0; y <= y1; y++) {
      this.px(x0, y, P.wood);
      this.px(mid, y, P.wood);
      this.px(x1, y, P.wood);
    }
    for (let x = x0 - 1; x <= x1 + 1; x++) this.px(x, y1 + 1, P.woodDark);
  }

  private drawTree() {
    for (const [y, l, r] of this.treeRows) {
      for (let x = l; x <= r; x++) {
        // A darker edge on each tier reads as layered boughs
        this.px(x, y, (x + y) % 5 === 0 ? P.pine : P.green);
      }
    }
    // Trunk
    for (let y = TREE.bottom - 2; y <= TREE.bottom; y++) {
      this.px(TREE.cx - 1, y, P.woodDark);
      this.px(TREE.cx, y, P.wood);
      this.px(TREE.cx + 1, y, P.woodDark);
    }
    // Presents
    const box = (x: number, w: number, h: number, c: string, ribbon: string) => {
      for (let dy = 0; dy < h; dy++)
        for (let dx = 0; dx < w; dx++)
          this.px(x + dx, 31 - dy, dx === Math.floor(w / 2) || dy === h - 1 ? ribbon : c);
    };
    box(TREE.cx - 10, 5, 4, P.blue, P.silver);
    box(TREE.cx + 4, 6, 3, P.cranberry, P.gold);
    box(TREE.cx - 3, 4, 3, P.gold, P.cranberry);

    // Blinking lights
    for (const l of this.treeLights) {
      const on = Math.sin(this.frame * 0.3 + l.p) > -0.1;
      if (on) this.px(l.x, l.y, l.c);
    }
    // Star on top, flaring now and then
    const flare = Math.sin(this.frame * 0.2) > 0.6;
    const sy = TREE.top + 1;
    this.px(TREE.cx, sy, P.yellow);
    this.px(TREE.cx - 1, sy, P.gold);
    this.px(TREE.cx + 1, sy, P.gold);
    this.px(TREE.cx, sy - 1, P.gold);
    this.px(TREE.cx, sy + 1, P.gold);
    if (flare) {
      this.px(TREE.cx - 2, sy, P.amber);
      this.px(TREE.cx + 2, sy, P.amber);
      this.px(TREE.cx, sy - 2, P.white);
    }
  }
}

export default FireplaceApplet;
