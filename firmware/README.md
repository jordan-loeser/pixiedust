# Firmware

A [PlatformIO](https://platformio.org/) project that pulls animated GIFs from a server and displays them on an [Adafruit MatrixPortal ESP32-S3](https://www.adafruit.com/product/5778) driving a 128x32 RGB LED matrix.

## Architecture

```
Applets (TypeScript)
        │  rendered server-side via node-canvas
        ▼
Renderer (Express)
        │  encodes frames as animated GIF
        ▼
HTTP GET /render
        │
        ▼
Firmware (ESP32-S3)          ──►  128×32 RGB LED Matrix
  downloads GIF over Wi-Fi        driven by Adafruit Protomatter
  decodes with AnimatedGIF        via DMA
```

The firmware runs two tasks so the display never waits on the network:

- **Fetcher (core 0, next to the Wi-Fi stack).**
  - Downloads the next GIF from `/render` into a PSRAM buffer while the current one plays.
  - Hands it over through a one-slot queue, so at most two GIFs are in memory and the waiting one is never more than one GIF old.
  - Reuses its HTTP client across requests, backs off exponentially (1 s to 30 s) on failures, and reconnects Wi-Fi.
- **Player (`loop()`, core 1).**
  - Plays the current GIF frame by frame with AnimatedGIF.
  - When it ends, swaps in the waiting GIF. If the next one hasn't arrived yet, it replays the current GIF rather than freezing.
  - Frees the old buffer only after `GIF.close()`, since AnimatedGIF reads it lazily during playback.
  - Protomatter is double-buffered: each frame is drawn to a back buffer and swapped in between refreshes, so the panel never shows a half-drawn frame.

Serial output logs each download (applet id from the `X-Applet` header, size, time, free PSRAM) and the gap between one GIF ending and the next starting.

The renderer rotates through registered applets (NYC train times, Spotify now-playing, Conway's Game of Life, DVD logo, etc.) via a round-robin scheduler. Each request returns a different applet's animation.

## Hardware

| Component | Value |
|---|---|
| Board | [Adafruit MatrixPortal ESP32-S3](https://www.adafruit.com/product/5778) |
| MCU | ESP32-S3 |
| Display | 128 x 32 RGB LED matrix (HUB75) |
| Bit depth | 5 (32 brightness levels per channel) |
| Status LED | NeoPixel on pin 4 |
| Framework | Arduino |

### Pin Mapping

| Signal | Pin(s) |
|---|---|
| RGB data | 42, 41, 40, 38, 39, 37 |
| Address lines | 45, 36, 48, 35, 21 |
| Clock | 2 |
| Latch | 47 |
| OE | 14 |
| Status NeoPixel | 4 |

## Configuration

### `secrets.h`

Copy `src/secrets.h.example` to `src/secrets.h` and fill in your values:

```cpp
#define WIFI_SSID "your-ssid"
#define WIFI_PASS "your-password"
#define RENDERER_URL "https://your-renderer-host/render"
// #define DEVICE_ID "living-room"   // optional, sent as ?device=<id>
```

Point `RENDERER_URL` at a hostname you control, such as `sign.example.com`, rather than the hosting provider's URL. Moving the renderer to another host is then a DNS change instead of a reflash.

This file is git-ignored.

### `platformio.ini`

| Setting | Value |
|---|---|
| Platform | espressif32@6.4.0 (Arduino core 2.0.11) |
| Board | adafruit_matrixportal_esp32s3 |
| Framework | Arduino |
| Monitor speed | 9600 baud |

#### Library Dependencies

| Library | Version | Purpose |
|---|---|---|
| [Adafruit Protomatter](https://github.com/adafruit/Adafruit_Protomatter) | 1.6.2 (commit `4430d1c`) | DMA-driven HUB75 matrix driver |
| [AnimatedGIF](https://github.com/bitbank2/AnimatedGIF) | 1.4.7 | GIF decoding from RAM |
| [Adafruit NeoPixel](https://github.com/adafruit/Adafruit_NeoPixel) | 1.12.0 | Status LED control |
| [Adafruit GFX](https://github.com/adafruit/Adafruit-GFX-Library) | 1.11.9 | Protomatter dependency |
| [Adafruit TinyUSB](https://github.com/adafruit/Adafruit_TinyUSB_Arduino) | 2.2.5 | Protomatter dependency |

Every version is pinned. Unpinned, a fresh install pulls Adafruit TinyUSB 3.x, which fails to link against Arduino core 2.0.11 (`multiple definition of dcd_init`). The PlatformIO registry no longer serves the older Protomatter, GFX and TinyUSB versions, so those are pinned by git tag or commit.

### Build-time Constants

| Constant | Default | Description |
|---|---|---|
| `WIDTH` | 128 | Matrix width in pixels |
| `HEIGHT` | 32 | Matrix height in pixels |
| `MAX_GIF_BYTES` | 1 MB | Largest response accepted |
| `READ_TIMEOUT_MS` | 15000 | Deadline for downloading one GIF, and how long to wait for the server to start responding (renders take several seconds) |
| `BACKOFF_MIN_MS` / `BACKOFF_MAX_MS` | 1000 / 30000 | Retry backoff after a failed download |
| `DEBUG` | false | Enable serial-wait and status LED messages. Set to `false` before standalone upload. |
| `bitDepth` | 5 | Protomatter color depth (bits per channel) |

## Upload Instructions

### Over the air (once the sign runs OTA-enabled firmware)

Set `OTA_PASSWORD` in `secrets.h` before the first USB flash. After that, from the same Wi-Fi network:

```bash
pio run -e ota -t upload
```

`ota.py` reads the password and hostname (`OTA_HOSTNAME`, default `pixiedust`, so `pixiedust.local`) from `secrets.h`. The sign keeps answering OTA even when it's stuck in an error blink, as long as it reached Wi-Fi. A build that crashes before connecting to Wi-Fi still needs USB.

### Over USB

1. Hold the **BOOT** button on the MatrixPortal.
2. While holding BOOT, press and release **RESET**.
3. Release **BOOT**. The board is now in bootloader mode.
4. In PlatformIO, run **Upload & Monitor**.
5. Wait for the upload to reach 100%, then press **RESET**.

## Known Issues

- **Server certificates are not verified.** `HTTPClient` connects over HTTPS with no CA certificate set, so the connection is encrypted but the renderer's identity isn't checked. The previous firmware behaved the same way.
- **Responses need `Content-Length`.** Chunked responses are rejected. The renderer always sets the header.
