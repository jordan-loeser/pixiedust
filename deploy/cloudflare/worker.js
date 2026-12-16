// Cloudflare Worker for sign.<your-domain>.
// Forwards every request to whichever server is rendering right now (the ORIGIN variable).
// To move hosts (Cloud Run -> Modal), change ORIGIN. The sign never needs a reflash.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = new URL(env.ORIGIN);
    url.protocol = origin.protocol;
    url.host = origin.host;

    const upstream = await fetch(new Request(url, request), { redirect: "manual" });

    // Read the whole body before replying, so the response always carries Content-Length.
    // The firmware rejects responses without it, and a streamed pass-through can switch to chunked encoding.
    const body = await upstream.arrayBuffer();
    const headers = new Headers(upstream.headers);
    headers.delete("Transfer-Encoding");
    headers.set("Content-Length", String(body.byteLength));
    headers.set("Cache-Control", "no-store");
    return new Response(body, { status: upstream.status, headers });
  },
};
