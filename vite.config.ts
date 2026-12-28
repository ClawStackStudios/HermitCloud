import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const backendTlsEnabled = (process.env.TLS_ENABLED ?? '').trim().toLowerCase() === 'true';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 6767,
    strictPort: true,
    host: true,
    proxy: {
      '/api': {
        target: backendTlsEnabled ? 'https://localhost:6868' : 'http://localhost:6868',
        secure: false,
      },
    },
  },
});
