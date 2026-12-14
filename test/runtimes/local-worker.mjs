import { build } from 'esbuild';
import { Miniflare } from 'miniflare';

export async function localWorker(entryPoint) {
  const bundle = await build({
    entryPoints: [entryPoint],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    write: false,
  });
  return new Miniflare({
    telemetry: { enabled: false },
    workers: [{
      config: {
        name: 'parser',
        compatibilityDate: '2026-01-01',
        manifest: {
          mainModule: 'parser.mjs',
          modules: { 'parser.mjs': { type: 'esm', contents: bundle.outputFiles[0].text } },
        },
      },
    }],
  });
}
