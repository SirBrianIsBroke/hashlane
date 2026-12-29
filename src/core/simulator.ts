import { CacheNode } from './cache-node.js';
import { ConsistentHashRing } from './hash-ring.js';
import { scenarioList, scenarios } from './scenarios.js';
import type {
  CachePolicy,
  ClusterMetrics,
  EvaluationCheck,
  LabReport,
  NodeConfig,
  RequestEvent,
  RequestTrace,
  ScenarioDefinition,
  ScenarioId,
  SimulationRun
} from './types.js';

export const nodeConfigs: NodeConfig[] = [
  { id: 'cache-01', label: 'ASTORIA', zone: 'us-east-1a', capacity: 8, latencyMs: 3 },
  { id: 'cache-02', label: 'JACKSON', zone: 'us-east-1b', capacity: 8, latencyMs: 4 },
  { id: 'cache-03', label: 'FOREST', zone: 'us-east-1c', capacity: 8, latencyMs: 5 },
  { id: 'cache-04', label: 'JAMAICA', zone: 'us-east-1d', capacity: 8, latencyMs: 4 }
];

export const protectedPolicy: CachePolicy = {
  requestCoalescing: true,
  staleWhileRevalidate: true,
  failureRerouting: true,
  tenantRateLimits: true,
  ttlMs: 7000,
  staleMs: 12000
};

export const unprotectedPolicy: CachePolicy = {
  requestCoalescing: false,
  staleWhileRevalidate: false,
  failureRerouting: false,
  tenantRateLimits: false,
  ttlMs: 7000,
  staleMs: 0
};

interface MutableMetrics {
  cacheHits: number;
  originRequests: number;
  coalescedRequests: number;
  staleResponses: number;
  blockedRequests: number;
  failedRequests: number;
  reroutedRequests: number;
  latencies: number[];
}

class FixedWindowLimiter {
  private readonly usage = new Map<string, { window: number; count: number }>();

  allow(tenant: string, at: number): boolean {
    const window = Math.floor(at / 1000);
    const current = this.usage.get(tenant);
    if (!current || current.window !== window) {
      this.usage.set(tenant, { window, count: 1 });
      return true;
    }
    current.count += 1;
    return current.count <= 18;
  }
}

const percentile = (values: number[], ratio: number): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)];
};

const originLatency = (key: string): number => 84 + (key.length * 17) % 61;

const groupByTime = (requests: RequestEvent[]): Map<number, RequestEvent[]> => {
  const groups = new Map<number, RequestEvent[]>();
  for (const event of requests) {
    const batch = groups.get(event.at) ?? [];
    batch.push(event);
    groups.set(event.at, batch);
  }
  return new Map([...groups.entries()].sort(([left], [right]) => left - right));
};

function buildChecks(metrics: ClusterMetrics, scenario: ScenarioDefinition): EvaluationCheck[] {
  const originBudget = scenario.id === 'hot-key' ? 4 : Math.max(8, Math.ceil(metrics.requests * 0.55));
  return [
    {
      id: 'availability',
      label: 'Admitted traffic remains available',
      passed: metrics.availability >= 0.99,
      observed: `${(metrics.availability * 100).toFixed(1)}%`,
      target: '≥ 99%'
    },
    {
      id: 'origin-budget',
      label: 'Origin amplification stays bounded',
      passed: metrics.originRequests <= originBudget,
      observed: `${metrics.originRequests} fetches`,
      target: `≤ ${originBudget}`
    },
    {
      id: 'latency',
      label: 'Tail latency remains interactive',
      passed: metrics.p95LatencyMs <= 150,
      observed: `${metrics.p95LatencyMs} ms`,
      target: '≤ 150 ms'
    },
    {
      id: 'isolation',
      label: 'Failure stays inside its lane',
      passed: metrics.failedRequests === 0,
      observed: `${metrics.failedRequests} failed`,
      target: '0 failed'
    }
  ];
}

export function simulate(
  scenarioId: ScenarioId,
  policy: CachePolicy = protectedPolicy,
  extraDownNodes: string[] = []
): SimulationRun {
  const scenario = scenarios[scenarioId];
  const ring = new ConsistentHashRing(nodeConfigs);
  const nodes = new Map(nodeConfigs.map((config) => [config.id, new CacheNode(config)]));
  const limiter = new FixedWindowLimiter();
  const traces: RequestTrace[] = [];
  const mutable: MutableMetrics = {
    cacheHits: 0,
    originRequests: 0,
    coalescedRequests: 0,
    staleResponses: 0,
    blockedRequests: 0,
    failedRequests: 0,
    reroutedRequests: 0,
    latencies: []
  };

  for (const nodeId of extraDownNodes) {
    const node = nodes.get(nodeId);
    if (node) node.status = 'down';
  }

  const nodeEvents = [...scenario.nodeEvents].sort((left, right) => left.at - right.at);
  let nodeEventIndex = 0;

  for (const [at, batch] of groupByTime(scenario.requests)) {
    while (nodeEventIndex < nodeEvents.length && nodeEvents[nodeEventIndex].at <= at) {
      const event = nodeEvents[nodeEventIndex];
      const node = nodes.get(event.nodeId);
      if (node) node.status = event.status;
      nodeEventIndex += 1;
    }

    const pendingFills = new Map<string, { node: CacheNode; key: string; value: string }>();
    const pendingOrigins = new Set<string>();

    for (const event of batch) {
      if (policy.tenantRateLimits && scenario.id === 'tenant-surge' && !limiter.allow(event.tenant, at)) {
        mutable.blockedRequests += 1;
        mutable.latencies.push(2);
        traces.push({
          ...event,
          nodeId: null,
          primaryNodeId: null,
          outcome: 'blocked',
          latencyMs: 2,
          detail: `Tenant ${event.tenant} crossed its fixed-window budget.`
        });
        continue;
      }

      const primaryNodeId = ring.route(event.key);
      const downNodes = new Set(
        [...nodes.values()].filter((node) => node.status === 'down').map((node) => node.config.id)
      );
      const selectedNodeId = policy.failureRerouting
        ? ring.route(event.key, downNodes)
        : primaryNodeId;
      const selectedNode = selectedNodeId ? nodes.get(selectedNodeId) : undefined;

      if (!selectedNode || selectedNode.status === 'down') {
        mutable.failedRequests += 1;
        mutable.latencies.push(220);
        traces.push({
          ...event,
          nodeId: selectedNodeId ?? null,
          primaryNodeId,
          outcome: 'failed',
          latencyMs: 220,
          detail: 'The primary lane was unavailable and no safe reroute was enabled.'
        });
        continue;
      }

      if (primaryNodeId !== selectedNodeId) mutable.reroutedRequests += 1;
      const cacheKey = JSON.stringify([event.tenant, event.key]);
      const lookup = selectedNode.lookup(cacheKey, at);
      const pendingId = `${selectedNodeId}:${cacheKey}`;

      if (lookup.state === 'fresh') {
        mutable.cacheHits += 1;
        mutable.latencies.push(selectedNode.config.latencyMs);
        traces.push({
          ...event,
          nodeId: selectedNodeId,
          primaryNodeId,
          outcome: 'hit',
          latencyMs: selectedNode.config.latencyMs,
          detail: primaryNodeId === selectedNodeId ? 'Fresh value served from the primary lane.' : 'Fresh value served after ring reroute.'
        });
        continue;
      }

      if (lookup.state === 'stale' && policy.staleWhileRevalidate) {
        mutable.cacheHits += 1;
        mutable.staleResponses += 1;
        mutable.latencies.push(selectedNode.config.latencyMs + 2);
        if (!pendingOrigins.has(pendingId)) {
          pendingOrigins.add(pendingId);
          mutable.originRequests += 1;
          pendingFills.set(pendingId, { node: selectedNode, key: cacheKey, value: `origin:${cacheKey}` });
        } else {
          mutable.coalescedRequests += 1;
        }
        traces.push({
          ...event,
          nodeId: selectedNodeId,
          primaryNodeId,
          outcome: 'stale',
          latencyMs: selectedNode.config.latencyMs + 2,
          detail: 'Stale value served immediately while one refresh owns the origin request.'
        });
        continue;
      }

      if (policy.requestCoalescing && pendingOrigins.has(pendingId)) {
        mutable.coalescedRequests += 1;
        const latencyMs = selectedNode.config.latencyMs + 7;
        mutable.latencies.push(latencyMs);
        traces.push({
          ...event,
          nodeId: selectedNodeId,
          primaryNodeId,
          outcome: 'coalesced',
          latencyMs,
          detail: 'Joined the in-flight fetch instead of opening another origin connection.'
        });
        continue;
      }

      pendingOrigins.add(pendingId);
      mutable.originRequests += 1;
      const latencyMs = originLatency(event.key) + selectedNode.config.latencyMs;
      mutable.latencies.push(latencyMs);
      pendingFills.set(pendingId, { node: selectedNode, key: cacheKey, value: `origin:${cacheKey}` });
      traces.push({
        ...event,
        nodeId: selectedNodeId,
        primaryNodeId,
        outcome: 'miss',
        latencyMs,
        detail: 'Cache miss opened a bounded origin fetch and scheduled the fill.'
      });
    }

    for (const fill of pendingFills.values()) {
      fill.node.store(fill.key, fill.value, at, policy.ttlMs, policy.staleMs);
    }
  }

  const nodeSnapshots = [...nodes.values()].map((node) => node.snapshot());
  const finalDownNodes = new Set(nodeSnapshots.filter((node) => node.status === 'down').map((node) => node.id));
  const admittedRequests = scenario.requests.length - mutable.blockedRequests;
  const metrics: ClusterMetrics = {
    requests: scenario.requests.length,
    admittedRequests,
    cacheHits: mutable.cacheHits,
    hitRate: scenario.requests.length === 0 ? 0 : mutable.cacheHits / scenario.requests.length,
    originRequests: mutable.originRequests,
    originReduction: 0,
    coalescedRequests: mutable.coalescedRequests,
    staleResponses: mutable.staleResponses,
    blockedRequests: mutable.blockedRequests,
    failedRequests: mutable.failedRequests,
    reroutedRequests: mutable.reroutedRequests,
    evictions: nodeSnapshots.reduce((sum, node) => sum + node.evictions, 0),
    p95LatencyMs: percentile(mutable.latencies, 0.95),
    availability: admittedRequests === 0 ? 1 : (admittedRequests - mutable.failedRequests) / admittedRequests
  };
  const checks = buildChecks(metrics, scenario);

  return {
    runId: `HL-${scenarioId.toUpperCase()}-${policy.requestCoalescing ? 'SAFE' : 'RAW'}`,
    scenario,
    policy,
    metrics,
    nodes: nodeSnapshots,
    traces,
    keyPlacements: [...new Set(scenario.requests.map((event) => event.key))].map((key) => ({
      key,
      nodeId: ring.route(key, policy.failureRerouting ? finalDownNodes : new Set()) ?? 'unassigned'
    })),
    checks,
    verdict: checks.every((check) => check.passed) ? 'READY' : 'HOLD',
    generatedAt: '2026-08-30T22:00:00.000Z'
  };
}

export function runLab(
  scenarioId: ScenarioId = 'hot-key',
  policyOverrides: Partial<CachePolicy> = {},
  extraDownNodes: string[] = []
): LabReport {
  const policy = { ...protectedPolicy, ...policyOverrides };
  const protectedRun = simulate(scenarioId, policy, extraDownNodes);
  const unprotectedRun = simulate(scenarioId, unprotectedPolicy, extraDownNodes);
  const avoided = Math.max(0, unprotectedRun.metrics.originRequests - protectedRun.metrics.originRequests);
  protectedRun.metrics.originReduction = unprotectedRun.metrics.originRequests === 0
    ? 0
    : avoided / unprotectedRun.metrics.originRequests;

  return {
    protectedRun,
    unprotectedRun,
    originRequestsAvoided: avoided,
    latencyImprovement: unprotectedRun.metrics.p95LatencyMs === 0
      ? 0
      : Math.max(0, (unprotectedRun.metrics.p95LatencyMs - protectedRun.metrics.p95LatencyMs) / unprotectedRun.metrics.p95LatencyMs),
    scenarios: scenarioList.map(({ id, name, kicker, description, risk }) => ({ id, name, kicker, description, risk }))
  };
}
