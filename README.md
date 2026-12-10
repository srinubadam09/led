# LED Studio — ESP8266 300-LED NeoPixel & MQTT Controller

A responsive React + Vite controller for a 300-LED WS2812B strip driven by an ESP8266 over MQTT (`35.154.62.193:1883`), complete with a local Node.js MQTT TCP-to-browser bridge and updated ESP8266 firmware supporting 17 transitions.

## Features
- **Round HSV Color Wheel** + 10 quick presets (including **Gold** and **Warm White**) with smooth throttled MQTT publishing
- **17 LED Transitions** (`solid`, `wipe`, `reverse_wipe`, `breathing`, `running`, `theater_chase`, `knight_rider`, `comet`, `meteor`, `rainbow`, `rainbow_chase`, `aurora`, `ocean`, `plasma`, `fire`, `twinkle`, `fireworks`)
- **Master Power (`ON`/`OFF`)**, **Brightness (`0–100%`)**, and **Transition Speed (`5–200 ms`)**
- **Realistic 300-LED Strip Visualizer** & mobile-responsive layout
- **Local MQTT TCP Bridge** (`server/mqttBridge.js`) connecting browsers to `mqtt://35.154.62.193:1883`

## Quick Start

```bash
npm install
npm run bridge   # Terminal 1: connects to mqtt://35.154.62.193:1883
npm run dev      # Terminal 2: opens http://localhost:5173/
```

## Firmware
Flash `firmware/esp8266_led_controller.ino` to your ESP8266 (pin `D2`, 300 WS2812B LEDs).
