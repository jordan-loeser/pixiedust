#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <Adafruit_Protomatter.h>
#include <AnimatedGIF.h>
#include <Adafruit_NeoPixel.h>
#include <esp_heap_caps.h>
#include <ArduinoOTA.h>
#include "secrets.h"

// Over-the-air updates are on when secrets.h defines OTA_PASSWORD.
#ifndef OTA_HOSTNAME
#define OTA_HOSTNAME "pixiedust" // Reachable as pixiedust.local
#endif

#define DEBUG false // REMINDER: set to "false" before uploading as standalone

/**
 * Upload Instructions:
 * 1. Hold BOOT
 * 2. Press and release RESET
 * 3. Release BOOT
 * 4. Run "Upload & Monitor"
 * 5. Wait for upload to reach 100% then press RESET
 */

// Colors
const auto RED = Adafruit_NeoPixel::Color(255, 0, 0);
const auto ORANGE = Adafruit_NeoPixel::Color(255, 140, 0);
const auto YELLOW = Adafruit_NeoPixel::Color(255, 255, 0);
const auto GREEN = Adafruit_NeoPixel::Color(0, 255, 0);
const auto BLUE = Adafruit_NeoPixel::Color(0, 0, 255);
const auto PURPLE = Adafruit_NeoPixel::Color(153, 50, 204);
const auto BLACK = Adafruit_NeoPixel::Color(0, 0, 0);

// Board-specific status pixel

#define STATUS_PIN 4
Adafruit_NeoPixel statusPixel(1, STATUS_PIN, NEO_GRB + NEO_KHZ800);

// CONFIGURABLE SETTINGS ---------------------------------------------------

#define WIDTH 128 // Matrix width in pixels
#define HEIGHT 32 // Matrix height in pixels

// Networking
const size_t MAX_GIF_BYTES = 1024 * 1024; // Refuse anything larger (1 MB)
const uint32_t READ_TIMEOUT_MS = 15000;   // Whole-body download deadline
const uint32_t BACKOFF_MIN_MS = 1000;     // First retry after a failure
const uint32_t BACKOFF_MAX_MS = 30000;    // Cap for exponential backoff

// Configuration for Adafruit MatrixPortal
uint8_t rgbCount = 1;
uint8_t rgbPins[] = {42, 41, 40, 38, 39, 37};
uint8_t addrCount = 4;
uint8_t addrPins[] = {45, 36, 48, 35, 21};
uint8_t clockPin = 2;
uint8_t latchPin = 47;
uint8_t oePin = 14;

// Display settings
uint8_t bitDepth = 5;

// Initialize the matrix. Double buffering: show() fills a back buffer that
// is swapped in between refreshes, so the panel never scans out a half-drawn
// frame (single-buffered, that showed up as tearing and flicker).
Adafruit_Protomatter matrix(
    WIDTH, bitDepth, rgbCount, rgbPins, addrCount, addrPins, clockPin, latchPin, oePin, true);

// FUNCTION DECLARATIONS ---------------------------------------------------
// A downloaded GIF. The buffer lives in PSRAM and must stay allocated for as
// long as AnimatedGIF is playing it: the library reads it lazily, frame by
// frame, so it may only be freed after GIF.close().
struct GIFData
{
  uint8_t *pData;
  int iDataSize;
};

void drawTestGraphic();
void printWifiStatus();
void span(uint16_t *src, int16_t x, int16_t y, int16_t width);
bool downloadGIF(HTTPClient &http, const char *url, GIFData &out);
void fetchTask(void *);
void freeGIF(GIFData &gif);
void setStatus(const char *message, uint32_t color);
void setupOTA();
void handleOTA();

// ANIMATEDGIF LIBRARY STUFF -----------------------------------------------

AnimatedGIF GIF;
int16_t xPos = 0, yPos = 0; // Top-left pixel coord of GIF in matrix space

// Draw one line of image to matrix back buffer
void GIFDraw(GIFDRAW *pDraw)
{
  uint8_t *s;
  uint16_t *d, *usPalette, usTemp[320];
  int x, y;

  y = pDraw->iY + pDraw->y; // current line in image

  // Vertical clip
  int16_t screenY = yPos + y; // current row on matrix
  if ((screenY < 0) || (screenY >= matrix.height()))
    return;

  usPalette = pDraw->pPalette;

  s = pDraw->pPixels;
  // Apply the new pixels to the main image
  if (pDraw->ucHasTransparency)
  { // if transparency used
    uint8_t *pEnd, c, ucTransparent = pDraw->ucTransparent;
    int x, iCount;
    pEnd = s + pDraw->iWidth;
    x = 0;
    iCount = 0; // count non-transparent pixels
    while (x < pDraw->iWidth)
    {
      c = ucTransparent - 1;
      d = usTemp;
      while (c != ucTransparent && s < pEnd)
      {
        c = *s++;
        if (c == ucTransparent)
        {      // done, stop
          s--; // back up to treat it like transparent
        }
        else
        { // opaque
          *d++ = usPalette[c];
          iCount++;
        }
      } // while looking for opaque pixels
      if (iCount)
      { // any opaque pixels?
        span(usTemp, xPos + pDraw->iX + x, screenY, iCount);
        x += iCount;
        iCount = 0;
      }
      // no, look for a run of transparent pixels
      c = ucTransparent;
      while (c == ucTransparent && s < pEnd)
      {
        c = *s++;
        if (c == ucTransparent)
          iCount++;
        else
          s--;
      }
      if (iCount)
      {
        x += iCount; // skip these
        iCount = 0;
      }
    }
  }
  else
  {
    s = pDraw->pPixels;
    // Translate 8-bit pixels through RGB565 palette (already byte reversed)
    for (x = 0; x < pDraw->iWidth; x++)
      usTemp[x] = usPalette[*s++];
    span(usTemp, xPos + pDraw->iX, screenY, pDraw->iWidth);
  }
}

// Copy a horizontal span of pixels from a source buffer to an X,Y position
// in matrix back buffer, applying horizontal clipping. Vertical clipping is
// handled in GIFDraw() above -- y can safely be assumed valid here.
void span(uint16_t *src, int16_t x, int16_t y, int16_t width)
{
  if (x >= matrix.width())
    return;                   // Span entirely off right of matrix
  int16_t x2 = x + width - 1; // Rightmost pixel
  if (x2 < 0)
    return; // Span entirely off left of matrix
  if (x < 0)
  {             // Span partially off left of matrix
    width += x; // Decrease span width
    src -= x;   // Increment source pointer to new start
    x = 0;      // Leftmost pixel is first column
  }
  if (x2 >= matrix.width())
  { // Span partially off right of matrix
    width -= (x2 - matrix.width() + 1);
  }
  if (matrix.getRotation() == 0)
  {
    memcpy(matrix.getBuffer() + y * matrix.width() + x, src, width * 2);
  }
  else
  {
    while (x <= x2)
    {
      matrix.drawPixel(x++, y, *src++);
    }
  }
}

// SETUP - RUNS ONCE AT PROGRAM START --------------------------------------
void err(int x)
{
  uint8_t i;
  pinMode(LED_BUILTIN, OUTPUT); // Using onboard LED
  for (i = 1;; i++)
  {                                   // Loop forever...
    digitalWrite(LED_BUILTIN, i & 1); // LED on/off blink to alert user
    setStatus("A terminal error occured.", RED);
    handleOTA(); // A stuck sign can still be updated over the air
    delay(x);
  }
}

// The fetcher hands finished downloads to the player through this queue. It
// holds one GIF, so at most two buffers exist at once: the one playing and
// the one waiting.
QueueHandle_t readyQueue;

// Request URL, including ?device=<DEVICE_ID> when that is defined.
String requestURL;

// Set while an over-the-air update is writing flash; the fetcher pauses.
volatile bool otaInProgress = false;

void setup()
{
  delay(2000); // Add a 2-second delay before starting the setup

  setStatus("Initializing setup.", ORANGE);

  // Connect to serial port
  Serial.begin(9600);
  while (DEBUG && !Serial)
  {
    ; // wait for serial port to connect. Needed for native USB port only
  }

  // Connect to Wi-Fi
  setStatus("Initializing Wi-Fi", YELLOW);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  Serial.print("Connecting to Wi-Fi...");
  while (WiFi.status() != WL_CONNECTED)
  {
    delay(500);
    Serial.print(".");
  }
  Serial.println("");

  Serial.println("Connected to WiFi");
  printWifiStatus();

  // Before anything else can fail, so a bad build can be replaced remotely
  setupOTA();

  // Protomatter (RGB Matrix) setup
  setStatus("Initializing Protomatter", GREEN);
  ProtomatterStatus protomatterStatus = matrix.begin();
  Serial.printf("Protomatter begin() status: %d\n", protomatterStatus);
  if (protomatterStatus != PROTOMATTER_OK)
  {
    err(10); // Slow blink
  }
  matrix.fillScreen(0);
  matrix.show();

  // GIF setup
  setStatus("Initializing GIF library", BLUE);
  GIF.begin(LITTLE_ENDIAN_PIXELS);

  requestURL = RENDERER_URL;
#ifdef DEVICE_ID
  requestURL += (requestURL.indexOf('?') >= 0 ? "&device=" : "?device=");
  requestURL += DEVICE_ID;
#endif

  // Downloads run on core 0 (alongside the Wi-Fi stack) so playback on
  // core 1 never waits on the network.
  readyQueue = xQueueCreate(1, sizeof(GIFData));
  xTaskCreatePinnedToCore(fetchTask, "fetch", 16384, NULL, 1, NULL, 0);
}

// LOOP - RUNS INFINITELY (PLAYER, CORE 1) ----------------------------------

GIFData current = {nullptr, 0}; // The GIF being played; owned by loop()
bool GIFisOpen = false;
uint32_t endedAt = 0; // millis() when the previous GIF finished, for logging

// Swaps in the waiting GIF if there is one. Returns true if it did.
bool openNextGIF()
{
  GIFData next;
  if (xQueueReceive(readyQueue, &next, 0) != pdTRUE)
    return false;

  // Close and free the old GIF only now, after its last frame has played
  if (GIFisOpen)
  {
    GIF.close();
    GIFisOpen = false;
  }
  freeGIF(current);

  if (!GIF.open(next.pData, next.iDataSize, GIFDraw))
  {
    Serial.printf("GIF.open failed (error %d)\n", GIF.getLastError());
    freeGIF(next);
    return false;
  }

  current = next;
  GIFisOpen = true;
  xPos = (matrix.width() - GIF.getCanvasWidth()) / 2; // Center on matrix
  yPos = (matrix.height() - GIF.getCanvasHeight()) / 2;
  matrix.fillScreen(0); // No remnants of the previous GIF
  if (endedAt)
    Serial.printf("Switched GIFs %lu ms after the last one ended\n", millis() - endedAt);
  return true;
}

void loop()
{
  handleOTA();

  if (!GIFisOpen)
  {
    // Nothing to play yet (first boot, or the last GIF failed): wait for one
    if (!openNextGIF())
      delay(20);
    return;
  }

  // playFrame returns 1 while frames remain, 0 after the last frame (and
  // rewinds to the start), and -1 on a decode error.
  int result = GIF.playFrame(true, NULL);
  if (result > 0)
  {
    matrix.show();
    return;
  }
  if (result == 0)
    matrix.show(); // Show the final frame

  endedAt = millis();
  if (openNextGIF())
    return;

  if (result < 0)
  {
    // A broken GIF can't be replayed; drop it and wait for the next one
    Serial.println("GIF decode error, dropping it");
    GIF.close();
    GIFisOpen = false;
    freeGIF(current);
    endedAt = 0;
  }
  // Otherwise the next GIF isn't ready yet: keep looping the current one
  // (playFrame already rewound) rather than freezing on its last frame.
}

// FETCHER (CORE 0) ---------------------------------------------------------

void fetchTask(void *)
{
  // One client for the life of the task so the connection, and its TLS
  // session, can be reused between requests.
  HTTPClient http;
  http.setReuse(true);
  // The server renders the whole GIF before sending any of it, and renders
  // can take over 5 s, HTTPClient's default wait for response headers.
  http.setTimeout(READ_TIMEOUT_MS);
  const char *headerKeys[] = {"X-Applet"};
  http.collectHeaders(headerKeys, 1);

  uint32_t backoff = BACKOFF_MIN_MS;
  for (;;)
  {
    if (otaInProgress)
    {
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    }

    // Only download once the slot is free, so the waiting GIF is never
    // more than one GIF old.
    if (uxQueueSpacesAvailable(readyQueue) == 0)
    {
      vTaskDelay(pdMS_TO_TICKS(50));
      continue;
    }

    if (WiFi.status() != WL_CONNECTED)
    {
      Serial.println("Wi-Fi down, reconnecting...");
      WiFi.reconnect();
      vTaskDelay(pdMS_TO_TICKS(backoff));
      backoff = min(backoff * 2, BACKOFF_MAX_MS);
      continue;
    }

    GIFData gif;
    if (downloadGIF(http, requestURL.c_str(), gif))
    {
      xQueueSend(readyQueue, &gif, portMAX_DELAY);
      backoff = BACKOFF_MIN_MS;
    }
    else
    {
      vTaskDelay(pdMS_TO_TICKS(backoff));
      backoff = min(backoff * 2, BACKOFF_MAX_MS);
    }
  }
}

// FUNCTION DEFINITIONS ----------------------------------------------------

// Over-the-air updates (`pio run -e ota -t upload`), password-protected and
// reachable only on the local network. A no-op unless OTA_PASSWORD is set.
void setupOTA()
{
#ifdef OTA_PASSWORD
  ArduinoOTA.setHostname(OTA_HOSTNAME);
  ArduinoOTA.setPassword(OTA_PASSWORD);
  ArduinoOTA.onStart([]()
                     {
    otaInProgress = true;
    Serial.println("OTA update starting"); });
  ArduinoOTA.onEnd([]()
                   { Serial.println("OTA update finished, rebooting"); });
  ArduinoOTA.onError([](ota_error_t error)
                     {
    Serial.printf("OTA update failed (error %u)\n", error);
    otaInProgress = false; });
  ArduinoOTA.begin();
  Serial.printf("OTA updates enabled at %s.local\n", OTA_HOSTNAME);
#endif
}

void handleOTA()
{
#ifdef OTA_PASSWORD
  ArduinoOTA.handle();
#endif
}

void drawTestGraphic()
{
  for (int x = 0; x < matrix.width(); x++)
  {
    uint8_t level = 100; // x * 256 / matrix.width(); // 0-255 brightness
    matrix.drawPixel(x, matrix.height() - 4, matrix.color565(level, 0, 0));
    matrix.drawPixel(x, matrix.height() - 3, matrix.color565(0, level, 0));
    matrix.drawPixel(x, matrix.height() - 2, matrix.color565(0, 0, level));
    matrix.drawPixel(x, matrix.height() - 1, matrix.color565(level, level, level));
  }

  matrix.show(); // Copy data to matrix buffers
}

void setStatus(const char *message, uint32_t color)
{
  if (!DEBUG)
    return;

  Serial.print("Status: ");
  Serial.println(message);

  statusPixel.setBrightness(50);
  statusPixel.setPixelColor(0, color);
  statusPixel.show();
}

void printWifiStatus()
{
  // print the SSID of the network you're attached to:
  Serial.print("SSID: ");
  Serial.println(WiFi.SSID());

  // print your board's IP address:
  IPAddress ip = WiFi.localIP();
  Serial.print("IP Address: ");
  Serial.println(ip);

  // print the received signal strength:
  long rssi = WiFi.RSSI();
  Serial.print("signal strength (RSSI):");
  Serial.print(rssi);
  Serial.println(" dBm");
}

void freeGIF(GIFData &gif)
{
  if (gif.pData)
    heap_caps_free(gif.pData);
  gif.pData = nullptr;
  gif.iDataSize = 0;
}

// Downloads one GIF into a fresh PSRAM buffer. On success the caller owns
// out.pData; on failure nothing is left allocated.
bool downloadGIF(HTTPClient &http, const char *url, GIFData &out)
{
  out = {nullptr, 0};
  uint32_t started = millis();

  if (!http.begin(url))
  {
    Serial.println("http.begin failed");
    return false;
  }

  int httpCode = http.GET();
  if (httpCode != HTTP_CODE_OK)
  {
    Serial.printf("Failed to download GIF. HTTP %d\n", httpCode);
    http.end();
    return false;
  }

  int contentLength = http.getSize();
  if (contentLength <= 0 || (size_t)contentLength > MAX_GIF_BYTES)
  {
    // The renderer always sends Content-Length; anything else is unexpected
    Serial.printf("Unusable Content-Length: %d\n", contentLength);
    http.end();
    return false;
  }

  uint8_t *pData = (uint8_t *)heap_caps_malloc(contentLength, MALLOC_CAP_SPIRAM);
  if (!pData)
  {
    Serial.printf("Out of PSRAM for %d bytes (free: %u)\n", contentLength, ESP.getFreePsram());
    http.end();
    return false;
  }

  WiFiClient *stream = http.getStreamPtr();
  int got = 0;
  uint32_t deadline = millis() + READ_TIMEOUT_MS;
  while (got < contentLength && millis() < deadline)
  {
    int avail = stream->available();
    if (avail > 0)
      got += stream->readBytes(pData + got, min(avail, contentLength - got));
    else if (!stream->connected())
      break; // Closed with nothing left to read (data still buffered counts)
    else
      vTaskDelay(1);
  }

  String applet = http.header("X-Applet");
  http.end(); // Keeps the connection open for reuse when the server allows it

  if (got != contentLength)
  {
    Serial.printf("Short read: %d of %d bytes\n", got, contentLength);
    heap_caps_free(pData);
    return false;
  }

  Serial.printf("Downloaded %s%s%d bytes in %lu ms (free PSRAM %u)\n",
                applet.c_str(), applet.length() ? ": " : "", contentLength,
                millis() - started, ESP.getFreePsram());
  out = {pData, contentLength};
  return true;
}
