import { defineStore } from 'pinia';
import { markRaw } from 'vue';

// Files picked on this device, waiting to be thrown.
export const useStagingStore = defineStore('staging', {
  state: () => ({
    items: [],       // { id, file (raw), name, kind, url }
    targetId: null,  // chosen paired device
  }),

  actions: {
    add(files) {
      for (const file of files) {
        const kind = file.type.startsWith('image/') ? 'image'
          : file.type.startsWith('video/') ? 'video' : 'file';
        this.items.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file: markRaw(file), // keep the File object out of Vue's reactive proxy
          name: file.name,
          kind,
          url: kind === 'file' ? null : URL.createObjectURL(file),
        });
      }
    },

    clear() {
      this.items.forEach((i) => i.url && URL.revokeObjectURL(i.url));
      this.items = [];
    },
  },
});
