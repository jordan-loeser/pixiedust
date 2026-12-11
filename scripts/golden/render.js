// Renders every applet frame by frame (raw, pre-gamma RGBA) so two checkouts,
// e.g. main and a branch, can be compared pixel for pixel with compare.js.
// See README.md in this folder.
//
//   node render.js <repoRoot> <outDir> <fixturesDir> <record|replay>
//
// Determinism: Math.random is seeded per applet, Date is frozen (per applet),
// and fetch is recorded on the first run and replayed on later ones.
const fs = require("fs");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { createRequire } = require("module");

const [root, outDir, fixDir, fetchMode = "replay"] = process.argv.slice(2);
const req = createRequire(path.resolve(root, "apps/renderer/package.json"));
// Older checkouts render through jsdom + node-canvas instead of pixiedust's
// createCanvas.
const napi = typeof req("pixiedust").createCanvas === "function";
console.log(`Canvas backend: ${napi ? "pixiedust createCanvas" : "jsdom + node-canvas"}`);
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(fixDir, { recursive: true });

// Train applets need MTAPI_URL when recording; replays don't contact it.
if (!process.env.MTAPI_URL) process.env.MTAPI_URL = "https://mtapi.invalid";

// --- Fixed instant -----------------------------------------------------------
const metaPath = path.join(fixDir, "meta.json");
let meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath)) : null;
if (!meta) {
  if (fetchMode !== "record") throw new Error("No fixtures; run in record mode first");
  meta = { now: Date.now() };
  fs.writeFileSync(metaPath, JSON.stringify(meta));
}
const RealDate = Date;
function freezeDate(ms) {
  class FrozenDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(ms);
      else super(...args);
    }
    static now() {
      return ms;
    }
  }
  global.Date = FrozenDate;
}

// --- Seeded Math.random ------------------------------------------------------
function seed(name) {
  let a = crypto.createHash("sha1").update(name).digest().readUInt32LE(0);
  Math.random = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Album art served locally (http, so node-canvas Image loads async) -------
const albumPath = path.join(fixDir, "album.png");
let albumUrl;

// --- fetch record / replay ---------------------------------------------------
const realFetch = global.fetch;
global.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input.url;
  if (url.startsWith("data:") || url.startsWith("http://127.0.0.1")) return realFetch(input, init);
  if (url.startsWith("https://api.spotify.com/")) {
    return new Response(
      JSON.stringify({
        is_playing: true,
        currently_playing_type: "track",
        progress_ms: 61000,
        item: {
          name: "A Deliberately Long Song Title To Scroll",
          duration_ms: 215000,
          artists: [{ name: "Golden Fixture" }, { name: "The Pixels" }],
          album: { images: [{ url: albumUrl }] },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  }
  // Keyed without the MTAPI host, so replays don't need MTAPI_URL.
  const keyUrl = url.replace(process.env.MTAPI_URL, "<MTAPI_URL>");
  const key = crypto.createHash("sha1").update(`${init.method || "GET"} ${keyUrl} ${init.body || ""}`).digest("hex");
  const file = path.join(fixDir, key);
  if (fetchMode === "record" && !fs.existsSync(file + ".json")) {
    const res = await realFetch(input, init);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(file, buf);
    fs.writeFileSync(file + ".json", JSON.stringify({ url: keyUrl, status: res.status, type: res.headers.get("content-type") }));
  }
  if (!fs.existsSync(file + ".json")) throw new Error(`No fixture for ${url}`);
  const m = JSON.parse(fs.readFileSync(file + ".json"));
  return new Response(fs.readFileSync(file), { status: m.status, headers: m.type ? { "content-type": m.type } : {} });
};

// --- Canvas per backend ------------------------------------------------------
function makeCanvas() {
  if (!napi) {
    const { JSDOM } = req("jsdom");
    const c = new JSDOM().window.document.createElement("canvas");
    c.width = 128;
    c.height = 32;
    return c;
  }
  return req("pixiedust").createCanvas(128, 32);
}

async function main() {
  if (!fs.existsSync(albumPath)) {
    // Made once, on the recording run; every run decodes the same bytes.
    const c = napi ? req("pixiedust").createCanvas(64, 64) : req("canvas").createCanvas(64, 64);
    const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 64, 64);
    g.addColorStop(0, "#ff3366");
    g.addColorStop(1, "#3366ff");
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    x.fillStyle = "#ffee00";
    x.beginPath();
    x.arc(32, 32, 14, 0, Math.PI * 2);
    x.fill();
    fs.writeFileSync(albumPath, c.toBuffer("image/png"));
  }
  const server = http.createServer((_, res) => {
    res.setHeader("content-type", "image/png");
    res.end(fs.readFileSync(albumPath));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  albumUrl = `http://127.0.0.1:${server.address().port}/album.png`;

  const { default: Conways } = req("@applets/conways-game-of-life");
  const { default: DVD } = req("@applets/dvd-logo");
  const trains = req("@applets/nyctrainsign");
  const { default: Soccer } = req("@applets/soccer-scores");
  const { default: Spotify } = req("@applets/spotify");
  const tg = req("@applets/thanksgiving");
  const hol = req("@applets/holiday");

  const MATCH_KICKOFF = Date.parse("2026-09-12T19:00Z");
  const cases = [
    ["trains-131-north", (c) => new trains.default(c, { stationId: "131", direction: trains.Direction.NORTH })],
    ["spotify", (c) => new Spotify(c, { getAccessToken: async () => "fake" })],
    ["soccer-pinned", (c) => new Soccer(c, { teamId: "359", eventId: "401878779", league: "eng.1" }), MATCH_KICKOFF + 3 * 3600e3],
    ["conways-screen-fade", (c) => new Conways(c, { layers: [{ cellColor: "orange" }, { cellColor: "blue" }], compositeOperation: "screen", fadeOut: true })],
    ["dvd", (c) => new DVD(c)],
    ["dvd-trail", (c) => new DVD(c, { showTrail: true })],
    ["tg-turkey-trot", (c) => new tg.TurkeyTrotApplet(c, { force: true })],
    ["tg-falling-leaves", (c) => new tg.FallingLeavesApplet(c, { force: true })],
    ["tg-falling-leaves-pumpkins", (c) => new tg.FallingLeavesApplet(c, { text: "", pumpkins: true, force: true })],
    ["tg-harvest-table", (c) => new tg.HarvestTableApplet(c, { force: true })],
    ["tg-parade-balloon", (c) => new tg.ParadeBalloonApplet(c, { force: true })],
    ["tg-pie-countdown", (c) => new tg.PieCountdownApplet(c, { force: true })],
    ["tg-wishbone", (c) => new tg.WishboneApplet(c, { force: true })],
    ["hol-fireplace", (c) => new hol.FireplaceApplet(c, { force: true })],
    ["hol-snowfall-menorah", (c) => new hol.SnowfallApplet(c, { menorah: true, text: "", force: true })],
    ["hol-light-string", (c) => new hol.LightStringApplet(c, { palette: "classic", text: "HAPPY HOLIDAYS!!!", force: true })],
    ["hol-holiday-express", (c) => new hol.HolidayExpressApplet(c, { force: true })],
  ];

  const summary = {};
  for (const [name, make, at] of cases) {
    freezeDate(at ?? meta.now);
    seed(name);
    const canvas = makeCanvas();
    const ctx = canvas.getContext("2d");
    let frames = 0;
    const chunks = [];
    try {
      const applet = make(canvas);
      await applet.reset();
      if (!applet.isActive) {
        summary[name] = { active: false };
        console.log(`${name}: inactive`);
        continue;
      }
      while (!applet.isDone && frames < 3000) {
        applet.draw();
        chunks.push(Buffer.from(ctx.getImageData(0, 0, 128, 32).data));
        frames++;
      }
      fs.writeFileSync(path.join(outDir, `${name}.bin`), Buffer.concat(chunks));
      summary[name] = { active: true, frames };
      console.log(`${name}: ${frames} frames`);
    } catch (e) {
      summary[name] = { error: e.message };
      console.log(`${name}: ERROR ${e.message}`);
    }
  }
  global.Date = RealDate;
  fs.writeFileSync(path.join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
  server.close();
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  }
);
