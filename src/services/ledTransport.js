import mqtt from 'mqtt';
import { MQTT_TOPICS } from '../constants/mqttConfig';

/**
 * Throttled dispatcher that guarantees immediate leading feedback,
 * rate-limited intermediate updates, and a guaranteed trailing update
 * with the final value when dragging ends.
 */
export function createSmoothDispatcher(delayMs = 75) {
  let lastSentAt = 0;
  let timer = null;
  let pendingFn = null;

  return {
    send(fn, immediate = false) {
      const now = Date.now();
      if (immediate || now - lastSentAt >= delayMs) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        pendingFn = null;
        lastSentAt = now;
        fn();
        return;
      }

      pendingFn = fn;
      if (!timer) {
        const remaining = Math.max(0, delayMs - (now - lastSentAt));
        timer = setTimeout(() => {
          timer = null;
          lastSentAt = Date.now();
          if (pendingFn) {
            const run = pendingFn;
            pendingFn = null;
            run();
          }
        }, remaining);
      }
    },
    flush() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (pendingFn) {
        const run = pendingFn;
        pendingFn = null;
        lastSentAt = Date.now();
        run();
      }
    },
    cancel() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      pendingFn = null;
    },
  };
}

export class LedTransport {
  constructor({ onStatus, onLog, onConnectionChange }) {
    this.client = null;
    this.eventSource = null;
    this.mode = 'bridge';
    this.httpHost = '';
    this.onStatus = onStatus;
    this.onLog = onLog;
    this.onConnectionChange = onConnectionChange;
  }

  connectBridge({ tcpHost, tcpPort, username, password }) {
    this.disconnect();
    this.mode = 'bridge';
    this.onConnectionChange({
      state: 'connecting',
      label: `Connecting via Bridge to mqtt://${tcpHost}:${tcpPort}...`,
      mqttConnected: false,
    });

    const es = new EventSource('/api/events');
    this.eventSource = es;

    es.onmessage = (evt) => {
      if (this.eventSource !== es) return;
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'connection') {
          this.onConnectionChange({
            state: msg.state,
            label: msg.label,
            mqttConnected: Boolean(msg.mqttConnected),
          });
        } else if (msg.type === 'log') {
          this.onLog({
            direction: msg.direction || 'sys',
            topic: msg.topic,
            payload: msg.payload,
            retain: Boolean(msg.retain),
          });
        } else if (msg.type === 'message') {
          this.onLog({
            direction: 'in',
            topic: msg.topic,
            payload: msg.payload,
            retain: Boolean(msg.retain),
          });
          if (msg.topic === MQTT_TOPICS.status) {
            try {
              const parsed = JSON.parse(msg.payload);
              this.onStatus(parsed);
            } catch {
              // Ignore non-JSON payloads
            }
          }
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    es.onerror = () => {
      if (this.eventSource !== es) return;
      this.onConnectionChange({
        state: 'error',
        label: 'Local MQTT Bridge offline (run npm run bridge)',
        mqttConnected: false,
      });
    };

    // Push config to bridge if user customized host/port/auth
    fetch('/api/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host: tcpHost,
        port: Number(tcpPort) || 1883,
        username: username || '',
        password: password || '',
      }),
    }).catch(() => {});
  }

  connectMqtt({ brokerUrl, username, password }) {
    this.disconnect();
    this.mode = 'mqtt';
    this.onConnectionChange({
      state: 'connecting',
      label: `Connecting to ${brokerUrl}...`,
      mqttConnected: false,
    });

    const clientId = `Lumina300_Web_${Math.random().toString(16).slice(2, 8)}`;

    try {
      const opts = {
        clientId,
        clean: true,
        connectTimeout: 6000,
        reconnectPeriod: 4000,
      };
      if (username) opts.username = username;
      if (password) opts.password = password;

      const client = mqtt.connect(brokerUrl, opts);
      this.client = client;

      client.on('connect', () => {
        if (this.client !== client) return;
        this.onConnectionChange({
          state: 'connected',
          label: `MQTT Connected (${brokerUrl})`,
          mqttConnected: true,
        });
        this.onLog({
          direction: 'sys',
          topic: 'MQTT',
          payload: `Connected as ${clientId}`,
          retain: false,
        });

        client.subscribe(MQTT_TOPICS.status, { qos: 0 }, (err) => {
          if (!err) {
            this.onLog({
              direction: 'sys',
              topic: MQTT_TOPICS.status,
              payload: 'Subscribed (awaiting retained status)',
              retain: true,
            });
          }
        });
      });

      client.on('message', (topic, payloadBuffer, packet) => {
        if (this.client !== client) return;
        const text = payloadBuffer.toString();
        this.onLog({
          direction: 'in',
          topic,
          payload: text,
          retain: Boolean(packet?.retain),
        });
        if (topic === MQTT_TOPICS.status) {
          try {
            const parsed = JSON.parse(text);
            this.onStatus(parsed);
          } catch {
            // Ignore malformed status payload
          }
        }
      });

      client.on('reconnect', () => {
        if (this.client !== client) return;
        this.onConnectionChange({
          state: 'connecting',
          label: 'Reconnecting to MQTT broker...',
          mqttConnected: false,
        });
      });

      client.on('error', (err) => {
        if (this.client !== client) return;
        this.onConnectionChange({
          state: 'error',
          label: `MQTT Error: ${err?.message || 'Connection failed'}`,
          mqttConnected: false,
        });
      });

      client.on('close', () => {
        if (this.client !== client) return;
        this.onConnectionChange({
          state: 'disconnected',
          label: 'MQTT Disconnected',
          mqttConnected: false,
        });
      });
    } catch (err) {
      this.onConnectionChange({
        state: 'error',
        label: `Invalid broker URL: ${err.message}`,
        mqttConnected: false,
      });
    }
  }

  connectHttp({ httpHost }) {
    this.disconnect();
    this.mode = 'http';
    this.httpHost = httpHost.replace(/\/+$/, '');
    this.onConnectionChange({
      state: 'connecting',
      label: `Polling ESP8266 at ${this.httpHost}...`,
      mqttConnected: false,
    });

    const poll = async () => {
      if (this.mode !== 'http') return;
      try {
        const res = await fetch(`${this.httpHost}/state`, {
          signal: AbortSignal.timeout(2500),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        this.onStatus(data);
        this.onConnectionChange({
          state: 'connected',
          label: data.mqtt
            ? `ESP8266 HTTP + Broker Online`
            : `ESP8266 Direct HTTP Online`,
          mqttConnected: Boolean(data.mqtt),
        });
      } catch (err) {
        this.onConnectionChange({
          state: 'error',
          label: `ESP8266 Unreachable (${err.message})`,
          mqttConnected: false,
        });
      }
    };

    poll();
    this.httpPollTimer = setInterval(poll, 2500);
  }

  useDemo() {
    this.disconnect();
    this.mode = 'demo';
    this.onConnectionChange({
      state: 'demo',
      label: 'Interactive Hardware Simulator (Local Preview)',
      mqttConnected: false,
    });
    this.onLog({
      direction: 'sys',
      topic: 'SIMULATOR',
      payload: '300-LED WS2812B Studio Preview Active (commands logged without retain)',
      retain: false,
    });
  }

  disconnect() {
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {
        // Ignore close error
      }
      this.eventSource = null;
    }
    if (this.client) {
      try {
        this.client.end(true);
      } catch {
        // Ignore close error
      }
      this.client = null;
    }
    if (this.httpPollTimer) {
      clearInterval(this.httpPollTimer);
      this.httpPollTimer = null;
    }
  }

  publishCommand(topic, payload, httpPath) {
    const strPayload = String(payload);

    if (this.mode === 'bridge') {
      fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, payload: strPayload, retain: false }),
      })
        .then((res) => {
          if (res.ok) {
            this.onLog({
              direction: 'out',
              topic,
              payload: strPayload,
              retain: false,
            });
          } else {
            this.onLog({
              direction: 'warn',
              topic,
              payload: `${strPayload} (bridge/broker disconnected)`,
              retain: false,
            });
          }
        })
        .catch(() => {
          this.onLog({
            direction: 'warn',
            topic,
            payload: `${strPayload} (bridge unreachable)`,
            retain: false,
          });
        });
      return;
    }

    if (this.mode === 'mqtt') {
      if (this.client && this.client.connected) {
        // Explicitly publish commands WITHOUT retained flag
        this.client.publish(topic, strPayload, { qos: 0, retain: false });
        this.onLog({
          direction: 'out',
          topic,
          payload: strPayload,
          retain: false,
        });
      } else {
        this.onLog({
          direction: 'warn',
          topic,
          payload: `${strPayload} (queued/dropped — MQTT disconnected)`,
          retain: false,
        });
      }
      return;
    }

    if (this.mode === 'http') {
      this.onLog({
        direction: 'out',
        topic: `HTTP GET ${httpPath}`,
        payload: strPayload,
        retain: false,
      });
      fetch(`${this.httpHost}${httpPath}`).catch(() => {});
      return;
    }

    // Demo simulator mode logs the exact MQTT payload that would be sent
    this.onLog({
      direction: 'out',
      topic,
      payload: strPayload,
      retain: false,
    });
  }

  sendPower(isOn) {
    this.publishCommand(
      MQTT_TOPICS.power,
      isOn ? 'ON' : 'OFF',
      `/power?state=${isOn ? '1' : '0'}`
    );
  }

  sendColor(hex6) {
    const clean = hex6.replace(/^#/, '').toUpperCase();
    this.publishCommand(MQTT_TOPICS.color, clean, `/color?value=${clean}`);
  }

  sendBrightness(percent) {
    const val = Math.round(percent);
    this.publishCommand(
      MQTT_TOPICS.brightness,
      String(val),
      `/brightness?value=${val}`
    );
  }

  sendEffect(effect) {
    this.publishCommand(
      MQTT_TOPICS.effect,
      effect,
      `/effect?value=${encodeURIComponent(effect)}`
    );
  }

  sendSpeed(ms) {
    const val = Math.round(ms);
    this.publishCommand(MQTT_TOPICS.speed, String(val), `/speed?value=${val}`);
  }

  sendClear() {
    this.publishCommand(MQTT_TOPICS.clear, '1', '/clear');
  }
}
