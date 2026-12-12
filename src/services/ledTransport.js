import mqtt from 'mqtt';
import { MQTT_TOPICS } from '../constants/mqttConfig';

/**
 * Keeps smooth local UI updates while coalescing network publishes.
 */
export function createSmoothDispatcher(delayMs = 90) {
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

    // Latest-wins non-stacking bridge queue per topic
    this.pendingByTopic = new Map();
    this.inFlightByTopic = new Set();
  }

  connectBridge({ tcpHost, tcpPort, username, password }) {
    this.disconnect();
    this.mode = 'bridge';
    this.onConnectionChange({
      state: 'connecting',
      label: `Connecting to mqtt://${tcpHost}:${tcpPort}...`,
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
        label: 'Reconnecting to server...',
        mqttConnected: false,
      });
    };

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
        client.subscribe(MQTT_TOPICS.status, { qos: 0 });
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
            this.onStatus(JSON.parse(text));
          } catch {
            // Ignore malformed JSON
          }
        }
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

  disconnect() {
    this.pendingByTopic.clear();
    this.inFlightByTopic.clear();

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
  }

  async flushBridgeTopic(topic) {
    if (this.mode !== 'bridge') return;
    if (this.inFlightByTopic.has(topic)) return;

    const payload = this.pendingByTopic.get(topic);
    if (payload === undefined) return;
    this.pendingByTopic.delete(topic);
    this.inFlightByTopic.add(topic);

    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, payload, retain: false }),
      });
      if (res.ok) {
        this.onLog({
          direction: 'out',
          topic,
          payload,
          retain: false,
        });
      }
    } catch {
      // Ignore transient network errors during drag
    } finally {
      this.inFlightByTopic.delete(topic);
      // If a newer value arrived while this request was in flight, flush only the latest one immediately
      if (this.pendingByTopic.has(topic)) {
        this.flushBridgeTopic(topic);
      }
    }
  }

  publishCommand(topic, payload) {
    const strPayload = String(payload);

    if (this.mode === 'bridge') {
      this.pendingByTopic.set(topic, strPayload);
      this.flushBridgeTopic(topic);
      return;
    }

    if (this.mode === 'mqtt' && this.client && this.client.connected) {
      this.client.publish(topic, strPayload, { qos: 0, retain: false });
      this.onLog({
        direction: 'out',
        topic,
        payload: strPayload,
        retain: false,
      });
    }
  }

  sendPower(isOn) {
    this.publishCommand(MQTT_TOPICS.power, isOn ? 'ON' : 'OFF');
  }

  sendColor(hex6) {
    const clean = hex6.replace(/^#/, '').toUpperCase();
    this.publishCommand(MQTT_TOPICS.color, clean);
  }

  sendBrightness(percent) {
    this.publishCommand(MQTT_TOPICS.brightness, String(Math.round(percent)));
  }

  sendEffect(effect) {
    this.publishCommand(MQTT_TOPICS.effect, effect);
  }

  sendSpeed(ms) {
    this.publishCommand(MQTT_TOPICS.speed, String(Math.round(ms)));
  }

  sendScene({ ledCount, startLed, endLed }) {
    this.publishCommand(
      MQTT_TOPICS.scene,
      `${Math.round(ledCount)}:${Math.round(startLed)}:${Math.round(endLed)}`
    );
  }

  sendClear() {
    this.publishCommand(MQTT_TOPICS.clear, '1');
  }
}
