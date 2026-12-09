import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import { startSignaling } from './services/signaling';
import { initTransfer } from './services/transfer';
import './style.css';

const app = createApp(App);
app.use(createPinia());   // pinia must exist before services use stores
app.use(router);
app.mount('#app');
startSignaling();
initTransfer();
