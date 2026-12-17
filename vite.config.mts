import react from '@vitejs/plugin-react';
import autoprefixer from 'autoprefixer';
import { fileURLToPath } from 'node:url';
import tailwindcss from 'tailwindcss';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  publicDir: 'src/public',
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  css: { postcss: { plugins: [tailwindcss('./src/tailwind.config.cjs'), autoprefixer()] } },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
