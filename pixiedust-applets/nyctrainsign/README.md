# nyctrainsign

Displays the next two trains arriving at a given MTA station in a given direction.

## Preview

<img src="./docs/render.gif" width="512px"/>

## Config Values

| Key           | Type               | Description                                                | Default |
| ------------- | ------------------ | ---------------------------------------------------------- | ------- |
| `stationId`\* | `string \| number` | The station id according to [stops.csv](./data/stops.csv). | n/a     |
| `direction`\* | `"N" \| "S"`       | The direction to show (aka Uptown or Downtown)             | n/a     |
| `theme`       | `"holidays"`       | In season, a made-up train replaces the second arrival, sorted into place by arrival time. `"holidays"`: North Pole (1–12 min, random) and Eight Crazy Nights (8 min), Dec 1 – Jan 1. Defined in [themes.ts](./data/themes.ts). | none    |

## Credits

The structure of this applet is inspired by this [Reconstructed version of the NYCTrainSign API](https://github.com/ColdHeat/nycts-api).
