import React, { useState } from 'react';
import { Gauge, SunMedium } from 'lucide-react';
import { EFFECT_CATEGORIES, EFFECT_OPTIONS } from '../constants/mqttConfig';

const SPEED_PRESETS = [
  { label: 'Fast', value: 12 },
  { label: 'Normal', value: 35 },
  { label: 'Slow', value: 110 },
];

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
      {/* Brightness & Speed First on Mobile-Friendly Flow */}
      <div className="panel-card faders-card">
        <div className="fader-block">
          <div className="fader-head">
            <div className="fader-title">
              <SunMedium size={17} className="panel-icon" />
              <span>Brightness</span>
            </div>
            <span className="fader-badge mono">{brightness}%</span>
          </div>

          <input
            type="range"
            min="0"
            max="100"
            value={brightness}
            className="studio-range"
            style={{
              background: `linear-gradient(90deg, #00d9ff ${brightness}%, #1f2737 ${brightness}%)`,
            }}
            onChange={(e) => onBrightnessDrag(Number(e.target.value))}
            onPointerUp={(e) => onBrightnessRelease(Number(e.target.value))}
            onTouchEnd={(e) => onBrightnessRelease(Number(e.target.value))}
            onKeyUp={(e) => onBrightnessRelease(Number(e.target.value))}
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

          <input
            type="range"
            min="5"
            max="200"
            value={speed}
            className="studio-range"
            style={{
              background: `linear-gradient(90deg, #2fe68a ${((speed - 5) / 195) * 100}%, #1f2737 ${((speed - 5) / 195) * 100}%)`,
            }}
            onChange={(e) => onSpeedDrag(Number(e.target.value))}
            onPointerUp={(e) => onSpeedRelease(Number(e.target.value))}
            onTouchEnd={(e) => onSpeedRelease(Number(e.target.value))}
            onKeyUp={(e) => onSpeedRelease(Number(e.target.value))}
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
