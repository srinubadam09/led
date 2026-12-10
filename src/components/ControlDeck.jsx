import React, { useRef, useState } from 'react';
import { Gauge, SunMedium } from 'lucide-react';
import { EFFECT_CATEGORIES, EFFECT_OPTIONS } from '../constants/mqttConfig';
import { clamp } from '../utils/colorMath';

const SPEED_PRESETS = [
  { label: 'Fast', value: 12 },
  { label: 'Normal', value: 35 },
  { label: 'Slow', value: 110 },
];

function SmoothSlider({ min, max, value, accentColor, onDrag, onRelease, ariaLabel }) {
  const trackRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const computeValue = (clientX) => {
    const el = trackRef.current;
    if (!el) return value;
    const rect = el.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    return Math.round(min + ratio * (max - min));
  };

  const pct = clamp(((value - min) / (max - min)) * 100, 0, 100);

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      className={`smooth-slider ${dragging ? 'dragging' : ''}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        onDrag(computeValue(e.clientX));
      }}
      onPointerMove={(e) => {
        if (!dragging) return;
        e.preventDefault();
        onDrag(computeValue(e.clientX));
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        setDragging(false);
        onRelease(computeValue(e.clientX));
      }}
      onPointerCancel={() => {
        if (!dragging) return;
        setDragging(false);
        onRelease(value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          onRelease(clamp(value + 1, min, max));
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          onRelease(clamp(value - 1, min, max));
        }
      }}
    >
      <div className="smooth-slider-rail">
        <div
          className="smooth-slider-fill"
          style={{ width: `${pct}%`, background: accentColor }}
        />
      </div>
      <div
        className="smooth-slider-thumb"
        style={{ left: `${pct}%` }}
      />
    </div>
  );
}

export default function ControlDeck({
  brightness,
  effect,
  speed,
  onBrightnessDrag,
  onBrightnessRelease,
  onEffectChange,
  onSpeedDrag,
  onSpeedRelease,
}) {
  const [category, setCategory] = useState('all');

  const visibleEffects =
    category === 'all'
      ? EFFECT_OPTIONS
      : EFFECT_OPTIONS.filter((item) => item.category === category);

  return (
    <div className="controls-column">
      {/* Brightness & Speed */}
      <div className="panel-card faders-card">
        <div className="fader-block">
          <div className="fader-head">
            <div className="fader-title">
              <SunMedium size={17} className="panel-icon" />
              <span>Brightness</span>
            </div>
            <span className="fader-badge mono">{brightness}%</span>
          </div>

          <SmoothSlider
            min={0}
            max={100}
            value={brightness}
            accentColor="linear-gradient(90deg, #0099ff, #00d9ff)"
            ariaLabel="Brightness"
            onDrag={onBrightnessDrag}
            onRelease={onBrightnessRelease}
          />
          <div className="fader-scale">
            <span>0%</span>
            <span>50%</span>
            <span>100%</span>
          </div>
        </div>

        <div className="fader-divider" />

        <div className="fader-block">
          <div className="fader-head">
            <div className="fader-title">
              <Gauge size={17} className="panel-icon" />
              <span>Transition Speed</span>
            </div>
            <div className="speed-right">
              <div className="speed-pills">
                {SPEED_PRESETS.map((sp) => (
                  <button
                    key={sp.label}
                    type="button"
                    className={`speed-pill ${Math.abs(speed - sp.value) <= 6 ? 'active' : ''}`}
                    onClick={() => onSpeedRelease(sp.value)}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
              <span className="fader-badge mono">{speed} ms</span>
            </div>
          </div>

          <SmoothSlider
            min={5}
            max={200}
            value={speed}
            accentColor="linear-gradient(90deg, #2fe68a, #00d9ff)"
            ariaLabel="Transition Speed"
            onDrag={onSpeedDrag}
            onRelease={onSpeedRelease}
          />
          <div className="fader-scale">
            <span>Fast (5 ms)</span>
            <span>Slow (200 ms)</span>
          </div>
        </div>
      </div>

      {/* Transition Mode */}
      <div className="panel-card">
        <div className="panel-head stack-sm">
          <h2>Transition Mode</h2>
          <div className="cat-tabs">
            {EFFECT_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`cat-pill ${category === c.id ? 'active' : ''}`}
                onClick={() => setCategory(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <div className="effect-grid">
          {visibleEffects.map((item) => {
            const active = effect === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`effect-tile ${active ? 'active' : ''}`}
                onClick={() => onEffectChange(item.id)}
              >
                <div className={`effect-preview-bar effect-${item.id}`} />
                <span className="effect-name">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
