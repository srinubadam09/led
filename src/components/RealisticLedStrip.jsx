import React, { useEffect, useRef, useState } from 'react';
import { Home, Layers } from 'lucide-react';
import { MAX_LED_COUNT } from '../constants/mqttConfig';
import { hexToRgb, neoPixelHue16ToRgb } from '../utils/colorMath';

function parseCustomEffect(effect) {
  if (typeof effect !== 'string' || !effect.startsWith('custom:')) return null;
  const parts = effect.split(':');
  if (parts.length !== 5) return null;
  const [, style, h1, h2, h3] = parts;
  const c1 = hexToRgb(h1);
  const c2 = hexToRgb(h2);
  const c3 = hexToRgb(h3);
  if (!c1 || !c2 || !c3) return null;
  return { style, c1, c2, c3 };
}

function lerpRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

function heatColor(t) {
  const t192 = Math.round((t / 255) * 191);
  const heatramp = (t192 & 63) << 2;
  if (t192 > 128) return { r: 255, g: 255, b: heatramp };
  if (t192 > 64) return { r: 255, g: heatramp, b: 0 };
  return { r: heatramp, g: 0, b: 0 };
}

const WAVE_PALETTES = {
  ocean: {
    base: [0, 35, 95],
    w1: [0, 145, 0],
    w2: [0, 0, 160],
    crest: [90, 70, 0],
    glow: ['rgba(0,190,255,', 'rgba(0,55,160,'],
  },
  sunset: {
    base: [70, 10, 25],
    w1: [185, 65, 10],
    w2: [110, 15, 115],
    crest: [80, 125, 25],
    glow: ['rgba(255,95,40,', 'rgba(216,36,120,'],
  },
  cyberpunk: {
    base: [30, 0, 55],
    w1: [215, 0, 130],
    w2: [0, 165, 200],
    crest: [40, 85, 90],
    glow: ['rgba(255,0,170,', 'rgba(0,240,255,'],
  },
  emerald: {
    base: [0, 35, 15],
    w1: [10, 175, 65],
    w2: [25, 70, 110],
    crest: [95, 70, 60],
    glow: ['rgba(20,220,115,', 'rgba(10,120,90,'],
  },
  lava: {
    base: [45, 2, 0],
    w1: [195, 30, 0],
    w2: [110, 55, 0],
    crest: [90, 135, 25],
    glow: ['rgba(255,75,0,', 'rgba(255,180,30,'],
  },
  candy: {
    base: [40, 25, 65],
    w1: [35, 145, 190],
    w2: [185, 55, 130],
    crest: [45, 65, 65],
    glow: ['rgba(70,190,255,', 'rgba(255,100,180,'],
  },
  royal_gold: {
    base: [50, 22, 0],
    w1: [185, 105, 0],
    w2: [130, 75, 12],
    crest: [90, 80, 95],
    glow: ['rgba(255,195,20,', 'rgba(180,105,10,'],
  },
  cherry: {
    base: [55, 5, 25],
    w1: [195, 35, 90],
    w2: [140, 60, 115],
    crest: [85, 115, 95],
    glow: ['rgba(250,60,120,', 'rgba(160,30,110,'],
  },
  arctic: {
    base: [5, 25, 85],
    w1: [25, 120, 170],
    w2: [55, 155, 145],
    crest: [135, 90, 65],
    glow: ['rgba(90,195,255,', 'rgba(30,90,210,'],
  },
};

export default function RealisticLedStrip({
  power,
  red,
  green,
  blue,
  brightness,
  effect,
  speed,
  ledCount = 300,
  startLed = 1,
  endLed = 300,
}) {
  const [sceneView, setSceneView] = useState('room'); // 'room' | 'strip'
  const canvasRef = useRef(null);
  const propsRef = useRef({
    power,
    red,
    green,
    blue,
    brightness,
    effect,
    speed,
    ledCount,
    startLed,
    endLed,
    sceneView,
  });
  propsRef.current = {
    power,
    red,
    green,
    blue,
    brightness,
    effect,
    speed,
    ledCount,
    startLed,
    endLed,
    sceneView,
  };

  const simRef = useRef({
    position: 0,
    dir: 1,
    rainbowHue: 0,
    step: 0,
    lastStepAt: 0,
    needsInit: true,
    lastEffect: effect,
    lastActiveLen: Math.max(1, endLed - startLed + 1),
    bufR: new Float32Array(MAX_LED_COUNT),
    bufG: new Float32Array(MAX_LED_COUNT),
    bufB: new Float32Array(MAX_LED_COUNT),
    heat: new Uint8Array(MAX_LED_COUNT),
    fwCooldown: 0,
  });

  useEffect(() => {
    const s = simRef.current;
    const len = Math.max(1, endLed - startLed + 1);
    if (s.lastEffect !== effect || s.lastActiveLen !== len) {
      s.lastEffect = effect;
      s.lastActiveLen = len;
      s.position = 0;
      s.dir = 1;
      s.rainbowHue = 0;
      s.step = 0;
      s.lastStepAt = performance.now();
      s.needsInit = true;
      s.bufR.fill(0);
      s.bufG.fill(0);
      s.bufB.fill(0);
      s.heat.fill(0);
      s.fwCooldown = 0;
    }
  }, [effect, startLed, endLed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    const ledsR = new Uint8Array(MAX_LED_COUNT);
    const ledsG = new Uint8Array(MAX_LED_COUNT);
    const ledsB = new Uint8Array(MAX_LED_COUNT);
    let rafId = 0;

    const fadeBuf = (factor, len) => {
      const s = simRef.current;
      for (let i = 0; i < len; i++) {
        s.bufR[i] *= factor;
        s.bufG[i] *= factor;
        s.bufB[i] *= factor;
      }
    };

    const advanceOneStep = (p, len) => {
      const s = simRef.current;
      const { red: r, green: g, blue: b, effect: fx } = p;
      s.step = (s.step + 1) % 65536;
      if (s.position >= len) s.position = 0;

      const custom = parseCustomEffect(fx);
      if (custom) {
        const { style, c1, c2, c3 } = custom;
        if (style === 'wave') {
          const t = s.step * 0.09;
          for (let i = 0; i < len; i++) {
            const w1 = (Math.sin(i * 0.055 + t) + 1) * 0.5;
            const w2 = (Math.sin(i * 0.03 - t * 0.8) + 1) * 0.5;
            const crest = Math.pow(w1 * w2, 2);
            const base = lerpRgb(c1, c2, (w1 + (1 - w2)) * 0.5);
            const depth = 0.4 + 0.6 * w1;
            s.bufR[i] = Math.min(255, base.r * depth + c3.r * crest * 0.9);
            s.bufG[i] = Math.min(255, base.g * depth + c3.g * crest * 0.9);
            s.bufB[i] = Math.min(255, base.b * depth + c3.b * crest * 0.9);
          }
        } else if (style === 'gradient') {
          const shift = s.step * 0.018;
          for (let i = 0; i < len; i++) {
            const pos = (((i * 3) / len + shift) % 3 + 3) % 3;
            const seg = Math.floor(pos);
            const frac = pos - seg;
            const col =
              seg === 0
                ? lerpRgb(c1, c2, frac)
                : seg === 1
                ? lerpRgb(c2, c3, frac)
                : lerpRgb(c3, c1, frac);
            s.bufR[i] = col.r;
            s.bufG[i] = col.g;
            s.bufB[i] = col.b;
          }
        } else if (style === 'chase') {
          const offset = s.step % 3;
          const palette = [c1, c2, c3];
          for (let i = 0; i < len; i++) {
            if ((i + offset) % 3 === 0) {
              const col = palette[Math.floor(i / 3) % 3];
              s.bufR[i] = col.r;
              s.bufG[i] = col.g;
              s.bufB[i] = col.b;
            } else {
              s.bufR[i] = 0;
              s.bufG[i] = 0;
              s.bufB[i] = 0;
            }
          }
        } else if (style === 'sparkle') {
          fadeBuf(0.89, len);
          const palette = [c1, c2, c3];
          const count = Math.max(1, Math.min(5, Math.ceil(len / 50)));
          for (let k = 0; k < count; k++) {
            const idx = Math.floor(Math.random() * len);
            const col = palette[Math.floor(Math.random() * 3)];
            s.bufR[idx] = col.r;
            s.bufG[idx] = col.g;
            s.bufB[idx] = col.b;
          }
        } else if (style === 'pulse') {
          const total = s.step * 4;
          const phase = total % 256;
          const cycle = Math.floor(total / 256) % 3;
          const palette = [c1, c2, c3];
          const col = palette[cycle];
          const tri = phase < 128 ? phase * 2 : (255 - phase) * 2;
          const level = Math.max(0.06, Math.pow(tri / 255, 1.8));
          for (let i = 0; i < len; i++) {
            s.bufR[i] = col.r * level;
            s.bufG[i] = col.g * level;
            s.bufB[i] = col.b * level;
          }
        } else if (style === 'comet') {
          fadeBuf(0.86, len);
          const stepSz = len < 40 ? 1 : 2;
          for (let k = 0; k < Math.min(4, len); k++) {
            const idx = (s.position + k) % len;
            const col = k >= 2 ? c3 : k === 1 ? c2 : c1;
            s.bufR[idx] = col.r;
            s.bufG[idx] = col.g;
            s.bufB[idx] = col.b;
          }
          s.position = (s.position + stepSz) % len;
        }
        return;
      }

      if (fx === 'running') {
        s.bufR.fill(0, 0, len);
        s.bufG.fill(0, 0, len);
        s.bufB.fill(0, 0, len);
        for (let k = 0; k < Math.min(2, len); k++) {
          const idx = (s.position + k) % len;
          s.bufR[idx] = r; s.bufG[idx] = g; s.bufB[idx] = b;
        }
        s.position = (s.position + 1) % len;
      } else if (fx === 'wipe') {
        if (s.position === 0) {
          s.bufR.fill(0, 0, len);
          s.bufG.fill(0, 0, len);
          s.bufB.fill(0, 0, len);
        }
        s.bufR[s.position] = r; s.bufG[s.position] = g; s.bufB[s.position] = b;
        s.position = (s.position + 1) % len;
      } else if (fx === 'reverse_wipe') {
        if (s.position === 0) {
          s.bufR.fill(0, 0, len);
          s.bufG.fill(0, 0, len);
          s.bufB.fill(0, 0, len);
        }
        const idx = len - 1 - s.position;
        s.bufR[idx] = r; s.bufG[idx] = g; s.bufB[idx] = b;
        s.position = (s.position + 1) % len;
      } else if (fx === 'breathing') {
        const phase = (s.step * 4) % 256;
        const tri = phase < 128 ? phase * 2 : (255 - phase) * 2;
        const level = Math.max(0.06, Math.pow(tri / 255, 1.8));
        for (let i = 0; i < len; i++) {
          s.bufR[i] = r * level;
          s.bufG[i] = g * level;
          s.bufB[i] = b * level;
        }
      } else if (fx === 'theater_chase') {
        const offset = s.step % 3;
        for (let i = 0; i < len; i++) {
          if ((i + offset) % 3 === 0) {
            s.bufR[i] = r; s.bufG[i] = g; s.bufB[i] = b;
          } else {
            s.bufR[i] = 0; s.bufG[i] = 0; s.bufB[i] = 0;
          }
        }
      } else if (fx === 'knight_rider') {
        fadeBuf(0.76, len);
        for (let k = -3; k <= 3; k++) {
          const idx = s.position + k;
          if (idx >= 0 && idx < len) {
            const att = k === 0 ? 1 : Math.max(0.2, 1 - Math.abs(k) * 0.25);
            s.bufR[idx] = Math.max(s.bufR[idx], r * att);
            s.bufG[idx] = Math.max(s.bufG[idx], g * att);
            s.bufB[idx] = Math.max(s.bufB[idx], b * att);
          }
        }
        const stepSz = len < 40 ? 1 : 2;
        s.position += s.dir * stepSz;
        if (s.position >= len - 1) {
          s.position = len - 1;
          s.dir = -1;
        } else if (s.position <= 0) {
          s.position = 0;
          s.dir = 1;
        }
      } else if (fx === 'comet') {
        fadeBuf(0.86, len);
        const stepSz = len < 40 ? 1 : 2;
        for (let k = 0; k < Math.min(4, len); k++) {
          const idx = (s.position + k) % len;
          s.bufR[idx] = r; s.bufG[idx] = g; s.bufB[idx] = b;
        }
        s.position = (s.position + stepSz) % len;
      } else if (fx === 'meteor') {
        for (let i = 0; i < len; i++) {
          if (Math.random() > 0.38) {
            s.bufR[i] *= 0.72; s.bufG[i] *= 0.72; s.bufB[i] *= 0.72;
          }
        }
        for (let k = 0; k < 6; k++) {
          const idx = s.position - k;
          if (idx >= 0 && idx < len) {
            s.bufR[idx] = r; s.bufG[idx] = g; s.bufB[idx] = b;
          }
        }
        const stepSz = len < 40 ? 1 : 2;
        s.position = (s.position + stepSz) % (len + 30);
      } else if (fx === 'rainbow') {
        for (let i = 0; i < len; i++) {
          const hue = (s.rainbowHue + Math.floor((i * 65536) / len)) % 65536;
          const c = neoPixelHue16ToRgb(hue);
          s.bufR[i] = c.r; s.bufG[i] = c.g; s.bufB[i] = c.b;
        }
        s.rainbowHue = (s.rainbowHue + 256) % 65536;
      } else if (fx === 'rainbow_chase') {
        const offset = s.step % 3;
        for (let i = 0; i < len; i++) {
          if ((i + offset) % 3 === 0) {
            const hue = (s.rainbowHue + Math.floor((i * 65536) / len)) % 65536;
            const c = neoPixelHue16ToRgb(hue);
            s.bufR[i] = c.r; s.bufG[i] = c.g; s.bufB[i] = c.b;
          } else {
            s.bufR[i] = 0; s.bufG[i] = 0; s.bufB[i] = 0;
          }
        }
        s.rainbowHue = (s.rainbowHue + 512) % 65536;
      } else if (fx === 'aurora') {
        const t = s.step * 0.08;
        for (let i = 0; i < len; i++) {
          const w1 = (Math.sin(i * 0.045 + t) + 1) * 0.5;
          const w2 = (Math.sin(i * 0.025 - t * 0.7) + 1) * 0.5;
          const w3 = (Math.sin(i * 0.07 + t * 1.3) + 1) * 0.5;
          s.bufR[i] = w3 * 130 * w2;
          s.bufG[i] = Math.min(255, w1 * 235 + w2 * 40);
          s.bufB[i] = Math.min(255, w2 * 220 + w3 * 90);
        }
      } else if (WAVE_PALETTES[fx]) {
        const pal = WAVE_PALETTES[fx];
        const t = s.step * 0.09;
        for (let i = 0; i < len; i++) {
          const w1 = (Math.sin(i * 0.055 + t) + 1) * 0.5;
          const w2 = (Math.sin(i * 0.03 - t * 0.8) + 1) * 0.5;
          const crest = Math.pow(w1 * w2, 2);
          s.bufR[i] = Math.min(255, pal.base[0] + w1 * pal.w1[0] + w2 * pal.w2[0] + crest * pal.crest[0]);
          s.bufG[i] = Math.min(255, pal.base[1] + w1 * pal.w1[1] + w2 * pal.w2[1] + crest * pal.crest[1]);
          s.bufB[i] = Math.min(255, pal.base[2] + w1 * pal.w1[2] + w2 * pal.w2[2] + crest * pal.crest[2]);
        }
      } else if (fx === 'plasma') {
        const t = s.step * 0.07;
        for (let i = 0; i < len; i++) {
          const v =
            Math.sin(i * 0.04 + t) +
            Math.sin(i * 0.025 - t * 1.2) +
            Math.sin((i * 0.03 + t) * 0.7);
          const hue = Math.floor((((v + 3) / 6) * 65536 + s.step * 180) % 65536);
          const c = neoPixelHue16ToRgb(hue);
          s.bufR[i] = c.r; s.bufG[i] = c.g; s.bufB[i] = c.b;
        }
      } else if (fx === 'fire') {
        for (let i = 0; i < len; i++) {
          const cool = Math.floor(Math.random() * 18);
          s.heat[i] = s.heat[i] > cool ? s.heat[i] - cool : 0;
        }
        if (len >= 3) {
          for (let k = len - 1; k >= 2; k--) {
            s.heat[k] = Math.floor((s.heat[k - 1] + s.heat[k - 2] + s.heat[k - 2]) / 3);
          }
        }
        const sparkZone = Math.min(14, len);
        for (let j = 0; j < 4; j++) {
          if (Math.random() < 0.65) {
            const y = Math.floor(Math.random() * sparkZone);
            s.heat[y] = Math.min(255, s.heat[y] + 150 + Math.floor(Math.random() * 105));
          }
        }
        for (let i = 0; i < len; i++) {
          const c = heatColor(s.heat[i]);
          s.bufR[i] = c.r; s.bufG[i] = c.g; s.bufB[i] = c.b;
        }
      } else if (fx === 'twinkle') {
        fadeBuf(0.89, len);
        const count = Math.max(1, Math.min(4, Math.ceil(len / 50)));
        for (let k = 0; k < count; k++) {
          const idx = Math.floor(Math.random() * len);
          s.bufR[idx] = r; s.bufG[idx] = g; s.bufB[idx] = b;
        }
      } else if (fx === 'fireworks') {
        fadeBuf(0.84, len);
        if (s.fwCooldown <= 0) {
          const center =
            len > 40 ? 20 + Math.floor(Math.random() * (len - 40)) : Math.floor(Math.random() * len);
          const c = neoPixelHue16ToRgb(Math.floor(Math.random() * 65536));
          for (let k = -12; k <= 12; k++) {
            const idx = center + k;
            if (idx >= 0 && idx < len && Math.random() > 0.35) {
              const falloff = 1 - Math.abs(k) / 14;
              s.bufR[idx] = Math.min(255, s.bufR[idx] + c.r * falloff);
              s.bufG[idx] = Math.min(255, s.bufG[idx] + c.g * falloff);
              s.bufB[idx] = Math.min(255, s.bufB[idx] + c.b * falloff);
            }
          }
          s.fwCooldown = 5 + Math.floor(Math.random() * 8);
        } else {
          s.fwCooldown -= 1;
        }
      }
    };

    const renderFrame = (now) => {
      const p = propsRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(260, Math.floor(rect.width * dpr));
      const targetH = Math.max(54, Math.floor(rect.height * dpr));

      if (Math.abs(canvas.width - targetW) > 2 || Math.abs(canvas.height - targetH) > 2) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      const s = simRef.current;

      const totalLeds = Math.max(1, Math.min(MAX_LED_COUNT, p.ledCount || 300));
      const startIdx = Math.max(0, Math.min(totalLeds - 1, (p.startLed || 1) - 1));
      const endIdx = Math.max(startIdx, Math.min(totalLeds - 1, (p.endLed || totalLeds) - 1));
      const activeLen = endIdx - startIdx + 1;

      if (p.power && p.effect !== 'solid') {
        if (s.needsInit) {
          s.needsInit = false;
          s.lastStepAt = now;
          advanceOneStep(p, activeLen);
        } else {
          const elapsed = now - s.lastStepAt;
          if (elapsed >= p.speed) {
            const steps = Math.min(5, Math.floor(elapsed / Math.max(5, p.speed)));
            s.lastStepAt = now;
            for (let k = 0; k < steps; k++) advanceOneStep(p, activeLen);
          }
        }
      }

      const visualScale = p.power
        ? p.brightness === 0
          ? 0
          : Math.pow(p.brightness / 100, 0.55)
        : 0;

      for (let i = 0; i < totalLeds; i++) {
        if (!p.power || visualScale <= 0.001 || i < startIdx || i > endIdx) {
          ledsR[i] = 0; ledsG[i] = 0; ledsB[i] = 0;
        } else if (p.effect === 'solid') {
          ledsR[i] = Math.min(255, (p.red * visualScale) | 0);
          ledsG[i] = Math.min(255, (p.green * visualScale) | 0);
          ledsB[i] = Math.min(255, (p.blue * visualScale) | 0);
        } else {
          const k = i - startIdx;
          ledsR[i] = Math.min(255, (s.bufR[k] * visualScale) | 0);
          ledsG[i] = Math.min(255, (s.bufG[k] * visualScale) | 0);
          ledsB[i] = Math.min(255, (s.bufB[k] * visualScale) | 0);
        }
      }

      ctx.clearRect(0, 0, w, h);
      if (p.sceneView === 'room') {
        drawRoomSceneFast(ctx, w, h, dpr, ledsR, ledsG, ledsB, totalLeds, p.power);
      } else {
        drawDiffuserChannelFast(ctx, w, h, dpr, ledsR, ledsG, ledsB, totalLeds, p.power);
      }
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const brFactor = power ? Math.max(0.14, Math.pow(brightness / 100, 0.55)) : 0;
  const customParsed = parseCustomEffect(effect);
  const waveGlow = WAVE_PALETTES[effect]?.glow;
  const ambientGlow = !power
    ? 'none'
    : customParsed
    ? `radial-gradient(ellipse 80% 90% at 50% 50%, rgba(${customParsed.c1.r},${customParsed.c1.g},${customParsed.c1.b},${(0.32 * brFactor).toFixed(3)}), rgba(${customParsed.c2.r},${customParsed.c2.g},${customParsed.c2.b},${(0.22 * brFactor).toFixed(3)}) 50%, transparent 82%)`
    : waveGlow
    ? `radial-gradient(ellipse 80% 90% at 50% 50%, ${waveGlow[0]}${(0.3 * brFactor).toFixed(3)}), ${waveGlow[1]}${(0.2 * brFactor).toFixed(3)}) 50%, transparent 82%)`
    : ['rainbow', 'rainbow_chase', 'plasma', 'fireworks'].includes(effect)
    ? `radial-gradient(ellipse 80% 90% at 50% 50%, rgba(0,220,255,${0.26 * brFactor}), rgba(185,70,255,${0.2 * brFactor}) 48%, transparent 82%)`
    : effect === 'aurora'
    ? `radial-gradient(ellipse 80% 90% at 50% 50%, rgba(0,255,155,${0.28 * brFactor}), rgba(110,60,255,${0.18 * brFactor}) 50%, transparent 82%)`
    : effect === 'fire'
    ? `radial-gradient(ellipse 80% 90% at 50% 50%, rgba(255,105,15,${0.34 * brFactor}), rgba(200,25,0,${0.2 * brFactor}) 50%, transparent 82%)`
    : `radial-gradient(ellipse 76% 90% at 50% 50%, rgba(${red}, ${green}, ${blue}, ${(0.5 * brFactor).toFixed(3)}), transparent 80%)`;

  return (
    <section className="strip-hero">
      <div className="ambient-wall-wash" style={{ background: ambientGlow }} />
      <canvas ref={canvasRef} className="led-canvas" />

      <div className="scene-switch-pills">
        <button
          type="button"
          className={`scene-view-btn ${sceneView === 'room' ? 'active' : ''}`}
          onClick={() => setSceneView('room')}
          title="Ambient Room Glow View"
        >
          <Home size={12} />
          <span>Room</span>
        </button>
        <button
          type="button"
          className={`scene-view-btn ${sceneView === 'strip' ? 'active' : ''}`}
          onClick={() => setSceneView('strip')}
          title="LED Strip Hardware View"
        >
          <Layers size={12} />
          <span>Strip</span>
        </button>
      </div>

      <div className="strip-hud mono">
        <span>
          {power
            ? customParsed
              ? `CUSTOM ${customParsed.style.toUpperCase()}`
              : effect.replace('_', ' ').toUpperCase()
            : 'OFF'}
        </span>
        <span>·</span>
        <span>
          {startLed}–{endLed}/{ledCount}
        </span>
        <span>·</span>
        <span>{brightness}%</span>
      </div>
    </section>
  );
}

function drawRoomSceneFast(ctx, w, h, dpr, ledsR, ledsG, ledsB, totalLeds, power) {
  const padX = w * 0.08;
  const shelfW = w - padX * 2;
  const shelfY = h * 0.64;

  // Architectural dark matte wall backdrop
  const wallGrad = ctx.createLinearGradient(0, 0, 0, h);
  wallGrad.addColorStop(0, '#090c14');
  wallGrad.addColorStop(0.75, '#0e1320');
  wallGrad.addColorStop(1, '#07090f');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical acoustic slat wall ribs for depth
  ctx.fillStyle = 'rgba(255,255,255,0.022)';
  const ribSpacing = Math.max(12 * dpr, w / 36);
  for (let rx = padX; rx <= padX + shelfW; rx += ribSpacing) {
    ctx.fillRect(rx, 0, 2 * dpr, shelfY);
  }

  // Upward & downward wall-wash bounce across 18 light zones
  if (power) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const zones = Math.min(18, totalLeds);
    const zoneW = shelfW / zones;
    const step = totalLeds / zones;

    for (let z = 0; z < zones; z++) {
      const idx = Math.min(totalLeds - 1, Math.floor((z + 0.5) * step));
      const r = ledsR[idx];
      const g = ledsG[idx];
      const b = ledsB[idx];
      if (r + g + b < 6) continue;
      const x = padX + z * zoneW;

      // Wide ambient wall wash upward
      ctx.fillStyle = `rgba(${r},${g},${b},0.17)`;
      ctx.fillRect(x - zoneW * 0.45, shelfY - h * 0.58, zoneW * 1.9, h * 0.62);

      // Tighter hot core right above the shelf strip
      ctx.fillStyle = `rgba(${r},${g},${b},0.28)`;
      ctx.fillRect(x - zoneW * 0.18, shelfY - h * 0.24, zoneW * 1.36, h * 0.26);

      // Subtle under-shelf bounce
      ctx.fillStyle = `rgba(${r},${g},${b},0.11)`;
      ctx.fillRect(x - zoneW * 0.2, shelfY + 9 * dpr, zoneW * 1.4, h * 0.24);
    }
    ctx.restore();
  }

  // Glowing LED strip ribbon tucked along the back edge of the floating shelf
  const stripH = Math.max(4 * dpr, h * 0.055);
  const diodeW = shelfW / totalLeds;
  for (let i = 0; i < totalLeds; i++) {
    const r = ledsR[i];
    const g = ledsG[i];
    const b = ledsB[i];
    if (r + g + b > 2) {
      const x = padX + i * diodeW;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x - 0.4, shelfY - stripH, diodeW + 1.0, stripH);
    }
  }

  // Floating architectural walnut/slate shelf + subtle desk monitor silhouette
  const shelfH = Math.max(8 * dpr, h * 0.09);
  const shelfGrad = ctx.createLinearGradient(0, shelfY, 0, shelfY + shelfH);
  shelfGrad.addColorStop(0, '#2a3244');
  shelfGrad.addColorStop(0.25, '#191f2c');
  shelfGrad.addColorStop(1, '#0d1018');
  roundRect(ctx, padX - 8 * dpr, shelfY, shelfW + 16 * dpr, shelfH, 3 * dpr);
  ctx.fillStyle = shelfGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 1 * dpr;
  ctx.stroke();

  // Minimalist geometric decor silhouettes sitting on shelf (speaker + plant vase)
  const decorBaseY = shelfY;
  ctx.fillStyle = '#0c1019';
  roundRect(ctx, padX + shelfW * 0.14, decorBaseY - 20 * dpr, 13 * dpr, 20 * dpr, 2 * dpr);
  ctx.fill();
  roundRect(ctx, padX + shelfW * 0.8, decorBaseY - 15 * dpr, 16 * dpr, 15 * dpr, 3 * dpr);
  ctx.fill();
}

function drawDiffuserChannelFast(ctx, w, h, dpr, ledsR, ledsG, ledsB, totalLeds, power) {
  const padX = 16 * dpr;
  const barW = w - padX * 2;
  const barH = Math.min(26 * dpr, h * 0.28);
  const barY = h * 0.5 - barH / 2;

  if (power) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const zones = Math.min(15, totalLeds);
    const zoneW = barW / zones;
    const step = totalLeds / zones;
    for (let z = 0; z < zones; z++) {
      const idx = Math.min(totalLeds - 1, Math.floor((z + 0.5) * step));
      const r = ledsR[idx];
      const g = ledsG[idx];
      const b = ledsB[idx];
      if (r + g + b < 8) continue;
      const x = padX + z * zoneW;
      ctx.fillStyle = `rgba(${r},${g},${b},0.18)`;
      ctx.fillRect(x - zoneW * 0.35, barY - barH * 0.85, zoneW * 1.7, barH * 2.7);
    }
    ctx.restore();
  }

  const housingGrad = ctx.createLinearGradient(0, barY - 5 * dpr, 0, barY + barH + 5 * dpr);
  housingGrad.addColorStop(0, '#3a4254');
  housingGrad.addColorStop(0.25, '#1b212d');
  housingGrad.addColorStop(0.75, '#151923');
  housingGrad.addColorStop(1, '#2d3546');

  roundRect(ctx, padX - 6 * dpr, barY - 4 * dpr, barW + 12 * dpr, barH + 8 * dpr, 7 * dpr);
  ctx.fillStyle = housingGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1 * dpr;
  ctx.stroke();

  roundRect(ctx, padX, barY, barW, barH, 4 * dpr);
  ctx.fillStyle = power ? '#1c212d' : '#161a24';
  ctx.fill();

  ctx.save();
  roundRect(ctx, padX, barY, barW, barH, 4 * dpr);
  ctx.clip();

  const diodeW = barW / totalLeds;
  for (let i = 0; i < totalLeds; i++) {
    const r = ledsR[i];
    const g = ledsG[i];
    const b = ledsB[i];
    if (r + g + b > 2) {
      const x = padX + i * diodeW;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x - 0.5, barY, diodeW + 1.1, barH);
    }
  }

  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.fillRect(padX, barY, barW, barH * 0.25);
  ctx.restore();
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}
