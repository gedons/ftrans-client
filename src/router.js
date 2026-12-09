import { createRouter, createWebHistory } from 'vue-router';
import Stage from './views/Stage.vue';
import Devices from './views/Devices.vue';
import Settings from './views/Settings.vue';
import PairNew from './views/PairNew.vue';
import PairJoin from './views/PairJoin.vue';

export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'stage', component: Stage },
    { path: '/devices', name: 'devices', component: Devices },
    { path: '/settings', name: 'settings', component: Settings },
    { path: '/pair/new', name: 'pair-new', component: PairNew },
    { path: '/pair/join', name: 'pair-join', component: PairJoin },
  ],
});
