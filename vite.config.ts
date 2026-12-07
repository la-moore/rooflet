import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import scarlab from '@scarlab-icons/unplugin/vite';

export default defineConfig({
  base: './',
  plugins: [
    vue(),
    tailwindcss(),
    scarlab({
      safelist: [
        'home', 'grid', 'palette', 'layers', 'download', 'refresh-reverse',
        'crosshair', 'maximize', 'x', 'x-lg', 'chevron-right-lg', 'box', 'fire', 'login', 'check-circle', 'alert-triangle',
        'document-zip', 'document-text', 'document', 'shuffle',
        'arrow-turn-left', 'plus-lg', 'minus-lg', 'hand', 'refresh',
      ],
    }),
  ],
  worker: {
    format: 'es',
  },
  build: {
    target: 'esnext',
    outDir: 'dist',
  },
});
