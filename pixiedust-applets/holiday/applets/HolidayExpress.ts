import {
  Applet,
  Font,
  PixelColors,
  Text,
  TextAlignment,
  TextMarquee,
} from "pixiedust";
import { SeasonalConfig, isSeasonActive } from "../lib/schedule";

/**
 * The same two-row layout as the real arrivals sign (nyctrainsign), with
 * made-up holiday lines. Bullet colors are MTA colors, nudged brighter where
 * gamma would sink them, so guests read it as the sign first and the joke
 * second.
 */
export type HolidayTrain = {
  /** One character in the bullet. */
  route: string;
  color: string;
  /** Black or white letter in the bullet. */
  ink?: string;
  terminal: string;
  /** Minutes away, or a word like "DLY". 0 shows in orange, like the real sign. */
  time: number | string;
  /** Hang the bullet like an ornament: a little cap on top and a glint. */
  ornament?: boolean;
};

const YELLOW = "#fccc0a";
const GREEN = "#2cb84c";
const LIME = "#6cbe45";
const BLUE = "#2a6cff";
const PURPLE = "#c050d0";
const BROWN = "#c08040";
const GRAY = "#a7a9ac";
const RED = "#ee352e";
const ORANGE_LINE = "#ff6319";

export const HOLIDAY_TRAINS: HolidayTrain[][] = [
  [
    { route: "N", color: YELLOW, terminal: "North Pole", time: 2, ornament: true },
    { route: "8", color: BLUE, ink: "#fff", terminal: "Eight Crazy Nights", time: 8 },
  ],
  [
    { route: "S", color: GRAY, terminal: "Sleigh to Brooklyn", time: "DLY" },
    { route: "L", color: GRAY, terminal: "Latke Local via Applesauce", time: 0 },
  ],
  [
    { route: "G", color: LIME, terminal: "Gingerbread Village", time: 4 },
    { route: "J", color: BROWN, terminal: "Jelly Donut Junction", time: 6 },
  ],
  [
    { route: "7", color: PURPLE, ink: "#fff", terminal: "Feast of the 7 Fishes", time: 7 },
    { route: "D", color: ORANGE_LINE, terminal: "Dreidel Spin - all stops", time: 1 },
  ],
  [
    { route: "2", color: RED, ink: "#fff", terminal: "Mistletoe", time: 0, ornament: true },
    { route: "5", color: GREEN, ink: "#fff", terminal: "5 Golden Rings", time: 5 },
  ],
];

const GREEN_TEXT: PixelColors = { "0": null, "1": "#bfff50", "2": null };
const ORANGE_TEXT: PixelColors = { "0": null, "1": "#ffaa00", "2": null };

const RADIUS = 6.5;
const MIN_FRAMES = 60; // hold short lines on screen at least this long

class SpoofRow {
  private marquee: TextMarquee;
  private routeText: Text;
  private timeText: Text;
  private unitText?: Text;

  constructor(private ctx: CanvasRenderingContext2D, private train: HolidayTrain, private y: number) {
    const now = train.time === 0;
    const width = ctx.canvas.width;
    const isWord = typeof train.time === "string";
    this.routeText = new Text(train.route, ctx, {
      font: Font.CHERRY,
      x: 4,
      y: 1,
      pixelColors: { "0": null, "1": train.ink ?? "#000", "2": null },
    });
    this.marquee = new TextMarquee(train.terminal, ctx, {
      font: Font.ARRIVAL_TIME,
      x: (1 + RADIUS) * 2,
      y: 1,
      width: isWord ? 84 : 87,
      pixelColors: now ? ORANGE_TEXT : GREEN_TEXT,
    });
    this.timeText = new Text(String(train.time), ctx, {
      font: Font.ARRIVAL_TIME,
      alignment: TextAlignment.RIGHT,
      x: isWord ? width + 3 : width - 21,
      y: 1,
      pixelColors: isWord ? ORANGE_TEXT : ORANGE_TEXT,
    });
    if (!isWord)
      this.unitText = new Text("min", ctx, {
        font: Font.ARRIVAL_TIME,
        alignment: TextAlignment.RIGHT,
        x: width + 3,
        y: 1,
        pixelColors: now ? ORANGE_TEXT : GREEN_TEXT,
      });
  }

  async setup() {
    await this.marquee.setup();
    await this.routeText.setup();
    await this.timeText.setup();
    await this.unitText?.setup();
  }

  draw(scroll: boolean) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(0, this.y);
    ctx.beginPath();
    ctx.fillStyle = this.train.color;
    ctx.arc(RADIUS + 1, RADIUS, RADIUS, 0, 2 * Math.PI);
    ctx.fill();
    ctx.closePath();
    if (this.train.ornament) {
      // A silver cap and hanging loop over the top of the bullet, and a glint
      ctx.fillStyle = "#000";
      ctx.fillRect(4, -1, 7, 3);
      ctx.fillStyle = "#c8ccd8";
      ctx.fillRect(5, 0, 5, 2);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(6, 0, 1, 1);
      ctx.fillStyle = "#e8f0ff";
      ctx.fillRect(3, 4, 1, 2);
      ctx.fillRect(4, 3, 1, 1);
    }
    this.marquee.scrollAndDraw(scroll && !this.marquee.isDone ? 1 : 0);
    // Clear behind the time so a long terminal doesn't run under it
    ctx.fillStyle = "#000";
    const tw = (this.timeText.width ?? 0) + 2;
    const right = this.unitText ? ctx.canvas.width - 21 : ctx.canvas.width + 3;
    ctx.fillRect(right - tw, 1, tw, this.timeText.height ?? 13);
    this.timeText.draw();
    this.unitText?.draw();
    this.routeText.draw();
    ctx.restore();
  }

  get isDone() {
    return this.marquee.isDone;
  }
}

export type HolidayExpressSchema = SeasonalConfig & {
  frameRate?: number;
  /** Pairs of rows; each render shows the next pair. */
  trains?: HolidayTrain[][];
};

/**
 * The arrivals sign, but every train is bound somewhere festive. Each render
 * shows the next pair of lines; long names scroll once, as on the real sign.
 */
export class HolidayExpressApplet extends Applet {
  public id = "holiday-express";
  public isDone = false;
  public isActive = false;

  private config: HolidayExpressSchema;
  private trains: HolidayTrain[][];
  private cursor = -1;
  private rows: SpoofRow[] = [];
  private frame = 0;

  constructor(canvas: HTMLCanvasElement, config: HolidayExpressSchema = {}) {
    super(canvas, config.frameRate ?? 20);
    this.config = config;
    this.trains = config.trains ?? HOLIDAY_TRAINS;
  }

  async setup() {
    this.frame = 0;
    this.isDone = false;
    this.isActive = isSeasonActive(this.config);
    if (!this.isActive) return;
    this.cursor = (this.cursor + 1) % this.trains.length;
    const [top, bottom] = this.trains[this.cursor];
    this.rows = [new SpoofRow(this.ctx, top, 1)];
    if (bottom) this.rows.push(new SpoofRow(this.ctx, bottom, 17));
    for (const r of this.rows) await r.setup();
  }

  draw() {
    const { ctx } = this;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    // Hold still for a beat before scrolling, as the real sign does
    const scroll = this.frame >= 15;
    for (const r of this.rows) r.draw(scroll);
    this.frame += 1;
    this.isDone =
      this.frame >= MIN_FRAMES && this.rows.every((r) => r.isDone);
  }
}

export default HolidayExpressApplet;
