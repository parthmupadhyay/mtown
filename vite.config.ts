import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function modelManifestPlugin(): Plugin {
  const virtualModuleId = 'virtual:model-manifest';
  const resolvedVirtualModuleId = `\0${virtualModuleId}`;

  return {
    name: 'mtown-model-manifest',
    resolveId(id) {
      if (id === virtualModuleId) {
        return resolvedVirtualModuleId;
      }
      return null;
    },
    load(id) {
      if (id !== resolvedVirtualModuleId) {
        return null;
      }
      const modelsDir = path.resolve(__dirname, 'public/models');
      let models: string[] = [];
      if (fs.existsSync(modelsDir)) {
        models = fs
          .readdirSync(modelsDir)
          .filter((file) => file.toLowerCase().endsWith('.glb'))
          .sort();
      }
      return `export const AVAILABLE_MODELS = ${JSON.stringify(models)};`;
    },
  };
}

export default defineConfig({
  plugins: [modelManifestPlugin()],
  assetsInclude: ['**/*.glb'],
  optimizeDeps: {
    include: ['@dimforge/rapier3d-compat'],
  },
  build: {
    target: 'es2022',
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
});
