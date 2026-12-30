import { cerebriPreview } from '../tools/cerebri-engine/vite.mjs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'node:url'

const configDir = path.dirname(fileURLToPath(import.meta.url))

const CHUNK_GROUPS: Record<string, string[]> = {
  'vendor-react': ['react', 'react-dom'],
}

const manualChunks = (id: string) => {
  if (!id.includes('node_modules')) return undefined
  if (id.includes('/node_modules/three/')) return 'vendor-three'
  for (const [chunkName, deps] of Object.entries(CHUNK_GROUPS)) {
    if (deps.some((dep) => id.includes(`/node_modules/${dep}/`))) {
      return chunkName
    }
  }
  return undefined
}

export default defineConfig({
  root: configDir,
  plugins: [react(), cerebriPreview()],
  base: '/',
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      "remotion/no-react": path.resolve(configDir, './node_modules/remotion/dist/esm/no-react.mjs'),
      '@': path.resolve(configDir, './src'),
      '@nexus/core': path.resolve(configDir, '../packages/nexus-core/src'),
      '@nexus/api': path.resolve(configDir, '../packages/nexus-core/src/api'),
      react: path.resolve(configDir, './node_modules/react'),
      'react-dom': path.resolve(configDir, './node_modules/react-dom'),
      'react/jsx-runtime': path.resolve(
        configDir,
        './node_modules/react/jsx-runtime.js',
      ),
      'react/jsx-dev-runtime': path.resolve(
        configDir,
        './node_modules/react/jsx-dev-runtime.js',
      ),
    },
  },
  server: {
    port: 5174,
    strictPort: true,
    fs: {
      allow: [path.resolve(configDir, '..')],
    },
    watch: {
      ignored: ['**/android/**', '**/ios/**', '**/dist/**', '**/build/**'],
    },
  },
  build: {
    // Capacitor needs smaller chunks for WebView
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks,
      }
    }
  },
  optimizeDeps: {
    entries: ['index.html'],
  },
})
