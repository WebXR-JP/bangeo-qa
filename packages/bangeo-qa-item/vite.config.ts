import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import federation from '@originjs/vite-plugin-federation';

export default defineConfig({
  plugins: [
    react(),
    federation({
      name: 'bangeo_qa_item',
      filename: 'remoteEntry.js',
      exposes: {
        './Item': './src/index.tsx',
      },
      shared: {
        react: { singleton: true, requiredVersion: '*' },
        'react-dom': { singleton: true, requiredVersion: '*' },
        'react-dom/client': { singleton: true },
        'react/jsx-runtime': { singleton: true },
        three: { singleton: true, requiredVersion: '*' },
        '@react-three/fiber': { singleton: true, requiredVersion: '*' },
        '@react-three/drei': { singleton: true, requiredVersion: '*' },
        '@xrift/world-components': { singleton: true, requiredVersion: '*' },
      },
    }),
  ],
  build: {
    target: 'esnext',
    minify: false,
    cssCodeSplit: false,
    assetsDir: '',
    rollupOptions: {
      external: ['@pmndrs/uikit', '@react-three/uikit', '@react-three/rapier', 'hls.js'],
    },
  },
  define: {
    global: 'globalThis',
  },
});
