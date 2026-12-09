<script setup>
import { computed } from 'vue';
import { useDevicesStore } from '../stores/devices';
import { watchPaired } from '../services/signaling';

const store = useDevicesStore();

const statusText = computed(() => ({
  connecting: 'Connecting…',
  online: 'Ready',
  offline: 'Offline, retrying',
})[store.connection]);

function unpair(id) {
  store.removePaired(id);
  watchPaired();
}
</script>

<template>
  <main class="page">
    <header class="top">
      <span class="brand">Throw</span>
      <span class="status"><i class="dot" :class="{ on: store.connection === 'online' }" />{{ statusText }}</span>
    </header>

    <section class="hero">
      <h1>Your devices.</h1>
      <p class="sub">Pair once. After that, shake a photo to the screen you pick.</p>
      <div class="row">
        <RouterLink class="pill" to="/pair/new">Pair a device</RouterLink>
        <RouterLink class="ghost" to="/pair/join">Enter code</RouterLink>
      </div>
    </section>

    <ul v-if="store.paired.length" class="list">
      <li v-for="d in store.paired" :key="d.id">
        <i class="dot" :class="{ on: store.isOnline(d.id) }" />
        <span class="name">{{ d.name }}</span>
        <span class="muted">{{ store.isOnline(d.id) ? 'online' : 'offline' }}</span>
        <button class="link" @click="unpair(d.id)">Remove</button>
      </li>
    </ul>
    <p v-else class="muted list-empty">No paired devices yet.</p>
  </main>
</template>
