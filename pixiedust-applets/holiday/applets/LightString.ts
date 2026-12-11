import { Applet, Font } from "pixiedust";
import { CLASSIC_BULBS, HANUKKAH_BULBS, PALETTE as P, dim } from "../lib/palette";
import { SeasonalConfig, isSeasonActive } from "../lib/schedule";
import { mulberry32 } from "../lib/sprite";
import { TextBitmap, drawText, inkRows, renderText } from "../lib/text";

const DEFAULT_FRAME_RATE = 15;
const DEFAULT_DURATION_S = 14;
const SPACING = 7;

export type LightStringSchema = SeasonalConfig & {
  frameRate?: number;
  duration?: number;
  /** "classic" multicolor, "hanukkah" blue and silver, or "both" (top and bottom). */
  palette?: "classic" | "hanukkah" | "both";
  /** One or two lines between the strings; "" for lights only. */
  text?: string;
};

type Bulb = { x: number; y: number; up: boolean; color: string; i: number };

/**
 * Two strands of old-fashioned bulbs, one sagging along the top and one along
 * the bottom, run through a few patterns: a chase, a slow twinkle, a wave,
 * then everything on. The wordmark between them catches the color of the
 * bulb nearest it.
 */
export class LightStringApplet extends Applet {
  public id = "holiday-light-string";
  public isDone = false;
  public isActive = false;
  protected gifQuality = 1;

  private config: LightStringSchema;
  private duration: number;
  private frame = 0;
  private rand = mulberry32(1);
  private bulbs: Bulb[] = [];
  private wire: { x: number; y: number }[] = [];
  private twinkle: number[] = [];
  private text?: TextBitmap;

  constructor(canvas: HTMLCanvasElement, config: LightStringSchema = {}) {
    super(canvas, config.frameRate ?? DEFAULT_FRAME_RATE);
    this.config = config;
    this.duration = config.duration ?? DEFAULT_DURATION_S;
  }

  private get defaultText() {
    return this.config.palette === "hanukkah" ? "HAPPY HANUKKAH" : "HAPPY HOLIDAYS!!!";
  }

  async setup() {
    this.frame = 0;
    this.isDone = false;
    this.isActive = isSeasonActive(this.config);
    if (!this.isActive) return;

    const str = this.config.text ?? this.defaultText;
    this.text = str ? await renderText(str, Font.CHERRY) : undefined;
    this.rand = mulberry32(Date.now());

    const { width, height } = this.canvas;
    const palette = this.config.palette ?? "classic";
    const top = palette === "hanukkah" ? HANUKKAH_BULBS : CLASSIC_BULBS;
    const bottom = palette === "classic" ? CLASSIC_BULBS : HANUKKAH_BULBS;

    // Wire sags between hooks every 32px; bulbs hang off it every 8px
    const sag = (x: number) => Math.round(Math.sin(((x % 32) / 32) * Math.PI) * 2);
    this.wire = [];
    this.bulbs = [];
    for (let x = 0; x < width; x++) {
      this.wire.push({ x, y: sag(x) });
      this.wire.push({ x, y: height - 1 - sag(x + 16) });
    }
    let i = 0;
    for (let x = 4; x < width; x += SPACING) {
      const k = (x - 4) / SPACING;
      this.bulbs.push({ x: x - 1, y: sag(x) + 1, up: false, color: top[k % top.length], i: i++ });
    }
    for (let x = 8; x < width; x += SPACING) {
      const k = (x - 8) / SPACING;
      this.bulbs.push({
        x: x - 1,
        y: height - 2 - sag(x + 16) - 4,
        up: true,
        color: bottom[(k + 3) % bottom.length],
        i: i++,
      });
    }
    this.twinkle = this.bulbs.map(() => this.rand() * Math.PI * 2);
  }

  /** Which pattern is running and how lit a given bulb is, 0..1. */
  private level(b: Bulb): number {
    const t = this.frame / this.frameRate;
    const phase = Math.floor((t / this.duration) * 4);
    const n = this.bulbs.length / 2;
    const pos = b.up ? b.i - n : b.i; // index along its own strand
    switch (phase) {
      case 0: {
        // Chase: every third bulb, stepping along
        const step = Math.floor(this.frame / 3);
        return (((pos - step) % 3) + 3) % 3 === 0 ? 1 : 0.15;
      }
      case 1: {
        // Twinkle: each bulb fades on its own rhythm
        const v = Math.sin(this.frame * 0.18 + this.twinkle[b.i] * 3);
        return v > 0.2 ? 1 : v > -0.3 ? 0.5 : 0.15;
      }
      case 2: {
        // Wave: a band of light runs along the top and back along the bottom
        const head = (this.frame * 0.6) % (n + 6);
        const d = Math.abs((b.up ? n - 1 - pos : pos) - head);
        return d < 1.5 ? 1 : d < 3 ? 0.5 : 0.15;
      }
      default:
        // Everything on, with a gentle shimmer
        return Math.sin(this.frame * 0.5 + this.twinkle[b.i] * 5) > 0.85 ? 0.6 : 1;
    }
  }

  draw() {
    const { ctx, canvas } = this;
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    // Wire
    ctx.fillStyle = P.pine;
    for (const w of this.wire) ctx.fillRect(w.x, w.y, 1, 1);

    const lit = this.bulbs.map((b) => this.level(b));

    // Glow first, so bulbs paint over it
    this.bulbs.forEach((b, i) => {
      if (lit[i] < 1) return;
      ctx.fillStyle = dim(b.color, 0.55);
      const gy = b.up ? b.y - 1 : b.y + 1;
      ctx.fillRect(b.x - 1, gy + 1, 1, 3);
      ctx.fillRect(b.x + 3, gy + 1, 1, 3);
      ctx.fillRect(b.x + 1, b.up ? gy - 1 : gy + 5, 1, 1);
    });

    this.bulbs.forEach((b, i) => this.drawBulb(b, lit[i]));

    if (this.text) {
      const [top, bottom] = inkRows(this.text);
      const x = Math.round((width - this.text.width) / 2);
      const y = Math.round((height - (bottom - top + 1)) / 2) - top;
      // The shadow takes the color of whichever bulb is brightest nearby
      const near = this.bulbs
        .map((b, i) => ({ b, l: lit[i] }))
        .filter(({ b }) => Math.abs(b.x - width / 2) < 30)
        .sort((a, c) => c.l - a.l || Math.abs(a.b.x - width / 2) - Math.abs(c.b.x - width / 2))[0];
      drawText(ctx, this.text, x, y, {
        color: P.snow,
        shadow: near ? dim(near.b.color, 0.85) : P.glass,
      });
    }

    this.frame += 1;
    this.isDone = this.frame >= this.frameRate * this.duration;
  }

  /** 3 wide, 4 tall with a cap; `up` bulbs sit on the bottom wire. */
  private drawBulb(b: Bulb, level: number) {
    const { ctx } = this;
    const body = level >= 1 ? b.color : dim(b.color, level >= 0.5 ? 0.82 : 0.64);
    const rows = b.up
      ? [".B.", "BBB", "BBB", "BBB", ".c."]
      : [".c.", "BBB", "BBB", "BBB", ".B."];
    rows.forEach((row, ry) => {
      for (let rx = 0; rx < 3; rx++) {
        const k = row[rx];
        if (k === ".") continue;
        ctx.fillStyle = k === "c" ? P.star : body;
        ctx.fillRect(b.x + rx, b.y + ry, 1, 1);
      }
    });
    // A hot spot on lit bulbs
    if (level >= 1) {
      ctx.fillStyle = P.snow;
      ctx.fillRect(b.x, b.y + (b.up ? 1 : 1), 1, 1);
    }
  }
}

export default LightStringApplet;
