<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { useTransfersStore } from '../stores/transfers';
import { useDevicesStore } from '../stores/devices';
import { useStagingStore } from '../stores/staging';
import { sendFiles } from '../services/transfer';
import { watchShake, watchTilt, requestMotion, needsMotionPermission } from '../services/shake';
import { playThrowSound } from '../services/sound';

const transfers = useTransfersStore();
const devices = useDevicesStore();
const staging = useStagingStore();

const picker = ref(null);
const trayEl = ref(null);
const notice = ref('');
const viewing = ref(null);
const viewingText = ref('');
const copied = ref(false);
const throwing = ref(false);
const pulseThrow = ref(false);
const dragging = ref(false);
const showNote = ref(false);
const noteText = ref('');
// checking | needs-permission | ready | denied | none
const motion = ref('checking');
const tilt = ref({ x: 0, y: 0 });

let shake = null;
let tiltWatcher = null;
let checkTimer = null;
let dragDepth = 0;
let touchStartY = 0;

const inbox = computed(() => transfers.items.filter((t) => t.direction === 'in'));
const outbox = computed(() => transfers.items.filter((t) => t.direction === 'out'));
const doneInbox = computed(() => inbox.value.filter((t) => t.status === 'done' && t.url));
const onlinePeers = computed(() => devices.paired.filter((p) => devices.isOnline(p.id)));
const target = computed(() => {
  const chosen = onlinePeers.value.find((p) => p.id === staging.targetId);
  return (chosen || onlinePeers.value[0])?.id || null;
});
const statusText = computed(() => ({
  connecting: 'Connecting…',
  online: 'Ready',
  offline: 'Offline',
})[devices.connection]);

const previewOf = (t) => (t.kind === 'image' && t.url ? t.url : t.thumbUrl);
const isViewingUrl = computed(() => /^https?:\/\/\S+$/i.test(viewingText.value.trim()));

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function onPicked(e) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  if (files.length) {
    staging.add(files);
    notice.value = '';
  }
}

function stageNote() {
  if (!noteText.value.trim()) return;
  staging.addText(noteText.value);
  noteText.value = '';
  showNote.value = false;
  notice.value = '';
}

// Drag & drop anywhere on the page
function onDragEnter(e) {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  dragDepth += 1;
  dragging.value = true;
}
function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dragging.value = false;
}
function onDrop(e) {
  dragDepth = 0;
  dragging.value = false;
  const files = Array.from(e.dataTransfer?.files || []);
  if (files.length) {
    staging.add(files);
    notice.value = '';
  }
}

// Clipboard paste (images/files or text when not typing in an input)
function onPaste(e) {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const files = Array.from(e.clipboardData?.files || []);
  if (files.length) {
    staging.add(files);
    notice.value = '';
    return;
  }
  const text = e.clipboardData?.getData('text/plain');
  if (text?.trim()) {
    staging.addText(text);
    notice.value = '';
  }
}

// Springy landing animation: each incoming tile flies up with slight angle/offset.
function onEnter(el, done) {
  const driftX = (Math.random() - 0.5) * 36;
  const startRot = (Math.random() - 0.5) * 18;
  const endRot = (Math.random() - 0.5) * 3;
  const anim = el.animate(
    [
      { opacity: 0, transform: `translate(${driftX}px, 65vh) scale(0.35) rotate(${startRot}deg)` },
      { opacity: 1, transform: `translate(0, -10px) scale(1.05) rotate(${endRot}deg)`, offset: 0.72 },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 760, easing: 'cubic-bezier(0.22, 1.35, 0.36, 1)', fill: 'both' },
  );
  anim.onfinish = done;
}

// Velocity-mapped launch animation: harder shakes launch faster with fan-out.
function flight(mag = 22) {
  const els = [...(trayEl.value?.querySelectorAll('.tray-item') || [])];
  if (!els.length) return Promise.resolve();
  const speedFactor = Math.max(0.6, Math.min(1.25, 22 / Math.max(14, mag)));
  const duration = Math.round(620 * speedFactor);
  const mid = (els.length - 1) / 2;
  return Promise.all(
    els.map((el, i) => {
      const spreadX = (i - mid) * 26;
      const rot = (i - mid) * 7 - 10;
      return el.animate(
        [
          { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1 },
          { transform: `translate(${spreadX}px, -110vh) rotate(${rot}deg) scale(0.65)`, opacity: 0 },
        ],
        { duration, delay: i * 65, easing: 'cubic-bezier(0.5, 0, 0.8, 0.35)', fill: 'forwards' },
      ).finished.catch(() => {});
    }),
  );
}

async function throwAll(mag = 22) {
  if (throwing.value || !staging.items.length) return;
  const to = target.value;
  if (!to) {
    notice.value = 'No paired device is online. Open Devices to check.';
    return;
  }
  throwing.value = true;
  pulseThrow.value = true;
  setTimeout(() => (pulseThrow.value = false), 500);
  navigator.vibrate?.([20, 40, 35]);
  playThrowSound();
  try {
    await flight(mag);
    const files = staging.items.map((i) => i.file);
    const errors = await sendFiles(to, files);
    staging.clear();
    notice.value = errors.join(' · ');
  } finally {
    throwing.value = false;
  }
}

async function retryOut(t) {
  if (!t.rawFile) return;
  const peerId = t.peerId;
  const file = t.rawFile;
  transfers.remove(t.id);
  const errors = await sendFiles(peerId, [file]);
  if (errors.length) notice.value = errors.join(' · ');
}

function saveAll() {
  doneInbox.value.forEach((t, i) => {
    setTimeout(() => {
      const a = document.createElement('a');
      a.href = t.url;
      a.download = t.name;
      a.click();
    }, i * 160);
  });
}

async function open(t) {
  if (t.status !== 'done' || !t.url) return;
  viewing.value = t;
  viewingText.value = '';
  copied.value = false;
  if (t.kind === 'text') {
    try {
      viewingText.value = await (await fetch(t.url)).text();
    } catch {
      viewingText.value = '';
    }
  }
}

async function copyViewingText() {
  if (!viewingText.value) return;
  await navigator.clipboard?.writeText(viewingText.value).catch(() => {});
  copied.value = true;
  setTimeout(() => (copied.value = false), 1500);
}

function deleteViewing() {
  if (!viewing.value) return;
  transfers.remove(viewing.value.id);
  viewing.value = null;
}

function onLightboxTouchStart(e) {
  touchStartY = e.touches[0]?.clientY || 0;
}
function onLightboxTouchEnd(e) {
  const dy = (e.changedTouches[0]?.clientY || 0) - touchStartY;
  if (dy > 90) viewing.value = null;
}

function startShake() {
  shake?.stop();
  shake = watchShake((mag) => {
    if (staging.items.length) throwAll(mag);
  });
  tiltWatcher?.stop();
  tiltWatcher = watchTilt((t) => {
    tilt.value = t;
  });
  motion.value = 'ready';
  clearTimeout(checkTimer);
  checkTimer = setTimeout(() => {
    if (!shake?.sawMotion()) motion.value = 'none';
  }, 4000);
}

async function enableShake() {
  try {
    const result = await requestMotion();
    if (result !== 'granted') {
      motion.value = 'denied';
      return;
    }
    startShake();
  } catch {
    motion.value = 'none';
  }
}

onMounted(() => {
  window.addEventListener('paste', onPaste);
  if (!window.isSecureContext) {
    motion.value = 'none';
    return;
  }
  if (needsMotionPermission()) motion.value = 'needs-permission';
  else startShake();
});

onBeforeUnmount(() => {
  window.removeEventListener('paste', onPaste);
  shake?.stop();
  tiltWatcher?.stop();
  clearTimeout(checkTimer);
});
</script>

<template>
  <main
    class="page"
    @dragenter.prevent="onDragEnter"
    @dragover.prevent
    @dragleave="onDragLeave"
    @drop.prevent="onDrop"
  >
    <div v-if="dragging" class="drop-overlay">
      <div class="drop-box">
        <span class="drop-ring" />
        <strong>Drop files to stage</strong>
        <span class="muted">Up to 50 MB each</span>
      </div>
    </div>

    <header class="top">
      <div class="brand-wrap">
        <span class="brand">Throw</span>
        <span class="status pill-status">
          <i class="dot" :class="{ on: devices.connection === 'online' }" />
          {{ statusText }}
        </span>
      </div>
      <div class="row compact">
        <button class="ghost small" @click="showNote = !showNote">{{ showNote ? 'Close' : 'Note / URL' }}</button>
        <button class="pill small" @click="picker.click()">Choose files</button>
      </div>
    </header>

    <input ref="picker" type="file" multiple class="sr-only" @change="onPicked" />

    <form v-if="showNote" class="note-bar" @submit.prevent="stageNote">
      <input
        v-model="noteText"
        class="input"
        placeholder="Paste a link or type a quick note…"
        autofocus
      />
      <button class="pill small" type="submit" :disabled="!noteText.trim()">Stage</button>
    </form>

    <p v-if="notice" class="error">{{ notice }}</p>

    <section v-if="!inbox.length" class="hero empty-hero">
      <div class="target-emblem" aria-hidden="true">
        <span class="emblem-ring r1" />
        <span class="emblem-ring r2" />
        <span class="emblem-dot" />
      </div>
      <h1>Nothing thrown yet.</h1>
      <p class="sub">
        Pick photos, drop files, or paste a link — then shake your phone to throw them to a paired device.
      </p>
      <div class="row">
        <button class="pill" @click="picker.click()">Choose files</button>
        <button class="ghost" @click="showNote = true">Throw a link / note</button>
      </div>
    </section>

    <template v-else>
      <div class="inbox-bar">
        <span class="muted mono">{{ inbox.length }} received</span>
        <div class="row compact">
          <button v-if="doneInbox.length > 1" class="ghost small" @click="saveAll">Save all</button>
          <button class="link" @click="transfers.clearDirection('in')">Clear</button>
        </div>
      </div>

      <TransitionGroup tag="div" class="grid" :css="false" @enter="onEnter">
        <div
          v-for="t in inbox"
          :key="t.id"
          class="tile"
          :class="{ failed: t.status === 'failed' }"
          @click="open(t)"
        >
          <img v-if="previewOf(t)" :src="previewOf(t)" :alt="t.name" />
          <div v-else class="file-card">
            <span class="kind">{{ t.kind }}</span>
            <span class="fname">{{ t.name }}</span>
          </div>

          <span v-if="t.size && t.status === 'done'" class="size-pill mono">{{ formatBytes(t.size) }}</span>
          <div v-if="t.status === 'receiving'" class="overlay">
            <div class="ring" :style="{ '--p': `${Math.round(t.progress * 100)}%` }" />
          </div>
          <div v-if="t.status === 'failed'" class="overlay fail">{{ t.error || 'Failed' }}</div>
          <div v-if="t.kind === 'video' && t.status === 'done'" class="badge">▶</div>
        </div>
      </TransitionGroup>
    </template>

    <section v-if="outbox.length" class="transfers">
      <div class="inbox-bar">
        <h2>Sent</h2>
        <button class="link" @click="transfers.clearDirection('out')">Clear</button>
      </div>
      <ul class="tlist">
        <li v-for="t in outbox" :key="t.id" class="transfer">
          <div class="thumb">
            <img v-if="t.url" :src="t.url" :alt="t.name" />
            <span v-else class="kind">{{ t.kind }}</span>
          </div>
          <div class="meta">
            <div class="fname">{{ t.name }}</div>
            <div class="muted mono" style="font-size: 12px;">
              {{ t.status === 'failed' ? (t.error || 'Failed') : t.status === 'done' ? 'Delivered' : `${Math.round(t.progress * 100)}%` }}
            </div>
            <div v-if="t.status === 'sending' || t.status === 'queued'" class="bar">
              <i :style="{ width: `${Math.round(t.progress * 100)}%` }" />
            </div>
          </div>
          <button v-if="t.status === 'failed' && t.rawFile" class="ghost small" @click="retryOut(t)">Retry</button>
          <button class="link" @click="transfers.remove(t.id)">×</button>
        </li>
      </ul>
    </section>

    <footer v-if="staging.items.length" class="tray" :class="{ pulsing: pulseThrow }">
      <div
        ref="trayEl"
        class="tray-items"
        :style="{
          transform: `perspective(600px) rotateY(${tilt.x * 6}deg) rotateX(${-tilt.y * 6}deg)`,
        }"
      >
        <div v-for="s in staging.items" :key="s.id" class="tray-item">
          <img v-if="s.kind === 'image'" :src="s.url" :alt="s.name" />
          <span v-else class="kind">{{ s.kind }}</span>
          <button class="tray-x" aria-label="Remove" @click.stop="staging.remove(s.id)">×</button>
        </div>
      </div>

      <p class="muted tray-hint">
        <span v-if="motion === 'ready'">Shake to throw, or tap Throw.</span>
        <span v-else-if="motion === 'needs-permission'">Turn on shake to throw by flicking your phone.</span>
        <span v-else-if="motion === 'denied'">Motion access is off. Tap Throw.</span>
        <span v-else-if="motion === 'none'">No motion sensor here. Tap Throw.</span>
        <span v-else>Checking motion sensor…</span>
      </p>

      <div v-if="onlinePeers.length" class="targets">
        <span class="muted">Send to</span>
        <button
          v-for="p in onlinePeers"
          :key="p.id"
          class="chip"
          :class="{ on: p.id === target }"
          @click="staging.targetId = p.id"
        >{{ p.name }}</button>
      </div>
      <p v-else class="muted">No paired device is online.</p>

      <div class="row between">
        <button class="pill" :disabled="throwing || !target" @click="throwAll(22)">
          Throw {{ staging.items.length }}
        </button>
        <div class="row compact">
          <button v-if="motion === 'needs-permission'" class="ghost small" @click="enableShake">Turn on shake</button>
          <button class="link" @click="staging.clear()">Clear</button>
        </div>
      </div>
    </footer>

    <div
      v-if="viewing"
      class="lightbox"
      @click.self="viewing = null"
      @touchstart.passive="onLightboxTouchStart"
      @touchend.passive="onLightboxTouchEnd"
    >
      <img v-if="viewing.kind === 'image'" :src="viewing.url" :alt="viewing.name" />
      <video v-else-if="viewing.kind === 'video'" :src="viewing.url" controls playsinline />
      <div v-else-if="viewing.kind === 'text'" class="text-preview">
        <span class="kind">Note / URL</span>
        <pre>{{ viewingText || viewing.name }}</pre>
      </div>
      <div v-else class="file-card big">
        <span class="kind">{{ viewing.kind }}</span>
        <span class="fname">{{ viewing.name }}</span>
      </div>

      <p class="muted mono" style="font-size: 12px;">
        {{ viewing.name }}<span v-if="viewing.size"> · {{ formatBytes(viewing.size) }}</span>
      </p>

      <div class="row">
        <button v-if="viewing.kind === 'text'" class="pill" @click="copyViewingText">
          {{ copied ? 'Copied' : 'Copy' }}
        </button>
        <a
          v-if="isViewingUrl"
          class="ghost"
          :href="viewingText.trim()"
          target="_blank"
          rel="noopener noreferrer"
        >Open link</a>
        <a class="pill" :href="viewing.url" :download="viewing.name">Save</a>
        <button class="ghost" @click="deleteViewing">Delete</button>
        <button class="ghost" @click="viewing = null">Close</button>
      </div>
    </div>
  </main>
</template>
