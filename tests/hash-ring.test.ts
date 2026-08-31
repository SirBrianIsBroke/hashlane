import { describe, expect, it } from 'vitest';
import { ConsistentHashRing, fnv1a } from '../src/core/hash-ring.js';
import type { NodeConfig } from '../src/core/types.js';

const nodes: NodeConfig[] = [
  { id: 'a', label: 'A', zone: 'one', capacity: 10, latencyMs: 1 },
  { id: 'b', label: 'B', zone: 'two', capacity: 10, latencyMs: 1 },
  { id: 'c', label: 'C', zone: 'three', capacity: 10, latencyMs: 1 }
];

describe('consistent hash ring', () => {
  it('hashes the same input deterministically', () => {
    expect(fnv1a('tenant:object')).toBe(fnv1a('tenant:object'));
    expect(fnv1a('tenant:object')).not.toBe(fnv1a('tenant:other'));
  });

  it('routes the same key to a stable node', () => {
    const ring = new ConsistentHashRing(nodes);
    expect(ring.route('profile:42')).toBe(ring.route('profile:42'));
  });

  it('skips excluded nodes without losing the key', () => {
    const ring = new ConsistentHashRing(nodes);
    const primary = ring.route('profile:42');
    const fallback = ring.route('profile:42', new Set(primary ? [primary] : []));
    expect(fallback).not.toBeNull();
    expect(fallback).not.toBe(primary);
  });

  it('distributes a meaningful key set across every node', () => {
    const ring = new ConsistentHashRing(nodes);
    const distribution = ring.distribution(Array.from({ length: 300 }, (_, index) => `key:${index}`));
    expect([...distribution.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect([...distribution.values()].reduce((sum, count) => sum + count, 0)).toBe(300);
  });
});
