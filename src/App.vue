<script setup>
import { watch } from 'vue';
import { useRoute } from 'vue-router';
import { useTransfersStore } from './stores/transfers';

const route = useRoute();
const transfers = useTransfersStore();

watch(
  () => route.path,
  (path) => transfers.setOnInbox(path === '/'),
  { immediate: true },
);
</script>

<template>
  <nav class="nav">
    <div class="nav-pill">
      <RouterLink to="/">
        Inbox
        <span v-if="transfers.unread" class="nav-badge">{{ transfers.unread }}</span>
      </RouterLink>
      <RouterLink to="/devices">Devices</RouterLink>
      <RouterLink to="/settings">Settings</RouterLink>
    </div>
  </nav>
  <RouterView />
</template>
