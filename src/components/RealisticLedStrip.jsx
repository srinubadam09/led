import React, { useEffect, useRef } from 'react';
import { LED_COUNT } from '../constants/mqttConfig';
import { neoPixelHue16ToRgb } from '../utils/colorMath';

function heatColor(t) {
  const t192 = Math.round((t / 255) * 191);
  const heatramp = (t192 & 63) << 2;
  if (t192 > 128) return { r: 255, g: 255, b: heatramp };
  if (t192 > 64) return { r: 255, g: heatramp, b: 0 };
  return { r: heatramp, g: 0, b: 0 };
}

export default function RealisticLedStrip({
  power,
  red,
  green,
  blue,
  brightness,
  effect,
  speed,
}) {
  const canvasRef = useRef(null);
  const simRef = useRef({
    position: 0,
    dir: 1,
    rainbowHue: 0,
    step: 0,
    lastStepAt: 0,
    needsInit: true,
    bufR: new Float32Array(LED_COUNT),
    bufG: new Float32Array(LED_COUNT),
    bufB: new Float32Array(LED_COUNT),
    heat: new Uint8Array(LED_COUNT),
    fwCooldown: 0,
  });

  useEffect(() => {
    const s = simRef.current;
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
  }, [effect]);

  const brFactor = power ? Math.max(0.14, Math.pow(brightness / 100, 0.55)) : 0;
  const ambientGlow = !power
    ? 'none'
    : ['rainbow', 'rainbow_chase', 'plasma', 'fireworks'].includes(effect)
    ? `radial-gradient(ellipse 80% 90% at 50% 50%, rgba(0,220,255,${0.26 * brFactor}), rgba(185,70,255,${0.2 * brFactor}) 48%, transparent 82%)`
    : effect === 'aurora'
    ? `radial-gradient(ellipse 80% 90% at 50% 50%, rgba(0,255,155,${0.28 * brFactor}), rgba(110,60,255,${0.18 * brFactor}) 50%, transparent 82%)`
    : effect === 'ocean'
    ? `radial-gradient(ellipse 80% 90% at 50% 50%, rgba(0,190,255,${0.3 * brFactor}), rgba(0,55,160,${0.2 * brFactor}) 50%, transparent 82%)`
    : effect === 'fire'
    ? `radial-gradient(ellipse 80% 90% at 50% 50%, rgba(255,105,15,${0.34 * brFactor}), rgba(200,25,0,${0.2 * brFactor}) 50%, transparent 82%)`
    : `radial-gradient(ellipse 76% 90% at 50% 50%, rgba(${red}, ${green}, ${blue}, ${(0.5 * brFactor).toFixed(3)}), transparent 80%)`;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let rafId = 0;

    const fadeBuf = (factor) => {
      const s = simRef.current;
      for (let i = 0; i < LED_COUNT; i++) {
        s.bufR[i] *= factor;
        s.bufG[i] *= factor;
        s.bufB[i] *= factor;
      }
    };

    const advanceOneStep = () => {
      const s = simRef.current;
      s.step = (s.step + 1) % 65536;

      if (effect === 'running') {
        s.bufR.fill(0); s.bufG.fill(0); s.bufB.fill(0);
        // Slightly wider visual spot in preview so a single LED out of 300 is easy to track on mobile
        for (let k = 0; k < 2; k++) {
          const idx = (s.position + k) % LED_COUNT;
          s.bufR[idx] = red; s.bufG[idx] = green; s.bufB[idx] = blue;
        }
        s.position = (s.position + 1) % LED_COUNT;
      } else if (effect === 'wipe') {
        if (s.position === 0) {
          s.bufR.fill(0); s.bufG.fill(0); s.bufB.fill(0);
        }
        s.bufR[s.position] = red; s.bufG[s.position] = green; s.bufB[s.position] = blue;
        s.position = (s.position + 1) % LED_COUNT;
      } else if (effect === 'reverse_wipe') {
        if (s.position === 0) {
          s.bufR.fill(0); s.bufG.fill(0); s.bufB.fill(0);
        }
        const idx = LED_COUNT - 1 - s.position;
        s.bufR[idx] = red; s.bufG[idx] = green; s.bufB[idx] = blue;
        s.position = (s.position + 1) % LED_COUNT;
      } else if (effect === 'breathing') {
        const phase = (s.step * 4) % 256;
        const tri = phase < 128 ? phase * 2 : (255 - phase) * 2;
        const level = Math.max(0.06, Math.pow(tri / 255, 1.8));
        for (let i = 0; i < LED_COUNT; i++) {
          s.bufR[i] = red * level;
          s.bufG[i] = green * level;
          s.bufB[i] = blue * level;
        }
      } else if (effect === 'theater_chase') {
        const offset = s.step % 3;
        for (let i = 0; i < LED_COUNT; i++) {
          if ((i + offset) % 3 === 0) {
            s.bufR[i] = red; s.bufG[i] = green; s.bufB[i] = blue;
          } else {
            s.bufR[i] = 0; s.bufG[i] = 0; s.bufB[i] = 0;
          }
        }
      } else if (effect === 'knight_rider') {
        fadeBuf(0.76);
        for (let k = -3; k <= 3; k++) {
          const idx = s.position + k;
          if (idx >= 0 && idx < LED_COUNT) {
            const att = k === 0 ? 1 : Math.max(0.2, 1 - Math.abs(k) * 0.25);
            s.bufR[idx] = Math.max(s.bufR[idx], red * att);
            s.bufG[idx] = Math.max(s.bufG[idx], green * att);
            s.bufB[idx] = Math.max(s.bufB[idx], blue * att);
          }
        }
        s.position += s.dir * 2;
        if (s.position >= LED_COUNT - 1) {
          s.position = LED_COUNT - 1;
          s.dir = -1;
        } else if (s.position <= 0) {
          s.position = 0;
          s.dir = 1;
        }
      } else if (effect === 'comet') {
        fadeBuf(0.86);
        for (let k = 0; k < 4; k++) {
          const idx = (s.position + k) % LED_COUNT;
          s.bufR[idx] = red; s.bufG[idx] = green; s.bufB[idx] = blue;
        }
        s.position = (s.position + 2) % LED_COUNT;
      } else if (effect === 'meteor') {
        for (let i = 0; i < LED_COUNT; i++) {
          if (Math.random() > 0.38) {
            s.bufR[i] *= 0.72; s.bufG[i] *= 0.72; s.bufB[i] *= 0.72;
          }
        }
        for (let k = 0; k < 6; k++) {
          const idx = s.position - k;
          if (idx >= 0 && idx < LED_COUNT) {
            s.bufR[idx] = red; s.bufG[idx] = green; s.bufB[idx] = blue;
          }
        }
        s.position = (s.position + 2) % (LED_COUNT + 40);
      } else if (effect === 'rainbow') {
        for (let i = 0; i < LED_COUNT; i++) {
          const hue = (s.rainbowHue + Math.floor((i * 65536) / LED_COUNT)) % 65536;
          const c = neoPixelHue16ToRgb(hue);
          s.bufR[i] = c.r; s.bufG[i] = c.g; s.bufB[i] = c.b;
        }
        s.rainbowHue = (s.rainbowHue + 256) % 65536;
      } else if (effect === 'rainbow_chase') {
        const offset = s.step % 3;
        for (let i = 0; i < LED_COUNT; i++) {
          if ((i + offset) % 3 === 0) {
            const hue = (s.rainbowHue + Math.floor((i * 65536) / LED_COUNT)) % 65536;
            const c = neoPixelHue16ToRgb(hue);
            s.bufR[i] = c.r; s.bufG[i] = c.g; s.bufB[i] = c.b;
          } else {
            s.bufR[i] = 0; s.bufG[i] = 0; s.bufB[i] = 0;
          }
        }
        s.rainbowHue = (s.rainbowHue + 512) % 65536;
      } else if (effect === 'aurora') {
        const t = s.step * 0.08;
        for (let i = 0; i < LED_COUNT; i++) {
          const w1 = (Math.sin(i * 0.045 + t) + 1) * 0.5;
          const w2 = (Math.sin(i * 0.025 - t * 0.7) + 1) * 0.5;
          const w3 = (Math.sin(i * 0.07 + t * 1.3) + 1) * 0.5;
          s.bufR[i] = w3 * 130 * w2;
          s.bufG[i] = Math.min(255, w1 * 235 + w2 * 40);
          s.bufB[i] = Math.min(255, w2 * 220 + w3 * 90);
        }
      } else if (effect === 'ocean') {
        const t = s.step * 0.09;
        for (let i = 0; i < LED_COUNT; i++) {
          const w1 = (Math.sin(i * 0.055 + t) + 1) * 0.5;
          const w2 = (Math.sin(i * 0.03 - t * 0.8) + 1) * 0.5;
          const crest = Math.pow(w1 * w2, 1.4);
          s.bufR[i] = crest * 90;
          s.bufG[i] = 35 + w1 * 145 + crest * 70;
          s.bufB[i] = 95 + w2 * 160;
        }
      } else if (effect === 'plasma') {
        const t = s.step * 0.07;
        for (let i = 0; i < LED_COUNT; i++) {
          const v =
            Math.sin(i * 0.04 + t) +
            Math.sin(i * 0.025 - t * 1.2) +
            Math.sin((i * 0.03 + t) * 0.7);
          const hue = Math.floor((((v + 3) / 6) * 65536 + s.step * 180) % 65536);
          const c = neoPixelHue16ToRgb(hue);
          s.bufR[i] = c.r; s.bufG[i] = c.g; s.bufB[i] = c.b;
        }
      } else if (effect === 'fire') {
        for (let i = 0; i < LED_COUNT; i++) {
          const cool = Math.floor(Math.random() * 18);
          s.heat[i] = s.heat[i] > cool ? s.heat[i] - cool : 0;
        }
        for (let k = LED_COUNT - 1; k >= 2; k--) {
          s.heat[k] = Math.floor((s.heat[k - 1] + s.heat[k - 2] + s.heat[k - 2]) / 3);
        }
        for (let j = 0; j < 4; j++) {
          if (Math.random() < 0.65) {
            const y = Math.floor(Math.random() * 14);
            s.heat[y] = Math.min(255, s.heat[y] + 150 + Math.floor(Math.random() * 105));
          }
        }
        for (let i = 0; i < LED_COUNT; i++) {
          const c = heatColor(s.heat[i]);
          s.bufR[i] = c.r; s.bufG[i] = c.g; s.bufB[i] = c.b;
        }
      } else if (effect === 'twinkle') {
        fadeBuf(0.89);
        for (let k = 0; k < 4; k++) {
          const idx = Math.floor(Math.random() * LED_COUNT);
          s.bufR[idx] = red; s.bufG[idx] = green; s.bufB[idx] = blue;
        }
      } else if (effect === 'fireworks') {
        fadeBuf(0.84);
        if (s.fwCooldown <= 0) {
          const center = 20 + Math.floor(Math.random() * (LED_COUNT - 40));
          const c = neoPixelHue16ToRgb(Math.floor(Math.random() * 65536));
          for (let k = -12; k <= 12; k++) {
            if (Math.random() > 0.35) {
              const idx = center + k;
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
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(280, Math.floor(rect.width * dpr));
      const targetH = Math.max(60, Math.floor(rect.height * dpr));

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      const s = simRef.current;

      if (power && effect !== 'solid') {
        if (s.needsInit) {
          s.needsInit = false;
          s.lastStepAt = now;
          advanceOneStep();
        } else {
          const elapsed = now - s.lastStepAt;
          if (elapsed >= speed) {
            const steps = Math.min(6, Math.floor(elapsed / Math.max(5, speed)));
            s.lastStepAt = now;
            for (let k = 0; k < steps; k++) advanceOneStep();
          }
        }
      }

      const leds = new Array(LED_COUNT);
      // Perceptual gamma lift so low brightness (e.g. 9%) stays visibly illuminated like real NeoPixels
      const visualScale = power
        ? brightness === 0
          ? 0
          : Math.pow(brightness / 100, 0.55)
        : 0;

      for (let i = 0; i < LED_COUNT; i++) {
        if (!power || visualScale <= 0.001) {
          leds[i] = { r: 0, g: 0, b: 0 };
        } else if (effect === 'solid') {
          leds[i] = {
            r: red * visualScale,
            g: green * visualScale,
            b: blue * visualScale,
          };
        } else {
          leds[i] = {
            r: s.bufR[i] * visualScale,
            g: s.bufG[i] * visualScale,
            b: s.bufB[i] * visualScale,
          };
        }
      }

      ctx.clearRect(0, 0, w, h);
      drawDiffuserChannel(ctx, w, h, dpr, leds, power);
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [power, red, green, blue, brightness, effect, speed]);

  return (
    <section className="strip-hero">
      <div className="ambient-wall-wash" style={{ background: ambientGlow }} />
      <canvas ref={canvasRef} className="led-canvas" />
      <div className="strip-hud mono">
        <span>{power ? effect.replace('_', ' ').toUpperCase() : 'OFF'}</span>
        <span>·</span>
        <span>{brightness}%</span>
      </div>
    </section>
  );
}

function drawDiffuserChannel(ctx, w, h, dpr, leds, power) {
  const padX = 16 * dpr;
  const barW = w - padX * 2;
  const barH = Math.min(26 * dpr, h * 0.28);
  const barY = h * 0.5 - barH / 2;

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const sampleStep = 4;
  const segW = barW / (LED_COUNT / sampleStep);
  for (let i = 0; i < LED_COUNT; i += sampleStep) {
    const c = leds[i];
    if (c.r + c.g + c.b < 2) continue;
    const x = padX + (i / LED_COUNT) * barW + segW * 0.5;
    const grad = ctx.createRadialGradient(x, h * 0.5, 2 * dpr, x, h * 0.5, 50 * dpr);
    grad.addColorStop(0, `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, 0.36)`);
    grad.addColorStop(0.45, `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, 0.12)`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - 54 * dpr, 0, 108 * dpr, h);
  }
  ctx.restore();

  const housingGrad = ctx.createLinearGradient(0, barY - 6 * dpr, 0, barY + barH + 6 * dpr);
  housingGrad.addColorStop(0, '#363d4d');
  housingGrad.addColorStop(0.2, '#1a1f2a');
  housingGrad.addColorStop(0.8, '#151923');
  housingGrad.addColorStop(1, '#2b3242');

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

  const diodeW = barW / LED_COUNT;
  for (let i = 0; i < LED_COUNT; i++) {
    const c = leds[i];
    const x = padX + i * diodeW;
    const lum = (c.r + c.g + c.b) / 765;
    if (lum > 0.005) {
      ctx.fillStyle = `rgb(${Math.min(255, Math.round(c.r))},${Math.min(255, Math.round(c.g))},${Math.min(255, Math.round(c.b))})`;
      ctx.fillRect(x - 0.5, barY, diodeW + 1.2, barH);

      ctx.fillStyle = `rgba(${Math.min(255, Math.round(c.r + 70 * lum))},${Math.min(255, Math.round(c.g + 70 * lum))},${Math.min(255, Math.round(c.b + 70 * lum))},0.72)`;
      ctx.fillRect(x, barY + barH * 0.25, diodeW + 0.8, barH * 0.5);
    }
  }

  const spec = ctx.createLinearGradient(0, barY, 0, barY + barH);
  spec.addColorStop(0, 'rgba(255,255,255,0.22)');
  spec.addColorStop(0.28, 'rgba(255,255,255,0.03)');
  spec.addColorStop(0.85, 'rgba(0,0,0,0.22)');
  spec.addColorStop(1, 'rgba(255,255,255,0.08)');
  ctx.fillStyle = spec;
  ctx.fillRect(padX, barY, barW, barH);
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
