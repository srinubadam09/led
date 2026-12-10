export const LED_COUNT = 300;
export const LED_PIN = 'D2';

export const MQTT_TOPICS = {
  power: 'home/led/command/power',
  color: 'home/led/command/color',
  brightness: 'home/led/command/brightness',
  effect: 'home/led/command/effect',
  speed: 'home/led/command/speed',
  clear: 'home/led/command/clear',
  status: 'home/led/status',
};

export const DEFAULT_CONNECTION = {
  mode: 'bridge',
  tcpHost: '35.154.62.193',
  tcpPort: 1883,
  brokerUrl: 'ws://35.154.62.193:9001',
  mqttUser: '',
  mqttPassword: '',
  httpHost: 'http://192.168.1.105',
  streamIntervalMs: 70,
};

export const EFFECT_CATEGORIES = [
  { id: 'all', label: 'All (17)' },
  { id: 'basic', label: 'Basic' },
  { id: 'chase', label: 'Chase' },
  { id: 'rainbow', label: 'Gradient' },
  { id: 'ambient', label: 'Ambient' },
];

export const EFFECT_OPTIONS = [
  { id: 'solid', label: 'Solid Color', category: 'basic' },
  { id: 'wipe', label: 'Color Wipe', category: 'basic' },
  { id: 'reverse_wipe', label: 'Reverse Wipe', category: 'basic' },
  { id: 'breathing', label: 'Breathing', category: 'basic' },

  { id: 'running', label: 'Running LED', category: 'chase' },
  { id: 'theater_chase', label: 'Theater Chase', category: 'chase' },
  { id: 'knight_rider', label: 'Knight Rider', category: 'chase' },
  { id: 'comet', label: 'Comet', category: 'chase' },
  { id: 'meteor', label: 'Meteor', category: 'chase' },

  { id: 'rainbow', label: 'Rainbow', category: 'rainbow' },
  { id: 'rainbow_chase', label: 'Rainbow Chase', category: 'rainbow' },
  { id: 'aurora', label: 'Aurora', category: 'rainbow' },
  { id: 'ocean', label: 'Ocean', category: 'rainbow' },
  { id: 'plasma', label: 'Plasma', category: 'rainbow' },

  { id: 'fire', label: 'Fire', category: 'ambient' },
  { id: 'twinkle', label: 'Twinkle', category: 'ambient' },
  { id: 'fireworks', label: 'Fireworks', category: 'ambient' },
];

export const COLOR_PRESETS = [
  { name: 'Red', hex: 'FF0000' },
  { name: 'Orange', hex: 'FF6600' },
  { name: 'Gold', hex: 'FFD700' },
  { name: 'Yellow', hex: 'FFFF00' },
  { name: 'Green', hex: '00FF00' },
  { name: 'Cyan', hex: '00FFFF' },
  { name: 'Blue', hex: '0044FF' },
  { name: 'Magenta', hex: 'FF00FF' },
  { name: 'Warm White', hex: 'FFB86C' },
  { name: 'Cool White', hex: 'FFFFFF' },
];
