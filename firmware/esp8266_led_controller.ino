#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <ESP8266HTTPUpdateServer.h>
#include <ArduinoOTA.h>
#include <Adafruit_NeoPixel.h>
#include <PubSubClient.h>
#include <math.h>

// =================================================
// 1. WIFI CONFIGURATION
// =================================================

const char* ssid = "chinnu";
const char* wifiPassword = "Sarasa@09";

// =================================================
// 2. MQTT CONFIGURATION
// =================================================

const char* mqttServer = "35.154.62.193";
const uint16_t mqttPort = 1883;

// Leave empty if MQTT authentication is disabled
const char* mqttUser = "";
const char* mqttPassword = "";

WiFiClient espClient;
PubSubClient mqttClient(espClient);

// MQTT Topics
const char* topicPower = "home/led/command/power";
const char* topicColor = "home/led/command/color";
const char* topicBrightness = "home/led/command/brightness";
const char* topicEffect = "home/led/command/effect";
const char* topicSpeed = "home/led/command/speed";
const char* topicScene = "home/led/command/scene";
const char* topicClear = "home/led/command/clear";
const char* topicStatus = "home/led/status";

// =================================================
// 3. LED CONFIGURATION (PARAMETERIZED SCENE)
// =================================================

#define LED_PIN D2
#define MAX_LED_COUNT 600

uint16_t ledCount = 300;
uint16_t startLed = 1;
uint16_t endLed = 300;

Adafruit_NeoPixel strip(
  300,
  LED_PIN,
  NEO_GRB + NEO_KHZ800
);

// Leave empty if OTA password is not needed
const char* otaHostname = "esp8266-led-strip";
const char* otaPassword = "";

ESP8266WebServer server(80);
ESP8266HTTPUpdateServer httpUpdater;

// =================================================
// 4. LED VARIABLES & FRAME BUFFER
// =================================================

uint8_t red = 255;
uint8_t green = 89;
uint8_t blue = 9;

uint8_t brightnessPercent = 50;
uint16_t speedDelay = 30;
bool powerState = true;
String currentEffect = "solid";

unsigned long previousMillis = 0;
int16_t position = 0;
int8_t knightDir = 1;
uint16_t rainbowHue = 0;
uint16_t effectStep = 0;
uint8_t fwCooldown = 0;

// Custom user-defined transition state (custom:<style>:<HEX1>:<HEX2>:<HEX3>)
bool isCustomActive = false;
String customStyle = "wave";
uint8_t customC[3][3] = {
  {255, 0, 119},
  {85, 0, 255},
  {0, 240, 255}
};

// Unscaled RGB buffer for smooth fades/trails up to MAX_LED_COUNT
uint8_t bufR[MAX_LED_COUNT];
uint8_t bufG[MAX_LED_COUNT];
uint8_t bufB[MAX_LED_COUNT];
uint8_t fireHeat[MAX_LED_COUNT];

// =================================================
// 5. LED SCENE & HELPER FUNCTIONS
// =================================================

uint16_t activeStartIdx() {
  return (startLed >= 1) ? (startLed - 1) : 0;
}

uint16_t activeLength() {
  return (endLed >= startLed) ? (endLed - startLed + 1) : 1;
}

void applyBrightness() {
  uint8_t actualBrightness = map(brightnessPercent, 0, 100, 0, 255);
  strip.setBrightness(actualBrightness);
}

void clearBuffers() {
  memset(bufR, 0, MAX_LED_COUNT);
  memset(bufG, 0, MAX_LED_COUNT);
  memset(bufB, 0, MAX_LED_COUNT);
  memset(fireHeat, 0, MAX_LED_COUNT);
}

void setActivePixel(uint16_t k, uint32_t color) {
  strip.setPixelColor(activeStartIdx() + k, color);
}

void clearInactivePixels() {
  uint16_t sIdx = activeStartIdx();
  uint16_t eIdx = sIdx + activeLength();
  for (uint16_t i = 0; i < sIdx; i++) {
    strip.setPixelColor(i, 0);
  }
  for (uint16_t i = eIdx; i < ledCount; i++) {
    strip.setPixelColor(i, 0);
  }
}

void flushBuffer() {
  uint16_t len = activeLength();
  uint16_t sIdx = activeStartIdx();
  clearInactivePixels();
  for (uint16_t k = 0; k < len; k++) {
    strip.setPixelColor(sIdx + k, strip.Color(bufR[k], bufG[k], bufB[k]));
  }
  strip.show();
}

void fadeBuffers(uint8_t scale256) {
  uint16_t len = activeLength();
  for (uint16_t k = 0; k < len; k++) {
    bufR[k] = ((uint16_t)bufR[k] * scale256) >> 8;
    bufG[k] = ((uint16_t)bufG[k] * scale256) >> 8;
    bufB[k] = ((uint16_t)bufB[k] * scale256) >> 8;
  }
}

void showSolid() {
  applyBrightness();
  strip.clear();
  uint16_t len = activeLength();
  uint16_t sIdx = activeStartIdx();
  strip.fill(strip.Color(red, green, blue), sIdx, len);
  strip.show();
}

void clearStrip() {
  clearBuffers();
  strip.clear();
  strip.show();
}

void resetEffectState() {
  position = 0;
  knightDir = 1;
  rainbowHue = 0;
  effectStep = 0;
  fwCooldown = 0;
  previousMillis = millis();
  clearBuffers();
}

void applySceneParams(int newCount, int newStart, int newEnd) {
  uint16_t prevCount = ledCount;
  ledCount = constrain(newCount, 1, MAX_LED_COUNT);
  startLed = constrain(newStart, 1, (int)ledCount);
  endLed = constrain(newEnd, (int)startLed, (int)ledCount);

  if (ledCount != prevCount) {
    // Clear existing pixels before resizing strip length
    strip.clear();
    strip.show();
    strip.updateLength(ledCount);
    applyBrightness();
  }

  resetEffectState();
  if (powerState) {
    if (currentEffect == "solid") {
      showSolid();
    } else {
      strip.clear();
      strip.show();
    }
  } else {
    clearStrip();
  }
}

bool parseScenePayload(const String& payload) {
  int p1 = payload.indexOf(':');
  int p2 = (p1 > 0) ? payload.indexOf(':', p1 + 1) : -1;
  if (p1 < 0 || p2 < 0) return false;

  int c = payload.substring(0, p1).toInt();
  int s = payload.substring(p1 + 1, p2).toInt();
  int e = payload.substring(p2 + 1).toInt();
  if (c <= 0) return false;

  applySceneParams(c, s, e);
  return true;
}

bool parseHex6(const String& hex, uint8_t& r, uint8_t& g, uint8_t& b) {
  if (hex.length() != 6) return false;
  for (int i = 0; i < 6; i++) {
    if (!isxdigit(hex[i])) return false;
  }
  long number = strtol(hex.c_str(), NULL, 16);
  r = (number >> 16) & 0xFF;
  g = (number >> 8) & 0xFF;
  b = number & 0xFF;
  return true;
}

bool parseCustomEffect(const String& e, bool applyState) {
  if (!e.startsWith("custom:")) return false;

  int p1 = e.indexOf(':', 7);
  int p2 = (p1 > 0) ? e.indexOf(':', p1 + 1) : -1;
  int p3 = (p2 > 0) ? e.indexOf(':', p2 + 1) : -1;
  if (p1 < 0 || p2 < 0 || p3 < 0) return false;

  String style = e.substring(7, p1);
  if (
    style != "wave" &&
    style != "gradient" &&
    style != "chase" &&
    style != "sparkle" &&
    style != "pulse" &&
    style != "comet"
  ) {
    return false;
  }

  uint8_t r1, g1, b1, r2, g2, b2, r3, g3, b3;
  if (!parseHex6(e.substring(p1 + 1, p2), r1, g1, b1)) return false;
  if (!parseHex6(e.substring(p2 + 1, p3), r2, g2, b2)) return false;
  if (!parseHex6(e.substring(p3 + 1), r3, g3, b3)) return false;

  if (applyState) {
    customStyle = style;
    customC[0][0] = r1; customC[0][1] = g1; customC[0][2] = b1;
    customC[1][0] = r2; customC[1][1] = g2; customC[1][2] = b2;
    customC[2][0] = r3; customC[2][1] = g3; customC[2][2] = b3;
    isCustomActive = true;
  }
  return true;
}

bool isBuiltInEffect(const String& e) {
  return (
    e == "solid" ||
    e == "wipe" ||
    e == "reverse_wipe" ||
    e == "breathing" ||
    e == "running" ||
    e == "theater_chase" ||
    e == "knight_rider" ||
    e == "comet" ||
    e == "meteor" ||
    e == "rainbow" ||
    e == "rainbow_chase" ||
    e == "aurora" ||
    e == "ocean" ||
    e == "sunset" ||
    e == "cyberpunk" ||
    e == "emerald" ||
    e == "lava" ||
    e == "candy" ||
    e == "royal_gold" ||
    e == "cherry" ||
    e == "arctic" ||
    e == "plasma" ||
    e == "fire" ||
    e == "twinkle" ||
    e == "fireworks"
  );
}

bool isValidEffect(const String& e) {
  return isBuiltInEffect(e) || parseCustomEffect(e, false);
}

void unpackColor32(uint32_t c, uint8_t& r, uint8_t& g, uint8_t& b) {
  r = (c >> 16) & 0xFF;
  g = (c >> 8) & 0xFF;
  b = c & 0xFF;
}

void renderWavePalette(
  uint8_t rBase, uint8_t gBase, uint8_t bBase,
  uint8_t rW1, uint8_t gW1, uint8_t bW1,
  uint8_t rW2, uint8_t gW2, uint8_t bW2,
  uint8_t rCrest, uint8_t gCrest, uint8_t bCrest
) {
  uint16_t len = activeLength();
  clearInactivePixels();
  float t = effectStep * 0.09f;
  for (uint16_t k = 0; k < len; k++) {
    float w1 = (sinf(k * 0.055f + t) + 1.0f) * 0.5f;
    float w2 = (sinf(k * 0.030f - t * 0.8f) + 1.0f) * 0.5f;
    float crest = w1 * w2;
    crest = crest * crest;

    int r = (int)(rBase + w1 * rW1 + w2 * rW2 + crest * rCrest);
    int g = (int)(gBase + w1 * gW1 + w2 * gW2 + crest * gCrest);
    int b = (int)(bBase + w1 * bW1 + w2 * bW2 + crest * bCrest);

    setActivePixel(
      k,
      strip.Color(
        (uint8_t)constrain(r, 0, 255),
        (uint8_t)constrain(g, 0, 255),
        (uint8_t)constrain(b, 0, 255)
      )
    );
  }
  strip.show();
}

void renderCustomEffect() {
  uint16_t len = activeLength();

  if (customStyle == "wave") {
    clearInactivePixels();
    float t = effectStep * 0.09f;
    for (uint16_t k = 0; k < len; k++) {
      float w1 = (sinf(k * 0.055f + t) + 1.0f) * 0.5f;
      float w2 = (sinf(k * 0.030f - t * 0.8f) + 1.0f) * 0.5f;
      float crest = w1 * w2;
      crest = crest * crest;
      float mix = (w1 + (1.0f - w2)) * 0.5f;
      float depth = 0.4f + 0.6f * w1;

      float baseR = customC[0][0] + (customC[1][0] - customC[0][0]) * mix;
      float baseG = customC[0][1] + (customC[1][1] - customC[0][1]) * mix;
      float baseB = customC[0][2] + (customC[1][2] - customC[0][2]) * mix;

      uint8_t r = (uint8_t)constrain((int)(baseR * depth + customC[2][0] * crest * 0.9f), 0, 255);
      uint8_t g = (uint8_t)constrain((int)(baseG * depth + customC[2][1] * crest * 0.9f), 0, 255);
      uint8_t b = (uint8_t)constrain((int)(baseB * depth + customC[2][2] * crest * 0.9f), 0, 255);
      setActivePixel(k, strip.Color(r, g, b));
    }
    strip.show();
  }
  else if (customStyle == "gradient") {
    clearInactivePixels();
    float shift = effectStep * 0.018f;
    for (uint16_t k = 0; k < len; k++) {
      float pos = fmodf(((float)k * 3.0f / len) + shift, 3.0f);
      if (pos < 0) pos += 3.0f;
      uint8_t seg = (uint8_t)pos;
      float frac = pos - seg;
      uint8_t nextSeg = (seg + 1) % 3;

      uint8_t r = (uint8_t)(customC[seg][0] + (customC[nextSeg][0] - customC[seg][0]) * frac);
      uint8_t g = (uint8_t)(customC[seg][1] + (customC[nextSeg][1] - customC[seg][1]) * frac);
      uint8_t b = (uint8_t)(customC[seg][2] + (customC[nextSeg][2] - customC[seg][2]) * frac);
      setActivePixel(k, strip.Color(r, g, b));
    }
    strip.show();
  }
  else if (customStyle == "chase") {
    clearInactivePixels();
    uint8_t offset = effectStep % 3;
    for (uint16_t k = 0; k < len; k++) {
      if ((k + offset) % 3 == 0) {
        uint8_t cIdx = (k / 3) % 3;
        setActivePixel(k, strip.Color(customC[cIdx][0], customC[cIdx][1], customC[cIdx][2]));
      } else {
        setActivePixel(k, 0);
      }
    }
    strip.show();
  }
  else if (customStyle == "sparkle") {
    fadeBuffers(228);
    uint8_t count = max(1, min(5, (int)(len / 50 + 1)));
    for (uint8_t n = 0; n < count; n++) {
      uint16_t idx = random(0, len);
      uint8_t cIdx = random(0, 3);
      bufR[idx] = customC[cIdx][0];
      bufG[idx] = customC[cIdx][1];
      bufB[idx] = customC[cIdx][2];
    }
    flushBuffer();
  }
  else if (customStyle == "pulse") {
    clearInactivePixels();
    uint32_t total = (uint32_t)effectStep * 4UL;
    uint8_t phase = total & 0xFF;
    uint8_t cIdx = (total >> 8) % 3;
    uint16_t tri = (phase < 128) ? (phase * 2) : ((255 - phase) * 2);
    uint16_t level = (tri * tri) >> 8;
    uint8_t r = ((uint16_t)customC[cIdx][0] * level) >> 8;
    uint8_t g = ((uint16_t)customC[cIdx][1] * level) >> 8;
    uint8_t b = ((uint16_t)customC[cIdx][2] * level) >> 8;
    strip.fill(strip.Color(r, g, b), activeStartIdx(), len);
    strip.show();
  }
  else if (customStyle == "comet") {
    fadeBuffers(220);
    uint8_t stepSz = (len < 40) ? 1 : 2;
    uint8_t headLen = min((uint16_t)4, len);
    for (uint8_t j = 0; j < headLen; j++) {
      uint16_t idx = (position + j) % len;
      uint8_t cIdx = (j >= 2) ? 2 : (j == 1 ? 1 : 0);
      bufR[idx] = customC[cIdx][0];
      bufG[idx] = customC[cIdx][1];
      bufB[idx] = customC[cIdx][2];
    }
    flushBuffer();
    position = (position + stepSz) % len;
  }
}

void applyEffectSelection(const String& e) {
  if (parseCustomEffect(e, true)) {
    currentEffect = e;
  } else if (isBuiltInEffect(e)) {
    isCustomActive = false;
    currentEffect = e;
  } else {
    return;
  }

  resetEffectState();
  if (powerState) {
    if (currentEffect == "solid") {
      showSolid();
    } else {
      strip.clear();
      strip.show();
    }
  }
}

// =================================================
// 6. LED EFFECT ENGINE (25 BUILT-IN + CUSTOM)
// =================================================

void updateEffect() {
  if (!powerState) return;
  unsigned long now = millis();
  if (now - previousMillis < speedDelay) return;
  previousMillis = now;

  if (currentEffect == "solid") {
    return;
  }

  effectStep++;
  uint16_t len = activeLength();
  if (position >= (int16_t)len) position = 0;

  if (isCustomActive) {
    renderCustomEffect();
    yield();
    return;
  }

  // 1. Color Wipe
  if (currentEffect == "wipe") {
    if (position == 0) clearBuffers();
    bufR[position] = red;
    bufG[position] = green;
    bufB[position] = blue;
    flushBuffer();
    position = (position + 1) % len;
  }
  // 2. Reverse Color Wipe
  else if (currentEffect == "reverse_wipe") {
    if (position == 0) clearBuffers();
    int16_t idx = len - 1 - position;
    bufR[idx] = red;
    bufG[idx] = green;
    bufB[idx] = blue;
    flushBuffer();
    position = (position + 1) % len;
  }
  // 3. Breathing
  else if (currentEffect == "breathing") {
    clearInactivePixels();
    uint8_t phase = (effectStep * 4) & 0xFF;
    uint16_t tri = (phase < 128) ? (phase * 2) : ((255 - phase) * 2);
    uint16_t level = (tri * tri) >> 8;
    uint8_t r = ((uint16_t)red * level) >> 8;
    uint8_t g = ((uint16_t)green * level) >> 8;
    uint8_t b = ((uint16_t)blue * level) >> 8;
    strip.fill(strip.Color(r, g, b), activeStartIdx(), len);
    strip.show();
  }
  // 4. Running LED
  else if (currentEffect == "running") {
    strip.clear();
    setActivePixel(position, strip.Color(red, green, blue));
    strip.show();
    position = (position + 1) % len;
  }
  // 5. Theater Chase
  else if (currentEffect == "theater_chase") {
    clearInactivePixels();
    uint8_t offset = effectStep % 3;
    for (uint16_t k = 0; k < len; k++) {
      if ((k + offset) % 3 == 0) {
        setActivePixel(k, strip.Color(red, green, blue));
      } else {
        setActivePixel(k, 0);
      }
    }
    strip.show();
  }
  // 6. Knight Rider (Larson Scanner)
  else if (currentEffect == "knight_rider") {
    fadeBuffers(195);
    for (int8_t j = -2; j <= 2; j++) {
      int16_t idx = position + j;
      if (idx >= 0 && idx < (int16_t)len) {
        uint8_t att = (j == 0) ? 255 : (abs(j) == 1 ? 155 : 80);
        uint8_t rr = ((uint16_t)red * att) >> 8;
        uint8_t gg = ((uint16_t)green * att) >> 8;
        uint8_t bb = ((uint16_t)blue * att) >> 8;
        if (rr > bufR[idx]) bufR[idx] = rr;
        if (gg > bufG[idx]) bufG[idx] = gg;
        if (bb > bufB[idx]) bufB[idx] = bb;
      }
    }
    flushBuffer();
    uint8_t stepSz = (len < 40) ? 1 : 2;
    position += knightDir * stepSz;
    if (position >= (int16_t)len - 1) {
      position = (int16_t)len - 1;
      knightDir = -1;
    } else if (position <= 0) {
      position = 0;
      knightDir = 1;
    }
  }
  // 7. Comet
  else if (currentEffect == "comet") {
    fadeBuffers(220);
    uint8_t stepSz = (len < 40) ? 1 : 2;
    uint8_t headLen = min((uint16_t)3, len);
    for (uint8_t j = 0; j < headLen; j++) {
      uint16_t idx = (position + j) % len;
      bufR[idx] = red;
      bufG[idx] = green;
      bufB[idx] = blue;
    }
    flushBuffer();
    position = (position + stepSz) % len;
  }
  // 8. Meteor
  else if (currentEffect == "meteor") {
    for (uint16_t k = 0; k < len; k++) {
      if (random(10) > 3) {
        bufR[k] = ((uint16_t)bufR[k] * 185) >> 8;
        bufG[k] = ((uint16_t)bufG[k] * 185) >> 8;
        bufB[k] = ((uint16_t)bufB[k] * 185) >> 8;
      }
    }
    for (uint8_t j = 0; j < 5; j++) {
      int16_t idx = position - j;
      if (idx >= 0 && idx < (int16_t)len) {
        bufR[idx] = red;
        bufG[idx] = green;
        bufB[idx] = blue;
      }
    }
    flushBuffer();
    uint8_t stepSz = (len < 40) ? 1 : 2;
    position = (position + stepSz) % (len + 30);
  }
  // 9. Rainbow
  else if (currentEffect == "rainbow") {
    clearInactivePixels();
    for (uint16_t k = 0; k < len; k++) {
      uint16_t hue = rainbowHue + ((uint32_t)k * 65536UL / len);
      setActivePixel(k, strip.gamma32(strip.ColorHSV(hue)));
    }
    strip.show();
    rainbowHue += 256;
  }
  // 10. Rainbow Chase
  else if (currentEffect == "rainbow_chase") {
    clearInactivePixels();
    uint8_t offset = effectStep % 3;
    for (uint16_t k = 0; k < len; k++) {
      if ((k + offset) % 3 == 0) {
        uint16_t hue = rainbowHue + ((uint32_t)k * 65536UL / len);
        setActivePixel(k, strip.gamma32(strip.ColorHSV(hue)));
      } else {
        setActivePixel(k, 0);
      }
    }
    strip.show();
    rainbowHue += 512;
  }
  // 11. Aurora
  else if (currentEffect == "aurora") {
    clearInactivePixels();
    float t = effectStep * 0.08f;
    for (uint16_t k = 0; k < len; k++) {
      float w1 = (sinf(k * 0.045f + t) + 1.0f) * 0.5f;
      float w2 = (sinf(k * 0.025f - t * 0.7f) + 1.0f) * 0.5f;
      float w3 = (sinf(k * 0.070f + t * 1.3f) + 1.0f) * 0.5f;
      uint8_t r = (uint8_t)constrain((int)(w3 * 130.0f * w2), 0, 255);
      uint8_t g = (uint8_t)constrain((int)(w1 * 235.0f + w2 * 40.0f), 0, 255);
      uint8_t b = (uint8_t)constrain((int)(w2 * 220.0f + w3 * 90.0f), 0, 255);
      setActivePixel(k, strip.Color(r, g, b));
    }
    strip.show();
  }
  // 12. Ocean & Trending Wave Palettes
  else if (currentEffect == "ocean") {
    renderWavePalette(0, 35, 95, 0, 145, 0, 0, 0, 160, 90, 70, 0);
  }
  else if (currentEffect == "sunset") {
    renderWavePalette(70, 10, 25, 185, 65, 10, 110, 15, 115, 80, 125, 25);
  }
  else if (currentEffect == "cyberpunk") {
    renderWavePalette(30, 0, 55, 215, 0, 130, 0, 165, 200, 40, 85, 90);
  }
  else if (currentEffect == "emerald") {
    renderWavePalette(0, 35, 15, 10, 175, 65, 25, 70, 110, 95, 70, 60);
  }
  else if (currentEffect == "lava") {
    renderWavePalette(45, 2, 0, 195, 30, 0, 110, 55, 0, 90, 135, 25);
  }
  else if (currentEffect == "candy") {
    renderWavePalette(40, 25, 65, 35, 145, 190, 185, 55, 130, 45, 65, 65);
  }
  else if (currentEffect == "royal_gold") {
    renderWavePalette(50, 22, 0, 185, 105, 0, 130, 75, 12, 90, 80, 95);
  }
  else if (currentEffect == "cherry") {
    renderWavePalette(55, 5, 25, 195, 35, 90, 140, 60, 115, 85, 115, 95);
  }
  else if (currentEffect == "arctic") {
    renderWavePalette(5, 25, 85, 25, 120, 170, 55, 155, 145, 135, 90, 65);
  }
  // 13. Plasma
  else if (currentEffect == "plasma") {
    clearInactivePixels();
    float t = effectStep * 0.07f;
    for (uint16_t k = 0; k < len; k++) {
      float v = sinf(k * 0.04f + t) + sinf(k * 0.025f - t * 1.2f) + sinf((k * 0.03f + t) * 0.7f);
      uint16_t hue = (uint16_t)(((v + 3.0f) / 6.0f) * 65535.0f) + (effectStep * 180);
      setActivePixel(k, strip.gamma32(strip.ColorHSV(hue)));
    }
    strip.show();
  }
  // 14. Fire
  else if (currentEffect == "fire") {
    clearInactivePixels();
    for (uint16_t k = 0; k < len; k++) {
      uint8_t cool = random(0, 18);
      fireHeat[k] = (fireHeat[k] > cool) ? (fireHeat[k] - cool) : 0;
    }
    if (len >= 3) {
      for (int16_t k = len - 1; k >= 2; k--) {
        fireHeat[k] = (fireHeat[k - 1] + fireHeat[k - 2] + fireHeat[k - 2]) / 3;
      }
    }
    uint16_t sparkZone = min((uint16_t)14, len);
    for (uint8_t j = 0; j < 4; j++) {
      if (random(100) < 65) {
        uint8_t y = random(0, sparkZone);
        uint16_t hVal = fireHeat[y] + random(150, 255);
        fireHeat[y] = (hVal > 255) ? 255 : (uint8_t)hVal;
      }
    }
    for (uint16_t k = 0; k < len; k++) {
      uint8_t t192 = ((uint16_t)fireHeat[k] * 191) / 255;
      uint8_t ramp = (t192 & 0x3F) << 2;
      if (t192 > 128) {
        setActivePixel(k, strip.Color(255, 255, ramp));
      } else if (t192 > 64) {
        setActivePixel(k, strip.Color(255, ramp, 0));
      } else {
        setActivePixel(k, strip.Color(ramp, 0, 0));
      }
    }
    strip.show();
  }
  // 15. Twinkle
  else if (currentEffect == "twinkle") {
    fadeBuffers(228);
    uint8_t count = max(1, min(4, (int)(len / 50 + 1)));
    for (uint8_t j = 0; j < count; j++) {
      uint16_t idx = random(0, len);
      bufR[idx] = red;
      bufG[idx] = green;
      bufB[idx] = blue;
    }
    flushBuffer();
  }
  // 16. Fireworks
  else if (currentEffect == "fireworks") {
    fadeBuffers(215);
    if (fwCooldown == 0) {
      int16_t center = (len > 40) ? random(20, len - 20) : random(0, len);
      uint8_t cr, cg, cb;
      unpackColor32(strip.gamma32(strip.ColorHSV((uint16_t)random(0, 65536))), cr, cg, cb);
      for (int8_t j = -12; j <= 12; j++) {
        int16_t idx = center + j;
        if (idx >= 0 && idx < (int16_t)len && random(10) > 3) {
          uint8_t falloff = 255 - (abs(j) * 18);
          uint16_t nr = bufR[idx] + (((uint16_t)cr * falloff) >> 8);
          uint16_t ng = bufG[idx] + (((uint16_t)cg * falloff) >> 8);
          uint16_t nb = bufB[idx] + (((uint16_t)cb * falloff) >> 8);
          bufR[idx] = nr > 255 ? 255 : (uint8_t)nr;
          bufG[idx] = ng > 255 ? 255 : (uint8_t)ng;
          bufB[idx] = nb > 255 ? 255 : (uint8_t)nb;
        }
      }
      fwCooldown = random(5, 13);
    } else {
      fwCooldown--;
    }
    flushBuffer();
  }
  yield();
}

// =================================================
// 7. MQTT STATUS (PUBLISHED WITH RETAIN = TRUE)
// =================================================

void publishStatus() {
  if (!mqttClient.connected()) return;

  char status[320];
  snprintf(
    status,
    sizeof(status),
    "{\"power\":%s,\"red\":%u,\"green\":%u,"
    "\"blue\":%u,\"color\":\"%02X%02X%02X\","
    "\"brightness\":%u,\"effect\":\"%s\","
    "\"speed\":%u,\"ledCount\":%u,"
    "\"startLed\":%u,\"endLed\":%u,"
    "\"ip\":\"%s\"}",
    powerState ? "true" : "false",
    red, green, blue,
    red, green, blue,
    brightnessPercent,
    currentEffect.c_str(),
    speedDelay,
    ledCount,
    startLed,
    endLed,
    WiFi.localIP().toString().c_str()
  );

  mqttClient.publish(topicStatus, status, true);
}

// =================================================
// 8. MQTT CALLBACK
// =================================================

void mqttCallback(char* topic, byte* payload, unsigned int length) {
  String message = "";
  for (unsigned int i = 0; i < length; i++) {
    message += (char)payload[i];
  }
  message.trim();

  String receivedTopic = String(topic);

  // POWER
  if (receivedTopic == topicPower) {
    if (message == "ON" || message == "1") {
      powerState = true;
    } else if (message == "OFF" || message == "0") {
      powerState = false;
    }

    if (powerState) {
      if (currentEffect == "solid") {
        showSolid();
      } else {
        resetEffectState();
        strip.clear();
        strip.show();
      }
    } else {
      clearStrip();
    }
  }
  // COLOR
  else if (receivedTopic == topicColor) {
    uint8_t r, g, b;
    if (parseHex6(message, r, g, b)) {
      red = r;
      green = g;
      blue = b;
      isCustomActive = false;
      currentEffect = "solid";
      resetEffectState();
      if (powerState) showSolid();
    }
  }
  // BRIGHTNESS
  else if (receivedTopic == topicBrightness) {
    if (message.length() > 0) {
      int value = message.toInt();
      brightnessPercent = constrain(value, 0, 100);
      applyBrightness();
      if (powerState && currentEffect == "solid") {
        showSolid();
      }
    }
  }
  // EFFECT (BUILT-IN OR custom:<style>:<HEX1>:<HEX2>:<HEX3>)
  else if (receivedTopic == topicEffect) {
    applyEffectSelection(message);
  }
  // SPEED
  else if (receivedTopic == topicSpeed) {
    int value = message.toInt();
    speedDelay = constrain(value, 5, 200);
  }
  // SCENE (<ledCount>:<startLed>:<endLed>)
  else if (receivedTopic == topicScene) {
    parseScenePayload(message);
  }
  // CLEAR
  else if (receivedTopic == topicClear) {
    powerState = false;
    clearStrip();
  }

  publishStatus();
}

// =================================================
// 9. MQTT RECONNECTION
// =================================================

unsigned long lastMqttAttempt = 0;

void reconnectMQTT() {
  if (mqttClient.connected()) return;
  if (WiFi.status() != WL_CONNECTED) return;
  if (millis() - lastMqttAttempt < 5000) return;

  lastMqttAttempt = millis();
  Serial.println("Connecting to MQTT...");

  String clientId = "ESP8266_LED_";
  clientId += String(ESP.getChipId(), HEX);

  bool connected;
  if (strlen(mqttUser) > 0) {
    connected = mqttClient.connect(clientId.c_str(), mqttUser, mqttPassword);
  } else {
    connected = mqttClient.connect(clientId.c_str());
  }

  if (connected) {
    Serial.println("MQTT Connected!");
    mqttClient.subscribe(topicPower);
    mqttClient.subscribe(topicColor);
    mqttClient.subscribe(topicBrightness);
    mqttClient.subscribe(topicEffect);
    mqttClient.subscribe(topicSpeed);
    mqttClient.subscribe(topicScene);
    mqttClient.subscribe(topicClear);
    publishStatus();
  } else {
    Serial.print("MQTT Connection Failed: ");
    Serial.println(mqttClient.state());
  }
}

// =================================================
// 10. HTTP ROUTES (WITH CORS)
// =================================================

void sendCorsHeaders() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void sendState() {
  String json = "{";
  json += "\"power\":";
  json += powerState ? "true" : "false";
  json += ",\"color\":\"";

  char hexColor[7];
  snprintf(hexColor, sizeof(hexColor), "%02X%02X%02X", red, green, blue);
  json += hexColor;

  json += "\",\"brightness\":";
  json += String(brightnessPercent);
  json += ",\"speed\":";
  json += String(speedDelay);
  json += ",\"effect\":\"";
  json += currentEffect;
  json += "\",\"ledCount\":";
  json += String(ledCount);
  json += ",\"startLed\":";
  json += String(startLed);
  json += ",\"endLed\":";
  json += String(endLed);
  json += ",\"mqtt\":";
  json += mqttClient.connected() ? "true" : "false";
  json += "}";

  sendCorsHeaders();
  server.send(200, "application/json", json);
}

void setupRoutes() {
  server.on("/", []() {
    String html = "<html><body style='font-family:sans-serif;background:#101521;color:#eef2f8;padding:24px;'>";
    html += "<h2>ESP8266 LED Controller</h2>";
    html += "<p>IP: <b>" + WiFi.localIP().toString() + "</b></p>";
    html += "<p>Hostname: <b>" + String(otaHostname) + ".local</b></p>";
    html += "<p><a href='/update' style='color:#00d9ff;font-size:18px;'>Open Web OTA Firmware Update (/update)</a></p>";
    html += "</body></html>";
    server.send(200, "text/html", html);
  });

  server.on("/state", []() { sendState(); });

  server.on("/color", []() {
    if (server.hasArg("value")) {
      uint8_t r, g, b;
      if (parseHex6(server.arg("value"), r, g, b)) {
        red = r;
        green = g;
        blue = b;
        isCustomActive = false;
        currentEffect = "solid";
        resetEffectState();
        if (powerState) showSolid();
        publishStatus();
      }
    }
    sendCorsHeaders();
    server.send(200, "text/plain", "Color Updated");
  });

  server.on("/brightness", []() {
    if (server.hasArg("value")) {
      brightnessPercent = constrain(server.arg("value").toInt(), 0, 100);
      applyBrightness();
      if (powerState && currentEffect == "solid") {
        showSolid();
      }
      publishStatus();
    }
    sendCorsHeaders();
    server.send(200, "text/plain", "Brightness Updated");
  });

  server.on("/effect", []() {
    if (server.hasArg("value")) {
      applyEffectSelection(server.arg("value"));
      publishStatus();
    }
    sendCorsHeaders();
    server.send(200, "text/plain", "Effect Changed");
  });

  server.on("/speed", []() {
    if (server.hasArg("value")) {
      speedDelay = constrain(server.arg("value").toInt(), 5, 200);
      publishStatus();
    }
    sendCorsHeaders();
    server.send(200, "text/plain", "Speed Updated");
  });

  server.on("/scene", []() {
    int c = server.hasArg("count") ? server.arg("count").toInt() : ledCount;
    int s = server.hasArg("start") ? server.arg("start").toInt() : startLed;
    int e = server.hasArg("end") ? server.arg("end").toInt() : endLed;
    applySceneParams(c, s, e);
    publishStatus();
    sendCorsHeaders();
    server.send(200, "text/plain", "Scene Updated");
  });

  server.on("/power", []() {
    if (server.hasArg("state")) {
      powerState = (server.arg("state") == "1");
      if (powerState) {
        if (currentEffect == "solid") showSolid();
        else { resetEffectState(); strip.clear(); strip.show(); }
      } else {
        clearStrip();
      }
      publishStatus();
    }
    sendCorsHeaders();
    server.send(200, "text/plain", powerState ? "LEDs ON" : "LEDs OFF");
  });

  server.on("/clear", []() {
    powerState = false;
    clearStrip();
    publishStatus();
    sendCorsHeaders();
    server.send(200, "text/plain", "All LEDs Cleared");
  });

  // Web OTA uploader at http://<ESP8266_IP>/update
  if (strlen(otaPassword) > 0) {
    httpUpdater.setup(&server, "/update", "admin", otaPassword);
  } else {
    httpUpdater.setup(&server, "/update");
  }

  server.begin();
  Serial.println("HTTP Server + Web OTA (/update) Started");
}

// =================================================
// 11. ARDUINO OTA SETUP
// =================================================

void setupOTA() {
  ArduinoOTA.setHostname(otaHostname);
  if (strlen(otaPassword) > 0) {
    ArduinoOTA.setPassword(otaPassword);
  }

  ArduinoOTA.onStart([]() {
    // Turn LEDs off before flash write to avoid power/interrupt glitches
    clearStrip();
    String type = (ArduinoOTA.getCommand() == U_FLASH) ? "sketch" : "filesystem";
    Serial.println("OTA Start updating " + type);
  });

  ArduinoOTA.onEnd([]() {
    Serial.println("\nOTA Complete! Rebooting...");
  });

  ArduinoOTA.onProgress([](unsigned int progress, unsigned int total) {
    unsigned int pct = (total > 0) ? ((progress * 100U) / total) : 0;
    Serial.printf("OTA Progress: %u%%\r", pct);
  });

  ArduinoOTA.onError([](ota_error_t error) {
    Serial.printf("OTA Error[%u]\n", error);
  });

  ArduinoOTA.begin();
  Serial.print("ArduinoOTA Ready! Port: ");
  Serial.println(otaHostname);
}

// =================================================
// 12. SETUP & MAIN LOOP
// =================================================

void setup() {
  Serial.begin(115200);
  randomSeed(ESP.getCycleCount() ^ micros());

  strip.begin();
  applyBrightness();
  clearStrip();

  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid, wifiPassword);
  Serial.print("Connecting to WiFi");

  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }

  Serial.println();
  Serial.println("WiFi Connected!");
  Serial.print("ESP8266 IP Address: ");
  Serial.println(WiFi.localIP());

  mqttClient.setServer(mqttServer, mqttPort);
  mqttClient.setCallback(mqttCallback);
  mqttClient.setBufferSize(384);

  setupRoutes();
  setupOTA();
  reconnectMQTT();
  showSolid();
}

void loop() {
  ArduinoOTA.handle();
  server.handleClient();
  if (!mqttClient.connected()) {
    reconnectMQTT();
  }
  mqttClient.loop();
  updateEffect();
}
