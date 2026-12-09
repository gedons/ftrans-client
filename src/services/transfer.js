// Direct device-to-device file transfer over WebRTC data channels.
// Each file goes out as a small thumbnail first (instant preview on the
// receiver), then as the full file. Bytes never touch the signaling server.

import { markRaw } from 'vue';
import { getDeviceId } from './device';
import { on, signalPeer, resolveSignalUrl } from './signaling';
import { playLandSound } from './sound';
import { useDevicesStore } from '../stores/devices';
import { useTransfersStore } from '../stores/transfers';

export const MAX_BYTES = 50 * 1024 * 1024;
const CHUNK = 16 * 1024;          // safe size for one data channel message
const HIGH_WATER = 1024 * 1024;   // pause sending above 1 MB buffered
const LOW_WATER = 256 * 1024;
const THUMB_MAX = 360;            // thumbnail longest side, px
const CONNECT_TIMEOUT_MS = 25_000;
const SIGNAL_URL = resolveSignalUrl();
const FALLBACK_ICE = [{ urls: 'stun:stun.l.google.com:19302' }];

const sessions = new Map(); // peerId -> PeerSession
const store = () => useTransfersStore();
const update = (id, data) => store().update(id, data);

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
}

function kindOf(file) {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('text/')) return 'text';
  return 'file';
}

export function validateFile(file) {
  if (file.size === 0) return 'empty file';
  if (file.size > MAX_BYTES) return `over the ${MAX_BYTES / 1048576} MB limit`;
  return null;
}

// ---------- ICE (STUN + optional TURN) ----------

let iceCache = null;
let iceExpires = 0;

async function loadIceServers() {
  if (iceCache && Date.now() < iceExpires) return iceCache;
  try {
    const base = SIGNAL_URL.replace(/^ws/, 'http');
    const res = await fetch(`${base}/ice?device=${getDeviceId()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`ice ${res.status}`);
    const body = await res.json();
    iceCache = body.iceServers?.length ? body.iceServers : FALLBACK_ICE;
    iceExpires = Date.now() + 10 * 60 * 1000; // TURN credentials last 10 minutes
  } catch {
    iceCache = FALLBACK_ICE;
    iceExpires = Date.now() + 60 * 1000;
  }
  return iceCache;
}

// ---------- Sending ----------

// Queue files for a paired device. Returns an array of error messages.
// Tiles appear in the transfer list immediately, before the connection is ready.
export async function sendFiles(peerId, files) {
  if (!useDevicesStore().isOnline(peerId)) return ['That device is offline.'];

  const errors = [];
  const jobs = [];
  for (const file of files) {
    const problem = validateFile(file);
    if (problem) {
      errors.push(`${file.name}: ${problem}`);
      continue;
    }
    const id = randomId();
    const kind = kindOf(file);
    store().upsert(id, {
      direction: 'out',
      peerId,
      name: file.name,
      kind,
      mime: file.type || 'application/octet-stream',
      size: file.size,
      status: 'queued',
      progress: 0,
      rawFile: markRaw(file),
      url: kind === 'image' ? URL.createObjectURL(file) : null,
    });
    jobs.push({ id, file, kind });
  }
  if (!jobs.length) return errors;

  try {
    const session = await ensureSession(peerId);
    jobs.forEach((job) => session.enqueue(job));
  } catch (err) {
    jobs.forEach((job) => update(job.id, { status: 'failed', error: err.message }));
  }
  return errors;
}

// ---------- Thumbnails ----------

function drawThumb(source, width, height) {
  const scale = Math.min(1, THUMB_MAX / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.75));
}

async function makeThumbnail(file) {
  if (file.type.startsWith('image/')) {
    const bitmap = await createImageBitmap(file); // can fail for some formats, e.g. HEIC outside Safari
    const blob = await drawThumb(bitmap, bitmap.width, bitmap.height);
    bitmap.close?.();
    return blob;
  }
  if (file.type.startsWith('video/')) return videoThumb(file);
  return null;
}

async function videoThumb(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  try {
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = reject;
    });
    const seeked = new Promise((resolve) => (video.onseeked = resolve));
    video.currentTime = Math.min(0.5, (video.duration || 1) / 2);
    await seeked;
    return await drawThumb(video, video.videoWidth, video.videoHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- One peer connection ----------

function withTimeout(promise, ms, message) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); });
  });
}

class PeerSession {
  constructor(peerId, initiator, iceServers) {
    this.peerId = peerId;
    this.initiator = initiator;
    this.pc = new RTCPeerConnection({ iceServers });
    this.channel = null;
    this.pendingIce = [];
    this.queue = [];
    this.running = false;
    this.incoming = null;
    this.closed = false;
    this.opened = new Promise((resolve) => (this.onOpen = resolve));

    this.pc.onicecandidate = (e) => {
      if (e.candidate) signalPeer(peerId, { candidate: e.candidate });
    };
    this.pc.onconnectionstatechange = () => {
      if (['failed', 'closed'].includes(this.pc.connectionState)) this.close();
    };

    if (initiator) this.bind(this.pc.createDataChannel('throw'));
    else this.pc.ondatachannel = (e) => this.bind(e.channel);
  }

  async offer() {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    signalPeer(this.peerId, { sdp: this.pc.localDescription });
  }

  async handleSignal(data) {
    if (data.sdp) {
      await this.pc.setRemoteDescription(data.sdp);
      for (const c of this.pendingIce) await this.pc.addIceCandidate(c).catch(() => {});
      this.pendingIce = [];
      if (data.sdp.type === 'offer') {
        await this.pc.setLocalDescription(await this.pc.createAnswer());
        signalPeer(this.peerId, { sdp: this.pc.localDescription });
      }
    } else if (data.candidate) {
      if (this.pc.remoteDescription) await this.pc.addIceCandidate(data.candidate).catch(() => {});
      else this.pendingIce.push(data.candidate);
    }
  }

  bind(channel) {
    this.channel = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = LOW_WATER;
    channel.onopen = () => this.onOpen();
    channel.onclose = () => this.close();
    channel.onmessage = (e) => this.onMessage(e.data);
  }

  isOpen() {
    return this.channel?.readyState === 'open';
  }

  waitOpen() {
    if (this.isOpen()) return Promise.resolve();
    return withTimeout(this.opened, CONNECT_TIMEOUT_MS, 'Could not reach that device');
  }

  // ----- sending -----

  enqueue(job) {
    this.queue.push(job);
    this.drain();
  }

  async drain() {
    if (this.running) return;
    this.running = true;
    while (this.queue.length && !this.closed) {
      const job = this.queue.shift();
      try {
        await this.sendJob(job);
      } catch (err) {
        update(job.id, { status: 'failed', error: err.message || 'Transfer failed' });
      }
    }
    this.running = false;
  }

  async sendJob({ id, file, kind }) {
    update(id, { status: 'sending' });
    await this.waitOpen();

    const meta = {
      id,
      name: file.name,
      kind,
      fileSize: file.size,
      mime: file.type || 'application/octet-stream',
    };

    // 1. Preview first, so the receiver shows something immediately.
    const thumb = await makeThumbnail(file).catch(() => null);
    if (thumb) await this.stream({ ...meta, what: 'thumb', streamMime: 'image/jpeg' }, thumb);

    // 2. Full file.
    let last = 0;
    await this.stream({ ...meta, what: 'file', streamMime: meta.mime }, file, (p) => {
      if (p - last >= 0.01 || p === 1) {
        last = p;
        update(id, { progress: p });
      }
    });

    update(id, { status: 'done', progress: 1 });
  }

  async stream(meta, blob, onProgress) {
    this.sendControl({ type: 'begin', ...meta, size: blob.size });
    for (let offset = 0; offset < blob.size; offset += CHUNK) {
      await this.waitForRoom();
      this.channel.send(await blob.slice(offset, offset + CHUNK).arrayBuffer());
      onProgress?.(Math.min(offset + CHUNK, blob.size) / blob.size);
    }
    this.sendControl({ type: 'end', id: meta.id, what: meta.what });
  }

  sendControl(obj) {
    if (this.closed) throw new Error('Device disconnected');
    this.channel.send(JSON.stringify(obj));
  }

  async waitForRoom() {
    while (this.channel.bufferedAmount > HIGH_WATER) {
      if (this.closed) throw new Error('Device disconnected');
      await new Promise((r) => setTimeout(r, 20));
    }
    if (this.closed) throw new Error('Device disconnected');
  }

  // ----- receiving -----

  onMessage(data) {
    if (typeof data === 'string') return this.onControl(JSON.parse(data));

    const inc = this.incoming;
    if (!inc || inc.discard) return;
    inc.parts.push(data);
    inc.got += data.byteLength;
    if (inc.what === 'file') {
      const p = Math.min(1, inc.got / inc.size);
      if (p - inc.last >= 0.01) {
        inc.last = p;
        update(inc.id, { progress: p });
      }
    }
  }

  onControl(msg) {
    if (msg.type === 'begin') return this.onBegin(msg);
    if (msg.type === 'end') return this.onEnd(msg);
    if (msg.type === 'reject') return update(msg.id, { status: 'failed', error: msg.reason });
  }

  onBegin(m) {
    const tooBig = m.fileSize > MAX_BYTES || m.size > MAX_BYTES;
    this.incoming = {
      id: m.id,
      what: m.what,
      size: m.size,
      got: 0,
      parts: [],
      streamMime: m.streamMime,
      discard: tooBig,
      last: 0,
    };

    // The record is created on the first begin (thumbnail or file), then updated.
    store().upsert(m.id, {
      direction: 'in',
      peerId: this.peerId,
      name: m.name,
      kind: m.kind,
      mime: m.mime,
      size: m.fileSize,
      status: tooBig ? 'failed' : 'receiving',
      error: tooBig ? `over the ${MAX_BYTES / 1048576} MB limit` : undefined,
    });

    if (tooBig) this.sendControl({ type: 'reject', id: m.id, reason: 'File is over the limit' });
  }

  onEnd(m) {
    const inc = this.incoming;
    this.incoming = null;
    if (!inc || inc.discard) return;

    if (inc.got !== inc.size) {
      return update(inc.id, { status: 'failed', error: 'Transfer was incomplete' });
    }

    const url = URL.createObjectURL(new Blob(inc.parts, { type: inc.streamMime }));
    if (inc.what === 'thumb') return update(inc.id, { thumbUrl: url });
    update(inc.id, { url, status: 'done', progress: 1 });
    store().markIncomingDone();
    playLandSound();
    navigator.vibrate?.(15);
  }

  // ----- lifecycle -----

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.pc.close(); } catch { /* already closed */ }
    if (sessions.get(this.peerId) === this) sessions.delete(this.peerId);

    if (this.incoming && !this.incoming.discard) {
      update(this.incoming.id, { status: 'failed', error: 'Connection lost' });
    }
    this.queue.splice(0).forEach((job) =>
      update(job.id, { status: 'failed', error: 'Device disconnected' }),
    );
  }
}

// ---------- Session management ----------

// The device with the smaller id always makes the offer, which avoids
// both sides offering at once. The other device asks for a connection.
async function ensureSession(peerId) {
  let s = sessions.get(peerId);
  if (s) {
    if (!s.initiator && !s.isOpen()) signalPeer(peerId, { want: true });
    return s;
  }

  const initiator = getDeviceId() < peerId;
  const iceServers = await loadIceServers();
  s = sessions.get(peerId); // another call may have created it while we waited
  if (s) return s;

  s = new PeerSession(peerId, initiator, iceServers);
  sessions.set(peerId, s);
  if (initiator) s.offer().catch(() => s.close());
  else signalPeer(peerId, { want: true });
  return s;
}

async function handleSignal(from, data) {
  if (data.want) {
    if (getDeviceId() < from) await ensureSession(from);
    return;
  }

  let s = sessions.get(from);
  if (!s && data.sdp?.type === 'offer') {
    const iceServers = await loadIceServers();
    s = sessions.get(from) || new PeerSession(from, false, iceServers);
    sessions.set(from, s);
  }
  if (!s) return;
  await s.handleSignal(data).catch(() => s.close());
}

// Call once at app start.
export function initTransfer() {
  on('signal', (msg) => handleSignal(msg.from, msg.data));
  on('presence', (msg) => {
    if (!msg.online) sessions.get(msg.deviceId)?.close();
  });
}
