import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import { startSignaling } from './services/signaling';
import './style.css';

const app = createApp(App);
app.use(createPinia());   // pinia must exist before the signaling service uses stores
app.use(router);
app.mount('#app');
startSignaling();
