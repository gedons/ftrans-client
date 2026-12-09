import { defineStore } from 'pinia';
import { markRaw } from 'vue';

// Files picked on this device, waiting to be thrown.
export const useStagingStore = defineStore('staging', {
  state: () => ({
    items: [],       // { id, file (raw), name, kind, url, previewText? }
    targetId: null,  // chosen paired device
  }),

  actions: {
    add(files) {
      for (const file of files) {
        const kind = file.type.startsWith('image/') ? 'image'
          : file.type.startsWith('video/') ? 'video'
          : file.type.startsWith('text/') ? 'text' : 'file';
        this.items.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file: markRaw(file), // keep the File object out of Vue's reactive proxy
          name: file.name,
          kind,
          url: kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : null,
        });
      }
    },

    addText(text) {
      const clean = String(text || '').trim();
      if (!clean) return;
      const isUrl = /^https?:\/\/\S+$/i.test(clean);
      const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
      const name = isUrl ? `link-${stamp}.txt` : `note-${stamp}.txt`;
      const file = new File([clean], name, { type: 'text/plain' });
      this.items.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file: markRaw(file),
        name,
        kind: 'text',
        previewText: clean,
        url: null,
      });
    },

    remove(id) {
      const item = this.items.find((i) => i.id === id);
      if (item?.url) URL.revokeObjectURL(item.url);
      this.items = this.items.filter((i) => i.id !== id);
    },

    clear() {
      this.items.forEach((i) => i.url && URL.revokeObjectURL(i.url));
      this.items = [];
    },
  },
});
