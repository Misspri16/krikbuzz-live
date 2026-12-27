import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development, forward API and WebSocket calls to the Express server.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
