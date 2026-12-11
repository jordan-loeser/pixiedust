# Running the renderer on Modal

[`app.py`](./app.py) runs the Express renderer as a Modal web endpoint: one
container that stays warm, so the sign never waits on a cold start.

## Setup

```bash
pip install modal
modal setup                      # log in to your workspace

modal secret create pixiedust \
  ADMIN_TOKEN=$(openssl rand -hex 32) \
  MTAPI_URL=... \
  SPOTIFY_CLIENT_ID=... SPOTIFY_CLIENT_SECRET=... \
  SPOTIFY_REDIRECT_URI=https://<your-host>/callback/spotify

modal deploy deploy/modal/app.py
curl https://<workspace>--pixiedust.modal.run/health   # expect "ping"
```

Only `ADMIN_TOKEN` is required; applets whose keys are missing skip
themselves. Point the firmware's `RENDERER_URL` at
`https://<workspace>--pixiedust.modal.run/render`, or, better, at a hostname
you control that proxies to it (see [`deploy/cloudflare`](../cloudflare)), so
moving hosts later doesn't need a reflash. Modal's free plan has no custom
domains.

## Notes

- `min_containers=1` keeps one container running all the time, which uses
  Modal credits around the clock. `max_containers=1` keeps the applet rotation
  and the Spotify token, both held in memory for now, in a single place.
- The image is built from your working tree, minus `.env` files, `node_modules`,
  build output and the firmware. Commit or stash anything you don't want
  deployed.
- Logs: `modal app logs pixiedust`.
