// Per-device identity and paired-device list.
// localStorage is fine for v1 (small data). Note: iOS Safari may clear it
// for sites not added to the home screen after ~7 days without a visit.

const KEY_ID = 'throw:deviceId';
const KEY_NAME = 'throw:deviceName';
const KEY_PAIRED = 'throw:paired';

function randomId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getDeviceId() {
  let id = localStorage.getItem(KEY_ID);
  if (!id) {
    id = randomId();
    localStorage.setItem(KEY_ID, id);
  }
  return id;
}

export function guessDeviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android phone';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows PC';
  return 'Laptop';
}

export function getDeviceName() {
  return localStorage.getItem(KEY_NAME) || guessDeviceName();
}

export function setDeviceName(name) {
  localStorage.setItem(KEY_NAME, name.trim().slice(0, 40));
}

export function loadPaired() {
  try {
    return JSON.parse(localStorage.getItem(KEY_PAIRED)) || [];
  } catch {
    return [];
  }
}

export function savePaired(list) {
  localStorage.setItem(KEY_PAIRED, JSON.stringify(list));
}
