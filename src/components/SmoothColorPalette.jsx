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

  // Draw crisp high-DPI circular color wheel once (and on resize)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const drawWheel = () => {
      const rect = canvas.getBoundingClientRect();
      const size = Math.max(180, Math.round(rect.width));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pxSize = Math.round(size * dpr);

      if (canvas.width !== pxSize || canvas.height !== pxSize) {
        canvas.width = pxSize;
        canvas.height = pxSize;
      }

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

            // Soft anti-aliased edge on outer 1.5px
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

  // Compute puck coordinates inside the circle (in %)
  const rad = (hsv.h * Math.PI) / 180;
  const rPct = Math.min(100, Math.max(0, hsv.s)) * 0.485; // keep puck inside outer bezel
  const puckX = 50 + rPct * Math.cos(rad);
  const puckY = 50 + rPct * Math.sin(rad);

  return (
    <div className="panel-card palette-card">
      <div className="panel-head">
        <h2>Color Wheel</h2>
        <div className="color-pill">
          <span
            className="color-dot"
            style={{
              backgroundColor: activeColorCss,
              boxShadow: power
                ? `0 0 14px rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.8)`
                : 'none',
            }}
          />
          <span className="mono">#{hex}</span>
        </div>
      </div>

      <div className="wheel-stage">
        <div
          ref={wheelRef}
          className={`color-wheel-wrap ${dragging ? 'dragging' : ''}`}
          style={{
            boxShadow: power
              ? `0 0 36px rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.22), inset 0 0 0 2px rgba(255,255,255,0.12)`
              : 'inset 0 0 0 2px rgba(255,255,255,0.1)',
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            pickFromPointer(e.clientX, e.clientY, false);
          }}
          onPointerMove={(e) => {
            if (!dragging) return;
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

      {/* Quick Presets */}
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
                  backgroundColor: `#${p.hex}`,
                  boxShadow: active
                    ? `0 0 14px #${p.hex}`
                    : 'inset 0 2px 4px rgba(255,255,255,0.35)',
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
