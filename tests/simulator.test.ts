import { describe, expect, it } from 'vitest';
import { scenarios } from '../src/core/scenarios.js';
import { protectedPolicy, runLab, simulate, unprotectedPolicy } from '../src/core/simulator.js';

describe('traffic simulation', () => {
  it('keeps simultaneous fills and later reads separate for each tenant', () => {
    const scenario = scenarios['steady-state'];
    const original = scenario.requests;
    try {
      scenario.requests = ['north', 'south', 'east', 'north', 'south'].map((tenant, index) => ({
        id: String(index), at: index < 2 ? 0 : 500, key: 'profile', tenant
      }));
      const { metrics } = simulate('steady-state');
      expect(metrics.originRequests).toBe(3);
      expect(metrics.cacheHits).toBe(2);
      expect(metrics.coalescedRequests).toBe(0);
    } finally {
      scenario.requests = original;
    }
  });

  it('coalesces the hot-key burst into bounded origin work', () => {
    const report = runLab('hot-key');
    expect(report.protectedRun.metrics.originRequests).toBeLessThan(report.unprotectedRun.metrics.originRequests);
    expect(report.protectedRun.metrics.coalescedRequests).toBeGreaterThan(20);
  });

  it('serves stale data while one refresh owns the origin request', () => {
    const run = simulate('hot-key', protectedPolicy);
    expect(run.metrics.staleResponses).toBeGreaterThan(0);
    expect(run.traces.some((trace) => trace.outcome === 'stale')).toBe(true);
  });

  it('reroutes around a failed cache lane', () => {
    const run = simulate('node-loss', protectedPolicy);
    expect(run.metrics.reroutedRequests).toBeGreaterThan(0);
    expect(run.metrics.failedRequests).toBe(0);
  });

  it('exposes failures when rerouting is disabled', () => {
    const run = simulate('node-loss', unprotectedPolicy);
    expect(run.metrics.failedRequests).toBeGreaterThan(0);
    expect(run.verdict).toBe('HOLD');
  });

  it('contains a noisy tenant with admission controls', () => {
    const protectedRun = simulate('tenant-surge', protectedPolicy);
    const rawRun = simulate('tenant-surge', unprotectedPolicy);
    expect(protectedRun.metrics.blockedRequests).toBeGreaterThan(0);
    expect(protectedRun.metrics.originRequests).toBeLessThan(rawRun.metrics.originRequests);
  });

  it('is deterministic for the same contract', () => {
    const first = runLab('steady-state');
    const second = runLab('steady-state');
    expect(first.protectedRun.metrics).toEqual(second.protectedRun.metrics);
    expect(first.protectedRun.keyPlacements).toEqual(second.protectedRun.keyPlacements);
  });
});
