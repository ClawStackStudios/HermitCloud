import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const rawTls = (process.env.TLS_ENABLED ?? env.TLS_ENABLED ?? '').trim().toLowerCase();
  const backendTlsEnabled = rawTls === 'true' || rawTls === '1' || rawTls === 'yes';

  return {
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
  };
});
