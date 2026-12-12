import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Power, Sparkles } from 'lucide-react';
import ControlDeck from './components/ControlDeck';
import LedScenePanel from './components/LedScenePanel';
import RealisticLedStrip from './components/RealisticLedStrip';
import SmoothColorPalette from './components/SmoothColorPalette';
import { DEFAULT_CONNECTION, DEFAULT_SCENE, MAX_LED_COUNT } from './constants/mqttConfig';
import { createSmoothDispatcher, LedTransport } from './services/ledTransport';
import { clamp, hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from './utils/colorMath';

const STATUS_ECHO_GRACE_MS = 1600;
const CUSTOM_STORAGE_KEY = 'lumina300_custom_transitions_v1';

function loadSavedTransitions() {
  try {
    const raw = localStorage.getItem(CUSTOM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [power, setPower] = useState(true);
  const [hsv, setHsv] = useState(() => rgbToHsv(255, 89, 9));
  const [brightness, setBrightness] = useState(50);
  const [effect, setEffect] = useState('solid');
  const [speed, setSpeed] = useState(30);
  const [scene, setScene] = useState(DEFAULT_SCENE);
  const [customTransitions, setCustomTransitions] = useState(loadSavedTransitions);
  const [firmwareNotice, setFirmwareNotice] = useState('');

  const [connStatus, setConnStatus] = useState({
    state: 'connecting',
    label: 'Connecting...',
    mqttConnected: false,
  });

  const lastInteractionAtRef = useRef(0);
  const isDraggingRef = useRef(false);
  const pendingEffectRef = useRef({ id: null, at: 0 });
  const transportRef = useRef(null);

  const colorDispatcher = useMemo(() => createSmoothDispatcher(90), []);
  const brightnessDispatcher = useMemo(() => createSmoothDispatcher(90), []);
  const speedDispatcher = useMemo(() => createSmoothDispatcher(90), []);
  const sceneDispatcher = useMemo(() => createSmoothDispatcher(120), []);

  const rgb = useMemo(() => hsvToRgb(hsv.h, hsv.s, hsv.v), [hsv]);
  const hex = useMemo(() => rgbToHex(rgb.r, rgb.g, rgb.b), [rgb]);
  const activeColorCss = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;

  const markInteraction = useCallback((dragging = false) => {
    isDraggingRef.current = dragging;
    lastInteractionAtRef.current = Date.now();
  }, []);

  const applyRemoteStatus = useCallback((data) => {
    const pending = pendingEffectRef.current;
    const recentlySentEffect = pending.id && Date.now() - pending.at < 2500;

    if (recentlySentEffect && typeof data.effect === 'string') {
      if (data.effect !== pending.id) {
        setFirmwareNotice(
          `Hardware kept "${data.effect}" instead of "${pending.id}". Flash the updated firmware/esp8266_led_controller.ino for custom transitions and parameterized LED scenes.`
        );
        pendingEffectRef.current = { id: null, at: 0 };
        setEffect(data.effect);
      } else {
        setFirmwareNotice('');
        pendingEffectRef.current = { id: null, at: 0 };
      }
    }

    if (
      isDraggingRef.current ||
      Date.now() - lastInteractionAtRef.current < STATUS_ECHO_GRACE_MS
    ) {
      return;
    }

    if (typeof data.power === 'boolean') setPower(data.power);
    if (typeof data.brightness === 'number') setBrightness(data.brightness);
    if (typeof data.speed === 'number') setSpeed(data.speed);
    if (typeof data.effect === 'string') setEffect(data.effect);

    if (typeof data.ledCount === 'number') {
      const c = clamp(data.ledCount, 1, MAX_LED_COUNT);
      const s = clamp(data.startLed ?? 1, 1, c);
      const e = clamp(data.endLed ?? c, s, c);
      setScene({ ledCount: c, startLed: s, endLed: e });
    }

    if (
      typeof data.red === 'number' &&
      typeof data.green === 'number' &&
      typeof data.blue === 'number'
    ) {
      setHsv(rgbToHsv(data.red, data.green, data.blue));
    } else if (typeof data.color === 'string') {
      const parsed = hexToRgb(data.color);
      if (parsed) setHsv(rgbToHsv(parsed.r, parsed.g, parsed.b));
    }
  }, []);

  useEffect(() => {
    const transport = new LedTransport({
      onStatus: applyRemoteStatus,
      onLog: () => { },
      onConnectionChange: setConnStatus,
    });
    transportRef.current = transport;
    transport.connectBridge({
      tcpHost: DEFAULT_CONNECTION.tcpHost,
      tcpPort: DEFAULT_CONNECTION.tcpPort,
      username: DEFAULT_CONNECTION.mqttUser,
      password: DEFAULT_CONNECTION.mqttPassword,
    });

    return () => {
      colorDispatcher.cancel();
      brightnessDispatcher.cancel();
      speedDispatcher.cancel();
      sceneDispatcher.cancel();
      transport.disconnect();
    };
  }, [applyRemoteStatus, brightnessDispatcher, colorDispatcher, sceneDispatcher, speedDispatcher]);

  const handleColorDrag = useCallback(
    (nextHsv) => {
      markInteraction(true);
      setHsv(nextHsv);
      setEffect('solid');
      const nextRgb = hsvToRgb(nextHsv.h, nextHsv.s, nextHsv.v);
      const nextHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
      colorDispatcher.send(() => {
        transportRef.current?.sendColor(nextHex);
      }, false);
    },
    [colorDispatcher, markInteraction]
  );

  const handleColorRelease = useCallback(
    (nextHsv) => {
      markInteraction(false);
      setHsv(nextHsv);
      setEffect('solid');
      const nextRgb = hsvToRgb(nextHsv.h, nextHsv.s, nextHsv.v);
      const nextHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
      colorDispatcher.send(() => {
        transportRef.current?.sendColor(nextHex);
      }, true);
    },
    [colorDispatcher, markInteraction]
  );

  const handlePresetSelect = useCallback(
    (hexCode) => {
      const parsed = hexToRgb(hexCode);
      if (!parsed) return;
      markInteraction(false);
      setHsv(rgbToHsv(parsed.r, parsed.g, parsed.b));
      setEffect('solid');
      colorDispatcher.send(() => {
        transportRef.current?.sendColor(hexCode);
      }, true);
    },
    [colorDispatcher, markInteraction]
  );

  const handleTogglePower = useCallback(() => {
    markInteraction(false);
    setPower((prev) => {
      const next = !prev;
      transportRef.current?.sendPower(next);
      return next;
    });
  }, [markInteraction]);

  const handleBrightnessDrag = useCallback(
    (val) => {
      markInteraction(true);
      setBrightness(val);
      brightnessDispatcher.send(() => {
        transportRef.current?.sendBrightness(val);
      }, false);
    },
    [brightnessDispatcher, markInteraction]
  );

  const handleBrightnessRelease = useCallback(
    (val) => {
      markInteraction(false);
      setBrightness(val);
      brightnessDispatcher.send(() => {
        transportRef.current?.sendBrightness(val);
      }, true);
    },
    [brightnessDispatcher, markInteraction]
  );

  const handleEffectChange = useCallback(
    (nextEffect) => {
      markInteraction(false);
      setFirmwareNotice('');
      pendingEffectRef.current = { id: nextEffect, at: Date.now() };
      setEffect(nextEffect);
      if (!power) {
        setPower(true);
        transportRef.current?.sendPower(true);
      }
      transportRef.current?.sendEffect(nextEffect);
    },
    [markInteraction, power]
  );

  const handleSpeedDrag = useCallback(
    (val) => {
      markInteraction(true);
      setSpeed(val);
      speedDispatcher.send(() => {
        transportRef.current?.sendSpeed(val);
      }, false);
    },
    [markInteraction, speedDispatcher]
  );

  const handleSpeedRelease = useCallback(
    (val) => {
      markInteraction(false);
      setSpeed(val);
      speedDispatcher.send(() => {
        transportRef.current?.sendSpeed(val);
      }, true);
    },
    [markInteraction, speedDispatcher]
  );

  const handleSceneCommit = useCallback(
    (nextScene) => {
      markInteraction(false);
      setScene(nextScene);
      sceneDispatcher.send(() => {
        transportRef.current?.sendScene(nextScene);
      }, true);
    },
    [markInteraction, sceneDispatcher]
  );

  const handleSaveCustomTransition = useCallback((item) => {
    setCustomTransitions((prev) => {
      const next = [item, ...prev.filter((p) => p.payload !== item.payload)];
      try {
        localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  const handleDeleteCustomTransition = useCallback((id) => {
    setCustomTransitions((prev) => {
      const next = prev.filter((p) => p.id !== id);
      try {
        localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  return (
    <div
      className="app-shell"
      style={{
        '--active-rgb': `${rgb.r}, ${rgb.g}, ${rgb.b}`,
      }}
    >
      <div
        className="page-ambient-aura"
        style={{
          opacity: power ? 0.85 : 0.15,
          background: `radial-gradient(ellipse 70% 50% at 50% 0%, rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.18), transparent 72%)`,
        }}
      />
      <div className="sticky-top">
        <header className="topbar">
          <div className="brand">
            <div className="brand-mark">
              <Sparkles size={16} />
            </div>
            <div>
              <h1>Welcome to Badam&apos;s Zone</h1>
              <p className="conn-sub">
                <span className={`conn-dot inline ${connStatus.mqttConnected ? 'online' : ''}`} />
                {connStatus.mqttConnected ? 'Live · Strip Ready' : connStatus.label}
              </p>
            </div>
          </div>

          <button
            type="button"
            className={`power-toggle ${power ? 'on' : 'off'}`}
            onClick={handleTogglePower}
          >
            <Power size={18} />
            <span>{power ? 'ON' : 'OFF'}</span>
          </button>
        </header>

        <RealisticLedStrip
          power={power}
          red={rgb.r}
          green={rgb.g}
          blue={rgb.b}
          brightness={brightness}
          effect={effect}
          speed={speed}
          ledCount={scene.ledCount}
          startLed={scene.startLed}
          endLed={scene.endLed}
        />
      </div>

      {firmwareNotice && (
        <div className="notice-banner" role="status">
          <AlertTriangle size={16} />
          <span>{firmwareNotice}</span>
          <button type="button" onClick={() => setFirmwareNotice('')}>
            Dismiss
          </button>
        </div>
      )}

      <main className="studio-main">
        <section className="workspace-grid">
          <SmoothColorPalette
            hsv={hsv}
            rgb={rgb}
            hex={hex}
            power={power}
            onColorDrag={handleColorDrag}
            onColorRelease={handleColorRelease}
            onPresetSelect={handlePresetSelect}
          />

          <ControlDeck
            brightness={brightness}
            effect={effect}
            speed={speed}
            wheelHex={hex}
            activeColorCss={activeColorCss}
            customTransitions={customTransitions}
            onBrightnessDrag={handleBrightnessDrag}
            onBrightnessRelease={handleBrightnessRelease}
            onEffectChange={handleEffectChange}
            onSpeedDrag={handleSpeedDrag}
            onSpeedRelease={handleSpeedRelease}
            onSaveCustomTransition={handleSaveCustomTransition}
            onDeleteCustomTransition={handleDeleteCustomTransition}
          />
        </section>

        <LedScenePanel
          scene={scene}
          activeColorCss={activeColorCss}
          onSceneChange={setScene}
          onSceneCommit={handleSceneCommit}
        />
      </main>
    </div>
  );
}
