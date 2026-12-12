#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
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
const char* topicClear = "home/led/command/clear";
const char* topicStatus = "home/led/status";

// =================================================
// 3. LED CONFIGURATION
// =================================================

#define LED_PIN D2
#define LED_COUNT 300

Adafruit_NeoPixel strip(
  LED_COUNT,
  LED_PIN,
  NEO_GRB + NEO_KHZ800
);

ESP8266WebServer server(80);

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

// Unscaled RGB buffer for smooth fades/trails without brightness quantization
uint8_t bufR[LED_COUNT];
uint8_t bufG[LED_COUNT];
uint8_t bufB[LED_COUNT];
uint8_t fireHeat[LED_COUNT];

// =================================================
// 5. LED HELPER FUNCTIONS
// =================================================

void applyBrightness() {
  uint8_t actualBrightness = map(brightnessPercent, 0, 100, 0, 255);
  strip.setBrightness(actualBrightness);
}

void clearBuffers() {
  memset(bufR, 0, LED_COUNT);
  memset(bufG, 0, LED_COUNT);
  memset(bufB, 0, LED_COUNT);
  memset(fireHeat, 0, LED_COUNT);
}

void flushBuffer() {
  for (uint16_t i = 0; i < LED_COUNT; i++) {
    strip.setPixelColor(i, strip.Color(bufR[i], bufG[i], bufB[i]));
  }
  strip.show();
}

void fadeBuffers(uint8_t scale256) {
  for (uint16_t i = 0; i < LED_COUNT; i++) {
    bufR[i] = ((uint16_t)bufR[i] * scale256) >> 8;
    bufG[i] = ((uint16_t)bufG[i] * scale256) >> 8;
    bufB[i] = ((uint16_t)bufB[i] * scale256) >> 8;
  }
}

void showSolid() {
  applyBrightness();
  uint32_t color = strip.Color(red, green, blue);
  strip.fill(color, 0, LED_COUNT);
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
  float t = effectStep * 0.09f;
  for (uint16_t i = 0; i < LED_COUNT; i++) {
    float w1 = (sinf(i * 0.055f + t) + 1.0f) * 0.5f;
    float w2 = (sinf(i * 0.030f - t * 0.8f) + 1.0f) * 0.5f;
    float crest = w1 * w2;
    crest = crest * crest;

    int r = (int)(rBase + w1 * rW1 + w2 * rW2 + crest * rCrest);
    int g = (int)(gBase + w1 * gW1 + w2 * gW2 + crest * gCrest);
    int b = (int)(bBase + w1 * bW1 + w2 * bW2 + crest * bCrest);

    strip.setPixelColor(
      i,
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
  if (customStyle == "wave") {
    float t = effectStep * 0.09f;
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      float w1 = (sinf(i * 0.055f + t) + 1.0f) * 0.5f;
      float w2 = (sinf(i * 0.030f - t * 0.8f) + 1.0f) * 0.5f;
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
      strip.setPixelColor(i, strip.Color(r, g, b));
    }
    strip.show();
  }
  else if (customStyle == "gradient") {
    float shift = effectStep * 0.018f;
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      float pos = fmodf(((float)i * 3.0f / LED_COUNT) + shift, 3.0f);
      if (pos < 0) pos += 3.0f;
      uint8_t seg = (uint8_t)pos;
      float frac = pos - seg;
      uint8_t nextSeg = (seg + 1) % 3;

      uint8_t r = (uint8_t)(customC[seg][0] + (customC[nextSeg][0] - customC[seg][0]) * frac);
      uint8_t g = (uint8_t)(customC[seg][1] + (customC[nextSeg][1] - customC[seg][1]) * frac);
      uint8_t b = (uint8_t)(customC[seg][2] + (customC[nextSeg][2] - customC[seg][2]) * frac);
      strip.setPixelColor(i, strip.Color(r, g, b));
    }
    strip.show();
  }
  else if (customStyle == "chase") {
    uint8_t offset = effectStep % 3;
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      if ((i + offset) % 3 == 0) {
        uint8_t cIdx = (i / 3) % 3;
        strip.setPixelColor(i, strip.Color(customC[cIdx][0], customC[cIdx][1], customC[cIdx][2]));
      } else {
        strip.setPixelColor(i, 0);
      }
    }
    strip.show();
  }
  else if (customStyle == "sparkle") {
    fadeBuffers(228);
    for (uint8_t k = 0; k < 5; k++) {
      uint16_t idx = random(0, LED_COUNT);
      uint8_t cIdx = random(0, 3);
      bufR[idx] = customC[cIdx][0];
      bufG[idx] = customC[cIdx][1];
      bufB[idx] = customC[cIdx][2];
    }
    flushBuffer();
  }
  else if (customStyle == "pulse") {
    uint32_t total = (uint32_t)effectStep * 4UL;
    uint8_t phase = total & 0xFF;
    uint8_t cIdx = (total >> 8) % 3;
    uint16_t tri = (phase < 128) ? (phase * 2) : ((255 - phase) * 2);
    uint16_t level = (tri * tri) >> 8;
    uint8_t r = ((uint16_t)customC[cIdx][0] * level) >> 8;
    uint8_t g = ((uint16_t)customC[cIdx][1] * level) >> 8;
    uint8_t b = ((uint16_t)customC[cIdx][2] * level) >> 8;
    strip.fill(strip.Color(r, g, b), 0, LED_COUNT);
    strip.show();
  }
  else if (customStyle == "comet") {
    fadeBuffers(220);
    for (uint8_t k = 0; k < 4; k++) {
      uint16_t idx = (position + k) % LED_COUNT;
      uint8_t cIdx = (k >= 2) ? 2 : (k == 1 ? 1 : 0);
      bufR[idx] = customC[cIdx][0];
      bufG[idx] = customC[cIdx][1];
      bufB[idx] = customC[cIdx][2];
    }
    flushBuffer();
    position = (position + 2) % LED_COUNT;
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
    position = (position + 1) % LED_COUNT;
  }
  // 2. Reverse Color Wipe
  else if (currentEffect == "reverse_wipe") {
    if (position == 0) clearBuffers();
    int16_t idx = LED_COUNT - 1 - position;
    bufR[idx] = red;
    bufG[idx] = green;
    bufB[idx] = blue;
    flushBuffer();
    position = (position + 1) % LED_COUNT;
  }
  // 3. Breathing
  else if (currentEffect == "breathing") {
    uint8_t phase = (effectStep * 4) & 0xFF;
    uint16_t tri = (phase < 128) ? (phase * 2) : ((255 - phase) * 2);
    uint16_t level = (tri * tri) >> 8;
    uint8_t r = ((uint16_t)red * level) >> 8;
    uint8_t g = ((uint16_t)green * level) >> 8;
    uint8_t b = ((uint16_t)blue * level) >> 8;
    strip.fill(strip.Color(r, g, b), 0, LED_COUNT);
    strip.show();
  }
  // 4. Running LED
  else if (currentEffect == "running") {
    strip.clear();
    strip.setPixelColor(position, strip.Color(red, green, blue));
    strip.show();
    position = (position + 1) % LED_COUNT;
  }
  // 5. Theater Chase
  else if (currentEffect == "theater_chase") {
    uint8_t offset = effectStep % 3;
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      if ((i + offset) % 3 == 0) {
        strip.setPixelColor(i, strip.Color(red, green, blue));
      } else {
        strip.setPixelColor(i, 0);
      }
    }
    strip.show();
  }
  // 6. Knight Rider (Larson Scanner)
  else if (currentEffect == "knight_rider") {
    fadeBuffers(195);
    for (int8_t k = -2; k <= 2; k++) {
      int16_t idx = position + k;
      if (idx >= 0 && idx < LED_COUNT) {
        uint8_t att = (k == 0) ? 255 : (abs(k) == 1 ? 155 : 80);
        uint8_t rr = ((uint16_t)red * att) >> 8;
        uint8_t gg = ((uint16_t)green * att) >> 8;
        uint8_t bb = ((uint16_t)blue * att) >> 8;
        if (rr > bufR[idx]) bufR[idx] = rr;
        if (gg > bufG[idx]) bufG[idx] = gg;
        if (bb > bufB[idx]) bufB[idx] = bb;
      }
    }
    flushBuffer();
    position += knightDir * 2;
    if (position >= LED_COUNT - 1) {
      position = LED_COUNT - 1;
      knightDir = -1;
    } else if (position <= 0) {
      position = 0;
      knightDir = 1;
    }
  }
  // 7. Comet
  else if (currentEffect == "comet") {
    fadeBuffers(220);
    for (uint8_t k = 0; k < 3; k++) {
      uint16_t idx = (position + k) % LED_COUNT;
      bufR[idx] = red;
      bufG[idx] = green;
      bufB[idx] = blue;
    }
    flushBuffer();
    position = (position + 2) % LED_COUNT;
  }
  // 8. Meteor
  else if (currentEffect == "meteor") {
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      if (random(10) > 3) {
        bufR[i] = ((uint16_t)bufR[i] * 185) >> 8;
        bufG[i] = ((uint16_t)bufG[i] * 185) >> 8;
        bufB[i] = ((uint16_t)bufB[i] * 185) >> 8;
      }
    }
    for (uint8_t k = 0; k < 5; k++) {
      int16_t idx = position - k;
      if (idx >= 0 && idx < LED_COUNT) {
        bufR[idx] = red;
        bufG[idx] = green;
        bufB[idx] = blue;
      }
    }
    flushBuffer();
    position = (position + 2) % (LED_COUNT + 40);
  }
  // 9. Rainbow
  else if (currentEffect == "rainbow") {
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      uint16_t hue = rainbowHue + ((uint32_t)i * 65536UL / LED_COUNT);
      strip.setPixelColor(i, strip.gamma32(strip.ColorHSV(hue)));
    }
    strip.show();
    rainbowHue += 256;
  }
  // 10. Rainbow Chase
  else if (currentEffect == "rainbow_chase") {
    uint8_t offset = effectStep % 3;
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      if ((i + offset) % 3 == 0) {
        uint16_t hue = rainbowHue + ((uint32_t)i * 65536UL / LED_COUNT);
        strip.setPixelColor(i, strip.gamma32(strip.ColorHSV(hue)));
      } else {
        strip.setPixelColor(i, 0);
      }
    }
    strip.show();
    rainbowHue += 512;
  }
  // 11. Aurora
  else if (currentEffect == "aurora") {
    float t = effectStep * 0.08f;
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      float w1 = (sinf(i * 0.045f + t) + 1.0f) * 0.5f;
      float w2 = (sinf(i * 0.025f - t * 0.7f) + 1.0f) * 0.5f;
      float w3 = (sinf(i * 0.070f + t * 1.3f) + 1.0f) * 0.5f;
      uint8_t r = (uint8_t)constrain((int)(w3 * 130.0f * w2), 0, 255);
      uint8_t g = (uint8_t)constrain((int)(w1 * 235.0f + w2 * 40.0f), 0, 255);
      uint8_t b = (uint8_t)constrain((int)(w2 * 220.0f + w3 * 90.0f), 0, 255);
      strip.setPixelColor(i, strip.Color(r, g, b));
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
    float t = effectStep * 0.07f;
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      float v = sinf(i * 0.04f + t) + sinf(i * 0.025f - t * 1.2f) + sinf((i * 0.03f + t) * 0.7f);
      uint16_t hue = (uint16_t)(((v + 3.0f) / 6.0f) * 65535.0f) + (effectStep * 180);
      strip.setPixelColor(i, strip.gamma32(strip.ColorHSV(hue)));
    }
    strip.show();
  }
  // 14. Fire
  else if (currentEffect == "fire") {
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      uint8_t cool = random(0, 18);
      fireHeat[i] = (fireHeat[i] > cool) ? (fireHeat[i] - cool) : 0;
    }
    for (int16_t k = LED_COUNT - 1; k >= 2; k--) {
      fireHeat[k] = (fireHeat[k - 1] + fireHeat[k - 2] + fireHeat[k - 2]) / 3;
    }
    for (uint8_t j = 0; j < 4; j++) {
      if (random(100) < 65) {
        uint8_t y = random(0, 14);
        uint16_t hVal = fireHeat[y] + random(150, 255);
        fireHeat[y] = (hVal > 255) ? 255 : (uint8_t)hVal;
      }
    }
    for (uint16_t i = 0; i < LED_COUNT; i++) {
      uint8_t t192 = ((uint16_t)fireHeat[i] * 191) / 255;
      uint8_t ramp = (t192 & 0x3F) << 2;
      if (t192 > 128) {
        strip.setPixelColor(i, strip.Color(255, 255, ramp));
      } else if (t192 > 64) {
        strip.setPixelColor(i, strip.Color(255, ramp, 0));
      } else {
        strip.setPixelColor(i, strip.Color(ramp, 0, 0));
      }
    }
    strip.show();
  }
  // 15. Twinkle
  else if (currentEffect == "twinkle") {
    fadeBuffers(228);
    for (uint8_t k = 0; k < 4; k++) {
      uint16_t idx = random(0, LED_COUNT);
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
      int16_t center = random(20, LED_COUNT - 20);
      uint8_t cr, cg, cb;
      unpackColor32(strip.gamma32(strip.ColorHSV((uint16_t)random(0, 65536))), cr, cg, cb);
      for (int8_t k = -12; k <= 12; k++) {
        if (random(10) > 3) {
          int16_t idx = center + k;
          uint8_t falloff = 255 - (abs(k) * 18);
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

  char status[240];
  snprintf(
    status,
    sizeof(status),
    "{\"power\":%s,\"red\":%u,\"green\":%u,"
    "\"blue\":%u,\"color\":\"%02X%02X%02X\","
    "\"brightness\":%u,\"effect\":\"%s\","
    "\"speed\":%u}",
    powerState ? "true" : "false",
    red, green, blue,
    red, green, blue,
    brightnessPercent,
    currentEffect.c_str(),
    speedDelay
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
  json += "\",\"mqtt\":";
  json += mqttClient.connected() ? "true" : "false";
  json += "}";

  sendCorsHeaders();
  server.send(200, "application/json", json);
}

void setupRoutes() {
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

  server.begin();
  Serial.println("HTTP Server Started");
}

// =================================================
// 11. SETUP & MAIN LOOP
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
  mqttClient.setBufferSize(300);

  setupRoutes();
  reconnectMQTT();
  showSolid();
}

void loop() {
  server.handleClient();
  if (!mqttClient.connected()) {
    reconnectMQTT();
  }
  mqttClient.loop();
  updateEffect();
}
