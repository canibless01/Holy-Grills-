/**
 * Dev server for the UI preview.
 *
 * Started programmatically rather than through the vite CLI, because the CLI
 * wrapper in this sandbox was resolving a stale config and kept answering 403
 * to the preview host. This loads vite.config.ts directly, so `allowedHosts`
 * and the root are exactly what the config says.
 */
import { createServer } from 'vite';

const server = await createServer({
  configFile: 'vite.config.ts',
  server: { port: 5199, host: '0.0.0.0', strictPort: true },
});
await server.listen();
server.printUrls();
console.log('allowedHosts =', JSON.stringify(server.config.server.allowedHosts));
