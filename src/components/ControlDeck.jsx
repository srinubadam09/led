import React, { useRef, useState } from 'react';
import { Gauge, Pipette, Plus, SunMedium, Trash2 } from 'lucide-react';
import {
  CUSTOM_STYLES,
  EFFECT_CATEGORIES,
  EFFECT_OPTIONS,
} from '../constants/mqttConfig';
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
      <div className="smooth-slider-thumb" style={{ left: `${pct}%` }} />
    </div>
  );
}

export default function ControlDeck({
  brightness,
  effect,
  speed,
  wheelHex,
  customTransitions,
  onBrightnessDrag,
  onBrightnessRelease,
  onEffectChange,
  onSpeedDrag,
  onSpeedRelease,
  onSaveCustomTransition,
  onDeleteCustomTransition,
}) {
  const [category, setCategory] = useState('all');
  const [draftName, setDraftName] = useState('');
  const [draftStyle, setDraftStyle] = useState('wave');
  const [draftColors, setDraftColors] = useState(['FF0077', '5500FF', '00F0FF']);

  const buildPayload = (style, colors) =>
    `custom:${style}:${colors[0]}:${colors[1]}:${colors[2]}`;

  const updateDraftColor = (idx, hex6, preview = true) => {
    const clean = hex6.replace(/^#/, '').toUpperCase();
    const next = draftColors.map((c, i) => (i === idx ? clean : c));
    setDraftColors(next);
    if (preview) {
      onEffectChange(buildPayload(draftStyle, next));
    }
  };

  const handleStylePick = (styleId) => {
    setDraftStyle(styleId);
    onEffectChange(buildPayload(styleId, draftColors));
  };

  const handleSaveCustom = (e) => {
    e.preventDefault();
    const styleLabel =
      CUSTOM_STYLES.find((s) => s.id === draftStyle)?.label || 'Custom';
    const label = draftName.trim() || `My ${styleLabel}`;
    const payload = buildPayload(draftStyle, draftColors);
    onSaveCustomTransition({
      id: `user_${Date.now()}`,
      label,
      payload,
      colors: [...draftColors],
    });
    onEffectChange(payload);
    setDraftName('');
  };

  const visibleBuiltIn =
    category === 'all'
      ? EFFECT_OPTIONS
      : category === 'custom'
      ? []
      : EFFECT_OPTIONS.filter((item) => item.category === category);

  const visibleCustom =
    category === 'all' || category === 'custom' ? customTransitions : [];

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

        {category === 'custom' && (
          <form className="custom-builder" onSubmit={handleSaveCustom}>
            <div className="custom-builder-row">
              <span className="builder-label">1. Motion Style</span>
              <div className="custom-style-pills">
                {CUSTOM_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    className={`style-pill ${draftStyle === st.id ? 'active' : ''}`}
                    onClick={() => handleStylePick(st.id)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="custom-builder-row">
              <span className="builder-label">2. Pick 3 Colors (tap swatch or grab Wheel)</span>
              <div className="custom-color-slots">
                {draftColors.map((hexVal, idx) => (
                  <div key={idx} className="color-slot">
                    <label className="slot-swatch-wrap" title={`Pick Color ${idx + 1}`}>
                      <input
                        type="color"
                        value={`#${hexVal}`}
                        onChange={(e) => updateDraftColor(idx, e.target.value, true)}
                      />
                      <span
                        className="slot-swatch"
                        style={{ backgroundColor: `#${hexVal}` }}
                      />
                      <span className="slot-hex mono">#{hexVal}</span>
                    </label>
                    <button
                      type="button"
                      className="use-wheel-btn"
                      onClick={() => updateDraftColor(idx, wheelHex, true)}
                      title="Use current Color Wheel color"
                    >
                      <Pipette size={12} />
                      <span>Wheel</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="custom-save-row">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Name (e.g. Diwali Gold)"
                maxLength={24}
                className="custom-name-input"
              />
              <button type="submit" className="save-custom-btn">
                <Plus size={15} />
                <span>Save &amp; Run</span>
              </button>
            </div>
          </form>
        )}

        <div className="effect-grid">
          {visibleCustom.map((item) => {
            const active = effect === item.payload;
            return (
              <div
                key={item.id}
                className={`effect-tile custom-tile ${active ? 'active' : ''}`}
              >
                <button
                  type="button"
                  className="custom-tile-main"
                  onClick={() => onEffectChange(item.payload)}
                >
                  <div
                    className="effect-preview-bar"
                    style={{
                      background: `linear-gradient(90deg, #${item.colors[0]}, #${item.colors[1]}, #${item.colors[2]})`,
                    }}
                  />
                  <span className="effect-name">{item.label}</span>
                </button>
                <button
                  type="button"
                  className="delete-custom-btn"
                  aria-label={`Delete ${item.label}`}
                  onClick={() => onDeleteCustomTransition(item.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })}

          {visibleBuiltIn.map((item) => {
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

        {category === 'custom' && visibleCustom.length === 0 && (
          <p className="custom-empty-hint">
            Build your own transition above and hit <strong>Save &amp; Run</strong> — it will appear here and run on your ESP8266 strip without re-flashing.
          </p>
        )}
      </div>
    </div>
  );
}
