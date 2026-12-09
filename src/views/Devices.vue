<script setup>
import { computed } from 'vue';
import { useDevicesStore } from '../stores/devices';
import { watchPaired } from '../services/signaling';

const devices = useDevicesStore();
const statusText = computed(() => ({
  connecting: 'Connecting…',
  online: 'Ready',
  offline: 'Offline, retrying',
})[devices.connection]);

function unpair(id) {
  devices.removePaired(id);
  watchPaired();
}
</script>

<template>
  <main class="page">
    <header class="top">
      <span class="brand">Throw</span>
      <span class="status"><i class="dot" :class="{ on: devices.connection === 'online' }" />{{ statusText }}</span>
    </header>

    <section class="hero">
      <h1>Devices.</h1>
      <p class="sub">Pair once. Paired devices reconnect automatically when both are online.</p>
      <div class="row">
        <RouterLink class="pill" to="/pair/new">Pair a device</RouterLink>
        <RouterLink class="ghost" to="/pair/join">Enter code</RouterLink>
      </div>
    </section>

    <ul v-if="devices.paired.length" class="list">
      <li v-for="d in devices.paired" :key="d.id">
        <i class="dot" :class="{ on: devices.isOnline(d.id) }" />
        <span class="name">{{ d.name }}</span>
        <span class="muted">{{ devices.isOnline(d.id) ? 'online' : 'offline' }}</span>
        <button class="link" @click="unpair(d.id)">Remove</button>
      </li>
    </ul>
    <p v-else class="muted list-empty">No paired devices yet.</p>
  </main>
</template>
