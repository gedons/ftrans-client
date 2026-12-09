<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { send, on } from '../services/signaling';

const router = useRouter();
const route = useRoute();
const digits = ref('');
const error = ref('');
const busy = ref(false);
let unsubs = [];

const clean = (v) => String(v ?? '').replace(/\D/g, '').slice(0, 6);

function join() {
  if (digits.value.length !== 6) {
    error.value = 'Enter all six digits.';
    return;
  }
  error.value = '';
  busy.value = true;
  send({ type: 'pair-join', code: digits.value });
}

onMounted(() => {
  unsubs = [
    on('paired', () => router.replace('/devices')),
    on('error', (msg) => { busy.value = false; error.value = msg.message; }),
  ];
  // Arrived from a QR scan: join automatically.
  const fromLink = clean(route.query.code);
  if (fromLink) {
    digits.value = fromLink;
    join();
  }
});

onBeforeUnmount(() => unsubs.forEach((fn) => fn()));
</script>

<template>
  <main class="page">
    <header class="top"><RouterLink to="/" class="brand">Throw</RouterLink></header>

    <section class="hero">
      <h1>Enter the code.</h1>
      <p class="sub">The six digits on your other screen.</p>

      <input
        class="codein"
        inputmode="numeric"
        maxlength="6"
        placeholder="000000"
        autocomplete="off"
        :value="digits"
        @input="digits = clean($event.target.value)"
        @keydown.enter="join"
      />

      <div class="row">
        <button class="pill" :disabled="busy" @click="join">{{ busy ? 'Pairing…' : 'Pair' }}</button>
      </div>
      <p v-if="error" class="error">{{ error }}</p>
    </section>
  </main>
</template>
