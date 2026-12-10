export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export function hsvToRgb(h, s, v) {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 100) / 100;
  const val = clamp(v, 0, 100) / 100;

  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hue < 60) {
    r1 = c; g1 = x; b1 = 0;
  } else if (hue < 120) {
    r1 = x; g1 = c; b1 = 0;
  } else if (hue < 180) {
    r1 = 0; g1 = c; b1 = x;
  } else if (hue < 240) {
    r1 = 0; g1 = x; b1 = c;
  } else if (hue < 300) {
    r1 = x; g1 = 0; b1 = c;
  } else {
    r1 = c; g1 = 0; b1 = x;
  }

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

export function rgbToHsv(r, g, b) {
  const rN = clamp(r, 0, 255) / 255;
  const gN = clamp(g, 0, 255) / 255;
  const bN = clamp(b, 0, 255) / 255;

  const max = Math.max(rN, gN, bN);
  const min = Math.min(rN, gN, bN);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rN) {
      h = 60 * (((gN - bN) / d) % 6);
    } else if (max === gN) {
      h = 60 * ((bN - rN) / d + 2);
    } else {
      h = 60 * ((rN - gN) / d + 4);
    }
  }
  if (h < 0) h += 360;

  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;

  return { h, s, v };
}

export function rgbToHex(r, g, b) {
  const toHex = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0').toUpperCase();
  return `${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hexToRgb(hex) {
  const clean = (hex || '').replace(/^#/, '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

/**
 * Mirrors Adafruit_NeoPixel::ColorHSV + gamma32 behavior
 * where hue16 is 0..65535.
 */
export function neoPixelHue16ToRgb(hue16) {
  const h = (((hue16 % 65536) + 65536) % 65536) * (360 / 65536);
  const { r, g, b } = hsvToRgb(h, 100, 100);
  // Subtle gamma feel matching WS2812B perception
  const gamma = (c) => Math.round(Math.pow(c / 255, 1.35) * 255);
  return { r: gamma(r), g: gamma(g), b: gamma(b) };
}

/**
 * Estimates realistic WS2812B current draw (Amps) for 300 LEDs.
 * ~0.8 mA quiescent per IC + up to ~19 mA per R/G/B sub-diode at 255.
 */
export function estimateCurrentAmps({ power, r, g, b, brightness, effect, ledCount = 300 }) {
  const quiescent = ledCount * 0.0008;
  if (!power) return quiescent;
  const brScale = clamp(brightness, 0, 100) / 100;

  if (effect === 'running') {
    const active = ((r + g + b) / (255 * 3)) * 0.055 * brScale;
    return quiescent + active;
  }
  if (effect === 'wipe') {
    const avgFill = 0.5 * ledCount;
    const perLed = ((r + g + b) / (255 * 3)) * 0.055 * brScale;
    return quiescent + avgFill * perLed;
  }
  if (effect === 'rainbow') {
    // Full saturation rainbow averages ~2 channels active at ~50% duty
    return quiescent + ledCount * 0.028 * brScale;
  }
  const perLed = ((r + g + b) / (255 * 3)) * 0.055 * brScale;
  return quiescent + ledCount * perLed;
}
