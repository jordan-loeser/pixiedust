# holiday

December on the panel. Every applet stays registered all year and sets `isActive = false` outside Dec 1 through Jan 1 (computed in `America/New_York`, since the renderer runs in UTC), so the scheduler skips it.

Hanukkah is part of the set rather than a separate applet. Its dates move every year, so the menorahs always show all eight lights and use the December window rather than the holiday's own dates.

All art is original and drawn in code. Colors are tuned for gamma 2.8 (see `lib/palette.ts`): blues are pushed bright, "silver" is near-white, and the fire jumps from off straight to a saturated ember.

## Fireplace

A living room at night: a log fire in a brick hearth, stockings on a garland, a lit menorah on the mantel, snow past the window, and a tree with blinking lights.

<img src="./docs/fireplace.gif" width="512px"/>

## Snowfall

Snow piles into a drift, flake by flake, and partway through a gust blows the top of it away. With `menorah: true`, a lit menorah stands in the snow and flakes melt in its flames.

<img src="./docs/snowfall.gif" width="512px"/>

## Light String

Two strands of bulbs, top and bottom, run a chase, a twinkle, a wave, then all on. The wordmark's shadow takes the color of the brightest bulb near it.

<img src="./docs/lights.gif" width="512px"/>

## Holiday Express

The arrivals sign with made-up holiday lines (`HOLIDAY_TRAINS`). It isn't in the schedule yet.

## Config values

Every applet takes `force` (ignore the calendar), `timeZone`, `from` / `to` (`[month, day]`, may wrap into January) and `frameRate`.

| Applet            | Key        | Default                         |
| ----------------- | ---------- | ------------------------------- |
| SnowfallApplet    | `text`     | `"LET IT SNOW"`                 |
| SnowfallApplet    | `menorah`  | `false`                         |
| SnowfallApplet    | `gust`     | `true`                          |
| LightStringApplet | `palette`  | `"classic"` (also `hanukkah`, `both`) |
| LightStringApplet | `text`     | `"HAPPY HOLIDAYS!!!"`           |
| FireplaceApplet   | `menorah`  | `true`                          |
| FireplaceApplet   | `tree` / `window` | `true`                   |
| HolidayExpressApplet | `trains` | `HOLIDAY_TRAINS`              |

`HolidayRotationApplet` takes `applets` and plays the next one each time its slot comes up; the renderer interleaves it after every regular slot.
