import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { crx } from '@crxjs/vite-plugin';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import manifestJson from './manifest.json';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const gatewayOrigin = new URL(
    env.VITE_API_BASE_URL ??
      env.VITE_GATEWAY_ORIGIN ??
      'http://localhost:3000',
  ).origin;
  const manifest = {
    ...manifestJson,
    host_permissions: [`${gatewayOrigin}/*`],
  };

  return {
    plugins: [react(), tailwindcss(), crx({ manifest })],
    test: {
      environment: 'jsdom',
      clearMocks: true,
    },
  };
});
