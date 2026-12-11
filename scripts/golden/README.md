# Golden-frame diff

Checks that a change to the canvas backend, the encoder or a shared widget
doesn't change what applets draw. It renders every applet in two checkouts
with the same random seed, clock and network responses, then compares the raw
frames (before gamma correction) pixel by pixel.

```bash
# 1. Baseline: record network responses and render main
git worktree add ../pixiedust-main origin/main
(cd ../pixiedust-main && yarn install && yarn build --filter=renderer)
MTAPI_URL=... node scripts/golden/render.js ../pixiedust-main /tmp/golden/base /tmp/golden/fixtures record

# 2. Your branch, replaying the same responses
yarn build --filter=renderer
node scripts/golden/render.js . /tmp/golden/branch /tmp/golden/fixtures replay

# 3. Compare: prints a table and writes baseline | branch | diff PNGs
node scripts/golden/compare.js /tmp/golden/base /tmp/golden/branch . /tmp/golden/diffs
```

Fixtures hold real API responses (train times, ESPN), so keep them out of the
repo. Spotify is stubbed with a fake track and generated album art. The soccer
case pins a finished match, so it renders even off-season. Seasonal applets
run with `force: true`.

Expect 0 differing pixels for applets that only use `fillRect`. Anti-aliased
shapes (`arc`), scaled images and compositing can differ by a few levels
between canvas backends; look at the PNGs to decide whether it matters.
