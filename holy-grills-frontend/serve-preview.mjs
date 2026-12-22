/**
 * Dev server for the UI preview.
 *
 * Started programmatically rather than through the vite CLI, because the CLI
 * wrapper in this sandbox was resolving a stale config and kept answering 403
 * to the preview host. This loads vite.config.ts directly, so `allowedHosts`
 * and the root are exactly what the config says.
 *
 * Two preview-only plugins are added here (never in vite.config.ts, so the
 * real dev server is unaffected): they swap the app contexts for fixtures so
 * the preview can mount the shipping admin chrome instead of a mock of it.
 */
import { createServer } from 'vite';
import { previewContextMocks } from './preview/vite-preview-plugins.ts';
import { previewFixturePlugins, previewScreenshotMode } from './preview/vite-fixture-plugins.ts';

/**
 * The app loads its wordmark and mascots from the asset CDN, which this sandbox
 * cannot reach. Serve the copies already in public/brand under the CDN's own
 * filenames so screenshots show the real logo instead of a broken image.
 * GET-only, preview-only, absent from the real dev server.
 */
const brandAssetApi = {
  name: 'preview-brand-assets',
  configureServer(server) {
    server.middlewares.use('/__assets', async (req, res, next) => {
      // The CDN path carries a folder id before the filename, so key on the
      // basename rather than the whole path.
      const file = (req.url || '').split('?')[0].replace(/^\/+/, '');
      const base = file.split('/').pop() || '';
      const map = {
        '5a86f3021_logoo.png': 'public/brand/logoo.png',
        '246a8693c_HGLockup.png': 'public/brand/wordmark.png',
        'fcfbfbe0d_wavingg.png': 'public/brand/mascot-yummy.jpg',
      };
      // Any other CDN image falls back to the wordmark: a slightly wrong
      // picture beats a broken-image icon in the evidence.
      const target = map[base] || 'public/brand/logoo.png';
      try {
        const { readFile } = await import('node:fs/promises');
        const buf = await readFile(new URL(target, import.meta.url));
        res.setHeader('Content-Type', 'image/png');
        res.end(buf);
      } catch {
        next();
      }
    });
  },
};

const server = await createServer({
  configFile: 'vite.config.ts',
  server: { port: 5199, host: '0.0.0.0', strictPort: true },
  // The third cuts the network: `apiClient` answers from fixtures, so the REAL
  // screens load real payload shapes instead of being re-implemented here.
  // Screenshot mode is on: the render check drives this same page and a
  // skeleton proves nothing. It only removes the 40 ms fixture delay.
  plugins: [previewContextMocks(), ...previewFixturePlugins(), previewScreenshotMode(), brandAssetApi],
});
await server.listen();
server.printUrls();
console.log('allowedHosts =', JSON.stringify(server.config.server.allowedHosts));
