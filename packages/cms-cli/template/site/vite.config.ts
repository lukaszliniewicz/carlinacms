import { sveltekit } from '@sveltejs/kit/vite';
import {
  carlinaCms,
  carlinaCmsCodeSplitting
} from '@carlinacms/sveltekit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [sveltekit(), carlinaCms()],
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        codeSplitting: carlinaCmsCodeSplitting()
      }
    }
  },
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 }
});
