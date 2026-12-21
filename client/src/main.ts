import { createApp } from 'vue';
import { createBootstrap } from 'bootstrap-vue-next';

import 'bootstrap/dist/css/bootstrap.css';
import 'bootstrap-vue-next/dist/bootstrap-vue-next.css';
import './styles/themes.css';

import App from './App.vue';

import AuditView from './components/audit/AuditView.vue';
const app = createApp(new URLSearchParams(location.search).has('audit') ? AuditView : App);
app.use(createBootstrap());
app.mount('#app');
