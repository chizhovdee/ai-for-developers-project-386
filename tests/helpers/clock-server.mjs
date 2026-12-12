// Test-only entrypoint: the production application, with a constructor-injected clock.
// Neither the normal server nor its HTTP API exposes clock controls.
import { buildApp } from '../../apps/backend/dist/app.js';

const app = await buildApp({
  serveFrontend: true,
  databasePath: process.env['DATABASE_PATH'],
  clock: () => new Date(process.argv[2]),
});
process.once('SIGTERM', () => void app.close());
process.once('SIGINT', () => void app.close());
await app.listen({ host: '127.0.0.1', port: 0 });
