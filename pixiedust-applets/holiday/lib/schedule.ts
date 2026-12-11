/**
 * December gating. The renderer runs in UTC, so "today" is always computed in
 * an explicit time zone.
 *
 * The window is deliberately the whole season rather than Hanukkah's dates,
 * which move every year (in 2026 the last candle is Dec 11 and the holiday
 * ends at nightfall on the 12th). The Hanukkah art shows a fully lit menorah.
 */
export const DEFAULT_TIME_ZONE = "America/New_York";

export type SeasonalConfig = {
  /** Ignore the calendar and always be active (handy for previews). */
  force?: boolean;
  /** IANA zone the window is computed in. */
  timeZone?: string;
  /** First active day as [month, day]. Default Dec 1. */
  from?: [number, number];
  /** Last active day as [month, day], may wrap into January. Default Jan 1. */
  to?: [number, number];
};

export function todayIn(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return { month: get("month"), day: get("day") };
}

export function isSeasonActive(config: SeasonalConfig = {}, now = new Date()) {
  if (config.force === true) return true;
  const { month, day } = todayIn(config.timeZone ?? DEFAULT_TIME_ZONE, now);
  const [fm, fd] = config.from ?? [12, 1];
  const [tm, td] = config.to ?? [1, 1];
  const key = month * 100 + day;
  const a = fm * 100 + fd;
  const b = tm * 100 + td;
  return a <= b ? key >= a && key <= b : key >= a || key <= b;
}
