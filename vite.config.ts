import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 6767,
    strictPort: true,
    host: true,
    proxy: {
      '/api': 'http://localhost:6868',
    },
  },
});
