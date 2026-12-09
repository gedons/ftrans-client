import { defineStore } from 'pinia';

// One record per file transfer, on both the sending and receiving device.
// status: queued | sending | receiving | done | failed
export const useTransfersStore = defineStore('transfers', {
  state: () => ({
    items: [],
    unread: 0,
    onInbox: true,
  }),

  actions: {
    // Create the record if missing, otherwise merge into it.
    upsert(id, data) {
      const item = this.items.find((x) => x.id === id);
      if (item) Object.assign(item, data);
      else this.items.unshift({ id, progress: 0, status: 'queued', ...data });
    },

    // Update only; never recreate a record the user has cleared.
    update(id, data) {
      const item = this.items.find((x) => x.id === id);
      if (item) Object.assign(item, data);
    },

    markIncomingDone() {
      if (!this.onInbox) this.unread += 1;
    },

    setOnInbox(val) {
      this.onInbox = val;
      if (val) this.unread = 0;
    },

    remove(id) {
      const item = this.items.find((x) => x.id === id);
      if (item) [item.url, item.thumbUrl].forEach((u) => u && URL.revokeObjectURL(u));
      this.items = this.items.filter((x) => x.id !== id);
    },

    clearDirection(direction) {
      const keep = [];
      for (const item of this.items) {
        if (item.direction === direction && (item.status === 'done' || item.status === 'failed')) {
          [item.url, item.thumbUrl].forEach((u) => u && URL.revokeObjectURL(u));
        } else {
          keep.push(item);
        }
      }
      this.items = keep;
    },
  },
});
