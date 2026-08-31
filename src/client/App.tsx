import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CachePolicy,
  LabReport,
  NodeSnapshot,
  RequestTrace,
  ScenarioId
} from '../core/types';

const defaultPolicy: CachePolicy = {
  requestCoalescing: true,
  staleWhileRevalidate: true,
  failureRerouting: true,
  tenantRateLimits: true,
  ttlMs: 7000,
  staleMs: 12000
};

const initialScenarios = [
  { id: 'steady-state' as const, name: 'Steady state', kicker: 'CONTROL TRAFFIC' },
  { id: 'hot-key' as const, name: 'Hot key stampede', kicker: 'CONCURRENCY EVENT' },
  { id: 'node-loss' as const, name: 'Node loss', kicker: 'FAILURE INJECTION' },
  { id: 'tenant-surge' as const, name: 'Noisy tenant', kicker: 'ADMISSION CONTROL' }
];

const shortNode = (id: string) => id.replace('cache-', 'C');
const percentage = (value: number) => `${Math.round(value * 100)}%`;

function ArrowIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 10h11M11 5l5 5-5 5" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M16 6V2m0 0h-4m4 0-3 3a6 6 0 1 0 1.4 7" />
    </svg>
  );
}

interface ToggleProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: () => void;
}

function Toggle({ label, description, checked, onChange }: ToggleProps) {
  return (
    <button className={`policy-toggle ${checked ? 'is-on' : ''}`} type="button" onClick={onChange} aria-pressed={checked}>
      <span className="toggle-track"><span /></span>
      <span>
        <strong>{label}</strong>
        <small>{description}</small>
      </span>
    </button>
  );
}

function MetricCard({ label, value, detail, tone = 'lime' }: { label: string; value: string; detail: string; tone?: string }) {
  return (
    <article className={`metric-card tone-${tone}`}>
      <div className="metric-label"><span />{label}</div>
      <strong>{value}</strong>
      <p>{detail}</p>
    </article>
  );
}

function HashRing({ report }: { report: LabReport }) {
  const run = report.protectedRun;
  const nodePositions = useMemo(() => {
    const center = 210;
    const radius = 153;
    return new Map(run.nodes.map((node, index) => {
      const angle = -Math.PI / 2 + (index * Math.PI * 2) / run.nodes.length;
      return [node.id, { x: center + Math.cos(angle) * radius, y: center + Math.sin(angle) * radius }];
    }));
  }, [run.nodes]);

  const visibleKeys = run.keyPlacements.slice(0, 14);

  return (
    <div className="ring-wrap">
      <svg className="hash-ring" viewBox="0 0 420 420" role="img" aria-label="Consistent hash ring and key placement">
        <defs>
          <filter id="glow"><feGaussianBlur stdDeviation="4" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        <circle className="ring-track" cx="210" cy="210" r="153" />
        <circle className="ring-track ring-track-inner" cx="210" cy="210" r="108" />
        {visibleKeys.map((placement, index) => {
          const node = nodePositions.get(placement.nodeId) ?? { x: 210, y: 210 };
          const angle = (index / Math.max(visibleKeys.length, 1)) * Math.PI * 2 - Math.PI / 2 + 0.12;
          const keyRadius = 126 + (index % 3) * 8;
          const x = 210 + Math.cos(angle) * keyRadius;
          const y = 210 + Math.sin(angle) * keyRadius;
          return (
            <g key={placement.key}>
              <line className="placement-line" x1={x} y1={y} x2={node.x} y2={node.y} />
              <circle className="key-dot" cx={x} cy={y} r="3.4"><title>{placement.key} → {placement.nodeId}</title></circle>
            </g>
          );
        })}
        {run.nodes.map((node) => {
          const point = nodePositions.get(node.id)!;
          return (
            <g key={node.id} className={`ring-node ${node.status === 'down' ? 'is-down' : ''}`} transform={`translate(${point.x} ${point.y})`}>
              <circle r="26" />
              <text textAnchor="middle" y="4">{shortNode(node.id)}</text>
            </g>
          );
        })}
        <g className="ring-center">
          <text x="210" y="190" textAnchor="middle">{run.scenario.kicker}</text>
          <text className="ring-verdict" x="210" y="222" textAnchor="middle">{run.verdict}</text>
          <text x="210" y="244" textAnchor="middle">{run.metrics.requests} REQUESTS</text>
        </g>
      </svg>
      <div className="ring-legend">
        <span><i className="legend-node" /> cache node</span>
        <span><i className="legend-key" /> routed key</span>
        <span><i className="legend-path" /> ownership</span>
      </div>
    </div>
  );
}

function NodeCard({ node, down, onToggle }: { node: NodeSnapshot; down: boolean; onToggle: () => void }) {
  const scenarioFault = node.status === 'down' && !down;
  return (
    <article className={`node-card ${node.status === 'down' || down ? 'is-down' : ''}`}>
      <div className="node-card-head">
        <span className="node-id">{shortNode(node.id)}</span>
        <span className="node-status"><i />{node.status === 'down' || down ? 'OFFLINE' : 'HEALTHY'}</span>
      </div>
      <strong>{node.label}</strong>
      <p>{node.zone} · {node.latencyMs} ms lane</p>
      <div className="capacity-line"><span style={{ width: `${Math.min(node.utilization * 100, 100)}%` }} /></div>
      <div className="node-meta"><span>{node.entries}/{node.capacity} keys</span><span>{node.hits} hits</span></div>
      <button type="button" onClick={onToggle} disabled={scenarioFault}>
        {scenarioFault ? 'Scenario fault' : down ? 'Restore lane' : 'Inject failure'}
      </button>
    </article>
  );
}

function OutcomePill({ outcome }: { outcome: RequestTrace['outcome'] }) {
  return <span className={`outcome outcome-${outcome}`}>{outcome}</span>;
}

export function App() {
  const [report, setReport] = useState<LabReport | null>(null);
  const [scenarioId, setScenarioId] = useState<ScenarioId>('hot-key');
  const [policy, setPolicy] = useState<CachePolicy>(defaultPolicy);
  const [downNodes, setDownNodes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const execute = useCallback(async (
    nextScenario = scenarioId,
    nextPolicy = policy,
    nextDownNodes = downNodes
  ) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scenarioId: nextScenario, policy: nextPolicy, downNodes: nextDownNodes })
      });
      if (!response.ok) throw new Error('Simulation contract was rejected.');
      setReport(await response.json() as LabReport);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Hashlane could not reach its control plane.');
    } finally {
      setLoading(false);
    }
  }, [scenarioId, policy, downNodes]);

  useEffect(() => { void execute(); }, []);

  const chooseScenario = (nextScenario: ScenarioId) => {
    setScenarioId(nextScenario);
    setDownNodes([]);
    void execute(nextScenario, policy, []);
  };

  const togglePolicy = (key: keyof Pick<CachePolicy, 'requestCoalescing' | 'staleWhileRevalidate' | 'failureRerouting' | 'tenantRateLimits'>) => {
    setPolicy((current) => ({ ...current, [key]: !current[key] }));
  };

  const toggleNode = (nodeId: string) => {
    const next = downNodes.includes(nodeId) ? downNodes.filter((id) => id !== nodeId) : [...downNodes, nodeId];
    setDownNodes(next);
    void execute(scenarioId, policy, next);
  };

  const selectedScenario = (report?.scenarios ?? initialScenarios).find((scenario) => scenario.id === scenarioId);
  const selectedDescription = report?.scenarios.find((scenario) => scenario.id === scenarioId)?.description
    ?? 'Reproduce the workload, inspect the evidence, and compare protected behavior against the raw path.';

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Hashlane home">
          <span className="brand-mark"><i /><i /><i /></span>
          <span><strong>HASHLANE</strong><small>DISTRIBUTED CACHE LAB</small></span>
        </a>
        <div className="system-status"><span className="pulse" />CONTROL PLANE ONLINE <b>v0.1.0</b></div>
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero-index">SYS / 08</div>
          <div className="hero-copy">
            <p className="eyebrow">PRODUCTION SYSTEMS · ALGORITHMS · FAILURE DESIGN</p>
            <h1>CACHE THE HIT.<br /><em>CONTAIN THE MISS.</em></h1>
            <p className="hero-deck">A hands-on control plane for proving how distributed caches behave when keys get hot, nodes disappear, and shared infrastructure gets loud.</p>
          </div>
          <div className="hero-aside">
            <span>BUILT BY</span><strong>BRIAN BUITRAGO</strong>
            <span>FOCUS</span><strong>FULL STACK SYSTEMS</strong>
            <span>LAB STATE</span><strong className="accent">WORKING MVP</strong>
          </div>
        </section>

        <section className="scenario-strip" aria-label="Traffic scenarios">
          {(report?.scenarios ?? initialScenarios).map((scenario, index) => (
            <button
              type="button"
              className={scenario.id === scenarioId ? 'is-active' : ''}
              onClick={() => chooseScenario(scenario.id)}
              key={scenario.id}
            >
              <span>0{index + 1}</span>
              <small>{scenario.kicker}</small>
              <strong>{scenario.name}</strong>
            </button>
          ))}
        </section>

        <section className="run-brief">
          <div>
            <p className="section-tag">ACTIVE TRAFFIC CONTRACT</p>
            <h2>{selectedScenario?.name}</h2>
            <p>{selectedDescription}</p>
          </div>
          <button className="execute-button" type="button" onClick={() => void execute()} disabled={loading}>
            <span>{loading ? 'Running traffic…' : 'Execute traffic'}</span><RefreshIcon />
          </button>
        </section>

        {error && <div className="error-banner" role="alert">{error}</div>}

        {report ? (
          <>
            <section className="metrics-grid" aria-label="Simulation metrics">
              <MetricCard label="CACHE HIT RATE" value={percentage(report.protectedRun.metrics.hitRate)} detail={`${report.protectedRun.metrics.cacheHits} requests served on the cache lane`} />
              <MetricCard label="ORIGIN LOAD CUT" value={percentage(report.protectedRun.metrics.originReduction)} detail={`${report.originRequestsAvoided} duplicate fetches prevented`} tone="amber" />
              <MetricCard label="P95 LATENCY" value={`${report.protectedRun.metrics.p95LatencyMs} ms`} detail={`${Math.round(report.latencyImprovement * 100)}% better than the raw path`} tone="blue" />
              <MetricCard label="AVAILABILITY" value={percentage(report.protectedRun.metrics.availability)} detail={`${report.protectedRun.metrics.failedRequests} failed · ${report.protectedRun.metrics.blockedRequests} guarded`} tone="coral" />
            </section>

            <section className="workspace-grid">
              <article className="panel ring-panel">
                <div className="panel-head">
                  <div><p className="section-tag">KEY OWNERSHIP MAP</p><h2>Consistent hash ring</h2></div>
                  <span className={`verdict verdict-${report.protectedRun.verdict.toLowerCase()}`}>{report.protectedRun.verdict}</span>
                </div>
                <HashRing report={report} />
              </article>

              <aside className="panel policy-panel">
                <div className="panel-head">
                  <div><p className="section-tag">TRAFFIC ARMOR</p><h2>Runtime policy</h2></div>
                  <span className="policy-count">{Object.values(policy).filter((value) => value === true).length}/4</span>
                </div>
                <div className="policy-list">
                  <Toggle label="Single flight" description="One origin owner per key" checked={policy.requestCoalescing} onChange={() => togglePolicy('requestCoalescing')} />
                  <Toggle label="Serve stale" description="Respond while refreshing" checked={policy.staleWhileRevalidate} onChange={() => togglePolicy('staleWhileRevalidate')} />
                  <Toggle label="Ring reroute" description="Skip unhealthy owners" checked={policy.failureRerouting} onChange={() => togglePolicy('failureRerouting')} />
                  <Toggle label="Tenant limits" description="Contain noisy neighbors" checked={policy.tenantRateLimits} onChange={() => togglePolicy('tenantRateLimits')} />
                </div>
                <button className="apply-policy" type="button" onClick={() => void execute()} disabled={loading}>Apply and rerun <ArrowIcon /></button>
                <div className="policy-note"><span>TTL</span><strong>{policy.ttlMs / 1000}s</strong><span>STALE WINDOW</span><strong>{policy.staleMs / 1000}s</strong></div>
              </aside>
            </section>

            <section className="comparison-section">
              <div className="section-heading">
                <div><p className="section-tag">CONTROL GROUP</p><h2>Same traffic. Different engineering.</h2></div>
                <p>Hashlane replays the exact workload through both paths. No flattering sample changes, no mystery score.</p>
              </div>
              <div className="comparison-grid">
                <article className="comparison-card raw-card">
                  <span>RAW PATH</span><strong>{report.unprotectedRun.metrics.originRequests}</strong><p>origin requests</p>
                  <div className="bar"><i style={{ width: '100%' }} /></div>
                  <dl><div><dt>P95</dt><dd>{report.unprotectedRun.metrics.p95LatencyMs} ms</dd></div><div><dt>Failures</dt><dd>{report.unprotectedRun.metrics.failedRequests}</dd></div><div><dt>Verdict</dt><dd>{report.unprotectedRun.verdict}</dd></div></dl>
                </article>
                <div className="versus"><span>VS</span><i /></div>
                <article className="comparison-card protected-card">
                  <span>HASHLANE PATH</span><strong>{report.protectedRun.metrics.originRequests}</strong><p>origin requests</p>
                  <div className="bar"><i style={{ width: `${Math.max(8, (report.protectedRun.metrics.originRequests / Math.max(1, report.unprotectedRun.metrics.originRequests)) * 100)}%` }} /></div>
                  <dl><div><dt>P95</dt><dd>{report.protectedRun.metrics.p95LatencyMs} ms</dd></div><div><dt>Failures</dt><dd>{report.protectedRun.metrics.failedRequests}</dd></div><div><dt>Verdict</dt><dd>{report.protectedRun.verdict}</dd></div></dl>
                </article>
              </div>
            </section>

            <section className="nodes-section">
              <div className="section-heading">
                <div><p className="section-tag">FAILURE CONTROLS</p><h2>Cache lanes</h2></div>
                <p>Take a node offline. The next run shows which keys move, what fails, and whether the ring contains the damage.</p>
              </div>
              <div className="nodes-grid">
                {report.protectedRun.nodes.map((node) => <NodeCard key={node.id} node={node} down={downNodes.includes(node.id)} onToggle={() => toggleNode(node.id)} />)}
              </div>
            </section>

            <section className="evidence-grid">
              <article className="panel trace-panel">
                <div className="panel-head">
                  <div><p className="section-tag">REQUEST EVIDENCE</p><h2>Traffic trace</h2></div>
                  <span className="trace-count">{report.protectedRun.traces.length} EVENTS</span>
                </div>
                <div className="trace-table-wrap">
                  <table>
                    <thead><tr><th>TIME</th><th>KEY</th><th>TENANT</th><th>LANE</th><th>RESULT</th><th>LATENCY</th></tr></thead>
                    <tbody>
                      {report.protectedRun.traces.slice(-18).map((trace) => (
                        <tr key={trace.id} title={trace.detail}>
                          <td>+{trace.at}ms</td><td>{trace.key}</td><td>{trace.tenant}</td><td>{trace.nodeId ? shortNode(trace.nodeId) : '—'}</td><td><OutcomePill outcome={trace.outcome} /></td><td>{trace.latencyMs}ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>

              <aside className="panel checks-panel">
                <div className="panel-head"><div><p className="section-tag">RELEASE GATE</p><h2>System checks</h2></div></div>
                <div className="checks-list">
                  {report.protectedRun.checks.map((check) => (
                    <div className={check.passed ? 'passed' : 'failed'} key={check.id}>
                      <span>{check.passed ? '✓' : '!'}</span>
                      <div><strong>{check.label}</strong><small>{check.observed} / {check.target}</small></div>
                    </div>
                  ))}
                </div>
                <div className={`final-verdict ${report.protectedRun.verdict.toLowerCase()}`}>
                  <span>SIMULATION VERDICT</span><strong>{report.protectedRun.verdict}</strong><p>{report.protectedRun.verdict === 'READY' ? 'The protection contract held under this workload.' : 'One or more system guarantees failed. Inspect the trace before release.'}</p>
                </div>
              </aside>
            </section>
          </>
        ) : (
          <section className="loading-state"><span /><p>Mapping virtual nodes and warming the lab…</p></section>
        )}
      </main>

      <footer>
        <div><span className="brand-mark small"><i /><i /><i /></span><strong>HASHLANE</strong></div>
        <p>A public systems engineering reference by Brian Buitrago. Built with TypeScript, React, Fastify, and healthy suspicion.</p>
        <a href="https://github.com/SirBrianIsBroke" target="_blank" rel="noreferrer">GITHUB <ArrowIcon /></a>
      </footer>
    </div>
  );
}
