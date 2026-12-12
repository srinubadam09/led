import React, { useEffect, useRef, useState } from 'react';
import { COLOR_PRESETS } from '../constants/mqttConfig';
import { hsvToRgb } from '../utils/colorMath';

export default function SmoothColorPalette({
  hsv,
  rgb,
  hex,
  power,
  onColorDrag,
  onColorRelease,
  onPresetSelect,
}) {
  const wheelRef = useRef(null);
  const canvasRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const activeColorCss = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
  const matchedPreset = COLOR_PRESETS.find((p) => p.hex === hex);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const drawWheel = () => {
      const rect = canvas.getBoundingClientRect();
      const size = Math.max(180, Math.round(rect.width));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pxSize = Math.round(size * dpr);

      if (Math.abs(canvas.width - pxSize) <= 4 && Math.abs(canvas.height - pxSize) <= 4) {
        return;
      }

      canvas.width = pxSize;
      canvas.height = pxSize;

      const ctx = canvas.getContext('2d');
      const img = ctx.createImageData(pxSize, pxSize);
      const data = img.data;
      const cx = pxSize / 2;
      const cy = pxSize / 2;
      const radius = pxSize / 2 - 2 * dpr;

      for (let y = 0; y < pxSize; y++) {
        for (let x = 0; x < pxSize; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const idx = (y * pxSize + x) * 4;

          if (dist <= radius) {
            let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
            if (angle < 0) angle += 360;
            const sat = (dist / radius) * 100;
            const c = hsvToRgb(angle, sat, 100);

            const edgeAlpha =
              dist > radius - 1.5 * dpr
                ? Math.max(0, Math.min(1, (radius - dist) / (1.5 * dpr)))
                : 1;

            data[idx] = c.r;
            data[idx + 1] = c.g;
            data[idx + 2] = c.b;
            data[idx + 3] = Math.round(edgeAlpha * 255);
          } else {
            data[idx + 3] = 0;
          }
        }
      }

      ctx.putImageData(img, 0, 0);
    };

    drawWheel();
    window.addEventListener('resize', drawWheel);
    return () => window.removeEventListener('resize', drawWheel);
  }, []);

  const pickFromPointer = (clientX, clientY, isRelease = false) => {
    const el = wheelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width / 2;

    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.min(maxR, Math.sqrt(dx * dx + dy * dy));

    let h = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (h < 0) h += 360;
    const s = (dist / maxR) * 100;

    const nextHsv = { h, s, v: 100 };
    if (isRelease) onColorRelease(nextHsv);
    else onColorDrag(nextHsv);
  };

  const rad = (hsv.h * Math.PI) / 180;
  const rPct = Math.min(100, Math.max(0, hsv.s)) * 0.485;
  const puckX = 50 + rPct * Math.cos(rad);
  const puckY = 50 + rPct * Math.sin(rad);

  return (
    <div className="panel-card palette-card">
      <div className="panel-head">
        <div>
          <h2>Color Wheel</h2>
          <p className="panel-hint">Touch anywhere to blend colors smoothly</p>
        </div>
        <div className="color-pill">
          <span
            className="color-dot"
            style={{
              backgroundColor: activeColorCss,
              boxShadow: power
                ? `0 0 12px rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.8)`
                : 'none',
            }}
          />
          <span className="mono">{matchedPreset ? matchedPreset.name : `#${hex}`}</span>
        </div>
      </div>

      <div className="wheel-stage">
        <div className="wheel-bezel">
          <div
            ref={wheelRef}
            className={`color-wheel-wrap ${dragging ? 'dragging' : ''}`}
            style={{
              boxShadow: power
                ? `0 0 34px rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.24), inset 0 0 0 2px rgba(255,255,255,0.14)`
                : 'inset 0 0 0 2px rgba(255,255,255,0.1)',
            }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
              pickFromPointer(e.clientX, e.clientY, false);
            }}
            onPointerMove={(e) => {
              if (!dragging) return;
              e.preventDefault();
              pickFromPointer(e.clientX, e.clientY, false);
            }}
            onPointerUp={(e) => {
              if (!dragging) return;
              setDragging(false);
              pickFromPointer(e.clientX, e.clientY, true);
            }}
            onPointerCancel={() => setDragging(false)}
          >
            <canvas ref={canvasRef} className="color-wheel-canvas" />
            <div
              className="wheel-puck"
              style={{
                left: `${puckX}%`,
                top: `${puckY}%`,
                backgroundColor: activeColorCss,
              }}
            />
          </div>
        </div>
      </div>

      {/* Tactile Illuminated Color Orbs */}
      <div className="preset-dots">
        {COLOR_PRESETS.map((p) => {
          const active = hex === p.hex;
          return (
            <button
              key={p.hex}
              type="button"
              title={p.name}
              aria-label={p.name}
              className={`preset-item ${active ? 'active' : ''}`}
              onClick={() => onPresetSelect(p.hex)}
            >
              <span
                className="preset-chip"
                style={{
                  background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.55) 0%, #${p.hex} 48%, #${p.hex} 100%)`,
                  boxShadow: active
                    ? `0 0 16px #${p.hex}, 0 0 4px #fff`
                    : '0 4px 10px rgba(0,0,0,0.45)',
                }}
              />
              <span className="preset-label">{p.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
