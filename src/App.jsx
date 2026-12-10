import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Power } from 'lucide-react';
import ControlDeck from './components/ControlDeck';
import RealisticLedStrip from './components/RealisticLedStrip';
import SmoothColorPalette from './components/SmoothColorPalette';
import { DEFAULT_CONNECTION } from './constants/mqttConfig';
import { createSmoothDispatcher, LedTransport } from './services/ledTransport';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from './utils/colorMath';

export default function App() {
  const [power, setPower] = useState(true);
  const [hsv, setHsv] = useState({ h: 0, s: 100, v: 100 });
  const [brightness, setBrightness] = useState(50);
  const [effect, setEffect] = useState('solid');
  const [speed, setSpeed] = useState(30);
  const [firmwareNotice, setFirmwareNotice] = useState('');

  const [connStatus, setConnStatus] = useState({
    state: 'connecting',
    label: 'Connecting...',
    mqttConnected: false,
  });

  const isInteractingRef = useRef(false);
  const pendingEffectRef = useRef({ id: null, at: 0 });
  const transportRef = useRef(null);

  const colorDispatcher = useMemo(() => createSmoothDispatcher(70), []);
  const brightnessDispatcher = useMemo(() => createSmoothDispatcher(70), []);
  const speedDispatcher = useMemo(() => createSmoothDispatcher(70), []);

  const rgb = useMemo(() => hsvToRgb(hsv.h, hsv.s, hsv.v), [hsv]);
  const hex = useMemo(() => rgbToHex(rgb.r, rgb.g, rgb.b), [rgb]);

  const applyRemoteStatus = useCallback((data) => {
    if (isInteractingRef.current) return;
    if (typeof data.power === 'boolean') setPower(data.power);
    if (typeof data.brightness === 'number') setBrightness(data.brightness);
    if (typeof data.speed === 'number') setSpeed(data.speed);

    if (typeof data.effect === 'string') {
      const pending = pendingEffectRef.current;
      const recentlySent = pending.id && Date.now() - pending.at < 2000;
      if (recentlySent && data.effect !== pending.id) {
        // ESP8266 rejected an effect because old firmware is still flashed
        setFirmwareNotice(
          `Hardware kept "${data.effect}" instead of "${pending.id}". Flash the updated firmware/esp8266_led_controller.ino to unlock all 17 transitions on your strip.`
        );
        pendingEffectRef.current = { id: null, at: 0 };
      } else {
        if (data.effect === pending.id) {
          setFirmwareNotice('');
          pendingEffectRef.current = { id: null, at: 0 };
        }
        setEffect(data.effect);
      }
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
      onLog: () => {},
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
      transport.disconnect();
    };
  }, [applyRemoteStatus, brightnessDispatcher, colorDispatcher, speedDispatcher]);

  const handleColorDrag = (nextHsv) => {
    isInteractingRef.current = true;
    setHsv(nextHsv);
    setEffect('solid');
    const nextRgb = hsvToRgb(nextHsv.h, nextHsv.s, nextHsv.v);
    const nextHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
    colorDispatcher.send(() => {
      transportRef.current?.sendColor(nextHex);
    }, false);
  };

  const handleColorRelease = (nextHsv) => {
    setHsv(nextHsv);
    setEffect('solid');
    const nextRgb = hsvToRgb(nextHsv.h, nextHsv.s, nextHsv.v);
    const nextHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
    colorDispatcher.send(() => {
      transportRef.current?.sendColor(nextHex);
    }, true);
    setTimeout(() => {
      isInteractingRef.current = false;
    }, 120);
  };

  const handlePresetSelect = (hexCode) => {
    const parsed = hexToRgb(hexCode);
    if (!parsed) return;
    setHsv(rgbToHsv(parsed.r, parsed.g, parsed.b));
    setEffect('solid');
    colorDispatcher.send(() => {
      transportRef.current?.sendColor(hexCode);
    }, true);
  };

  const handleTogglePower = () => {
    const nextPower = !power;
    setPower(nextPower);
    transportRef.current?.sendPower(nextPower);
  };

  const handleBrightnessDrag = (val) => {
    isInteractingRef.current = true;
    setBrightness(val);
    brightnessDispatcher.send(() => {
      transportRef.current?.sendBrightness(val);
    }, false);
  };

  const handleBrightnessRelease = (val) => {
    setBrightness(val);
    brightnessDispatcher.send(() => {
      transportRef.current?.sendBrightness(val);
    }, true);
    setTimeout(() => {
      isInteractingRef.current = false;
    }, 120);
  };

  const handleEffectChange = (nextEffect) => {
    setFirmwareNotice('');
    pendingEffectRef.current = { id: nextEffect, at: Date.now() };
    setEffect(nextEffect);
    if (!power) {
      setPower(true);
      transportRef.current?.sendPower(true);
    }
    transportRef.current?.sendEffect(nextEffect);
  };

  const handleSpeedDrag = (val) => {
    isInteractingRef.current = true;
    setSpeed(val);
    speedDispatcher.send(() => {
      transportRef.current?.sendSpeed(val);
    }, false);
  };

  const handleSpeedRelease = (val) => {
    setSpeed(val);
    speedDispatcher.send(() => {
      transportRef.current?.sendSpeed(val);
    }, true);
    setTimeout(() => {
      isInteractingRef.current = false;
    }, 120);
  };

  return (
    <div className="app-shell">
      <div className="sticky-top">
        <header className="topbar">
          <div className="brand">
            <div className={`conn-dot ${connStatus.mqttConnected ? 'online' : ''}`} />
            <div>
              <h1>LED Studio</h1>
              <p className="conn-sub">
                {connStatus.mqttConnected ? 'MQTT Connected' : connStatus.label}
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
            onBrightnessDrag={handleBrightnessDrag}
            onBrightnessRelease={handleBrightnessRelease}
            onEffectChange={handleEffectChange}
            onSpeedDrag={handleSpeedDrag}
            onSpeedRelease={handleSpeedRelease}
          />
        </section>
      </main>
    </div>
  );
}
