import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import basicSsl from '@vitejs/plugin-basic-ssl';

// basicSsl serves the dev app over HTTPS, which iPhone motion (shake) requires.
// Dev certificates are self-signed: accept the browser warning once.
export default defineConfig({
  plugins: [vue(), basicSsl()],
  server: { host: true, port: 5173 },
});
