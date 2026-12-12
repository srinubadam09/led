import React, { useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { MAX_LED_COUNT } from '../constants/mqttConfig';
import { clamp } from '../utils/colorMath';

const COUNT_PRESETS = [60, 144, 150, 300, 450, 600];

export default function LedScenePanel({
  scene,
  activeColorCss,
  onSceneChange,
  onSceneCommit,
}) {
  const [expanded, setExpanded] = useState(false);
  const { ledCount, startLed, endLed } = scene;
  const activeCount = Math.max(1, endLed - startLed + 1);

  const leftPct = ((startLed - 1) / Math.max(1, ledCount)) * 100;
  const widthPct = (activeCount / Math.max(1, ledCount)) * 100;

  const applyUpdate = (nextCount, nextStart, nextEnd, commit = false) => {
    const c = clamp(Math.round(nextCount || 1), 1, MAX_LED_COUNT);
    const s = clamp(Math.round(nextStart || 1), 1, c);
    const e = clamp(Math.round(nextEnd || c), s, c);
    const next = { ledCount: c, startLed: s, endLed: e };
    if (commit) onSceneCommit(next);
    else onSceneChange(next);
  };

  return (
    <section className="panel-card scene-card">
      <button
        type="button"
        className="scene-toggle-header"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <div className="scene-title-wrap">
          <SlidersHorizontal size={16} className="panel-icon" />
          <div>
            <h2>LED Strip Range &amp; Length</h2>
            <p className="scene-summary mono">
              Lit {startLed}–{endLed} ({activeCount} of {ledCount} LEDs)
            </p>
          </div>
        </div>

        <div className="scene-header-right">
          <div className="mini-zone-bar" aria-hidden="true">
            <div
              className="mini-zone-active"
              style={{
                left: `${leftPct}%`,
                width: `${widthPct}%`,
                background: activeColorCss || 'var(--accent-cyan)',
              }}
            />
          </div>
          <span className="scene-chevron">
            {expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="scene-body">
          <div className="scene-block">
            <div className="scene-block-head">
              <span>Total Strip LEDs (1–{MAX_LED_COUNT})</span>
              <input
                type="number"
                min={1}
                max={MAX_LED_COUNT}
                value={ledCount}
                onChange={(e) =>
                  applyUpdate(
                    Number(e.target.value),
                    startLed,
                    Math.min(endLed, Number(e.target.value) || 1),
                    true
                  )
                }
                className="scene-num-input mono"
                aria-label="Total Strip LEDs"
              />
            </div>

            <div className="scene-presets">
              {COUNT_PRESETS.map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  className={`scene-pill ${ledCount === cnt ? 'active' : ''}`}
                  onClick={() => applyUpdate(cnt, 1, cnt, true)}
                >
                  {cnt} LEDs
                </button>
              ))}
            </div>
          </div>

          <div className="fader-divider" />

          <div className="scene-block">
            <div className="scene-block-head">
              <span>Active Lit Segment</span>
              <span className="fader-badge mono">
                {startLed} → {endLed}
              </span>
            </div>

            <div className="scene-range-inputs">
              <label className="range-field">
                <span>Start LED</span>
                <input
                  type="number"
                  min={1}
                  max={endLed}
                  value={startLed}
                  onChange={(e) =>
                    applyUpdate(ledCount, Number(e.target.value), endLed, true)
                  }
                  className="scene-num-input mono"
                />
              </label>
              <label className="range-field">
                <span>End LED</span>
                <input
                  type="number"
                  min={startLed}
                  max={ledCount}
                  value={endLed}
                  onChange={(e) =>
                    applyUpdate(ledCount, startLed, Number(e.target.value), true)
                  }
                  className="scene-num-input mono"
                />
              </label>
            </div>

            <div className="scene-presets">
              <button
                type="button"
                className={`scene-pill ${startLed === 1 && endLed === ledCount ? 'active' : ''}`}
                onClick={() => applyUpdate(ledCount, 1, ledCount, true)}
              >
                Full Strip
              </button>
              <button
                type="button"
                className="scene-pill"
                onClick={() =>
                  applyUpdate(ledCount, 1, Math.max(1, Math.floor(ledCount / 2)), true)
                }
              >
                First Half
              </button>
              <button
                type="button"
                className="scene-pill"
                onClick={() =>
                  applyUpdate(ledCount, Math.max(1, Math.floor(ledCount / 2) + 1), ledCount, true)
                }
              >
                Second Half
              </button>
              <button
                type="button"
                className="scene-pill"
                onClick={() =>
                  applyUpdate(
                    ledCount,
                    Math.max(1, Math.floor(ledCount * 0.25) + 1),
                    Math.max(1, Math.floor(ledCount * 0.75)),
                    true
                  )
                }
              >
                Center 50%
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
