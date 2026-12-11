import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';

export async function buildApp({ serveFrontend = false } = {}) {
  const app = Fastify({ logger: true });

  app.get('/api/health', async () => ({ status: 'ok' }));

  if (serveFrontend) {
    await app.register(fastifyStatic, {
      root: path.resolve(import.meta.dirname, '../../frontend/dist'),
      cacheControl: false,
    });

    app.get('/book', async (_request, reply) => reply.sendFile('index.html'));
  }

  return app;
}
