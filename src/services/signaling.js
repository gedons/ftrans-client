// WebSocket connection to the signaling server.
// Handles registration, reconnects with backoff, presence, and pairing events.

import { getDeviceId, getDeviceName } from './device';
import { useDevicesStore } from '../stores/devices';

export function resolveSignalUrl() {
  const raw = import.meta.env.VITE_SIGNAL_URL || 'ws://localhost:8080';
  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    !/^ws:\/\/(localhost|127\.0\.0\.1)\b/.test(raw)
  ) {
    return raw.replace(/^ws:\/\//, 'wss://');
  }
  return raw;
}

const SIGNAL_URL = resolveSignalUrl();
const MAX_QUEUE = 20;

let ws = null;
let retries = 0;
let reconnectTimer = null;
let started = false;
let queue = [];
const listeners = new Map();

// Subscribe to a server message type. Returns an unsubscribe function.
export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type)?.delete(fn);
}

function emit(type, msg) {
  listeners.get(type)?.forEach((fn) => fn(msg));
}

// Sends now if connected, otherwise queues (flushed after registration).
export function send(msg) {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  } else if (queue.length < MAX_QUEUE) {
    queue.push(msg);
  }
}

// Relay a WebRTC handshake message (or a control flag) to a paired device.
export function signalPeer(to, data) {
  send({ type: 'signal', to, data });
}

// Tell the server our full paired list (also used for presence).
export function watchPaired() {
  const store = useDevicesStore();
  send({ type: 'sync', peers: store.paired.map((p) => p.id) });
}

export function startSignaling() {
  if (started) return;
  started = true;
  connect();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && ws?.readyState !== WebSocket.OPEN) connect();
  });
}

function connect() {
  clearTimeout(reconnectTimer);
  const store = useDevicesStore();
  store.connection = 'connecting';

  const socket = new WebSocket(SIGNAL_URL);
  ws = socket;

  socket.onopen = () => {
    retries = 0;
    store.connection = 'online';
    socket.send(JSON.stringify({
      type: 'register',
      deviceId: getDeviceId(),
      name: getDeviceName(),
    }));
    queue.splice(0).forEach((m) => socket.send(JSON.stringify(m)));
  };

  socket.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    handle(msg);
    emit(msg.type, msg);
  };

  socket.onclose = () => {
    if (ws !== socket) return; // a newer socket already replaced this one
    store.connection = 'offline';
    store.online = {};
    const delay = Math.min(15000, 500 * 2 ** retries);
    retries += 1;
    reconnectTimer = setTimeout(connect, delay);
  };
}

// Store updates every page needs, regardless of which page is open.
function handle(msg) {
  const store = useDevicesStore();
  switch (msg.type) {
    case 'registered':
      return watchPaired();
    case 'presence-snapshot':
      return store.setOnlineAll(msg.online);
    case 'presence':
      return store.setOnline(msg.deviceId, msg.online);
    case 'paired':
      store.addPaired(msg.peer);
      return watchPaired();
    case 'error':
      console.warn('[signal]', msg.message);
      return;
  }
}

// Re-send our name after the user changes it.
export function reregister() {
  send({ type: 'register', deviceId: getDeviceId(), name: getDeviceName() });
}
