import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the frontend runs on 5173 and forwards API and image
// requests to the Express server on 4000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
      '/images': 'http://localhost:4000',
    },
  },
});
