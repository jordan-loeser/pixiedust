/**
 * Winter palette, authored for the panel rather than the monitor.
 *
 * Applet.gammaCorrect raises every channel to the 2.8 power at encode time,
 * so a channel below about 0x60 goes dark. Blues are the trap here: a
 * mid-blue like #3060c0 lands as near-black navy, so Hanukkah blue is pushed
 * bright and slightly toward cyan, and "silver" means near-white. Black is
 * LEDs off: the night is free.
 */
export const PALETTE = {
  // Snow and sky
  snow: "#ffffff",
  frost: "#c8dcff",
  star: "#9ca8c8",
  moon: "#fff0c0",

  // Hanukkah
  blue: "#3c8cff",
  sky: "#8cc8ff",
  silver: "#e8f0ff",
  gold: "#ffe04a",
  brass: "#ffc430",

  // Flames (candles and fire), hottest last
  ember: "#a01000",
  red: "#e82808",
  orange: "#ff7010",
  amber: "#ffa820",
  yellow: "#ffd848",
  white: "#fff4c8",

  // Christmas
  green: "#30c020",
  pine: "#20a018",
  cranberry: "#ff1838",
  pink: "#ff70b0",
  teal: "#20e0c0",

  // Room
  brick: "#c02810",
  brickHi: "#e04418",
  wood: "#d0601c",
  woodDark: "#a03c0c",
  cuff: "#f0f0f0",
  glass: "#4870b8",
} as const;

export type PaletteKey = keyof typeof PALETTE;

/** Christmas bulbs: red, green, gold and a warm white. */
export const CLASSIC_BULBS = [
  PALETTE.cranberry,
  PALETTE.green,
  PALETTE.amber,
  PALETTE.cranberry,
  PALETTE.green,
  PALETTE.white,
] as const;

/** Blue and silver, with a gold bulb now and then. */
export const HANUKKAH_BULBS = [
  PALETTE.blue,
  PALETTE.silver,
  PALETTE.blue,
  PALETTE.silver,
  PALETTE.sky,
  PALETTE.gold,
] as const;

/** Scale a #rrggbb color toward black. */
export function dim(hex: string, k: number): string {
  const c = [1, 3, 5].map((i) =>
    Math.round(parseInt(hex.slice(i, i + 2), 16) * k)
  );
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}
