import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { nodeConfigs, runLab } from '../core/simulator.js';
import { scenarios } from '../core/scenarios.js';

const scenarioId = z.enum(['steady-state', 'hot-key', 'node-loss', 'tenant-surge']);
const runSchema = z.strictObject({
  scenarioId: scenarioId.default('hot-key'),
  policy: z.strictObject({
    requestCoalescing: z.boolean().optional(),
    staleWhileRevalidate: z.boolean().optional(),
    failureRerouting: z.boolean().optional(),
    tenantRateLimits: z.boolean().optional(),
    ttlMs: z.number().int().min(1000).max(60000).optional(),
    staleMs: z.number().int().min(0).max(120000).optional()
  }).default({}),
  downNodes: z.array(z.enum(nodeConfigs.map(({ id }) => id)))
    .max(nodeConfigs.length)
    .refine((nodes) => new Set(nodes).size === nodes.length)
    .default([])
});

export interface AppOptions {
  logger?: boolean;
  staticRoot?: string;
}

export async function createApp(options: AppOptions = {}) {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 4096 });
  await app.register(rateLimit, { max: 120, timeWindow: '1 minute' });
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'same-origin');
  });

  app.get('/health', async () => ({ status: 'ok', service: 'hashlane-api' }));
  app.get('/api/lab', async () => runLab('hot-key'));
  app.get('/api/scenarios/:scenarioId', async (request, reply) => {
    const parsed = scenarioId.safeParse((request.params as { scenarioId: string }).scenarioId);
    if (!parsed.success) return reply.code(404).send({ error: 'Unknown scenario.' });
    return scenarios[parsed.data];
  });
  app.get('/api/nodes', async () => ({ nodes: nodeConfigs }));
  app.post('/api/run', async (request, reply) => {
    const parsed = runSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid simulation contract.' });
    }
    return runLab(parsed.data.scenarioId, parsed.data.policy, parsed.data.downNodes);
  });

  const staticRoot = options.staticRoot ?? resolve(process.cwd(), 'dist/client');
  if (existsSync(staticRoot)) {
    await app.register(fastifyStatic, { root: staticRoot });
    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url?.startsWith('/api/')) return reply.code(404).send({ error: 'Not found.' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}
