<script setup>
import { ref, onBeforeUnmount } from 'vue';
import { useDevicesStore } from '../stores/devices';
import { reregister } from '../services/signaling';
import {
  getThreshold, setThreshold, calibrate, requestMotion, needsMotionPermission,
  watchShake, THRESHOLD_MIN, THRESHOLD_MAX,
} from '../services/shake';

const devices = useDevicesStore();
const name = ref(devices.name);
const nameSaved = ref(false);
const threshold = ref(getThreshold());
const calibrating = ref(false);
const note = ref('');
const testing = ref(false);
const testHits = ref(0);
let test = null;

function saveName() {
  devices.setName(name.value);
  name.value = devices.name;
  reregister();
  nameSaved.value = true;
  setTimeout(() => (nameSaved.value = false), 1500);
}

function saveThreshold() {
  setThreshold(threshold.value);
}

async function grantMotion() {
  const result = await requestMotion().catch(() => 'denied');
  note.value = result === 'granted' ? 'Shake is on.' : 'Motion access was denied. Allow it in browser settings.';
}

async function runCalibrate() {
  // Must come first in the tap handler on iOS.
  if (needsMotionPermission()) {
    const result = await requestMotion().catch(() => 'denied');
    if (result !== 'granted') {
      note.value = 'Motion access was denied.';
      return;
    }
  }
  calibrating.value = true;
  note.value = 'Shake your phone now…';
  const value = await calibrate(4000);
  calibrating.value = false;
  if (value === null) {
    note.value = 'No motion sensor detected.';
    return;
  }
  threshold.value = value;
  setThreshold(value);
  note.value = `Threshold set to ${value}. Try a shake.`;
}

function toggleTest() {
  if (testing.value) {
    test?.stop();
    test = null;
    testing.value = false;
    return;
  }
  testHits.value = 0;
  test = watchShake(() => { testHits.value += 1; });
  testing.value = true;
}

onBeforeUnmount(() => test?.stop());
</script>

<template>
  <main class="page">
    <header class="top"><span class="brand">Throw</span></header>

    <section class="hero">
      <h1>Settings.</h1>
    </section>

    <section class="section">
      <h2>This device</h2>
      <div class="field">
        <label for="dname">Name shown to other devices</label>
        <div class="row">
          <input id="dname" v-model="name" class="input" maxlength="40" />
          <button class="pill small" @click="saveName">{{ nameSaved ? 'Saved' : 'Save' }}</button>
        </div>
      </div>
    </section>

    <section class="section">
      <h2>Shake to throw</h2>
      <p class="sub">Shake or flick the phone to send the staged files. Raise the threshold if it triggers by accident.</p>

      <div class="row">
        <button class="ghost small" @click="grantMotion">Turn on shake</button>
        <button class="ghost small" :disabled="calibrating" @click="runCalibrate">
          {{ calibrating ? 'Listening…' : 'Calibrate to my shake' }}
        </button>
      </div>

      <div class="field">
        <label for="thr">Threshold: <strong>{{ threshold }}</strong> m/s² (lower is more sensitive)</label>
        <input
          id="thr"
          v-model.number="threshold"
          class="range"
          type="range"
          :min="THRESHOLD_MIN"
          :max="THRESHOLD_MAX"
          step="1"
          @change="saveThreshold"
        />
      </div>

      <div class="row">
        <button class="ghost small" @click="toggleTest">{{ testing ? 'Stop test' : 'Test shake' }}</button>
        <span v-if="testing" class="muted">Detected: {{ testHits }}</span>
      </div>

      <p v-if="note" class="muted note">{{ note }}</p>
    </section>

    <section class="section">
      <h2>Good to know</h2>
      <p class="sub">
        Shake needs HTTPS and a motion sensor. On iPhone, add Throw to your Home Screen so
        your paired devices are remembered.
      </p>
    </section>
  </main>
</template>
