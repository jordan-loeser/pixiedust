# Stable hostname for the sign (Cloudflare Worker)

The firmware fetches from whatever `RENDERER_URL` it was flashed with. Point it at a
hostname you control, such as `https://sign.example.com/render`, instead of a provider
URL. Then moving the renderer (Cloud Run, Modal, your own box) is a config change,
not a trip up a ladder to reflash the board.

This Worker forwards every request to `ORIGIN` and returns the response. It reads the
whole body first so the response always carries `Content-Length`, which the firmware
requires. It works on Cloudflare's free plan and with Modal's free plan, which has no
custom domains.

## Setup

Your domain's DNS must be on Cloudflare.

```bash
cd deploy/cloudflare
cp wrangler.example.toml wrangler.toml   # set the route pattern and ORIGIN
npx wrangler login
npx wrangler deploy
curl -i https://sign.example.com/health  # expect 200
```

Then set `RENDERER_URL` in `firmware/src/secrets.h` to `https://sign.example.com/render`
and flash.

## Moving the renderer

```bash
npx wrangler deploy --var ORIGIN:https://new-renderer.example.com
```

To roll back, run the same command with the old URL. Also update `ORIGIN` in your
`wrangler.toml`, or the next plain `wrangler deploy` puts the old value back.

## If the sign gets an HTML page instead of a GIF

Bot Fight Mode or other Cloudflare challenge settings on the zone can serve a challenge
page to non-browser clients. Add a rule that skips challenges for the sign's hostname.
