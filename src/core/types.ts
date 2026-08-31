export type ScenarioId = 'steady-state' | 'hot-key' | 'node-loss' | 'tenant-surge';

export type CacheOutcome =
  | 'hit'
  | 'miss'
  | 'coalesced'
  | 'stale'
  | 'blocked'
  | 'failed';

export interface NodeConfig {
  id: string;
  label: string;
  zone: string;
  capacity: number;
  latencyMs: number;
}

export interface CachePolicy {
  requestCoalescing: boolean;
  staleWhileRevalidate: boolean;
  failureRerouting: boolean;
  tenantRateLimits: boolean;
  ttlMs: number;
  staleMs: number;
}

export interface RequestEvent {
  id: string;
  at: number;
  key: string;
  tenant: string;
}

export interface NodeEvent {
  at: number;
  nodeId: string;
  status: 'up' | 'down';
}

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  kicker: string;
  description: string;
  risk: string;
  requests: RequestEvent[];
  nodeEvents: NodeEvent[];
}

export interface RequestTrace {
  id: string;
  at: number;
  key: string;
  tenant: string;
  nodeId: string | null;
  primaryNodeId: string | null;
  outcome: CacheOutcome;
  latencyMs: number;
  detail: string;
}

export interface NodeSnapshot extends NodeConfig {
  status: 'up' | 'down';
  entries: number;
  utilization: number;
  requests: number;
  hits: number;
  evictions: number;
  keys: string[];
}

export interface ClusterMetrics {
  requests: number;
  admittedRequests: number;
  cacheHits: number;
  hitRate: number;
  originRequests: number;
  originReduction: number;
  coalescedRequests: number;
  staleResponses: number;
  blockedRequests: number;
  failedRequests: number;
  reroutedRequests: number;
  evictions: number;
  p95LatencyMs: number;
  availability: number;
}

export interface EvaluationCheck {
  id: string;
  label: string;
  passed: boolean;
  observed: string;
  target: string;
}

export interface SimulationRun {
  runId: string;
  scenario: ScenarioDefinition;
  policy: CachePolicy;
  metrics: ClusterMetrics;
  nodes: NodeSnapshot[];
  traces: RequestTrace[];
  keyPlacements: Array<{ key: string; nodeId: string }>;
  checks: EvaluationCheck[];
  verdict: 'READY' | 'HOLD';
  generatedAt: string;
}

export interface LabReport {
  protectedRun: SimulationRun;
  unprotectedRun: SimulationRun;
  originRequestsAvoided: number;
  latencyImprovement: number;
  scenarios: Array<Pick<ScenarioDefinition, 'id' | 'name' | 'kicker' | 'description' | 'risk'>>;
}
