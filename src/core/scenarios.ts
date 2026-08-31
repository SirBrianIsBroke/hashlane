import type { RequestEvent, ScenarioDefinition, ScenarioId } from './types.js';

const request = (id: string, at: number, key: string, tenant = 'northstar'): RequestEvent => ({
  id,
  at,
  key,
  tenant
});

const burst = (
  prefix: string,
  count: number,
  at: number,
  key: string,
  tenant = 'northstar'
): RequestEvent[] => Array.from({ length: count }, (_, index) => request(`${prefix}-${index + 1}`, at, key, tenant));

const steadyState: ScenarioDefinition = {
  id: 'steady-state',
  name: 'Steady state',
  kicker: 'CONTROL TRAFFIC',
  description: 'Repeatable catalog and account reads establish the healthy cache baseline.',
  risk: 'Silent churn can erase the latency and origin-load benefit of caching.',
  requests: [
    ...['catalog:home', 'account:limits', 'catalog:queens', 'feature:flags'].flatMap((key, keyIndex) =>
      [0, 450, 900, 1400, 2600].map((at, index) => request(`steady-${keyIndex}-${index}`, at, key))
    ),
    request('steady-cold-1', 3000, 'release:notes'),
    request('steady-cold-2', 3400, 'release:notes')
  ],
  nodeEvents: []
};

const hotKey: ScenarioDefinition = {
  id: 'hot-key',
  name: 'Hot key stampede',
  kicker: 'CONCURRENCY EVENT',
  description: 'A launch announcement expires while a burst of clients asks for the same object.',
  risk: 'One expired key can multiply into dozens of simultaneous origin requests.',
  requests: [
    request('hot-warm', 0, 'drop:midnight'),
    ...burst('hot-cached', 8, 2000, 'drop:midnight'),
    ...burst('hot-expiry', 32, 8200, 'drop:midnight'),
    ...burst('hot-followup', 6, 8600, 'drop:midnight')
  ],
  nodeEvents: []
};

const nodeLoss: ScenarioDefinition = {
  id: 'node-loss',
  name: 'Node loss',
  kicker: 'FAILURE INJECTION',
  description: 'A cache node drops after warmup and the ring must preserve service on the surviving lane.',
  risk: 'A dead primary can turn a partial cache failure into a customer-facing outage.',
  requests: [
    ...['profile:ada', 'profile:grace', 'profile:linus', 'profile:margaret', 'profile:radia', 'profile:donald'].map(
      (key, index) => request(`loss-warm-${index}`, index * 120, key)
    ),
    ...['profile:ada', 'profile:grace', 'profile:linus', 'profile:margaret', 'profile:radia', 'profile:donald'].flatMap(
      (key, keyIndex) => [3200, 3800, 4400].map((at, index) => request(`loss-read-${keyIndex}-${index}`, at, key))
    )
  ],
  nodeEvents: [{ at: 3000, nodeId: 'cache-02', status: 'down' }]
};

const tenantSurge: ScenarioDefinition = {
  id: 'tenant-surge',
  name: 'Noisy tenant',
  kicker: 'ADMISSION CONTROL',
  description: 'One tenant floods high-cardinality keys while another keeps serving ordinary traffic.',
  risk: 'Unbounded tenant traffic can evict useful data and consume shared origin capacity.',
  requests: [
    ...Array.from({ length: 34 }, (_, index) =>
      request(`surge-loud-${index}`, 1000 + Math.floor(index / 12) * 100, `export:${index}`, 'redline')
    ),
    ...['dashboard', 'settings', 'billing', 'members'].flatMap((key, keyIndex) =>
      [1000, 1150, 1400].map((at, index) => request(`surge-calm-${keyIndex}-${index}`, at, `app:${key}`, 'northstar'))
    )
  ],
  nodeEvents: []
};

export const scenarios: Record<ScenarioId, ScenarioDefinition> = {
  'steady-state': steadyState,
  'hot-key': hotKey,
  'node-loss': nodeLoss,
  'tenant-surge': tenantSurge
};

export const scenarioList = Object.values(scenarios);
