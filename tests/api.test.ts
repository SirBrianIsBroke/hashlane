import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/server/app.js';

let app: FastifyInstance | undefined;

afterEach(async () => {
  if (app) await app.close();
  app = undefined;
});

describe('Hashlane API', () => {
  it('reports service health', async () => {
    app = await createApp();
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', service: 'hashlane-api' });
  });

  it('executes a typed simulation contract', async () => {
    app = await createApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/run',
      payload: { scenarioId: 'node-loss', policy: { failureRerouting: true }, downNodes: [] }
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().protectedRun.scenario.id).toBe('node-loss');
    expect(response.json().protectedRun.metrics.failedRequests).toBe(0);
  });

  it('rejects an unknown scenario instead of guessing', async () => {
    app = await createApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/run',
      payload: { scenarioId: 'everything-is-fine', policy: {}, downNodes: [] }
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe('Invalid simulation contract.');
  });
});
