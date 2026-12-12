import { Train } from "../api/types";

/**
 * A theme mixes a made-up train in with the real arrivals while it's in
 * season. The two rows stay in arrival order, so the fake train lands on top
 * or bottom depending on when it's "due". Turn one on per sign with
 * `theme: "<name>"`.
 */
export type Theme = "holidays";

type FakeTrain = {
  route: string;
  terminal: string;
  /** Minutes away. Omit for a random 1–12 on each render. */
  minutes?: number;
  color: string;
  /** Letter color in the bullet. Default black. */
  ink?: string;
};

type ThemeDefinition = {
  trains: FakeTrain[];
  /** First and last active day as [month, day]; the range may wrap into January. */
  from: [number, number];
  to: [number, number];
};

export const THEMES: Record<Theme, ThemeDefinition> = {
  holidays: {
    trains: [
      { route: "N", terminal: "North Pole", color: "#fccc0a" },
      { route: "8", terminal: "Eight Crazy Nights", minutes: 8, color: "#2a6cff", ink: "#fff" },
    ],
    from: [12, 1],
    to: [1, 1],
  },
};

// Shared across signs so consecutive signs show different fake trains.
const nextIndex: Partial<Record<Theme, number>> = {};

function isInSeason(theme: ThemeDefinition, timeZone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, month: "numeric", day: "numeric" }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const key = get("month") * 100 + get("day");
  const a = theme.from[0] * 100 + theme.from[1];
  const b = theme.to[0] * 100 + theme.to[1];
  return a <= b ? key >= a && key <= b : key >= a || key <= b;
}

/** The next fake train for this theme, or undefined when it's out of season. */
export function themeTrain(name: Theme, timeZone = "America/New_York", now = new Date()): Train | undefined {
  const theme = THEMES[name];
  if (!theme || !isInSeason(theme, timeZone, now)) return undefined;
  const i = nextIndex[name] ?? 0;
  nextIndex[name] = (i + 1) % theme.trains.length;
  const t = theme.trains[i];
  const minutes = t.minutes ?? 1 + Math.floor(Math.random() * 12);
  return {
    route: t.route,
    terminal: t.terminal,
    // Half a minute of slack so the render shows the intended number.
    arrivalTime: new Date(now.getTime() + minutes * 60_000 + 30_000),
    color: t.color,
    ink: t.ink,
  };
}
