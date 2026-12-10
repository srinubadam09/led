import React, { useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Info,
  Radio,
  Server,
  Terminal,
  Trash2,
  Wifi,
} from 'lucide-react';
import { MQTT_TOPICS } from '../constants/mqttConfig';

export default function ConnectionAndTelemetry({
  config,
  connStatus,
  logs,
  onApplyConfig,
  onClearLogs,
}) {
  const [draft, setDraft] = useState(config);
  const [showSetupHelp, setShowSetupHelp] = useState(false);

  const handleConnect = (modeOverride) => {
    const next = { ...draft, mode: modeOverride || draft.mode };
    setDraft(next);
    onApplyConfig(next);
  };

  return (
    <section className="telemetry-grid">
      {/* Connection & Hardware Config Card */}
      <div className="panel-card connection-card">
        <div className="panel-header compact">
          <div className="panel-title-wrap">
            <Radio size={17} className="panel-icon" />
            <div>
              <h3>Hardware Link & Transport</h3>
              <p className="panel-subtitle">
                Wi-Fi SSID: <span className="mono">chinnu</span> · Broker:{' '}
                <span className="mono">35.154.62.193</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            className="help-toggle-btn"
            onClick={() => setShowSetupHelp((v) => !v)}
          >
            <Info size={14} />
            <span>Broker Setup</span>
            {showSetupHelp ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        <div className="mode-switcher">
          {[
            { id: 'bridge', label: 'MQTT TCP (1883)', icon: Server },
            { id: 'mqtt', label: 'MQTT WebSocket', icon: Radio },
            { id: 'http', label: 'ESP8266 HTTP', icon: Wifi },
            { id: 'demo', label: 'Simulator', icon: Activity },
          ].map((m) => {
            const Icon = m.icon;
            const active = draft.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`mode-pill ${active ? 'active' : ''}`}
                onClick={() => handleConnect(m.id)}
              >
                <Icon size={14} />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {draft.mode === 'bridge' && (
          <div className="config-form">
            <div className="field-row">
              <label className="field">
                <span>MQTT Broker Host (mqtt://)</span>
                <input
                  type="text"
                  className="mono"
                  value={draft.tcpHost}
                  onChange={(e) =>
                    setDraft({ ...draft, tcpHost: e.target.value })
                  }
                  placeholder="35.154.62.193"
                />
              </label>
              <label className="field">
                <span>TCP Port</span>
                <input
                  type="number"
                  className="mono"
                  value={draft.tcpPort}
                  onChange={(e) =>
                    setDraft({ ...draft, tcpPort: e.target.value })
                  }
                  placeholder="1883"
                />
              </label>
            </div>
            <button
              type="button"
              className="connect-action-btn"
              onClick={() => handleConnect('bridge')}
            >
              Connect to mqtt://{draft.tcpHost}:{draft.tcpPort}
            </button>
          </div>
        )}

        {draft.mode === 'mqtt' && (
          <div className="config-form">
            <label className="field">
              <span>MQTT WebSocket URL</span>
              <input
                type="text"
                className="mono"
                value={draft.brokerUrl}
                onChange={(e) =>
                  setDraft({ ...draft, brokerUrl: e.target.value })
                }
                placeholder="ws://35.154.62.193:9001"
              />
            </label>
            <div className="field-row">
              <label className="field">
                <span>Username (optional)</span>
                <input
                  type="text"
                  value={draft.mqttUser}
                  onChange={(e) =>
                    setDraft({ ...draft, mqttUser: e.target.value })
                  }
                  placeholder="Optional"
                />
              </label>
              <label className="field">
                <span>Password (optional)</span>
                <input
                  type="password"
                  value={draft.mqttPassword}
                  onChange={(e) =>
                    setDraft({ ...draft, mqttPassword: e.target.value })
                  }
                  placeholder="Optional"
                />
              </label>
            </div>
            <button
              type="button"
              className="connect-action-btn"
              onClick={() => handleConnect('mqtt')}
            >
              Connect to MQTT Broker
            </button>
          </div>
        )}

        {draft.mode === 'http' && (
          <div className="config-form">
            <label className="field">
              <span>ESP8266 Local HTTP Base URL</span>
              <input
                type="text"
                className="mono"
                value={draft.httpHost}
                onChange={(e) =>
                  setDraft({ ...draft, httpHost: e.target.value })
                }
                placeholder="http://192.168.1.105"
              />
            </label>
            <button
              type="button"
              className="connect-action-btn"
              onClick={() => handleConnect('http')}
            >
              Sync with ESP8266 IP
            </button>
          </div>
        )}

        {draft.mode === 'demo' && (
          <div className="demo-banner">
            <strong>Simulator Active:</strong> Every slider, color wheel drag,
            and effect switch previews identically on the 300-LED strip and logs
            exact MQTT payloads (<span className="mono">retain: false</span>).
            Switch to <strong>MQTT (WebSocket)</strong> when your broker is
            reachable.
          </div>
        )}

        {showSetupHelp && (
          <div className="setup-help-box">
            <p>
              <strong>Mosquitto WebSocket Note:</strong> ESP8266 uses TCP port{' '}
              <code>1883</code>, while browsers connect over WebSockets (port{' '}
              <code>9001</code>). Add these lines to{' '}
              <code>mosquitto.conf</code>:
            </p>
            <pre className="mono">
{`listener 1883
allow_anonymous true

listener 9001
protocol websockets
allow_anonymous true`}
            </pre>
            <p style={{ marginTop: '8px' }}>
              Updated Arduino sketch with Wi-Fi <code>chinnu</code> is saved in{' '}
              <code>firmware/esp8266_led_controller.ino</code>.
            </p>
          </div>
        )}

        <div className="topic-reference">
          <div className="ref-title">Configured MQTT Contract</div>
          <div className="ref-grid mono">
            <span>{MQTT_TOPICS.power}</span>
            <span>ON / OFF (retain: false)</span>
            <span>{MQTT_TOPICS.color}</span>
            <span>RRGGBB (retain: false)</span>
            <span>{MQTT_TOPICS.brightness}</span>
            <span>0–100 (retain: false)</span>
            <span>{MQTT_TOPICS.effect}</span>
            <span>solid | rainbow | running | wipe</span>
            <span>{MQTT_TOPICS.speed}</span>
            <span>5–200 ms (retain: false)</span>
            <span>{MQTT_TOPICS.clear}</span>
            <span>1 (retain: false)</span>
            <span>{MQTT_TOPICS.status}</span>
            <span>JSON state (retain: true)</span>
          </div>
        </div>
      </div>

      {/* Live MQTT Packet Stream Inspector */}
      <div className="panel-card log-card">
        <div className="panel-header compact">
          <div className="panel-title-wrap">
            <Terminal size={17} className="panel-icon" />
            <div>
              <h3>Live MQTT Packet Inspector</h3>
              <p className="panel-subtitle">{connStatus.label}</p>
            </div>
          </div>

          <button
            type="button"
            className="icon-clear-btn"
            onClick={onClearLogs}
            title="Clear packet log"
          >
            <Trash2 size={14} />
          </button>
        </div>

        <div className="packet-console mono">
          {logs.length === 0 ? (
            <div className="packet-empty">
              Move the color palette or toggle a control to inspect outgoing
              MQTT frames...
            </div>
          ) : (
            logs.map((entry) => (
              <div key={entry.id} className={`packet-line dir-${entry.direction}`}>
                <span className="pkt-time">{entry.time}</span>
                <span className="pkt-dir">
                  {entry.direction === 'out'
                    ? 'PUB'
                    : entry.direction === 'in'
                    ? 'SUB'
                    : entry.direction === 'warn'
                    ? 'ERR'
                    : 'SYS'}
                </span>
                <span className="pkt-topic">{entry.topic}</span>
                <span className="pkt-payload">{entry.payload}</span>
                <span className={`pkt-retain ${entry.retain ? 'yes' : 'no'}`}>
                  retain:{entry.retain ? 'true' : 'false'}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
