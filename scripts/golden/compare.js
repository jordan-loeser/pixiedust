// Compares two render.js outputs frame by frame and writes a baseline | branch
// | diff PNG of the worst frame for each applet that differs.
//
//   node compare.js <baseOutDir> <branchOutDir> <repoRoot with @napi-rs/canvas> <diffDir>
const fs = require("fs"), path = require("path"), { createRequire } = require("module");
const [baseDir, branchDir, root, outDir] = process.argv.slice(2);
const { createCanvas } = createRequire(path.resolve(root, "pixiedust/package.json"))("@napi-rs/canvas");
fs.mkdirSync(outDir, { recursive: true });
const FRAME = 128 * 32 * 4;
const rows = [];
const branchSummary = JSON.parse(fs.readFileSync(path.join(branchDir, "summary.json")));
for (const [name, base] of Object.entries(JSON.parse(fs.readFileSync(path.join(baseDir, "summary.json"))))) {
  const branch = branchSummary[name] || {};
  if (!base.active || !branch.active) {
    rows.push({ name, frames: `skipped (base: ${base.error || (base.active ? "ok" : "inactive")}, branch: ${branch.error || (branch.active ? "ok" : "inactive")})` });
    continue;
  }
  const a = fs.readFileSync(path.join(baseDir, name + ".bin")), b = fs.readFileSync(path.join(branchDir, name + ".bin"));
  const n = Math.min(a.length, b.length) / FRAME;
  let framesDiff = 0, worst = { px: 0, i: -1 }, maxDelta = 0, totalPx = 0;
  for (let f = 0; f < n; f++) {
    let px = 0;
    for (let p = f * FRAME; p < (f + 1) * FRAME; p += 4) {
      let d = 0;
      for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs(a[p + k] - b[p + k]));
      if (d) { px++; maxDelta = Math.max(maxDelta, d); }
    }
    if (px) framesDiff++;
    totalPx += px;
    if (px > worst.px) worst = { px, i: f };
  }
  rows.push({ name, frames: n, sameLength: a.length === b.length, framesDiff, worstFramePx: worst.px, worstFrame: worst.i, maxDelta, avgPx: +(totalPx / n).toFixed(1) });
  if (worst.i >= 0) {
    // baseline | branch | diff (white = differs), scaled 4x, on black
    const S = 4, c = createCanvas(128 * 3 * S + 2 * S, 32 * S), x = c.getContext("2d");
    x.imageSmoothingEnabled = false;
    const tile = (buf, ox, diff) => {
      const t = createCanvas(128, 32), tx = t.getContext("2d"), img = tx.createImageData(128, 32);
      for (let p = 0; p < FRAME; p += 4) {
        const q = worst.i * FRAME + p;
        if (diff) { const d = Math.max(...[0,1,2,3].map(k => Math.abs(a[q+k]-b[q+k]))); img.data.set(d ? [255, 255, 255, 255] : [0, 0, 0, 255], p); }
        else { const al = buf[q+3] / 255; img.data.set([buf[q]*al, buf[q+1]*al, buf[q+2]*al, 255], p); }
      }
      tx.putImageData(img, 0, 0);
      x.drawImage(t, ox, 0, 128 * S, 32 * S);
    };
    tile(a, 0, false); tile(b, 128 * S + S, false); tile(null, 2 * (128 * S + S), true);
    fs.writeFileSync(path.join(outDir, name + ".png"), c.toBuffer("image/png"));
  }
}
console.table(rows);
