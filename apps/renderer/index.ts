import { timingSafeEqual } from "crypto";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import { Applet, Scheduler, createCanvas } from "pixiedust";

// Import individual applets
import ConwaysGameOfLifeApplet from "@applets/conways-game-of-life";
import DVDLogoApplet from "@applets/dvd-logo";
import NYCTrainApplet, { Direction } from "@applets/nyctrainsign";
import SoccerScoresApplet from "@applets/soccer-scores";
import SpotifyApplet from "@applets/spotify";
import {
  FireplaceApplet,
  HolidayRotationApplet as WinterRotationApplet,
  LightStringApplet,
  SnowfallApplet,
} from "@applets/holiday";
import {
  FallingLeavesApplet,
  HarvestTableApplet,
  HolidayRotationApplet,
  ParadeBalloonApplet,
  TurkeyTrotApplet,
} from "@applets/thanksgiving";

const PORT: number = process.env.PORT
  ? parseInt(process.env.PORT as string, 10)
  : 3000;

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

app.listen(PORT, () => {
  console.log(`Listening on port ${PORT}...`);
  console.log(`\t➜  Local:   http://localhost:${PORT}/`);
});

/**
 * Guards admin-only routes. Pass ADMIN_TOKEN as `?token=` or as
 * `Authorization: Bearer <token>`. If ADMIN_TOKEN is unset, these routes are
 * disabled entirely rather than left open.
 */
const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected) {
    return res.status(503).send("Admin routes are disabled: ADMIN_TOKEN is not set.");
  }
  const header = req.get("authorization") ?? "";
  const given =
    (req.query.token as string | undefined) ??
    (header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "");
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return res.status(401).send("Unauthorized");
  }
  next();
};

app.get("/health", async (_req, res) => {
  res.send("ping");
});

// Initialize Applet Scheduler
const canvas = createCanvas(128, 32);

// TODO: implement scheduler UI rather than hard-coding

/**
 * One scheduler slot shared by applets whose seasons don't overlap: plays the
 * first one that has something to show, or returns null if none do.
 */
class FirstActiveApplet extends Applet {
  public id = "first-active";
  public isDone = true;
  public isActive = false;

  constructor(canvas: HTMLCanvasElement, private applets: Applet[]) {
    super(canvas);
  }

  async setup() {}

  draw() {}

  async encodeAsGif() {
    for (const applet of this.applets) {
      const buf = await applet.encodeAsGif();
      if (buf) return buf;
    }
    return null;
  }

  async encodeAsWebP() {
    for (const applet of this.applets) {
      const buf = await applet.encodeAsWebP();
      if (buf) return buf;
    }
    return null;
  }
}

const scheduler = new Scheduler();

const uptown18th = new NYCTrainApplet(canvas, {
  stationId: "131",
  direction: Direction.NORTH,
  theme: "holidays", // December: a made-up train in one of the two rows
});
scheduler.register(uptown18th);

// Spotify gets every other slot; see the interleave at the end of the schedule.
const spotify = new SpotifyApplet(canvas, {
  getAccessToken: () => getSpotifyAccessToken(),
});
// Arsenal scores (ESPN team 359); skipped automatically outside match time
const arsenal = new SoccerScoresApplet(canvas, { teamId: "359" });
scheduler.register(arsenal);

const downtown18th = new NYCTrainApplet(canvas, {
  stationId: "131",
  direction: Direction.SOUTH,
  theme: "holidays", // December: a made-up train in one of the two rows
});
scheduler.register(downtown18th);

const conways2 = new ConwaysGameOfLifeApplet(canvas, {
  layers: [{ cellColor: "orange" }, { cellColor: "blue" }],
  compositeOperation: "screen",
  fadeOut: true,
});
scheduler.register(conways2);

const dvdLogo = new DVDLogoApplet(canvas);
scheduler.register(dvdLogo);

scheduler.register(arsenal);

const uptown14th = new NYCTrainApplet(canvas, {
  stationId: "A31",
  direction: Direction.NORTH,
  theme: "holidays", // December: a made-up train in one of the two rows
});
scheduler.register(uptown14th);

const downtown14th = new NYCTrainApplet(canvas, {
  stationId: "A31",
  direction: Direction.SOUTH,
  theme: "holidays", // December: a made-up train in one of the two rows
});
scheduler.register(downtown14th);

scheduler.register(arsenal);

const dvdLogoWithTrail = new DVDLogoApplet(canvas, { showTrail: true });
scheduler.register(dvdLogoWithTrail);

// Thanksgiving week only: isActive is false the rest of the year, so the
// scheduler skips straight past it.
const turkeyTrot = new TurkeyTrotApplet(canvas);
scheduler.register(turkeyTrot);

// Thanksgiving Day only: a holiday applet plays after every regular slot,
// cycling through this pool. Inactive (and skipped) every other day.
// It shares one slot with the December pool below.
const thanksgivingDay = new HolidayRotationApplet(canvas, {
  window: "day",
  applets: [
    new ParadeBalloonApplet(canvas),
    new FallingLeavesApplet(canvas, { text: "", pumpkins: true }),
    new HarvestTableApplet(canvas),
  ],
});

// December (Dec 1 through Jan 1, New York time): a holiday applet plays after
// every regular slot, cycling through this pool. Skipped the rest of the year.
const winter = new WinterRotationApplet(canvas, {
  applets: [
    new FireplaceApplet(canvas),
    new SnowfallApplet(canvas, { menorah: true, text: "" }),
    new LightStringApplet(canvas, { palette: "classic", text: "HAPPY HOLIDAYS!!!" }),
  ],
});
scheduler.interleave(new FirstActiveApplet(canvas, [thanksgivingDay, winter]));

// Spotify plays every other slot while something is playing; otherwise it
// returns null and the rotation carries on without it.
scheduler.interleave(spotify);

let lastApplet: Applet | null = null;

enum Format {
  GIF = "gif",
  WebP = "webp",
}

const encode = async (applet: Applet, format: Format) => {
  if (format === Format.WebP) {
    return await applet.encodeAsWebP();
  }
  return await applet.encodeAsGif();
};

app.get("/render", async (req, res) => {
  const format = req.query.format as Format;
  // Never play the same applet twice in a row. That happens when the slot
  // between two turns of an interleaved applet (e.g. Spotify) returns null.
  // After a full lap with nothing else, allow the repeat.
  let tries = 0;
  const next = async () => {
    const applet = scheduler.getApplet();
    tries += 1;
    if (applet === lastApplet && tries <= scheduler.length) return { applet, buffer: null, repeat: true };
    return { applet, buffer: await encode(applet, format), repeat: false };
  };

  let { applet, buffer, repeat } = await next();
  while (buffer === null) {
    if (!repeat) console.log(`${applet.id} returned null buffer, trying next applet...`);
    ({ applet, buffer, repeat } = await next());
  }
  console.log(`rendered ${applet.id}`);
  lastApplet = applet;

  res.set("Content-Type", format === Format.WebP ? "image/webp" : "image/gif");
  res.send(buffer);
});

function generateRandomString(length: number) {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

type SpotifyToken = {
  accessToken: string;
  refreshToken: string;
  expiration: Date;
};

// TODO: move to Redis
let localToken: SpotifyToken | null = null;
// OAuth state for the in-flight Spotify link. Only an admin can start the
// flow, so only an admin-initiated callback can match it. Single use.
let localState: string | null = null;

app.get("/authenticate/spotify", requireAdmin, async (_req, res) => {
  const state = generateRandomString(16);
  const scope = ["user-read-currently-playing"].join(" ");

  localState = state;

  if (!process.env.SPOTIFY_CLIENT_ID || !process.env.SPOTIFY_REDIRECT_URI) {
    return res.status(500).send("Environment variables misconfigured.");
  }

  return res.redirect(
    "https://accounts.spotify.com/authorize?" +
      "response_type=code" +
      "&client_id=" +
      encodeURIComponent(process.env.SPOTIFY_CLIENT_ID) +
      "&scope=" +
      encodeURIComponent(scope) +
      "&redirect_uri=" +
      encodeURIComponent(process.env.SPOTIFY_REDIRECT_URI) +
      "&state=" +
      encodeURIComponent(state)
  );
});

app.get("/callback/spotify", async (req, res) => {
  var code = (req.query.code as string) || null;
  var state = (req.query.state as string) || null;

  if (code === null || state === null) {
    return res.status(400).send("Missing code or state");
  }

  if (localState === null || state !== localState) {
    return res.status(400).send("Invalid state");
  }
  localState = null;

  if (
    !process.env.SPOTIFY_REDIRECT_URI ||
    !process.env.SPOTIFY_CLIENT_ID ||
    !process.env.SPOTIFY_CLIENT_SECRET
  ) {
    return res.status(500).send("Environment variables misconfigured.");
  }

  const tokenBody =
    `code=${encodeURIComponent(code)}` +
    `&redirect_uri=${encodeURIComponent(process.env.SPOTIFY_REDIRECT_URI)}` +
    `&grant_type=authorization_code` +
    `&client_id=${process.env.SPOTIFY_CLIENT_ID}` +
    `&client_secret=${process.env.SPOTIFY_CLIENT_SECRET}`;

  const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    body: tokenBody,
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
  });

  if (!tokenRes.ok) {
    console.error("Spotify token exchange failed:", tokenRes.status);
    return res.status(502).send("Spotify token exchange failed.");
  }

  const json = await tokenRes.json();

  localToken = {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiration: new Date(Date.now() + json.expires_in * 1000),
  };

  // Never echo the tokens back: anyone could be on the other end of this URL.
  res.send("Spotify linked. You can close this tab.");
});

const getSpotifyAccessToken = async (): Promise<string> => {
  if (localToken !== null && localToken.expiration > new Date()) {
    return localToken.accessToken;
  }

  const newToken = await refreshSpotifyToken();

  return newToken.accessToken;
};

const refreshSpotifyToken = async (): Promise<SpotifyToken> => {
  if (localToken === null) {
    throw new Error("Local token is empty");
  }

  if (!localToken.refreshToken) {
    throw new Error("Refresh token is empty");
  }

  if (!process.env.SPOTIFY_CLIENT_ID || !process.env.SPOTIFY_CLIENT_SECRET) {
    throw new Error("Environment variables misconfigured.");
  }

  const tokenBody =
    `&grant_type=refresh_token` +
    `&refresh_token=${encodeURIComponent(localToken.refreshToken)}` +
    `&client_id=${process.env.SPOTIFY_CLIENT_ID}` +
    `&client_secret=${process.env.SPOTIFY_CLIENT_SECRET}`;

  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    body: tokenBody,
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
  });

  if (!res.ok) {
    return Promise.reject(`Failed to refresh token: ${res.statusText}`);
  }

  const json = await res.json();

  const newToken = {
    accessToken: json.access_token,
    refreshToken: json.refresh_token || localToken.refreshToken,
    expiration: new Date(Date.now() + json.expires_in * 1000),
  } as SpotifyToken;

  localToken = newToken;

  return newToken;
};
