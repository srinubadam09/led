# LED Studio — ESP8266 300-LED NeoPixel & MQTT Controller

A responsive React + Vite controller for a 300-LED WS2812B strip driven by an ESP8266 over MQTT (`35.154.62.193:1883`), complete with a Node.js MQTT TCP-to-browser server and updated ESP8266 firmware supporting 25 transitions.

## Features
- **Round HSV Color Wheel** + 10 quick presets (including **Gold** and **Warm White**) with smooth throttled MQTT publishing
- **Parameterized LED Scene & Count:** Configure total strip length (`1–600` LEDs) and active LED range (`Start LED`–`End LED`) live without re-flashing (`home/led/command/scene`).
- **25 Built-in Transitions + Custom Transition Builder (`+ Custom`):** Users can pick any motion style (`wave`, `gradient`, `chase`, `sparkle`, `pulse`, `comet`) and any 3 colors directly in the web app, save them locally, and run them on the ESP8266 without re-flashing (`custom:<style>:<HEX1>:<HEX2>:<HEX3>`).
- **Master Power (`ON`/`OFF`)**, **Brightness (`0–100%`)**, and **Transition Speed (`5–200 ms`)**
- **Realistic 300-LED Strip Visualizer** & mobile-responsive layout
- **Production Node Server & MQTT Bridge** (`server/mqttBridge.js`) serving `dist/` and bridging browser requests to `mqtt://35.154.62.193:1883`

## Local Development

```bash
npm install
npm run bridge   # Terminal 1: connects to mqtt://35.154.62.193:1883
npm run dev      # Terminal 2: opens http://localhost:5173/
```

## Deploy on Render (Web Service)
1. Create a **New Web Service** in Render connected to this GitHub repository (or use `render.yaml`).
2. Use:
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npm start`
3. Ensure port `1883` on `35.154.62.193` is reachable from the internet.

## Firmware & Wireless OTA Updates
Flash `firmware/esp8266_led_controller.ino` via USB **once** (pin `D2`, configurable `1–600` WS2812B LEDs). After that, update wirelessly using either:
- **Arduino IDE Network Port:** Select `esp8266-led-strip` under **Tools → Port** (`ArduinoOTA`).
- **Browser Web OTA:** Open `http://<ESP8266_IP>/update` and upload the exported `.bin` file.
