import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: true, // reachable from other devices on the same Wi-Fi (guest tracking via QR)
    // The web app calls /api/... on its own address; Vite passes those calls to the backend.
    // So a phone only needs port 5173, and the browser never makes a cross-origin call.
    proxy: {
      '/api': { target: 'http://localhost:4000', xfwd: true },
    },
  },
});
