<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { useTransfersStore } from '../stores/transfers';
import { useDevicesStore } from '../stores/devices';
import { useStagingStore } from '../stores/staging';
import { sendFiles } from '../services/transfer';
import { watchShake, requestMotion, needsMotionPermission } from '../services/shake';

const transfers = useTransfersStore();
const devices = useDevicesStore();
const staging = useStagingStore();

const picker = ref(null);
const trayEl = ref(null);
const notice = ref('');
const viewing = ref(null);
const throwing = ref(false);
// checking | needs-permission | ready | denied | none
const motion = ref('checking');
let shake = null;
let checkTimer = null;

const inbox = computed(() => transfers.items.filter((t) => t.direction === 'in'));
const onlinePeers = computed(() => devices.paired.filter((p) => devices.isOnline(p.id)));
const target = computed(() => {
  const chosen = onlinePeers.value.find((p) => p.id === staging.targetId);
  return (chosen || onlinePeers.value[0])?.id || null;
});

const previewOf = (t) => (t.kind === 'image' && t.url ? t.url : t.thumbUrl);

function onPicked(e) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  if (files.length) {
    staging.add(files);
    notice.value = '';
  }
}

// Landing animation: each new photo flies up from the bottom edge and settles.
function onEnter(el, done) {
  const anim = el.animate(
    [
      { opacity: 0, transform: 'translate(0, 70vh) scale(0.35) rotate(12deg)' },
      { opacity: 1, transform: 'translate(0, -8px) scale(1.06) rotate(-2deg)', offset: 0.7 },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 800, easing: 'ease-out', fill: 'both' },
  );
  anim.onfinish = done;
}

// Phone side: staged thumbnails fly off the top of the screen.
function flight() {
  const els = [...(trayEl.value?.querySelectorAll('.tray-item') || [])];
  if (!els.length) return Promise.resolve();
  return Promise.all(
    els.map((el, i) =>
      el.animate(
        [
          { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1 },
          { transform: 'translate(0, -110vh) rotate(-14deg) scale(0.7)', opacity: 0 },
        ],
        { duration: 700, delay: i * 90, easing: 'cubic-bezier(0.5, 0, 0.8, 0.4)', fill: 'forwards' },
      ).finished.catch(() => {}),
    ),
  );
}

async function throwAll() {
  if (throwing.value || !staging.items.length) return;
  const to = target.value;
  if (!to) {
    notice.value = 'No paired device is online. Open Devices to check.';
    return;
  }
  throwing.value = true;
  navigator.vibrate?.(30);
  try {
    await flight();
    const files = staging.items.map((i) => i.file);
    const errors = await sendFiles(to, files);
    staging.clear();
    notice.value = errors.join(' · ');
  } finally {
    throwing.value = false;
  }
}

function startShake() {
  shake?.stop();
  shake = watchShake(() => {
    if (staging.items.length) throwAll();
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

function open(t) {
  if (t.status === 'done' && t.url) viewing.value = t;
}

onMounted(() => {
  if (!window.isSecureContext) {
    motion.value = 'none';
    return;
  }
  if (needsMotionPermission()) motion.value = 'needs-permission';
  else startShake();
});

onBeforeUnmount(() => {
  shake?.stop();
  clearTimeout(checkTimer);
});
</script>

<template>
  <main class="page">
    <header class="top">
      <span class="brand">Throw</span>
      <button class="ghost small" @click="picker.click()">Choose photos</button>
    </header>

    <input ref="picker" type="file" multiple class="sr-only" @change="onPicked" />

    <p v-if="notice" class="error">{{ notice }}</p>

    <section v-if="!inbox.length" class="hero">
      <h1>Nothing thrown yet.</h1>
      <p class="sub">Pick photos on a paired device, then shake it. They land here.</p>
    </section>

    <TransitionGroup v-else tag="div" class="grid" :css="false" @enter="onEnter">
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

        <div v-if="t.status === 'receiving'" class="overlay">
          <div class="ring" :style="{ '--p': `${Math.round(t.progress * 100)}%` }" />
        </div>
        <div v-if="t.status === 'failed'" class="overlay fail">{{ t.error || 'Failed' }}</div>
        <div v-if="t.kind === 'video' && t.status === 'done'" class="badge">▶</div>
      </div>
    </TransitionGroup>

    <footer v-if="staging.items.length" class="tray">
      <div ref="trayEl" class="tray-items">
        <div v-for="s in staging.items" :key="s.id" class="tray-item">
          <img v-if="s.kind === 'image'" :src="s.url" :alt="s.name" />
          <span v-else class="kind">{{ s.kind }}</span>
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
        <button class="pill" :disabled="throwing || !target" @click="throwAll">
          Throw {{ staging.items.length }}
        </button>
        <div class="row">
          <button v-if="motion === 'needs-permission'" class="ghost small" @click="enableShake">Turn on shake</button>
          <button class="link" @click="staging.clear()">Clear</button>
        </div>
      </div>
    </footer>

    <div v-if="viewing" class="lightbox" @click.self="viewing = null">
      <img v-if="viewing.kind === 'image'" :src="viewing.url" :alt="viewing.name" />
      <video v-else-if="viewing.kind === 'video'" :src="viewing.url" controls playsinline />
      <div v-else class="file-card big"><span class="fname">{{ viewing.name }}</span></div>
      <div class="row">
        <a class="pill" :href="viewing.url" :download="viewing.name">Save</a>
        <button class="ghost" @click="viewing = null">Close</button>
      </div>
    </div>
  </main>
</template>
