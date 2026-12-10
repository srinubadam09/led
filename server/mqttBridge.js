import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mqtt from 'mqtt';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');

const PORT = Number(process.env.PORT) || 3001;
const BIND_HOST = process.env.HOST || '0.0.0.0';
const STATUS_TOPIC = 'home/led/status';
const DEFAULT_HOST = process.env.MQTT_HOST || '35.154.62.193';
const DEFAULT_MQTT_PORT = Number(process.env.MQTT_PORT) || 1883;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

let mqttClient = null;
let currentConfig = {
  host: DEFAULT_HOST,
  port: DEFAULT_MQTT_PORT,
  username: process.env.MQTT_USER || '',
  password: process.env.MQTT_PASSWORD || '',
  clientId: `lumina300_${Math.random().toString(16).slice(2, 8)}`,
};

let connectionInfo = {
  state: 'connecting',
  label: `Connecting to mqtt://${DEFAULT_HOST}:${DEFAULT_MQTT_PORT}...`,
  mqttConnected: false,
};

let lastStatusJson = null;
const sseClients = new Set();

function broadcast(eventObj) {
  const payload = `data: ${JSON.stringify(eventObj)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

// Keep SSE connections alive behind Render's reverse proxy
setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': ping\n\n');
    } catch {
      sseClients.delete(res);
    }
  }
}, 25000);

function setConnection(next) {
  connectionInfo = next;
  broadcast({ type: 'connection', ...next });
}

function connectBroker(cfg) {
  if (mqttClient) {
    try {
      mqttClient.end(true);
    } catch {
      // Ignore close errors
    }
    mqttClient = null;
  }

  currentConfig = {
    host: (cfg.host || DEFAULT_HOST).trim(),
    port: Number(cfg.port) || DEFAULT_MQTT_PORT,
    username: cfg.username || '',
    password: cfg.password || '',
    clientId:
      cfg.clientId || `lumina300_${Math.random().toString(16).slice(2, 8)}`,
  };

  const url = `mqtt://${currentConfig.host}:${currentConfig.port}`;
  setConnection({
    state: 'connecting',
    label: `Connecting to ${url}...`,
    mqttConnected: false,
  });

  const opts = {
    clientId: currentConfig.clientId,
    clean: true,
    connectTimeout: 8000,
    reconnectPeriod: 4000,
  };
  if (currentConfig.username) opts.username = currentConfig.username;
  if (currentConfig.password) opts.password = currentConfig.password;

  const client = mqtt.connect(url, opts);
  mqttClient = client;

  client.on('connect', () => {
    if (mqttClient !== client) return;
    console.log(`[MQTT Bridge] Connected to ${url}`);
    setConnection({
      state: 'connected',
      label: `MQTT Connected (${url})`,
      mqttConnected: true,
    });
    broadcast({
      type: 'log',
      direction: 'sys',
      topic: 'BRIDGE',
      payload: `Connected to ${url} as ${currentConfig.clientId}`,
      retain: false,
    });

    client.subscribe(STATUS_TOPIC, { qos: 0 }, (err) => {
      if (!err) {
        broadcast({
          type: 'log',
          direction: 'sys',
          topic: STATUS_TOPIC,
          payload: 'Subscribed (awaiting retained status)',
          retain: true,
        });
      }
    });
  });

  client.on('message', (topic, buffer, packet) => {
    if (mqttClient !== client) return;
    const text = buffer.toString();
    if (topic === STATUS_TOPIC) {
      lastStatusJson = text;
    }
    broadcast({
      type: 'message',
      topic,
      payload: text,
      retain: Boolean(packet?.retain),
    });
  });

  client.on('reconnect', () => {
    if (mqttClient !== client) return;
    setConnection({
      state: 'connecting',
      label: `Reconnecting to ${url}...`,
      mqttConnected: false,
    });
  });

  client.on('error', (err) => {
    if (mqttClient !== client) return;
    console.error('[MQTT Bridge] Error:', err?.message);
    setConnection({
      state: 'error',
      label: `MQTT Error: ${err?.message || 'Connection failed'}`,
      mqttConnected: false,
    });
  });

  client.on('close', () => {
    if (mqttClient !== client) return;
    setConnection({
      state: 'disconnected',
      label: `MQTT Disconnected (${url})`,
      mqttConnected: false,
    });
  });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 64 * 1024) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(reqPath, res) {
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Frontend build (dist/) not found. Run npm run build.');
    return;
  }

  const cleanPath = decodeURIComponent(reqPath.split('?')[0]);
  const relative = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  let targetPath = path.resolve(DIST_DIR, relative);

  // Guard against directory traversal
  if (!targetPath.startsWith(DIST_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    targetPath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = relative.startsWith('assets/')
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  });
  fs.createReadStream(targetPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const reqPath = (req.url || '/').split('?')[0];

  if (reqPath === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`data: ${JSON.stringify({ type: 'connection', ...connectionInfo })}\n\n`);
    if (lastStatusJson) {
      res.write(
        `data: ${JSON.stringify({
          type: 'message',
          topic: STATUS_TOPIC,
          payload: lastStatusJson,
          retain: true,
        })}\n\n`
      );
    }
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (reqPath === '/api/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        config: {
          host: currentConfig.host,
          port: currentConfig.port,
          clientId: currentConfig.clientId,
        },
        connection: connectionInfo,
      })
    );
    return;
  }

  if (reqPath === '/api/connect' && req.method === 'POST') {
    try {
      const cfg = await readJsonBody(req);
      const nextHost = (cfg.host || DEFAULT_HOST).trim();
      const nextPort = Number(cfg.port) || DEFAULT_MQTT_PORT;
      const nextUser = cfg.username || '';
      const nextPass = cfg.password || '';

      const sameConfig =
        nextHost === currentConfig.host &&
        nextPort === currentConfig.port &&
        nextUser === currentConfig.username &&
        nextPass === currentConfig.password;

      if (!(sameConfig && mqttClient && mqttClient.connected)) {
        connectBroker(cfg);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  if (reqPath === '/api/publish' && req.method === 'POST') {
    try {
      const { topic, payload, retain = false } = await readJsonBody(req);
      if (!topic || payload === undefined) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Missing topic or payload' }));
        return;
      }

      if (!mqttClient || !mqttClient.connected) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'MQTT broker not connected' }));
        return;
      }

      mqttClient.publish(topic, String(payload), {
        qos: 0,
        retain: Boolean(retain),
      });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  if (reqPath.startsWith('/api/')) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  serveStatic(req.url || '/', res);
});

connectBroker(currentConfig);

server.listen(PORT, BIND_HOST, () => {
  console.log(`[MQTT Bridge] Listening on http://${BIND_HOST}:${PORT}`);
});
