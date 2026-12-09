// Shake and tilt detection using device motion / orientation sensors.
// The threshold is adjustable and stored on the device. Calibration measures
// the user's own shake and sets the threshold to 60% of their hardest shake.

const THRESHOLD_KEY = 'throw:shakeThreshold';
const DEFAULT_THRESHOLD = 18;   // m/s²
const COOLDOWN_MS = 1200;       // one shake = one throw
export const THRESHOLD_MIN = 8;
export const THRESHOLD_MAX = 35;

export const getThreshold = () => Number(localStorage.getItem(THRESHOLD_KEY)) || DEFAULT_THRESHOLD;

export function setThreshold(value) {
  localStorage.setItem(THRESHOLD_KEY, String(Math.round(value)));
}

// iOS 13+ requires permission, and it must be requested from a tap.
export function needsMotionPermission() {
  return typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';
}

export async function requestMotion() {
  if (!needsMotionPermission()) return 'granted';
  return DeviceMotionEvent.requestPermission(); // 'granted' | 'denied'
}

// Motion strength in m/s². Prefers linear acceleration (gravity removed).
function magnitudeOf(e) {
  const a = e.acceleration;
  if (a && a.x != null && a.y != null && a.z != null) return Math.hypot(a.x, a.y, a.z);
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null) return null;
  return Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81);
}

// Calls onShake(mag) when motion crosses the threshold.
// Optional onLevel(mag) receives live acceleration samples for meters/animations.
export function watchShake(onShake, onLevel) {
  let last = 0;
  let seen = false;
  const handler = (e) => {
    seen = true;
    const mag = magnitudeOf(e);
    if (mag === null) return;
    if (onLevel) onLevel(mag);
    const now = performance.now();
    if (mag >= getThreshold() && now - last > COOLDOWN_MS) {
      last = now;
      onShake(mag);
    }
  };
  window.addEventListener('devicemotion', handler);
  return {
    stop: () => window.removeEventListener('devicemotion', handler),
    sawMotion: () => seen,
  };
}

// Subtle normalized tilt [-1, 1] on x (gamma) and y (beta) for parallax cards.
export function watchTilt(onTilt) {
  let baseBeta = null;
  const handler = (e) => {
    if (e.gamma == null || e.beta == null) return;
    if (baseBeta === null) baseBeta = e.beta;
    const nx = Math.max(-1, Math.min(1, e.gamma / 30));
    const ny = Math.max(-1, Math.min(1, (e.beta - baseBeta) / 30));
    onTilt({ x: nx, y: ny });
  };
  window.addEventListener('deviceorientation', handler);
  return {
    stop: () => window.removeEventListener('deviceorientation', handler),
  };
}

// Resolves with a suggested threshold, or null if no sensor data arrived.
export function calibrate(durationMs = 4000, onLevel) {
  return new Promise((resolve) => {
    let peak = 0;
    let seen = false;
    const handler = (e) => {
      seen = true;
      const m = magnitudeOf(e);
      if (m !== null) {
        peak = Math.max(peak, m);
        if (onLevel) onLevel(m);
      }
    };
    window.addEventListener('devicemotion', handler);
    setTimeout(() => {
      window.removeEventListener('devicemotion', handler);
      if (!seen) return resolve(null);
      resolve(Math.min(THRESHOLD_MAX, Math.max(THRESHOLD_MIN, Math.round(peak * 0.6))));
    }, durationMs);
  });
}
