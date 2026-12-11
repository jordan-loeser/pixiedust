import { Applet, Font } from "pixiedust";
import { drawMenorah, menorahWidth } from "../lib/menorah";
import { PALETTE as P } from "../lib/palette";
import { SeasonalConfig, isSeasonActive } from "../lib/schedule";
import { mulberry32 } from "../lib/sprite";
import { TextBitmap, drawText, inkRows, renderText } from "../lib/text";

const DEFAULT_FRAME_RATE = 15;
const DEFAULT_DURATION_S = 16;
const PILE_MAX = 7; // rows the drift may climb to
const GUST_AT = 0.55; // fraction of the render when the wind picks up
const GUST_S = 2.4;
const FLAKES = 80;

type Flake = {
  x: number;
  y: number;
  vy: number;
  vx: number;
  sway: number;
  swayRate: number;
  phase: number;
  big: boolean;
  color: string;
};

export type SnowfallSchema = SeasonalConfig & {
  frameRate?: number;
  duration?: number;
  /** Wordmark in the sky; "" for snow only. */
  text?: string;
  /** Stand a lit menorah in the snow. */
  menorah?: boolean;
  /** Blow the drift away partway through. */
  gust?: boolean;
};

/**
 * Snow drifts down past the stars and piles into a drift along the bottom,
 * flake by flake, sliding off any slope too steep to hold. Partway through a
 * gust strips the top of the drift and carries it off the right edge, then
 * the snow settles in again. With `menorah`, a lit menorah stands in the
 * drift: snow lands on its arms and melts in its flames.
 */
export class SnowfallApplet extends Applet {
  public id = "holiday-snowfall";
  public isDone = false;
  public isActive = false;
  protected gifQuality = 1;

  private config: SnowfallSchema;
  private duration: number;
  private textStr: string;

  private frame = 0;
  private rand = mulberry32(1);
  private flakes: Flake[] = [];
  private pile: (string | null)[][] = [];
  private pileTop: number[] = [];
  /** Lowest solid row the snow can't fall through (menorah arms etc.). */
  private floor: number[] = [];
  private stars: { x: number; y: number; phase: number }[] = [];
  private menorahX = 0;
  private flames: { x: number; y: number }[] = [];
  private text?: TextBitmap;

  constructor(canvas: HTMLCanvasElement, config: SnowfallSchema = {}) {
    super(canvas, config.frameRate ?? DEFAULT_FRAME_RATE);
    this.config = config;
    this.duration = config.duration ?? DEFAULT_DURATION_S;
    this.textStr = config.text ?? "LET IT SNOW";
  }

  async setup() {
    this.frame = 0;
    this.isDone = false;
    this.isActive = isSeasonActive(this.config);
    if (!this.isActive) return;

    this.text = this.textStr
      ? await renderText(this.textStr, Font.CHERRY)
      : undefined;
    this.rand = mulberry32(Date.now());
    const { width, height } = this.canvas;
    this.pile = Array.from({ length: height }, () =>
      Array<string | null>(width).fill(null)
    );
    this.pileTop = Array(width).fill(height);
    this.floor = Array(width).fill(height);

    // A rolling bed of snow already down
    for (let x = 0; x < width; x++) {
      const h = 2 + Math.round(Math.sin(x / 11) + Math.sin(x / 5.3 + 2) * 0.6);
      for (let i = 0; i < h; i++)
        this.settle(x, height - 1 - i, P.snow);
    }

    this.stars = Array.from({ length: 14 }, () => ({
      x: Math.floor(this.rand() * width),
      y: Math.floor(this.rand() * (height - 12)),
      phase: this.rand() * Math.PI * 2,
    }));

    this.menorahX = this.text ? 98 : Math.floor((width - menorahWidth("large")) / 2);
    this.flames = [];

    this.flakes = Array.from({ length: FLAKES }, () =>
      this.spawn(this.rand() * height - 2)
    );
  }

  private spawn(y = -2): Flake {
    const big = this.rand() < 0.22;
    return {
      x: this.rand() * (this.canvas.width + 8) - 4 - this.wind() * 40 * this.rand(),
      y,
      vy: big ? 0.35 + this.rand() * 0.2 : 0.18 + this.rand() * 0.22,
      vx: 0,
      sway: 0.5 + this.rand() * 1.8,
      swayRate: 0.05 + this.rand() * 0.07,
      phase: this.rand() * Math.PI * 2,
      big,
      color: this.rand() < 0.6 ? P.snow : P.frost,
    };
  }

  private settle(x: number, y: number, color: string) {
    if (x < 0 || x >= this.canvas.width || y < 0) return;
    this.pile[y][x] = color;
    this.pileTop[x] = Math.min(this.pileTop[x], y);
  }

  private surface(x: number) {
    return Math.min(this.pileTop[x], this.floor[x]);
  }

  /** Drop one grain at column x, sliding downhill like sand. */
  private drop(x: number, color: string) {
    const { width, height } = this.canvas;
    for (let step = 0; step < 6; step++) {
      const here = this.surface(x);
      const l = x > 0 ? this.surface(x - 1) : -1;
      const r = x < width - 1 ? this.surface(x + 1) : -1;
      // Grains roll off anything steeper than a step, and sometimes off a step
      const lDrop = l - here, rDrop = r - here;
      const slip = (d: number) => d > 1 || (d === 1 && this.rand() < 0.5);
      if (slip(lDrop) && (lDrop >= rDrop || this.rand() < 0.5)) x -= 1;
      else if (slip(rDrop)) x += 1;
      else break;
    }
    const y = this.surface(x) - 1;
    if (y < height - PILE_MAX && this.floor[x] === height) return;
    this.settle(x, y, color);
  }

  /** How hard the wind is blowing right now, 0..1. */
  private wind() {
    if (this.config.gust === false) return 0;
    const t = this.frame / this.frameRate;
    const start = this.duration * GUST_AT;
    const u = (t - start) / GUST_S;
    if (u < 0 || u > 1) return 0;
    return Math.sin(u * Math.PI) ** 2;
  }

  draw() {
    const { ctx, canvas } = this;
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    const wind = this.wind();

    // Stars twinkle slowly
    for (const s of this.stars) {
      const v = Math.sin(this.frame * 0.12 + s.phase);
      if (v < -0.4) continue;
      ctx.fillStyle = v > 0.7 ? P.frost : P.star;
      ctx.fillRect(s.x, s.y, 1, 1);
    }

    // Far flakes behind everything
    for (const f of this.flakes) if (!f.big) this.drawFlake(f);

    if (this.text) {
      const [top, bottom] = inkRows(this.text);
      const x = this.config.menorah
        ? Math.round((this.menorahX - 4 - this.text.width) / 2) + 2
        : Math.round((width - this.text.width) / 2);
      const y = Math.round((height - 8 - (bottom - top + 1)) / 2) - top;
      drawText(ctx, this.text, x, y, { color: P.snow, shadow: P.glass });
    }

    // Drift
    for (let y = 0; y < height; y++) {
      const row = this.pile[y];
      for (let x = 0; x < width; x++) {
        if (row[x]) {
          ctx.fillStyle = y <= this.pileTop[x] ? P.snow : P.frost;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }

    // The menorah stands in front of the drift; flakes melt in its flames
    if (this.config.menorah) {
      const bottom = height - 3;
      const tops = drawMenorah(ctx, this.menorahX, bottom, this.frame, "large");
      this.flames = [];
      tops.forEach((t, i) => {
        if (!isFinite(t)) return;
        const col = this.menorahX + i;
        if (i % 3 === 0) this.flames.push({ x: col, y: t - 2 });
      });
    }

    // Near flakes in front
    for (const f of this.flakes) if (f.big) this.drawFlake(f);

    // Gust: lift grains off the top of the drift and send them flying
    if (wind > 0.25) {
      const lifts = Math.round(wind * 5);
      for (let i = 0; i < lifts; i++) {
        const x = Math.floor(this.rand() * width);
        const y = this.pileTop[x];
        if (y >= height - 2 || this.floor[x] < height) continue;
        this.pile[y][x] = null;
        this.pileTop[x] = y + 1;
        while (this.pileTop[x] < height && !this.pile[this.pileTop[x]][x])
          this.pileTop[x]++;
        const f = this.spawn(y - 1);
        f.x = x;
        f.vy = -0.3 - this.rand() * 0.4;
        f.vx = 1 + this.rand() * 1.5;
        f.big = false;
        this.flakes.push(f);
      }
    }

    // Physics
    const keep: Flake[] = [];
    for (const f of this.flakes) {
      f.vx += (wind * 2.6 - f.vx) * 0.12;
      f.vy += (f.vy < 0.18 ? 0.04 : 0) * (1 - wind);
      f.x += f.vx;
      f.y += f.vy;
      const fx = Math.round(this.flakeX(f));
      const fy = Math.round(f.y);
      if (fx < 0 || fx >= width) {
        // Blown-off grains leave for good once the sky has its usual count
        if (fy > height || fx > width + 4) {
          if (this.flakes.length <= FLAKES) keep.push(this.spawn());
        } else keep.push(f);
        continue;
      }
      // Melts in a flame
      if (this.flames.some((p) => p.x === fx && Math.abs(p.y - fy) <= 1)) {
        keep.push(this.spawn());
        continue;
      }
      if (fy >= this.surface(fx) - 1 && f.vy > 0) {
        // Each flake stands for a little more snow than one pixel, so the
        // drift visibly builds over a single render
        if (wind < 0.5) {
          const grains = f.big ? 3 : 2;
          for (let g = 0; g < grains; g++)
            this.drop(fx + (g === 0 ? 0 : this.rand() < 0.5 ? -1 : 1), P.snow);
        }
        keep.push(this.spawn());
      } else keep.push(f);
    }
    this.flakes = keep;

    this.frame += 1;
    this.isDone = this.frame >= this.frameRate * this.duration;
  }

  private flakeX(f: Flake) {
    return f.x + Math.sin(this.frame * f.swayRate + f.phase) * f.sway;
  }

  private drawFlake(f: Flake) {
    const { ctx } = this;
    const x = Math.round(this.flakeX(f));
    const y = Math.round(f.y);
    ctx.fillStyle = f.color;
    if (f.big) {
      // A small plus that twinkles to a dot
      ctx.fillRect(x, y, 1, 1);
      if (Math.sin(this.frame * 0.3 + f.phase) > -0.3) {
        ctx.fillStyle = P.frost;
        ctx.fillRect(x - 1, y, 1, 1);
        ctx.fillRect(x + 1, y, 1, 1);
        ctx.fillRect(x, y - 1, 1, 1);
        ctx.fillRect(x, y + 1, 1, 1);
      }
    } else {
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

export default SnowfallApplet;
