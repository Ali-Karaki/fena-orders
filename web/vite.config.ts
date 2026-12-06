import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * The SPA calls /api (the Orders API) and /stub (the Notifications stub) on its own origin;
 * Vite forwards them, in dev and in preview. Targets can be changed for the scale profile.
 */
const proxy = {
  '/api': {
    target: process.env.API_URL ?? 'http://localhost:4100',
    rewrite: (path: string) => path.replace(/^\/api/, ''),
  },
  '/stub': {
    target: process.env.STUB_URL ?? 'http://localhost:4200',
    rewrite: (path: string) => path.replace(/^\/stub/, ''),
  },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 5173, strictPort: true, proxy },
});
