<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import QRCode from 'qrcode';
import { send, on } from '../services/signaling';

const router = useRouter();
const code = ref('');
const qr = ref('');
const expiresAt = ref(0);
const secondsLeft = ref(0);
const error = ref('');
let unsubs = [];
let timer = null;

const joinUrl = (c) => `${location.origin}/pair/join?code=${c}`;

function startCountdown() {
  clearInterval(timer);
  timer = setInterval(() => {
    secondsLeft.value = Math.max(0, Math.ceil((expiresAt.value - Date.now()) / 1000));
    if (secondsLeft.value === 0) code.value = '';
  }, 500);
}

function newCode() {
  code.value = '';
  qr.value = '';
  error.value = '';
  send({ type: 'pair-create' });
}

onMounted(() => {
  unsubs = [
    on('pair-code', async (msg) => {
      code.value = msg.code;
      expiresAt.value = msg.expiresAt;
      qr.value = await QRCode.toDataURL(joinUrl(msg.code), {
        margin: 1,
        width: 480,
        color: { dark: '#0a0a0b', light: '#f5f5f6' },
      });
      startCountdown();
    }),
    on('paired', () => router.replace('/devices')),
    on('error', (msg) => { error.value = msg.message; }),
  ];
  newCode();
});

onBeforeUnmount(() => {
  unsubs.forEach((fn) => fn());
  clearInterval(timer);
});
</script>

<template>
  <main class="page">
    <header class="top"><RouterLink to="/" class="brand">Throw</RouterLink></header>

    <section class="hero">
      <h1>Scan or type.</h1>
      <p class="sub">
        On your other device, scan this code, or open Throw and enter the six digits.
        <span v-if="code">Expires in {{ secondsLeft }}s.</span>
      </p>

      <div v-if="qr" class="qr"><img :src="qr" alt="Pairing QR code" /></div>
      <div v-if="code" class="code">{{ code.split('').join(' ') }}</div>

      <p v-if="!code && !error" class="muted">Generating code…</p>
      <p v-if="!code && error === '' && expiresAt" class="muted">Code expired.</p>
      <p v-if="error" class="error">{{ error }}</p>

      <div class="row">
        <button class="pill" @click="newCode">New code</button>
      </div>
    </section>
  </main>
</template>
