import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runLab } from './core/simulator.js';
import type { ScenarioId } from './core/types.js';

const scenarioIds: ScenarioId[] = ['steady-state', 'hot-key', 'node-loss', 'tenant-surge'];
const reports = scenarioIds.map((id) => runLab(id));
const artifact = {
  project: 'Hashlane',
  generatedAt: '2026-08-30T22:00:00.000Z',
  verdict: reports.every((report) => report.protectedRun.verdict === 'READY') ? 'READY' : 'HOLD',
  scenarios: reports.map((report) => ({
    id: report.protectedRun.scenario.id,
    verdict: report.protectedRun.verdict,
    requests: report.protectedRun.metrics.requests,
    availability: report.protectedRun.metrics.availability,
    originRequests: report.protectedRun.metrics.originRequests,
    unprotectedOriginRequests: report.unprotectedRun.metrics.originRequests,
    p95LatencyMs: report.protectedRun.metrics.p95LatencyMs,
    checks: report.protectedRun.checks
  }))
};

const artifactsDirectory = resolve(process.cwd(), 'artifacts');
await mkdir(artifactsDirectory, { recursive: true });
await writeFile(resolve(artifactsDirectory, 'latest-report.json'), `${JSON.stringify(artifact, null, 2)}\n`);

console.log(`HASHLANE ${artifact.verdict}`);
for (const scenario of artifact.scenarios) {
  console.log(
    `${scenario.id.padEnd(13)} ${scenario.verdict.padEnd(5)} ` +
    `${scenario.requests} requests · ${scenario.originRequests}/${scenario.unprotectedOriginRequests} origin · ` +
    `${scenario.p95LatencyMs}ms p95`
  );
}
