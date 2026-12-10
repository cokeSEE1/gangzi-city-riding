import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * 自动扫描 public/models/cars/*.glb 并生成 virtual:car-manifest 虚拟模块，
 * 支持开发模式下新增/删除模型文件或修改 overrides.json 自动触发热更新。
 */
function carModelsManifestPlugin() {
  const virtualModuleId = 'virtual:car-manifest';
  const resolvedVirtualModuleId = `\0${virtualModuleId}`;
  const carsDir = path.resolve(__dirname, 'public/models/cars');

  function readManifestPayload() {
    let manifest = [];
    let overrides = {};

    if (fs.existsSync(carsDir)) {
      const entries = fs.readdirSync(carsDir, { withFileTypes: true });
      manifest = entries
        .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && entry.name.toLowerCase().endsWith('.glb'))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b))
        .map((fileName) => ({
          id: fileName.replace(/\.glb$/i, ''),
          fileName,
          url: `/models/cars/${encodeURIComponent(fileName)}`,
        }));

      const overridesPath = path.join(carsDir, 'overrides.json');
      if (fs.existsSync(overridesPath)) {
        try {
          const raw = fs.readFileSync(overridesPath, 'utf-8');
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            overrides = parsed;
          }
        } catch (err) {
          console.warn('[carModelsManifestPlugin] overrides.json 解析失败，已忽略:', err.message);
        }
      }
    }

    return (
      `export const CAR_MODEL_MANIFEST = ${JSON.stringify(manifest)};\n` +
      `export const CAR_MODEL_OVERRIDES = ${JSON.stringify(overrides)};\n`
    );
  }

  return {
    name: 'car-models-manifest',
    resolveId(id) {
      if (id === virtualModuleId) return resolvedVirtualModuleId;
      return null;
    },
    load(id) {
      if (id === resolvedVirtualModuleId) {
        return readManifestPayload();
      }
      return null;
    },
    configureServer(server) {
      server.watcher.add(carsDir);
      const handleCarDirChange = (changedPath) => {
        const normalizedChanged = path.resolve(changedPath);
        if (!normalizedChanged.startsWith(carsDir)) return;
        const lower = normalizedChanged.toLowerCase();
        if (!lower.endsWith('.glb') && !lower.endsWith('overrides.json')) return;
        const mod = server.moduleGraph.getModuleById(resolvedVirtualModuleId);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
          server.ws.send({ type: 'full-reload', path: '*' });
        }
      };
      server.watcher.on('add', handleCarDirChange);
      server.watcher.on('unlink', handleCarDirChange);
      server.watcher.on('change', handleCarDirChange);
    },
  };
}

export default defineConfig({
  plugins: [carModelsManifestPlugin()],
  css: {
    postcss: {
      plugins: []
    }
  },
  server: {
    port: 5174,
    host: true,
    open: true
  }
});
