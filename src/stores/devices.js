import { defineStore } from 'pinia';
import {
  getDeviceId,
  getDeviceName,
  setDeviceName,
  loadPaired,
  savePaired,
} from '../services/device';

export const useDevicesStore = defineStore('devices', {
  state: () => ({
    deviceId: getDeviceId(),
    name: getDeviceName(),
    paired: loadPaired(),   // [{ id, name, addedAt }]
    online: {},             // { [deviceId]: true }
    connection: 'connecting', // connecting | online | offline
  }),

  getters: {
    isOnline: (state) => (id) => !!state.online[id],
  },

  actions: {
    addPaired(peer) {
      if (this.paired.some((p) => p.id === peer.deviceId)) return;
      this.paired.push({ id: peer.deviceId, name: peer.name, addedAt: Date.now() });
      savePaired(this.paired);
    },

    removePaired(id) {
      this.paired = this.paired.filter((p) => p.id !== id);
      savePaired(this.paired);
    },

    setName(name) {
      this.name = name.trim().slice(0, 40);
      setDeviceName(this.name);
    },

    setOnline(id, isOn) {
      this.online = { ...this.online, [id]: isOn };
    },

    setOnlineAll(ids) {
      this.online = Object.fromEntries(ids.map((id) => [id, true]));
    },
  },
});
