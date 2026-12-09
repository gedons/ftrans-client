import { createRouter, createWebHistory } from 'vue-router';
import Home from './views/Home.vue';
import PairNew from './views/PairNew.vue';
import PairJoin from './views/PairJoin.vue';

export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: Home },
    { path: '/pair/new', name: 'pair-new', component: PairNew },
    { path: '/pair/join', name: 'pair-join', component: PairJoin },
  ],
});
